import { createOpenAI } from '@ai-sdk/openai'
import { jsonSchema, streamText, tool, type CoreMessage } from 'ai'
import { getOpenAIKey } from '../storage/secrets'
import { callTool, ensureLiveSession, getSnapshot } from '../mcp/session-manager'
import { getComposedFunction, insertAction, listComposedFunctions } from '../storage/db'
import { sendToRenderer } from '../window'
import type { AgentSendRequest, ComposedFunction } from '../../shared/types'

/** gpt-5.6-luna requires the Responses API for tool calling (not Chat Completions). */
const MODEL = 'gpt-5.6-luna'

function createVoyagerModel(apiKey: string) {
  const openai = createOpenAI({ apiKey })
  // Default `openai(model)` → /v1/chat/completions (gpt-4o-era).
  // Luna series needs /v1/responses for function tools.
  return openai.responses(MODEL)
}

function asNullable(prop: Record<string, unknown>): Record<string, unknown> {
  const next = { ...prop }
  const t = next.type
  if (typeof t === 'string') next.type = [t, 'null']
  else if (Array.isArray(t)) {
    if (!t.includes('null')) next.type = [...t, 'null']
  } else if (t == null) next.type = ['string', 'null']
  return next
}

/**
 * OpenAI strict tool schemas require:
 * - every key in `properties` also listed in `required`
 * - `additionalProperties: false`
 * Optional MCP fields become nullable (`type: [T, "null"]`) so the model can pass null.
 */
function toOpenAIToolSchema(schema: Record<string, unknown> | undefined): Record<string, unknown> {
  const raw = schema && typeof schema === 'object' ? schema : {}
  const propertiesIn = (raw.properties as Record<string, unknown> | undefined) ?? {}
  const wasRequired = new Set<string>(Array.isArray(raw.required) ? (raw.required as string[]) : [])
  const properties: Record<string, unknown> = {}

  for (const [key, def] of Object.entries(propertiesIn)) {
    let prop: Record<string, unknown> =
      def && typeof def === 'object' && !Array.isArray(def)
        ? { ...(def as Record<string, unknown>) }
        : { type: 'string' }

    // Recurse into nested objects (OpenAI also requires strict shape there)
    if (prop.type === 'object' || prop.properties) {
      prop = toOpenAIToolSchema(prop)
    }

    properties[key] = wasRequired.has(key) ? prop : asNullable(prop)
  }

  return {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false
  }
}

/** Drop null/undefined so optional MCP args stay omitted. */
function cleanToolArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(args)) {
    if (v === null || v === undefined) continue
    out[k] = v
  }
  return out
}

function resolveTemplate(value: unknown, input: Record<string, unknown>, prev: unknown[]): unknown {
  if (typeof value === 'string') {
    return value.replace(/\{\{([^}]+)\}\}/g, (_m, path: string) => {
      const parts = path.trim().split('.')
      let cur: unknown =
        parts[0] === 'input' ? input : parts[0] === 'steps' ? prev[Number(parts[1])] : undefined
      const rest = parts[0] === 'steps' ? parts.slice(2) : parts.slice(1)
      for (const p of rest) cur = (cur as Record<string, unknown> | undefined)?.[p]
      return cur == null ? '' : String(cur)
    })
  }
  if (Array.isArray(value)) return value.map((v) => resolveTemplate(v, input, prev))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, resolveTemplate(v, input, prev)])
    )
  }
  return value
}

async function runComposed(fn: ComposedFunction, input: Record<string, unknown>): Promise<unknown> {
  const prev: unknown[] = []
  for (const step of fn.steps) {
    const args = resolveTemplate(step.argsTemplate, input, prev) as Record<string, unknown>
    prev.push(await callTool(fn.origin, step.toolName, args))
  }
  return prev.at(-1) ?? null
}

function emitError(message: string): void {
  console.error('[voyager:agent]', message)
  sendToRenderer('agent:error', { message })
}

