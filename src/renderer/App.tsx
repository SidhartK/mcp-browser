import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BrowserChrome } from './components/BrowserChrome'
import { McpConnectBanner } from './components/McpConnectBanner'
import { ConnectModal } from './components/ConnectModal'
import { SettingsModal } from './components/SettingsModal'
import { AgentPanel } from './components/AgentPanel'
import { ComposerPanel } from './components/ComposerPanel'
import { getVoyager, hasVoyagerBridge, normalizeUrl, originOf } from './lib/ipc'
import type { McpOffer, SessionSnapshot, TabState } from '../shared/types'

type SideTab = 'agent' | 'compose' | 'status'

interface WebviewEl extends HTMLElement {
  src: string
  getURL: () => string
  getTitle: () => string
  canGoBack: () => boolean
  canGoForward: () => boolean
  goBack: () => void
  goForward: () => void
  reload: () => void
  executeJavaScript: (code: string) => Promise<unknown>
  addEventListener: (event: string, listener: (...args: unknown[]) => void) => void
  removeEventListener: (event: string, listener: (...args: unknown[]) => void) => void
}

function newTab(url = 'http://127.0.0.1:3921/'): TabState {
  return {
    id: crypto.randomUUID(),
    url,
    title: 'New Tab',
    origin: originOf(url)
  }
}

const TRACKING_SCRIPT = `
(() => {
  if (window.__voyagerTracked) return;
  window.__voyagerTracked = true;
  const send = (type, payload) => {
    try {
      window.dispatchEvent(new CustomEvent('voyager-action', { detail: { type, payload } }));
    } catch {}
  };
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    const tag = t.tagName.toLowerCase();
    const text = (t.textContent || '').trim().slice(0, 80);
    send('click', { tag, text, href: t.closest('a')?.href || null });
  }, true);
  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement)) return;
    send('submit', { action: form.action || null, method: form.method || 'get' });
  }, true);
})();
true;
`

