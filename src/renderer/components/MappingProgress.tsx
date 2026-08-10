import type { SessionSnapshot } from '../../shared/types'

export function MappingProgress({ session }: { session: SessionSnapshot | null }) {
  if (!session) {
    return (
      <div className="mapping-chip">
        MCP <strong>off</strong>
      </div>
    )
  }

  const label =
    session.status === 'ready'
      ? 'connected'
      : session.status === 'connecting'
        ? 'connecting'
        : session.status === 'error'
          ? 'error'
          : session.status

  return (
    <div className="mapping-chip" title={session.error ?? session.serverInfo?.name}>
      MCP <strong>{label}</strong>
      {session.tools.length > 0 ? <span className="pill">{session.tools.length} tools</span> : null}
    </div>
  )
}
