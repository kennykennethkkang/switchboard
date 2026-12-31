'use client'

// Settings: Check health button, the result lines, and Fix safe ones.
import React from 'react'
import type { HealthResult, HubState } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import { HEALTH_HINT } from '../../lib/gear-rows'
import { ago } from '../../lib/look'

const TONE = { ok: 'var(--hub-green)', warn: 'var(--hub-yellow)', fail: 'var(--hub-red)' } as const
const WORD = { ok: 'OK', warn: 'Warn', fail: 'Fail' } as const

export function Health({ hub, send, away }: { hub: Pick<HubState, 'health' | 'ais' | 'sync'>; send: (c: HubCommand) => void; away: boolean }) {
  const h = hub.health, busy = !!h?.busy, results = h?.results ?? []
  const issues = [...results.filter(r => r.status === 'fail'), ...results.filter(r => r.status === 'warn')]
  const ok = results.filter(r => r.status === 'ok')
  const action = (r: HealthResult) => {
    if (r.id === 'hooks-missing') return <button type="button" className="hub-btn" disabled={busy} onClick={() => { send({ type: 'hub-switchboard', key: 'hooks', value: true }); send({ type: 'hub-health' }) }}>Set up hooks</button>
    if (r.status !== 'warn') return
    if (r.id === 'sync') return <button type="button" className="hub-btn" disabled={hub.sync?.busy} onClick={() => send({ type: 'hub-sync-now' })}>Sync now</button>
    const ai = hub.ais.find(a => r.id === `signin:${a.id}`)
    if (ai) return away ? 'Do this on the computer' : <button type="button" className="hub-btn" onClick={() => send({ type: 'hub-ai-login', ai: ai.id })}>Sign in</button>
  }
  const list = (rows: HealthResult[]) => (
    <ul role="list" aria-label="Health results" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4 }}>
      {rows.map(r => (
        <li key={r.id} style={{ display: 'grid', gridTemplateColumns: '44px minmax(0, 1fr)', gap: 8, alignItems: 'baseline', fontSize: 13 }}>
          <span style={{ font: '500 11px/1 var(--hub-mono)', letterSpacing: 0.4, textTransform: 'uppercase', color: TONE[r.status] }}>{WORD[r.status]}</span>
          <span style={{ color: 'var(--hub-ink)', overflowWrap: 'anywhere' }}>{r.label}{r.detail && <span style={{ color: 'var(--hub-ash)' }}> {r.detail}</span>}{r.fixable && r.status !== 'ok' && <span style={{ color: 'var(--hub-mute)' }}> (fixable)</span>} {action(r)}</span>
        </li>
      ))}
    </ul>
  )
  return (
    <div className="hub-set-row hub-health" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
      <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ display: 'grid', gap: 2, minWidth: 0 }}>
          <span style={{ color: 'var(--hub-ink)' }}>Check health</span>
          <span style={{ fontSize: 12, lineHeight: 1.45, color: 'var(--hub-ash)' }}>{h?.at ? `Last run ${ago(h.at)} ago. ` : ''}{HEALTH_HINT}</span>
        </span>
        <span style={{ display: 'inline-flex', gap: 8 }}>
          {issues.some(r => r.fixable) && <button type="button" className="hub-btn" disabled={busy} onClick={() => send({ type: 'hub-health-fix' })} title="Reruns the kit and mod install for the fixable lines only">Fix safe ones</button>}
          <button type="button" className="hub-btn" disabled={busy} onClick={() => send({ type: 'hub-health' })}>{busy ? 'Checking' : 'Check health'}</button>
        </span>
      </span>
      {results.length > 0 && <span role="status">{issues.length === 0 ? 'Everything works' : issues.length === 1 ? '1 thing needs a look' : `${issues.length} things need a look`}</span>}
      {issues.length > 0 && list(issues)}
      {ok.length > 0 && <details className="hub-fold-list">
        <summary><b aria-hidden>›</b>{ok.length === 1 ? '1 check is OK' : `${ok.length} checks are OK`}</summary>
        {list(ok)}
      </details>}
    </div>
  )
}
