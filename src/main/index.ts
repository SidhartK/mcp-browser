import { app, BrowserWindow, ipcMain, session } from 'electron'
import { join } from 'node:path'
import { startRelay, type RelayInfo } from './relay/server'
import {
  deleteComposedFunction,
  getDb,
  insertAction,
  isNeverForSite,
  listActions,
  listComposedFunctions,
  saveComposedFunction,
  setDismissal
} from './storage/db'
import {
  getMcpToken,
  getOpenAIKey,
  hasMcpToken,
  hasOpenAIKey,
  setMcpToken,
  setOpenAIKey
} from './storage/secrets'
import { discoverMcpForUrl, originFromUrl } from './discovery'
import {
  connectSession,
  disconnectSession,
  getSnapshot,
  hasLiveClient,
  listLiveSnapshots
} from './mcp/session-manager'
import { runAgent } from './agent/runner'
import { setMainWindow, sendToRenderer } from './window'
import type { AgentSendRequest, ConnectRequest, ComposeStep } from '../shared/types'

let relay: RelayInfo | null = null
const dismissedThisSession = new Set<string>()

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 960,
    minHeight: 640,
    title: 'Voyager',
    backgroundColor: '#14161a',
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true
    }
  })
  setMainWindow(win)

  win.webContents.on('console-message', (event) => {
    console.log(`[renderer] ${event.message}`)
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  win.on('closed', () => setMainWindow(null))
}

function registerIpc(): void {
  ipcMain.handle('relay:info', () => ({
    port: relay?.port ?? null,
    baseUrl: relay?.baseUrl ?? null
  }))

  ipcMain.handle('settings:get', () => {
    const k = getOpenAIKey()
    return {
      hasOpenAIKey: hasOpenAIKey(),
      openAIKeyPreview: k ? `${k.slice(0, 3)}…${k.slice(-4)}` : null
    }
  })
  ipcMain.handle('settings:setOpenAIKey', (_e, key: string) => {
    setOpenAIKey(key.trim())
    return { ok: true }
  })

  ipcMain.handle('nav:discover', async (_e, url: string) => {
    const parsed = originFromUrl(url)
    if (!parsed) return null
    if (isNeverForSite(parsed.origin) || dismissedThisSession.has(parsed.origin)) return null

    // Only treat as connected when the in-memory client exists (not a stale DB row).
    if (hasLiveClient(parsed.origin)) {
      const live = getSnapshot(parsed.origin)
      if (live) return { kind: 'session' as const, session: live }
    }

    const candidate = await discoverMcpForUrl(url)
    if (!candidate) return null

    if (hasMcpToken(parsed.origin)) {
      const sessionSnap = await connectSession({
        origin: candidate.origin,
        endpoint: candidate.endpoint,
        token: getMcpToken(candidate.origin) ?? undefined
      })
      insertAction(candidate.origin, 'mcp_resume', { endpoint: candidate.endpoint })
      return { kind: 'session' as const, session: sessionSnap }
    }

    return {
      kind: 'offer' as const,
      offer: { candidate, hasStoredToken: false }
    }
  })

  ipcMain.handle('mcp:connect', async (_e, req: ConnectRequest) => {
    setMcpToken(req.origin, req.token)
    const snap = await connectSession({
      origin: req.origin,
      endpoint: req.endpoint,
      token: req.token
    })
    insertAction(req.origin, 'mcp_connect', { endpoint: req.endpoint, name: req.name })
    dismissedThisSession.delete(req.origin)
    return snap
  })

  ipcMain.handle('mcp:disconnect', async (_e, origin: string) => {
    await disconnectSession(origin)
    insertAction(origin, 'mcp_disconnect', {})
    return { ok: true }
  })

  ipcMain.handle('mcp:dismiss', (_e, origin: string, never: boolean) => {
    if (never) setDismissal(origin, true)
    else dismissedThisSession.add(origin)
    insertAction(origin, 'mcp_dismiss', { never })
    return { ok: true }
  })

  ipcMain.handle('mcp:getSession', (_e, origin: string) => getSnapshot(origin))
  ipcMain.handle('mcp:listSessions', () => listLiveSnapshots())

  // Return immediately; stream via agent:chunk|done|error
  ipcMain.handle('agent:send', (_e, req: AgentSendRequest) => {
    void runAgent(req).catch((err) => {
      sendToRenderer('agent:error', {
        message: err instanceof Error ? err.message : String(err)
      })
    })
    return { ok: true, started: true }
  })

  ipcMain.handle('compose:list', (_e, origin?: string) => listComposedFunctions(origin))
  ipcMain.handle(
    'compose:save',
    (
      _e,
      fn: { origin: string; name: string; description?: string; steps: ComposeStep[]; id?: string }
    ) => {
      const saved = saveComposedFunction({
        id: fn.id,
        origin: fn.origin,
        name: fn.name,
        description: fn.description ?? '',
        steps: fn.steps
      })
      insertAction(fn.origin, 'compose_save', { id: saved.id, name: saved.name })
      return saved
    }
  )
  ipcMain.handle('compose:delete', (_e, id: string) => ({ ok: deleteComposedFunction(id) }))
  ipcMain.handle('actions:list', (_e, origin?: string) => listActions(origin))
  ipcMain.handle(
    'actions:track',
    (_e, origin: string, type: string, payload: Record<string, unknown> = {}) =>
      insertAction(origin, type, payload)
  )
}

app.whenReady().then(async () => {
  getDb()
  relay = await startRelay()
  console.log(`[voyager] private relay at ${relay.baseUrl}`)

  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(['media', 'notifications', 'clipboard-read', 'clipboard-sanitized-write'].includes(permission))
  })

  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  relay?.close()
  if (process.platform !== 'darwin') app.quit()
})
