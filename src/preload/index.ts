import { contextBridge, ipcRenderer } from 'electron'
import type {
  AgentSendRequest,
  ComposedFunction,
  ConnectRequest,
  SessionSnapshot
} from '../shared/types'

const api = {
  relayInfo: () => ipcRenderer.invoke('relay:info') as Promise<{ port: number | null; baseUrl: string | null }>,
  getSettings: () =>
    ipcRenderer.invoke('settings:get') as Promise<{ hasOpenAIKey: boolean; openAIKeyPreview: string | null }>,
  setOpenAIKey: (key: string) => ipcRenderer.invoke('settings:setOpenAIKey', key) as Promise<{ ok: boolean }>,
  discover: (url: string) => ipcRenderer.invoke('nav:discover', url),
  connectMcp: (req: ConnectRequest) => ipcRenderer.invoke('mcp:connect', req) as Promise<SessionSnapshot>,
  disconnectMcp: (origin: string) => ipcRenderer.invoke('mcp:disconnect', origin),
  dismissMcp: (origin: string, never: boolean) => ipcRenderer.invoke('mcp:dismiss', origin, never),
  getSession: (origin: string) => ipcRenderer.invoke('mcp:getSession', origin) as Promise<SessionSnapshot | null>,
  listSessions: () => ipcRenderer.invoke('mcp:listSessions') as Promise<SessionSnapshot[]>,
  sendAgent: (req: AgentSendRequest) => ipcRenderer.invoke('agent:send', req),
  listCompose: (origin?: string) => ipcRenderer.invoke('compose:list', origin) as Promise<ComposedFunction[]>,
  saveCompose: (fn: {
    origin: string
    name: string
    description?: string
    steps: Array<{ toolName: string; argsTemplate: Record<string, unknown> }>
    id?: string
  }) => ipcRenderer.invoke('compose:save', fn) as Promise<ComposedFunction>,
  deleteCompose: (id: string) => ipcRenderer.invoke('compose:delete', id),
  listActions: (origin?: string) => ipcRenderer.invoke('actions:list', origin),
  trackAction: (origin: string, type: string, payload?: Record<string, unknown>) =>
    ipcRenderer.invoke('actions:track', origin, type, payload),
  onSession: (cb: (session: SessionSnapshot) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, session: SessionSnapshot) => cb(session)
    ipcRenderer.on('mcp:session', handler)
    return () => {
      ipcRenderer.removeListener('mcp:session', handler)
    }
  },
  onAgentChunk: (cb: (payload: { text: string }) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: { text: string }) => cb(payload)
    ipcRenderer.on('agent:chunk', handler)
    return () => {
      ipcRenderer.removeListener('agent:chunk', handler)
    }
  },
  onAgentDone: (cb: (payload: { text: string }) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: { text: string }) => cb(payload)
    ipcRenderer.on('agent:done', handler)
    return () => {
      ipcRenderer.removeListener('agent:done', handler)
    }
  },
  onAgentError: (cb: (payload: { message: string }) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: { message: string }) => cb(payload)
    ipcRenderer.on('agent:error', handler)
    return () => {
      ipcRenderer.removeListener('agent:error', handler)
    }
  },
}

contextBridge.exposeInMainWorld('voyager', api)

export type VoyagerApi = typeof api
