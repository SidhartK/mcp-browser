import { useEffect, useRef, useState } from 'react'
import type { AgentMessage, SessionSnapshot } from '../../shared/types'
import { MappingProgress } from './MappingProgress'
import { getVoyager, hasVoyagerBridge } from '../lib/ipc'

/** Stable id for the in-flight assistant bubble (keeps setState updaters pure under Strict Mode). */
const STREAMING_ID = '__voyager_streaming__'

export function AgentPanel({
  origin,
  pageUrl,
  pageTitle,
  session
}: {
  origin: string
  pageUrl: string
  pageTitle: string
  session: SessionSnapshot | null
}) {
  const [messages, setMessages] = useState<AgentMessage[]>([])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  const ready = session?.status === 'ready'

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, streaming])

  useEffect(() => {
    if (!hasVoyagerBridge()) return
    const v = getVoyager()

    const offChunk = v.onAgentChunk(({ text }) => {
      setStreaming(true)
      setMessages((prev) => {
        const last = prev[prev.length - 1]
        if (last?.id === STREAMING_ID) {
          return [...prev.slice(0, -1), { ...last, content: last.content + text }]
        }
        return [
          ...prev,
          { id: STREAMING_ID, role: 'assistant', content: text, ts: Date.now() }
        ]
      })
    })

    const offDone = v.onAgentDone(({ text }) => {
      setStreaming(false)
      const content = text?.trim() ? text : '(Empty model response.)'
      setMessages((prev) => {
        const last = prev[prev.length - 1]
        if (last?.id === STREAMING_ID) {
          return [
            ...prev.slice(0, -1),
            { id: crypto.randomUUID(), role: 'assistant', content: text || last.content, ts: last.ts }
          ]
        }
        return [...prev, { id: crypto.randomUUID(), role: 'assistant', content, ts: Date.now() }]
      })
    })

    const offErr = v.onAgentError(({ message }) => {
      setStreaming(false)
      setError(message)
      setMessages((prev) => prev.filter((m) => m.id !== STREAMING_ID))
    })

    return () => {
      offChunk()
      offDone()
      offErr()
    }
  }, [])

  async function send() {
    const text = input.trim()
    if (!text || streaming || !ready) return
    setError(null)
    setInput('')
    const userMsg: AgentMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text,
      ts: Date.now()
    }
    setMessages((prev) => [...prev.filter((m) => m.id !== STREAMING_ID), userMsg])
    setStreaming(true)

    const history = [...messages, userMsg]
      .filter((m) => m.id !== STREAMING_ID && (m.role === 'user' || m.role === 'assistant'))
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }))

    try {
      await getVoyager().sendAgent({
        origin,
        pageUrl,
        pageTitle,
        message: text,
        history: history.slice(0, -1)
      })
    } catch (err) {
      setStreaming(false)
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="chat">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
        <MappingProgress session={session} />
        <span className="muted">{origin || 'no origin'}</span>
      </div>
      <p className="muted">
        {ready
          ? `${session?.tools.length ?? 0} tools ready`
          : 'Connect MCP on this site to chat with Voyager.'}
      </p>
      <div className="messages">
        {messages.length === 0 ? (
          <div className="card-soft">
            <h4>Voyager agent</h4>
            <p className="muted">After you connect with a token, ask anything — tools are available immediately.</p>
          </div>
        ) : null}
        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.role}`}>
            {m.content}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      {error ? <div className="error">{error}</div> : null}
      <div className="composer-box">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={ready ? 'Ask Voyager…' : 'Connect MCP first…'}
          disabled={!ready || streaming}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <button
          className="primary-btn"
          type="button"
          disabled={!ready || streaming || !input.trim()}
          onClick={() => void send()}
        >
          {streaming ? 'Thinking…' : 'Send'}
        </button>
      </div>
    </div>
  )
}
