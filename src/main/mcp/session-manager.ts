import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { getMcpToken } from '../storage/secrets'
import { getSession, upsertSession } from '../storage/db'
import { sendToRenderer } from '../window'
import type {
  McpPromptSnapshot,
  McpResourceSnapshot,
  McpToolSnapshot,
  ServerInfoSnapshot,
  SessionSnapshot
} from '../../shared/types'

interface LiveSession {
  origin: string
  endpoint: string
  client: Client
  snapshot: SessionSnapshot
}

const sessions = new Map<string, LiveSession>()

function emptySnapshot(origin: string, endpoint: string): SessionSnapshot {
  return {
    origin,
    endpoint,
    status: 'idle',
    tools: [],
    resources: [],
    prompts: [],
    updatedAt: Date.now()
  }
}

export function getSnapshot(origin: string): SessionSnapshot | null {
  return sessions.get(origin)?.snapshot ?? getSession(origin)
}

/** True only when an in-memory MCP client exists (DB "ready" is not enough). */
export function hasLiveClient(origin: string): boolean {
  return sessions.has(origin)
}

export function listLiveSnapshots(): SessionSnapshot[] {
  return [...sessions.values()].map((s) => s.snapshot)
}

/**
 * Re-open the MCP client if the main process lost it (common after electron-vite HMR)
 * while SQLite still says status=ready.
 */
export async function ensureLiveSession(origin: string): Promise<SessionSnapshot | null> {
  const existing = sessions.get(origin)
  if (existing) return existing.snapshot

  const stored = getSession(origin)
  if (!stored?.endpoint) return stored

  const token = getMcpToken(origin)
  if (!token) {
    return updateSnapshot(origin, {
      status: 'error',
      error: 'MCP client lost after restart — reconnect with a token.'
    })
  }

  console.log('[voyager:mcp] rehydrating live client for', origin)
  return connectSession({ origin, endpoint: stored.endpoint, token })
}

function updateSnapshot(origin: string, patch: Partial<SessionSnapshot>): SessionSnapshot {
  const live = sessions.get(origin)
  const base = live?.snapshot ?? getSession(origin) ?? emptySnapshot(origin, patch.endpoint ?? '')
  const next = { ...base, ...patch, updatedAt: Date.now() }
  if (live) live.snapshot = next
  upsertSession(next)
  sendToRenderer('mcp:session', next)
  return next
}

async function openClient(endpoint: string, token: string | null): Promise<Client> {
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`

  try {
    const client = new Client({ name: 'voyager', version: '0.1.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(endpoint), { requestInit: { headers } }))
    return client
  } catch (streamErr) {
    try {
      const client = new Client({ name: 'voyager', version: '0.1.0' })
      await client.connect(new SSEClientTransport(new URL(endpoint), { requestInit: { headers } }))
      return client
    } catch {
      throw streamErr
    }
  }
}

async function listAllTools(client: Client): Promise<McpToolSnapshot[]> {
  const tools: McpToolSnapshot[] = []
  let cursor: string | undefined
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined)
    for (const t of page.tools ?? []) {
      tools.push({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema as Record<string, unknown> | undefined
      })
    }
    cursor = page.nextCursor
  } while (cursor)
  return tools
}

/** Connect with token, handshake, then load tools/resources/prompts once. */
export async function connectSession(opts: {
  origin: string
  endpoint: string
  token?: string
}): Promise<SessionSnapshot> {
  const token = opts.token ?? getMcpToken(opts.origin)
  const existing = sessions.get(opts.origin)
  if (existing) {
    try {
      await existing.client.close()
    } catch {
      /* ignore */
    }
    sessions.delete(opts.origin)
  }

  updateSnapshot(opts.origin, {
    origin: opts.origin,
    endpoint: opts.endpoint,
    status: 'connecting',
    tools: [],
    resources: [],
    prompts: [],
    error: undefined
  })

  try {
    const client = await openClient(opts.endpoint, token)
    const live: LiveSession = {
      origin: opts.origin,
      endpoint: opts.endpoint,
      client,
      snapshot: getSnapshot(opts.origin) ?? emptySnapshot(opts.origin, opts.endpoint)
    }
    sessions.set(opts.origin, live)

    const version = client.getServerVersion()
    const serverInfo: ServerInfoSnapshot = {
      name: version?.name ?? opts.origin,
      version: version?.version,
      instructions: client.getInstructions(),
      capabilities: client.getServerCapabilities() as Record<string, unknown> | undefined
    }

    const tools = await listAllTools(client)

    let resources: McpResourceSnapshot[] = []
    try {
      resources = (await client.listResources()).resources?.map((r) => ({
        uri: r.uri,
        name: r.name,
        description: r.description,
        mimeType: r.mimeType
      })) ?? []
    } catch {
      /* optional */
    }

    let prompts: McpPromptSnapshot[] = []
    try {
      prompts = (await client.listPrompts()).prompts?.map((p) => ({
        name: p.name,
        description: p.description,
        arguments: p.arguments
      })) ?? []
    } catch {
      /* optional */
    }

    return updateSnapshot(opts.origin, {
      status: 'ready',
      serverInfo,
      tools,
      resources,
      prompts,
      error: undefined
    })
  } catch (err) {
    return updateSnapshot(opts.origin, {
      status: 'error',
      error: err instanceof Error ? err.message : String(err)
    })
  }
}

export async function callTool(
  origin: string,
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  let live = sessions.get(origin)
  if (!live) {
    await ensureLiveSession(origin)
    live = sessions.get(origin)
  }
  if (!live) throw new Error(`No live MCP session for ${origin}`)
  return live.client.callTool({ name, arguments: args })
}

export async function disconnectSession(origin: string): Promise<void> {
  const live = sessions.get(origin)
  if (!live) return
  try {
    await live.client.close()
  } catch {
    /* ignore */
  }
  sessions.delete(origin)
  updateSnapshot(origin, { status: 'idle', tools: [], resources: [], prompts: [] })
}
