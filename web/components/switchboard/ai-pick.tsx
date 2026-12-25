'use client'
// The select in New chat for which AI runs the chat.
import type { AiId, HubState } from '@/lib/hub-types'
import { aiChoices } from '@/lib/main-ai'
import { InfoTip } from './info-tip'
import './ai-pick.css'

type Props = { hub: HubState; value: AiId; onPick: (ai: AiId) => void; research?: boolean; /** Opens Sign-ins, where a missing key goes. */ onSignIns: () => void }

export function AiSelect({ hub, value, onPick, onSignIns, research }: Props) {
  const list = aiChoices(hub).filter(a => !research || a.id !== 'nemotron'), off = list.find(a => a.step)
  if (list.length < 2) return null
  return (
    <span className="aip-select">
      <label htmlFor="ai" style={{ color: 'var(--hub-mute)', fontSize: 13 }}>AI</label>
      <select id="ai" className="hub-select" style={{ minWidth: 0 }} value={value} onChange={e => onPick(e.target.value as AiId)}>
        {list.map(a => <option key={a.id} value={a.id} disabled={!!a.step}>{a.name}{a.step && ' (not set up)'}</option>)}
      </select>
      <InfoTip k="ai" />
      {off && <button type="button" className="hub-btn sm" onClick={onSignIns} title={`${off.name} is not set up yet. Opens Sign-ins.`}>{off.name}: {off.step}</button>}
    </span>
  )
}
