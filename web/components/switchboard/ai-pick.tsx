'use client'
// The select in New chat and a Plan item for which AI runs the chat.
import { useId } from 'react'
import type { AiId, HubState } from '@/lib/hub-types'
import { aiChoices } from '@/lib/main-ai'
import { InfoTip } from './info-tip'
import './ai-pick.css'

type Props = { hub: HubState; value: AiId; onPick: (ai: AiId) => void; research?: boolean; /** A Plan item: Hermes has no chat row, so its item could not tell that it runs. */ item?: boolean; /** Opens Sign-ins, where a missing key goes. */ onSignIns: () => void }

export function AiSelect({ hub, value, onPick, onSignIns, research, item }: Props) {
  const id = useId()
  const list = aiChoices(hub).filter(a => (!research || a.id !== 'nemotron') && (!item || a.id !== 'hermes')), off = list.find(a => a.step)
  if (list.length < 2) return null
  return (
    <span className="aip-select">
      <label htmlFor={id} style={{ color: 'var(--hub-mute)', fontSize: 13 }}>AI</label>
      <select id={id} className="hub-select" style={{ minWidth: 0 }} value={value} onChange={e => onPick(e.target.value as AiId)}>
        {list.map(a => <option key={a.id} value={a.id} disabled={!!a.step}>{a.name}{a.step && ' (not set up)'}</option>)}
      </select>
      <InfoTip k="ai" />
      {off && <button type="button" className="hub-btn sm" onClick={onSignIns} title={`${off.name} is not set up yet. Opens Sign-ins.`}>{off.name}: {off.step}</button>}
    </span>
  )
}
