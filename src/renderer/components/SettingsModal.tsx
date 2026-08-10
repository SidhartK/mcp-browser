import { useState } from 'react'

export function SettingsModal({
  preview,
  relayUrl,
  onClose,
  onSave
}: {
  preview: string | null
  relayUrl: string | null
  onClose: () => void
  onSave: (key: string) => Promise<void>
}) {
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Settings</h2>
        <p className="muted">OpenAI API key powers the Voyager agent. Stored locally via OS safeStorage.</p>
        {preview ? <p className="muted">Current key: {preview}</p> : null}
        {relayUrl ? (
          <p className="muted">
            Private relay: <code>{relayUrl}</code>
          </p>
        ) : null}
        <label>
          OpenAI API key
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="sk-…"
            spellCheck={false}
          />
        </label>
        <div className="banner-actions">
          <button
            className="primary-btn"
            type="button"
            disabled={!key.trim() || saving}
            onClick={async () => {
              setSaving(true)
              try {
                await onSave(key.trim())
                onClose()
              } finally {
                setSaving(false)
              }
            }}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button className="ghost-btn" type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
