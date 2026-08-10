import Database from 'better-sqlite3'
import { app } from 'electron'
import { join } from 'node:path'
import { nanoid } from 'nanoid'
import type { ActionRecord, ComposedFunction, SessionSnapshot } from '../../shared/types'

let db: Database.Database | null = null

export function getDb(): Database.Database {
  if (db) return db
  db = new Database(join(app.getPath('userData'), 'voyager.db'))
  db.pragma('journal_mode = WAL')
  // Drop legacy staged-mapping schema if present
  const cols = db.prepare('PRAGMA table_info(mcp_sessions)').all() as Array<{ name: string }>
  if (cols.some((c) => c.name === 'stage')) {
    db.exec('DROP TABLE mcp_sessions')
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS secrets_meta (
      key TEXT PRIMARY KEY,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mcp_sessions (
      origin TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS composed_functions (
      id TEXT PRIMARY KEY,
      origin TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      steps TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS actions (
      id TEXT PRIMARY KEY,
      origin TEXT NOT NULL,
      type TEXT NOT NULL,
      payload TEXT NOT NULL,
      ts INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dismissals (
      origin TEXT PRIMARY KEY,
      never INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_actions_origin_ts ON actions(origin, ts DESC);
    CREATE INDEX IF NOT EXISTS idx_compose_origin ON composed_functions(origin);
  `)
  return db
}

export function upsertSession(snapshot: SessionSnapshot): void {
  getDb()
    .prepare(
      `INSERT INTO mcp_sessions (origin, data, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(origin) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at`
    )
    .run(snapshot.origin, JSON.stringify(snapshot), snapshot.updatedAt)
}

export function getSession(origin: string): SessionSnapshot | null {
  const row = getDb().prepare('SELECT data FROM mcp_sessions WHERE origin = ?').get(origin) as
    | { data: string }
    | undefined
  if (!row) return null
  try {
    return JSON.parse(row.data) as SessionSnapshot
  } catch {
    return null
  }
}

export function listSessions(): SessionSnapshot[] {
  const rows = getDb()
    .prepare('SELECT data FROM mcp_sessions ORDER BY updated_at DESC')
    .all() as Array<{ data: string }>
  return rows.map((r) => JSON.parse(r.data) as SessionSnapshot)
}

export function insertAction(origin: string, type: string, payload: Record<string, unknown>): ActionRecord {
  const record: ActionRecord = { id: nanoid(), origin, type, payload, ts: Date.now() }
  getDb()
    .prepare('INSERT INTO actions (id, origin, type, payload, ts) VALUES (?, ?, ?, ?, ?)')
    .run(record.id, record.origin, record.type, JSON.stringify(record.payload), record.ts)
  return record
}

export function listActions(origin?: string, limit = 100): ActionRecord[] {
  const rows = (
    origin
      ? getDb().prepare('SELECT * FROM actions WHERE origin = ? ORDER BY ts DESC LIMIT ?').all(origin, limit)
      : getDb().prepare('SELECT * FROM actions ORDER BY ts DESC LIMIT ?').all(limit)
  ) as Array<{ id: string; origin: string; type: string; payload: string; ts: number }>
  return rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) }))
}

export function saveComposedFunction(
  fn: Omit<ComposedFunction, 'id' | 'createdAt'> & { id?: string }
): ComposedFunction {
  const record: ComposedFunction = {
    id: fn.id ?? nanoid(),
    origin: fn.origin,
    name: fn.name,
    description: fn.description,
    steps: fn.steps,
    createdAt: Date.now()
  }
  getDb()
    .prepare(
      `INSERT INTO composed_functions (id, origin, name, description, steps, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name=excluded.name, description=excluded.description, steps=excluded.steps`
    )
    .run(record.id, record.origin, record.name, record.description, JSON.stringify(record.steps), record.createdAt)
  return record
}

export function listComposedFunctions(origin?: string): ComposedFunction[] {
  const rows = (
    origin
      ? getDb().prepare('SELECT * FROM composed_functions WHERE origin = ? ORDER BY created_at DESC').all(origin)
      : getDb().prepare('SELECT * FROM composed_functions ORDER BY created_at DESC').all()
  ) as Array<{
    id: string
    origin: string
    name: string
    description: string
    steps: string
    created_at: number
  }>
  return rows.map((r) => ({
    id: r.id,
    origin: r.origin,
    name: r.name,
    description: r.description,
    steps: JSON.parse(r.steps),
    createdAt: r.created_at
  }))
}

export function deleteComposedFunction(id: string): boolean {
  return getDb().prepare('DELETE FROM composed_functions WHERE id = ?').run(id).changes > 0
}

export function getComposedFunction(id: string): ComposedFunction | null {
  const row = getDb().prepare('SELECT * FROM composed_functions WHERE id = ?').get(id) as
    | {
        id: string
        origin: string
        name: string
        description: string
        steps: string
        created_at: number
      }
    | undefined
  if (!row) return null
  return {
    id: row.id,
    origin: row.origin,
    name: row.name,
    description: row.description,
    steps: JSON.parse(row.steps),
    createdAt: row.created_at
  }
}

export function setDismissal(origin: string, never: boolean): void {
  getDb()
    .prepare(
      `INSERT INTO dismissals (origin, never, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(origin) DO UPDATE SET never=excluded.never, updated_at=excluded.updated_at`
    )
    .run(origin, never ? 1 : 0, Date.now())
}

export function isNeverForSite(origin: string): boolean {
  const row = getDb().prepare('SELECT never FROM dismissals WHERE origin = ?').get(origin) as
    | { never: number }
    | undefined
  return Boolean(row?.never)
}

export function touchSecretMeta(key: string): void {
  getDb()
    .prepare(
      `INSERT INTO secrets_meta (key, updated_at) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET updated_at=excluded.updated_at`
    )
    .run(key, Date.now())
}

export function hasSecretMeta(key: string): boolean {
  return Boolean(getDb().prepare('SELECT key FROM secrets_meta WHERE key = ?').get(key))
}
