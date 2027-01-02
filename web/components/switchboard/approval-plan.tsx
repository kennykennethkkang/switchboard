'use client'
import { longPlan } from '@/lib/ask'
import { answerBlocks } from '@/lib/research'
import { Prose } from './research-parts'
import './research-library.css'
import './approval-plan.css'

/** The plan an answer approves, above the answers. */
export function ApprovalPlan({ text }: { text: string }) {
  const body = <div className="rl-body"><Prose blocks={answerBlocks(text)} /></div>
  return longPlan(text) ? <details className="apl"><summary>Read the plan</summary>{body}</details> : <section className="apl" aria-label="The plan">{body}</section>
}
