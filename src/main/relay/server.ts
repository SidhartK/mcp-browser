import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import {
  deleteComposedFunction,
  getComposedFunction,
  insertAction,
  listActions,
  listComposedFunctions,
  listSessions,
  saveComposedFunction
} from '../storage/db'
import { listLiveSnapshots, getSnapshot, callTool } from '../mcp/session-manager'
import { executeComposedById } from '../agent/runner'
import type { ComposeStep } from '../../shared/types'

export interface RelayInfo {
  port: number
  baseUrl: string
  close: () => void
}

export async function startRelay(): Promise<RelayInfo> {
  const app = new Hono()
  app.use('*', cors({ origin: '*' }))

  app.get('/health', (c) => c.json({ ok: true, service: 'voyager-relay' }))

  app.get('/mcp/sessions', (c) => {
    const live = listLiveSnapshots()
    const stored = listSessions()
    const byOrigin = new Map<string, ReturnType<typeof getSnapshot>>()
    for (const s of stored) byOrigin.set(s.origin, s)
    for (const s of live) byOrigin.set(s.origin, s)
    return c.json({ sessions: [...byOrigin.values()] })
  })

  app.get('/mcp/sessions/:origin', (c) => {
    const origin = decodeURIComponent(c.req.param('origin'))
    const session = getSnapshot(origin)
    if (!session) return c.json({ error: 'not found' }, 404)
    return c.json({ session })
  })

  app.get('/compose', (c) => {
    const origin = c.req.query('origin')
    return c.json({ functions: listComposedFunctions(origin ?? undefined) })
  })

  app.post('/compose', async (c) => {
    const body = await c.req.json<{
      origin: string
      name: string
      description?: string
      steps: ComposeStep[]
      id?: string
    }>()
    if (!body.origin || !body.name || !Array.isArray(body.steps) || body.steps.length === 0) {
      return c.json({ error: 'origin, name, and steps required' }, 400)
    }
    const fn = saveComposedFunction({
      id: body.id,
      origin: body.origin,
      name: body.name,
      description: body.description ?? '',
      steps: body.steps
    })
    insertAction(body.origin, 'compose_save', { id: fn.id, name: fn.name })
    return c.json({ function: fn })
  })

  app.delete('/compose/:id', (c) => {
    const id = c.req.param('id')
    const existing = getComposedFunction(id)
    const ok = deleteComposedFunction(id)
    if (ok && existing) insertAction(existing.origin, 'compose_delete', { id })
    return c.json({ ok })
  })

  app.post('/compose/:id/run', async (c) => {
    const id = c.req.param('id')
    const body = (await c.req.json().catch(() => ({}))) as { input?: Record<string, unknown> }
    try {
      const result = await executeComposedById(id, body.input ?? {})
      return c.json({ result })
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500)
    }
  })

  app.post('/mcp/tools/:origin/:name', async (c) => {
    const origin = decodeURIComponent(c.req.param('origin'))
    const name = c.req.param('name')
    const body = await c.req.json<Record<string, unknown>>().catch(() => ({}))
    try {
      const result = await callTool(origin, name, body)
      insertAction(origin, 'mcp_tool_call', { tool: name, via: 'relay' })
      return c.json({ result })
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500)
    }
  })

  app.get('/actions', (c) => {
    const origin = c.req.query('origin')
    const limit = Number(c.req.query('limit') ?? 100)
    return c.json({ actions: listActions(origin ?? undefined, limit) })
  })

  app.post('/actions', async (c) => {
    const body = await c.req.json<{
      origin: string
      type: string
      payload?: Record<string, unknown>
    }>()
    if (!body.origin || !body.type) return c.json({ error: 'origin and type required' }, 400)
    const record = insertAction(body.origin, body.type, body.payload ?? {})
    return c.json({ action: record })
  })

  return new Promise((resolve) => {
    const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 }, (info) => {
      const port = info.port
      resolve({
        port,
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => {
          server.close()
        }
      })
    })
  })
}
