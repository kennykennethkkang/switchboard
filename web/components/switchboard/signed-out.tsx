'use client'
import type { News } from '@/lib/hub-types'
import './loop-end.css'

/** Sign-ins that ran out, each with the way back in. */
export const SignedOut = ({ outs, onSignIn }: { outs: News[]; onSignIn: () => void }) => <>{outs.map(n =>
  <section key={n.id} className="loop-end" aria-label={`Signed out: ${n.title}`}>
    <div className="le-head">
      <div className="le-line"><h2>{n.title}</h2><span className="le-sum">{n.text}</span></div>
      <div className="le-acts"><button type="button" className="hub-btn sm primary" onClick={onSignIn}>Sign in again</button></div>
    </div>
  </section>)}</>
