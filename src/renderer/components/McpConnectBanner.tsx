import type { McpOffer } from '../../shared/types'

export function McpConnectBanner({
  offer,
  onConnect,
  onDismiss,
  onNever
}: {
  offer: McpOffer
  onConnect: () => void
  onDismiss: () => void
  onNever: () => void
}) {
  const { candidate } = offer
  return (
    <div className="banner">
      <div>
        <h3>MCP available for {candidate.hostname}</h3>
        <p>
          {candidate.name}
          {candidate.description ? ` — ${candidate.description}` : ''}. Source: {candidate.source}. Connect
          to map the server and enable Voyager tools for this site.
        </p>
      </div>
      <div className="banner-actions">
        <button className="primary-btn" type="button" onClick={onConnect}>
          {offer.hasStoredToken ? 'Reconnect' : 'Connect'}
        </button>
        <button className="ghost-btn" type="button" onClick={onDismiss}>
          Dismiss
        </button>
        <button className="ghost-btn danger" type="button" onClick={onNever}>
          Never for this site
        </button>
      </div>
    </div>
  )
}
