import { useEffect, useState } from 'react'
import type { ComposedFunction, SessionSnapshot } from '../../shared/types'
import { getVoyager } from '../lib/ipc'

interface DraftStep {
  toolName: string
  argsJson: string
}

export function ComposerPanel({
  origin,
  session
}: {
  origin: string
  session: SessionSnapshot | null
}) {
  const [functions, setFunctions] = useState<ComposedFunction[]>([])
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [steps, setSteps] = useState<DraftStep[]>([{ toolName: '', argsJson: '{}' }])
  const [error, setError] = useState<string | null>(null)
  const [actions, setActions] = useState<Array<{ id: string; type: string; ts: number }>>([])

  const tools = session?.tools ?? []

  async function refresh() {
    if (!origin) return
    const [fns, acts] = await Promise.all([
      getVoyager().listCompose(origin),
      getVoyager().listActions(origin)
    ])
    setFunctions(fns)
    setActions(
      (acts as Array<{ id: string; type: string; ts: number }>).slice(0, 20).map((a) => ({
        id: a.id,
        type: a.type,
        ts: a.ts
      }))
    )
  }

  useEffect(() => {
    void refresh()
  }, [origin, session?.status, session?.tools.length])

  async function save() {
    setError(null)
    if (!origin) {
      setError('Navigate to a site first')
      return
    }
    if (!name.trim()) {
      setError('Name required')
      return
    }
    try {
      const parsed = steps.map((s) => {
        if (!s.toolName) throw new Error('Each step needs a tool')
        return {
          toolName: s.toolName,
          argsTemplate: JSON.parse(s.argsJson || '{}') as Record<string, unknown>
        }
      })
      await getVoyager().saveCompose({
        origin,
        name: name.trim(),
        description: description.trim(),
        steps: parsed
      })
      setName('')
      setDescription('')
      setSteps([{ toolName: tools[0]?.name ?? '', argsJson: '{}' }])
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="panel-stack">
      <div className="card-soft">
        <h4>Compose primitives</h4>
        <p className="muted">
          Chain MCP tools into a custom local function. Templates support {'{{input.field}}'} and{' '}
          {'{{steps.0...}}'}.
        </p>
        <div className="field">
          <input
            placeholder="Function name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="field">
          <input
            placeholder="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        {steps.map((step, idx) => (
          <div key={idx} className="card-soft">
            <div className="step-row">
              <select
                value={step.toolName}
                onChange={(e) => {
                  const next = [...steps]
                  next[idx] = { ...next[idx], toolName: e.target.value }
                  setSteps(next)
                }}
              >
                <option value="">Select tool…</option>
                {tools.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
              <button
                className="ghost-btn danger"
                type="button"
                onClick={() => setSteps(steps.filter((_, i) => i !== idx))}
                disabled={steps.length === 1}
              >
                Remove
              </button>
            </div>
            <textarea
              value={step.argsJson}
              onChange={(e) => {
                const next = [...steps]
                next[idx] = { ...next[idx], argsJson: e.target.value }
                setSteps(next)
              }}
              placeholder='{"query":"{{input.q}}"}'
              rows={3}
            />
          </div>
        ))}
        <div className="banner-actions">
          <button
            className="ghost-btn"
            type="button"
            onClick={() => setSteps([...steps, { toolName: tools[0]?.name ?? '', argsJson: '{}' }])}
            disabled={tools.length === 0}
          >
            Add step
          </button>
          <button className="primary-btn" type="button" onClick={() => void save()} disabled={tools.length === 0}>
            Save function
          </button>
        </div>
        {tools.length === 0 ? <p className="muted">Connect MCP to load tools.</p> : null}
        {error ? <div className="error">{error}</div> : null}
      </div>

      <div className="card-soft">
        <h4>Saved functions</h4>
        <div className="list">
          {functions.length === 0 ? <p className="muted">None yet for this origin.</p> : null}
          {functions.map((fn) => (
            <div key={fn.id} className="step-row">
              <div>
                <strong>{fn.name}</strong>
                <div className="muted">
                  {fn.steps.map((s) => s.toolName).join(' → ')}
                </div>
              </div>
              <button
                className="ghost-btn danger"
                type="button"
                onClick={async () => {
                  await getVoyager().deleteCompose(fn.id)
                  await refresh()
                }}
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="card-soft">
        <h4>Recent actions</h4>
        <div className="list">
          {actions.length === 0 ? <p className="muted">No tracked actions yet.</p> : null}
          {actions.map((a) => (
            <div key={a.id} className="muted">
              {new Date(a.ts).toLocaleTimeString()} · {a.type}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
