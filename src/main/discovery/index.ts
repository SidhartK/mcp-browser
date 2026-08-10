import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import type { McpCandidate } from '../../shared/types'

interface CuratedEntry {
  hostname: string
  name: string
  endpoint: string
  description?: string
  authRequired?: boolean
}

let curated: CuratedEntry[] | null = null

function loadCurated(): CuratedEntry[] {
  if (curated) return curated
  const candidates = [
    join(process.cwd(), 'data/mcp-registry.json'),
    join(app.getAppPath(), 'data/mcp-registry.json'),
    join(__dirname, '../../data/mcp-registry.json'),
    join(__dirname, '../../../data/mcp-registry.json')
  ]
  for (const path of candidates) {
    try {
      curated = JSON.parse(readFileSync(path, 'utf8')) as CuratedEntry[]
      return curated
    } catch {
      // try next
    }
  }
  curated = []
  return curated
}

export function originFromUrl(url: string): { origin: string; hostname: string } | null {
  try {
    const u = new URL(url)
    if (!u.protocol.startsWith('http')) return null
    return { origin: u.origin, hostname: u.hostname.toLowerCase() }
  } catch {
    return null
  }
}

async function probeWellKnown(origin: string, hostname: string): Promise<McpCandidate | null> {
  const paths = [
    '/.well-known/mcp/server-card.json',
    '/.well-known/mcp',
    '/.well-known/mcp-server'
  ]
  for (const p of paths) {
    try {
      const res = await fetch(`${origin}${p}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000)
      })
      if (!res.ok) continue
      const data = (await res.json()) as Record<string, unknown>
      const endpoint =
        (typeof data.endpoint === 'string' && data.endpoint) ||
        (typeof data.url === 'string' && data.url) ||
        (typeof data.mcp_endpoint === 'string' && data.mcp_endpoint) ||
        (Array.isArray(data.servers) &&
          typeof (data.servers[0] as { url?: string })?.url === 'string' &&
          (data.servers[0] as { url: string }).url) ||
        `${origin}/mcp`
      const name =
        (typeof data.name === 'string' && data.name) ||
        (typeof data.title === 'string' && data.title) ||
        `${hostname} MCP`
      return {
        origin,
        hostname,
        name,
        endpoint: endpoint.startsWith('http') ? endpoint : new URL(endpoint, origin).toString(),
        source: 'well-known',
        description: typeof data.description === 'string' ? data.description : undefined,
        authRequired: true
      }
    } catch {
      // continue
    }
  }
  return null
}

async function probeRegistry(origin: string, hostname: string): Promise<McpCandidate | null> {
  try {
    const res = await fetch(
      `https://registry.modelcontextprotocol.io/v0.1/servers?search=${encodeURIComponent(hostname)}&version=latest`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) }
    )
    if (!res.ok) return null
    const data = (await res.json()) as {
      servers?: Array<{
        server?: {
          name?: string
          description?: string
          remotes?: Array<{ url?: string; type?: string }>
        }
      }>
    }
    const first = data.servers?.[0]?.server
    const remote = first?.remotes?.find((r) => r.url)?.url
    if (!first || !remote) return null
    return {
      origin,
      hostname,
      name: first.name ?? `${hostname} MCP`,
      endpoint: remote,
      source: 'registry',
      description: first.description,
      authRequired: true
    }
  } catch {
    return null
  }
}

export async function discoverMcpForUrl(url: string): Promise<McpCandidate | null> {
  const parsed = originFromUrl(url)
  if (!parsed) return null
  const { origin, hostname } = parsed

  const entry = loadCurated().find((e) => e.hostname === hostname || e.hostname === `www.${hostname}`)
  if (entry) {
    return {
      origin,
      hostname,
      name: entry.name,
      endpoint: entry.endpoint,
      source: 'curated',
      description: entry.description,
      authRequired: entry.authRequired ?? true
    }
  }

  const wellKnown = await probeWellKnown(origin, hostname)
  if (wellKnown) return wellKnown

  return probeRegistry(origin, hostname)
}
