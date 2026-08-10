import type { TabState } from '../../shared/types'

export function BrowserChrome({
  tabs,
  activeId,
  urlDraft,
  canGoBack,
  canGoForward,
  onSelectTab,
  onNewTab,
  onCloseTab,
  onUrlDraft,
  onNavigate,
  onBack,
  onForward,
  onReload,
  onOpenSettings,
  onToggleComposer,
  sideOpen
}: {
  tabs: TabState[]
  activeId: string
  urlDraft: string
  canGoBack: boolean
  canGoForward: boolean
  onSelectTab: (id: string) => void
  onNewTab: () => void
  onCloseTab: (id: string) => void
  onUrlDraft: (v: string) => void
  onNavigate: () => void
  onBack: () => void
  onForward: () => void
  onReload: () => void
  onOpenSettings: () => void
  onToggleComposer: () => void
  sideOpen: boolean
}) {
  return (
    <header className="chrome">
      <div className="chrome-top">
        <div className="brand">
          Voyager<span>.</span>
        </div>
        <div className="tabs">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`tab ${t.id === activeId ? 'active' : ''}`}
              onClick={() => onSelectTab(t.id)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault()
                  onCloseTab(t.id)
                }
              }}
              title={t.url}
            >
              {t.title || t.url}
            </button>
          ))}
          <button className="icon-btn" type="button" onClick={onNewTab} title="New tab">
            +
          </button>
        </div>
        <div className="chrome-actions">
          <button className="ghost-btn" type="button" onClick={onToggleComposer}>
            {sideOpen ? 'Hide panel' : 'Show panel'}
          </button>
          <button className="ghost-btn" type="button" onClick={onOpenSettings}>
            Settings
          </button>
        </div>
      </div>
      <div className="url-row">
        <div className="nav-btns">
          <button className="icon-btn" type="button" disabled={!canGoBack} onClick={onBack}>
            ←
          </button>
          <button className="icon-btn" type="button" disabled={!canGoForward} onClick={onForward}>
            →
          </button>
          <button className="icon-btn" type="button" onClick={onReload}>
            ↻
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            onNavigate()
          }}
        >
          <input
            className="url-input"
            value={urlDraft}
            onChange={(e) => onUrlDraft(e.target.value)}
            spellCheck={false}
            placeholder="Search or enter address"
          />
        </form>
        <button className="primary-btn" type="button" onClick={onNavigate}>
          Go
        </button>
      </div>
    </header>
  )
}