export function App() {
  const initialTab = useMemo(() => newTab(), [])
  const [tabs, setTabs] = useState<TabState[]>([initialTab])
  const [activeId, setActiveId] = useState(initialTab.id)
  const [urlDraft, setUrlDraft] = useState(initialTab.url)
  const [bridgeError, setBridgeError] = useState<string | null>(null)
  const [canGoBack, setCanGoBack] = useState(false)
  const [canGoForward, setCanGoForward] = useState(false)
  const [offer, setOffer] = useState<McpOffer | null>(null)
  const [connectOpen, setConnectOpen] = useState(false)
  const [connectBusy, setConnectBusy] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [keyPreview, setKeyPreview] = useState<string | null>(null)
  const [relayUrl, setRelayUrl] = useState<string | null>(null)
  const [session, setSession] = useState<SessionSnapshot | null>(null)
  const [sideTab, setSideTab] = useState<SideTab>('agent')
  const [sideOpen, setSideOpen] = useState(true)
  const webviewRef = useRef<WebviewEl | null>(null)
  const lastOrigin = useRef<string>('')

  const active = useMemo(() => tabs.find((t) => t.id === activeId) ?? tabs[0], [tabs, activeId])

  useEffect(() => {
    if (!hasVoyagerBridge()) {
      setBridgeError('Preload bridge missing — UI cannot talk to the main process.')
      return
    }
    setBridgeError(null)
    void getVoyager()
      .getSettings()
      .then((s) => setKeyPreview(s.openAIKeyPreview))
    void getVoyager()
      .relayInfo()
      .then((r) => setRelayUrl(r.baseUrl))
    const unsubscribe = getVoyager().onSession((snap) => {
      if (snap.origin === originOf(active.url)) setSession(snap)
    })
    return () => {
      unsubscribe()
    }
  }, [active.url])

  const updateActive = useCallback((patch: Partial<TabState>) => {
    setTabs((prev) => prev.map((t) => (t.id === activeId ? { ...t, ...patch } : t)))
  }, [activeId])

  const runDiscovery = useCallback(async (url: string) => {
    const origin = originOf(url)
    if (!origin) {
      setOffer(null)
      setSession(null)
      return
    }
    const result = await getVoyager().discover(url)
    if (!result) {
      setOffer(null)
      const existing = await getVoyager().getSession(origin)
      setSession(existing)
      return
    }
    if (result.kind === 'offer') {
      setOffer(result.offer)
      setSession(null)
    } else {
      setOffer(null)
      setSession(result.session)
    }
  }, [])

  const attachTracking = useCallback(async (wv: WebviewEl, origin: string) => {
    try {
      await wv.executeJavaScript(TRACKING_SCRIPT)
      // Poll is avoided; listen via console bridge — use ipc through host by injecting fetch to relay is blocked.
      // Instead, track via host-side execute + periodic lightweight sampling of last interaction via custom event -> not crossable.
      // We record navigation-level actions in host; click/submit via executeJavaScript returning hooks is limited in Electron webview.
      // Best-effort: bind console-message style isn't available easily; use execute to wrap and store on window, then pull.
      const pull = async () => {
        try {
          const events = (await wv.executeJavaScript(`
            (() => {
              const q = window.__voyagerQueue || [];
              window.__voyagerQueue = [];
              return q;
            })();
          `)) as Array<{ type: string; payload: Record<string, unknown> }>
          for (const ev of events ?? []) {
            await getVoyager().trackAction(origin, ev.type, ev.payload)
          }
        } catch {
          // guest may be gone
        }
      }
      await wv.executeJavaScript(`
        (() => {
          if (window.__voyagerQueueHooked) return true;
          window.__voyagerQueueHooked = true;
          window.__voyagerQueue = window.__voyagerQueue || [];
          window.addEventListener('voyager-action', (e) => {
            window.__voyagerQueue.push(e.detail);
          });
          return true;
        })();
      `)
      const timer = window.setInterval(() => void pull(), 1500)
      return () => window.clearInterval(timer)
    } catch {
      return () => undefined
    }
  }, [])

  useEffect(() => {
    const wv = webviewRef.current
    if (!wv) return

    let stopTracking: (() => void) | undefined

    const onNav = async () => {
      const url = wv.getURL()
      const title = wv.getTitle() || url
      setUrlDraft(url)
      setCanGoBack(wv.canGoBack())
      setCanGoForward(wv.canGoForward())
      const origin = originOf(url)
      updateActive({ url, title, origin })
      await getVoyager().trackAction(origin || 'unknown', 'navigate', { url, title })
      if (origin && origin !== lastOrigin.current) {
        lastOrigin.current = origin
        await runDiscovery(url)
      }
      stopTracking?.()
      stopTracking = await attachTracking(wv, origin || 'unknown')
    }

    const onTitle = () => {
      updateActive({ title: wv.getTitle() || wv.getURL() })
    }

    wv.addEventListener('did-navigate', onNav)
    wv.addEventListener('did-navigate-in-page', onNav)
    wv.addEventListener('page-title-updated', onTitle)
    wv.addEventListener('did-finish-load', onNav)

    return () => {
      wv.removeEventListener('did-navigate', onNav)
      wv.removeEventListener('did-navigate-in-page', onNav)
      wv.removeEventListener('page-title-updated', onTitle)
      wv.removeEventListener('did-finish-load', onNav)
      stopTracking?.()
    }
  }, [activeId, updateActive, runDiscovery, attachTracking])

  function navigateTo(raw: string) {
    const url = normalizeUrl(raw)
    const wv = webviewRef.current
    if (wv) wv.src = url
    updateActive({ url, origin: originOf(url) })
    setUrlDraft(url)
  }

  return (
    <div className="app">
      {bridgeError ? (
        <div className="banner" style={{ position: 'relative', margin: 12 }}>
          <h3>Voyager failed to start</h3>
          <p>{bridgeError}</p>
        </div>
      ) : null}
      <BrowserChrome
        tabs={tabs}
        activeId={activeId}
        urlDraft={urlDraft}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        sideOpen={sideOpen}
        onSelectTab={(id) => {
          setActiveId(id)
          const t = tabs.find((x) => x.id === id)
          if (t) setUrlDraft(t.url)
        }}
        onNewTab={() => {
          const t = newTab()
          setTabs((prev) => [...prev, t])
          setActiveId(t.id)
          setUrlDraft(t.url)
        }}
        onCloseTab={(id) => {
          setTabs((prev) => {
            if (prev.length === 1) return prev
            const next = prev.filter((t) => t.id !== id)
            if (activeId === id) {
              setActiveId(next[0].id)
              setUrlDraft(next[0].url)
            }
            return next
          })
        }}
        onUrlDraft={setUrlDraft}
        onNavigate={() => navigateTo(urlDraft)}
        onBack={() => webviewRef.current?.goBack()}
        onForward={() => webviewRef.current?.goForward()}
        onReload={() => webviewRef.current?.reload()}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleComposer={() => setSideOpen((v) => !v)}
      />

      <div className="workspace" style={sideOpen ? undefined : { gridTemplateColumns: '1fr' }}>
        <div className="browser-pane">
          <webview
            key={active.id}
            ref={(el) => {
              webviewRef.current = el as unknown as WebviewEl | null
            }}
            src={active.url}
            webpreferences="contextIsolation=yes, javascript=yes"
          />
          {offer ? (
            <McpConnectBanner
              offer={offer}
              onConnect={() => {
                setConnectError(null)
                setConnectOpen(true)
              }}
              onDismiss={() => {
                void getVoyager().dismissMcp(offer.candidate.origin, false)
                setOffer(null)
              }}
              onNever={() => {
                void getVoyager().dismissMcp(offer.candidate.origin, true)
                setOffer(null)
              }}
            />
          ) : null}
        </div>

        {sideOpen ? (
          <aside className="side">
            <div className="side-tabs">
              <button
                type="button"
                className={`side-tab ${sideTab === 'agent' ? 'active' : ''}`}
                onClick={() => setSideTab('agent')}
              >
                Agent
              </button>
              <button
                type="button"
                className={`side-tab ${sideTab === 'compose' ? 'active' : ''}`}
                onClick={() => setSideTab('compose')}
              >
                Compose
              </button>
              <button
                type="button"
                className={`side-tab ${sideTab === 'status' ? 'active' : ''}`}
                onClick={() => setSideTab('status')}
              >
                Status
              </button>
            </div>
            <div className="side-body">
              {/* Keep Agent mounted so IPC stream listeners survive tab switches */}
              <div style={{ display: sideTab === 'agent' ? 'contents' : 'none' }}>
                <AgentPanel
                  origin={active.origin}
                  pageUrl={active.url}
                  pageTitle={active.title}
                  session={session}
                />
              </div>
              {sideTab === 'compose' ? <ComposerPanel origin={active.origin} session={session} /> : null}
              {sideTab === 'status' ? (
                <div className="panel-stack">
                  <div className="card-soft">
                    <h4>Session</h4>
                    {session ? (
                      <>
                        <div className="muted">{session.status}</div>
                        <div className="muted">{session.endpoint}</div>
                        <div className="muted">{session.serverInfo?.name}</div>
                        {session.error ? <div className="error">{session.error}</div> : null}
                        <div className="banner-actions" style={{ marginTop: 8 }}>
                          <button
                            className="ghost-btn danger"
                            type="button"
                            onClick={() => void getVoyager().disconnectMcp(session.origin).then(() => setSession(null))}
                          >
                            Disconnect
                          </button>
                        </div>
                      </>
                    ) : (
                      <p className="muted">No active MCP session for this origin.</p>
                    )}
                  </div>
                  <div className="card-soft">
                    <h4>Relay</h4>
                    <p className="muted">{relayUrl ?? 'starting…'}</p>
                  </div>
                </div>
              ) : null}
            </div>
          </aside>
        ) : null}
      </div>

      {connectOpen && offer ? (
        <ConnectModal
          candidate={offer.candidate}
          busy={connectBusy}
          error={connectError}
          onClose={() => setConnectOpen(false)}
          onSubmit={async (token, endpoint) => {
            setConnectBusy(true)
            setConnectError(null)
            try {
              const snap = await getVoyager().connectMcp({
                origin: offer.candidate.origin,
                endpoint,
                token,
                name: offer.candidate.name
              })
              setSession(snap)
              setOffer(null)
              setConnectOpen(false)
              if (snap.status === 'error') setConnectError(snap.error ?? 'Connection failed')
            } catch (err) {
              setConnectError(err instanceof Error ? err.message : String(err))
            } finally {
              setConnectBusy(false)
            }
          }}
        />
      ) : null}

      {settingsOpen ? (
        <SettingsModal
          preview={keyPreview}
          relayUrl={relayUrl}
          onClose={() => setSettingsOpen(false)}
          onSave={async (key) => {
            await getVoyager().setOpenAIKey(key)
            const s = await getVoyager().getSettings()
            setKeyPreview(s.openAIKeyPreview)
          }}
        />
      ) : null}
    </div>
  )
}
