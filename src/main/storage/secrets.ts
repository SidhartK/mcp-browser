import { safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { hasSecretMeta, touchSecretMeta } from './db'

function vaultDir(): string {
  const dir = join(app.getPath('userData'), 'vault')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

function vaultPath(key: string): string {
  const safe = key.replace(/[^a-zA-Z0-9._-]/g, '_')
  return join(vaultDir(), `${safe}.bin`)
}

function encode(value: string): Buffer {
  if (safeStorage.isEncryptionAvailable()) {
    return safeStorage.encryptString(value)
  }
  return Buffer.from(value, 'utf8')
}

function decode(buf: Buffer): string {
  if (safeStorage.isEncryptionAvailable()) {
    return safeStorage.decryptString(buf)
  }
  return buf.toString('utf8')
}

export function setSecret(key: string, value: string): void {
  writeFileSync(vaultPath(key), encode(value))
  touchSecretMeta(key)
}

export function getSecret(key: string): string | null {
  const path = vaultPath(key)
  if (!existsSync(path)) return null
  try {
    return decode(readFileSync(path))
  } catch {
    return null
  }
}

export function deleteSecret(key: string): void {
  const path = vaultPath(key)
  if (existsSync(path)) {
    writeFileSync(path, Buffer.alloc(0))
  }
}

export function mcpTokenKey(origin: string): string {
  return `mcp_token:${origin}`
}

export function hasMcpToken(origin: string): boolean {
  return hasSecretMeta(mcpTokenKey(origin)) && Boolean(getSecret(mcpTokenKey(origin)))
}

export function setMcpToken(origin: string, token: string): void {
  setSecret(mcpTokenKey(origin), token)
}

export function getMcpToken(origin: string): string | null {
  return getSecret(mcpTokenKey(origin))
}

export function setOpenAIKey(key: string): void {
  setSecret('openai_api_key', key)
}

export function getOpenAIKey(): string | null {
  return getSecret('openai_api_key')
}

export function hasOpenAIKey(): boolean {
  return Boolean(getOpenAIKey())
}