function buildTools(origin: string, snapshot: NonNullable<ReturnType<typeof getSnapshot>>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tools: Record<string, any> = {}

  for (const t of snapshot.tools) {
    tools[`mcp__${t.name}`] = tool({
      description: t.description ?? t.name,
      parameters: jsonSchema(toOpenAIToolSchema(t.inputSchema)),
      execute: async (args) => {
        const cleaned = cleanToolArgs((args ?? {}) as Record<string, unknown>)
        const result = await callTool(origin, t.name, cleaned)
        insertAction(origin, 'mcp_tool_call', { tool: t.name, args: cleaned })
        return result
      }
    })
  }

  for (const fn of listComposedFunctions(origin)) {
    tools[`compose__${fn.name}`] = tool({
      description: fn.description || `Composed: ${fn.name}`,
      parameters: jsonSchema(
        toOpenAIToolSchema({
          type: 'object',
          properties: {
            input_json: {
              type: 'string',
              description: 'Optional JSON object of inputs for the composed function'
            }
          },
          required: []
        })
      ),
      execute: async (args) => {
        const cleaned = cleanToolArgs((args ?? {}) as Record<string, unknown>)
        let input: Record<string, unknown> = {}
        if (typeof cleaned.input_json === 'string' && cleaned.input_json.trim()) {
          try {
            input = JSON.parse(cleaned.input_json) as Record<string, unknown>
          } catch {
            input = { value: cleaned.input_json }
          }
        }
        const result = await runComposed(fn, input)
        insertAction(origin, 'compose_run', { id: fn.id, name: fn.name })
        return result
      }
    })
  }

  return tools
}

function systemPrompt(req: AgentSendRequest, snapshot: NonNullable<ReturnType<typeof getSnapshot>>): string {
  const composed = listComposedFunctions(req.origin)
  const lines = (items: string[]) => (items.length ? items.join('\n') : '(none)')

  return `You are Voyager, an MCP-aware browsing agent on ${req.pageUrl}.
Origin: ${req.origin}
MCP: ${snapshot.serverInfo?.name ?? 'unknown'} (${snapshot.status})
Instructions: ${snapshot.serverInfo?.instructions ?? '(none)'}

Tools:
${lines(snapshot.tools.map((t) => `- ${t.name}: ${t.description ?? ''}`))}

Resources:
${lines(snapshot.resources.map((r) => `- ${r.name} (${r.uri})`))}

Prompts:
${lines(snapshot.prompts.map((p) => `- ${p.name}: ${p.description ?? ''}`))}

Composed local functions:
${lines(composed.map((c) => `- ${c.name}: ${c.steps.map((s) => s.toolName).join(' → ')}`))}

Use tools when helpful. Be concise.`
}

export async function runAgent(req: AgentSendRequest): Promise<void> {
  try {
    const apiKey = getOpenAIKey()
    if (!apiKey) return emitError('OpenAI API key not set. Open Settings to add one.')

    // DB may still say "ready" after main-process reload; rehydrate the live client.
    const snapshot = (await ensureLiveSession(req.origin)) ?? getSnapshot(req.origin)
    if (!snapshot || snapshot.status !== 'ready') {
      return emitError('MCP not connected. Connect with a token first.')
    }

    insertAction(req.origin, 'agent_user_message', { message: req.message })

    const tools = buildTools(req.origin, snapshot)
    const messages: CoreMessage[] = [
      ...req.history.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: req.message }
    ]

    const result = streamText({
      model: createVoyagerModel(apiKey),
      system: systemPrompt(req, snapshot),
      messages,
      tools,
      maxSteps: 8,
      providerOptions: {
        openai: {
          // Explicit for the 5.6 series; 'none' keeps tool loops snappy.
          // Raise to 'low' | 'medium' | 'high' when you want deeper planning.
          reasoningEffort: 'none',
          parallelToolCalls: true,
          strictSchemas: true
        }
      },
      onError: ({ error }) => emitError(error instanceof Error ? error.message : String(error))
    })

    let full = ''
    for await (const delta of result.textStream) {
      full += delta
      sendToRenderer('agent:chunk', { text: delta })
    }

    let content = full
    try {
      content = (await result.text) || full
    } catch {
      /* keep streamed text */
    }
    if (!content.trim()) {
      // Tool-only / non-streaming Responses turns still need a visible reply
      try {
        const steps = await result.steps
        const toolBits = steps
          .flatMap((s) => s.toolCalls ?? [])
          .map((c) => `${c.toolName}(${JSON.stringify(c.args)})`)
        content = toolBits.length
          ? `Ran tools: ${toolBits.join(', ')}`
          : '(Empty model response.)'
      } catch {
        content = '(Empty model response.)'
      }
    }

    console.log('[voyager:agent] done', { chars: content.length, streamed: full.length })
    insertAction(req.origin, 'agent_assistant_message', { message: content.slice(0, 2000) })
    sendToRenderer('agent:done', { text: content })
  } catch (err) {
    emitError(err instanceof Error ? err.message : String(err))
  }
}

export async function executeComposedById(
  id: string,
  input: Record<string, unknown> = {}
): Promise<unknown> {
  const fn = getComposedFunction(id)
  if (!fn) throw new Error('Composed function not found')
  const result = await runComposed(fn, input)
  insertAction(fn.origin, 'compose_run', { id: fn.id, name: fn.name })
  return result
}
