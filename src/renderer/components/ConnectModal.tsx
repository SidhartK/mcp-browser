import { useState } from 'react'
import type { McpCandidate } from '../../shared/types'

export function ConnectModal({
  candidate,
  initialToken,
  busy,
  error,
  onClose,
  onSubmit
}: {
  candidate: McpCandidate
  initialToken?: string
  busy: boolean
  error?: string | null
  onClose: () => void
  onSubmit: (token: string, endpoint: string) => void
}) {
  const [token, setToken] = useState(initialToken ?? '')
  const [endpoint, setEndpoint] = useState(candidate.endpoint)

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Connect {candidate.name}</h2>
        <p className="muted">
          Paste an access token for {candidate.hostname}. Voyager will connect and load MCP tools for the
          agent.
        </p>
        <label>
          Endpoint
          <input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} spellCheck={false} />
        </label>
        <label>
          Access token
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Bearer token / API key"
            spellCheck={false}
          />
        </label>
        {error ? <div className="error">{error}</div> : null}
        <div className="banner-actions">
          <button
            className="primary-btn"
            type="button"
            disabled={busy || !token.trim() || !endpoint.trim()}
            onClick={() => onSubmit(token.trim(), endpoint.trim())}
          >
            {busy ? 'Connecting…' : 'Save & map'}
          </button>
          <button className="ghost-btn" type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
