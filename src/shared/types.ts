export interface McpCandidate {
  origin: string
  hostname: string
  name: string
  endpoint: string
  source: 'curated' | 'well-known' | 'registry' | 'manual'
  description?: string
  authRequired?: boolean
}

export interface McpOffer {
  candidate: McpCandidate
  hasStoredToken: boolean
}

export interface ServerInfoSnapshot {
  name?: string
  version?: string
  instructions?: string
  capabilities?: Record<string, unknown>
}

export interface McpToolSnapshot {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
}

export interface McpResourceSnapshot {
  uri: string
  name: string
  description?: string
  mimeType?: string
}

export interface McpPromptSnapshot {
  name: string
  description?: string
  arguments?: Array<{ name: string; description?: string; required?: boolean }>
}

export interface SessionSnapshot {
  origin: string
  endpoint: string
  status: 'idle' | 'connecting' | 'ready' | 'error'
  serverInfo?: ServerInfoSnapshot
  tools: McpToolSnapshot[]
  resources: McpResourceSnapshot[]
  prompts: McpPromptSnapshot[]
  error?: string
  updatedAt: number
}

export interface ComposeStep {
  toolName: string
  argsTemplate: Record<string, unknown>
}

export interface ComposedFunction {
  id: string
  origin: string
  name: string
  description: string
  steps: ComposeStep[]
  createdAt: number
}

export interface ActionRecord {
  id: string
  origin: string
  type: string
  payload: Record<string, unknown>
  ts: number
}

export interface TabState {
  id: string
  url: string
  title: string
  origin: string
}

export interface AgentMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  ts: number
}

export interface ConnectRequest {
  origin: string
  endpoint: string
  token: string
  name?: string
}

export interface AgentSendRequest {
  origin: string
  pageUrl: string
  pageTitle: string
  message: string
  history: Array<{ role: 'user' | 'assistant'; content: string }>
}
