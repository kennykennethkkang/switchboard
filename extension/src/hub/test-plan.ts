import type { TestAgreement, TestApp, TestKind, TestLabRun, TestPlan, TestProfile, TestStep, TestTool } from './types'

// Pure Test Lab rules, shared with the web demo: no node imports here.
export const KINDS: TestKind[] = ['layout', 'visual', 'copy', 'flow', 'skill']
const APPS: TestApp[] = ['desktop', 'web', 'phone', 'game', 'copy', 'skill']
export const TOOLS: TestTool[] = ['jev', 'panel', 'mirofish']

const defaults = (project: string, app: TestApp) => {
  const devices = { desktop: [10, 80, 10], web: [55, 35, 10], phone: [85, 5, 10], game: [40, 50, 10], copy: [55, 35, 10], skill: [5, 90, 5] }[app]
  return {
    project, app, audience: '',
    crowd: { on: true, personas: 1000, orders: 'both' as const, panel: true, panelSize: 30, device: { phone: devices[0], desktop: devices[1], tablet: devices[2] }, cap: 1, verdict: 'all-agree' as const },
    mirofish: { on: app !== 'copy' && app !== 'skill', agents: app === 'game' ? 30 : 20, rounds: 10, tier: 'auto' as const, people: '' },
    react: { noWinner: 'report' as const, regression: 'flag' as const, reasonRepeat: 5, showTop2: true }, updatedAt: Date.now(),
  }
}

export function preset(project: string, app: TestApp): TestProfile {
  if (!APPS.includes(app)) throw new Error('Unknown app preset')
  return defaults(project, app)
}

const plainProject = (v: unknown): v is string => typeof v === 'string' && (v === '*' || (v.length > 0 && v.length <= 120 && !/[\/\\\0\r\n]/.test(v)))
export const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v)
export function isTestProfile(v: unknown): v is TestProfile {
  return isObj(v) && plainProject(v.project) && APPS.includes(v.app) && typeof v.audience === 'string' &&
    isObj(v.crowd) && typeof v.crowd.on === 'boolean' && Number.isFinite(v.crowd.personas) && ['one', 'both', 'rotate'].includes(v.crowd.orders) && typeof v.crowd.panel === 'boolean' && Number.isFinite(v.crowd.panelSize) && isObj(v.crowd.device) && ['phone', 'desktop', 'tablet'].every(k => Number.isFinite(v.crowd.device[k])) && Number.isFinite(v.crowd.cap) && ['all-agree', 'majority'].includes(v.crowd.verdict) &&
    isObj(v.mirofish) && typeof v.mirofish.on === 'boolean' && Number.isFinite(v.mirofish.agents) && Number.isFinite(v.mirofish.rounds) && ['auto', 'free', 'local'].includes(v.mirofish.tier) && typeof v.mirofish.people === 'string' &&
    isObj(v.react) && ['report', 'rerun-bigger', 'split-changes'].includes(v.react.noWinner) && ['flag', 'revert'].includes(v.react.regression) && Number.isFinite(v.react.reasonRepeat) && typeof v.react.showTop2 === 'boolean' && Number.isFinite(v.updatedAt)
}

export function clampProfile(p: TestProfile): TestProfile {
  if (!isTestProfile(p)) throw new Error('Invalid test profile')
  const device = { phone: Math.max(0, p.crowd.device.phone), desktop: Math.max(0, p.crowd.device.desktop), tablet: Math.max(0, p.crowd.device.tablet) }
  const sum = device.phone + device.desktop + device.tablet
  if (!sum) throw new Error('Device mix must include at least one device')
  const phone = Math.round(device.phone / sum * 100), desktop = Math.round(device.desktop / sum * 100)
  const { crowd: c, mirofish: m, react: r } = p
  // rebuilt key by key so stray keys from a command never reach profiles.json
  return {
    project: p.project, app: p.app, audience: p.audience.slice(0, 4000), updatedAt: Math.max(0, p.updatedAt),
    crowd: { on: c.on, personas: clamp(c.personas, 50, 50000), orders: c.orders, panel: c.panel, panelSize: clamp(c.panelSize, 10, 200), device: { phone, desktop, tablet: 100 - phone - desktop }, cap: clamp(c.cap, 0, 100), verdict: c.verdict },
    mirofish: { on: m.on, agents: clamp(m.agents, 5, 100), rounds: clamp(m.rounds, 4, 60), tier: m.tier, people: m.people.slice(0, 4000) },
    react: { noWinner: r.noWinner, regression: r.regression, reasonRepeat: clamp(r.reasonRepeat, 2, 50), showTop2: r.showTop2 },
  }
}
const clamp = (v: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, v)))

const jevCount = (orders: TestProfile['crowd']['orders']) => orders === 'one' ? 1 : 2
const deviceText = (p: TestProfile) => `--device phone=${p.crowd.device.phone},desktop=${p.crowd.device.desktop},tablet=${p.crowd.device.tablet}`
const runText = (orders: TestProfile['crowd']['orders']) => orders === 'both' ? 'both = 2 runs, in order then reversed' : orders === 'rotate' ? 'rotate = one run per option shown first' : 'one = 1 run'

export function plan(profile: TestProfile, kind: TestKind, agreements: TestAgreement[]): TestPlan {
  const steps: TestStep[] = []
  const add = (tool: TestTool, n: number, detail: string, why: string) => {
    const a = agreements.find(x => x.tool === tool && x.kind === kind)
    const step: TestStep = { tool, n, detail, why }
    if (a && a.total >= 3) {
      if (a.agreed / a.total < 0.5) { step.advisory = true; step.why = `matched your pick ${a.agreed} of ${a.total} times on ${kind}` }
      else if (a.agreed / a.total >= 0.8) step.why += `${step.why ? '; ' : ''}matched your pick ${a.agreed} of ${a.total}`
    }
    steps.push(step)
  }
  const crowdOn = profile.crowd.on
  if (kind === 'layout' || kind === 'visual') {
    if (crowdOn) add('jev', profile.crowd.personas, `${runText(profile.crowd.orders)}; ${deviceText(profile)}`, 'Rates each option alone, so the order shown cannot sway it')
    if (crowdOn && profile.crowd.panel) add('panel', profile.crowd.panelSize, 'shuffled order per persona so position bias cancels', 'Sees every option in a shuffled order and says why in words')
    if (profile.mirofish.on) add('mirofish', profile.mirofish.agents, `${profile.mirofish.rounds} rounds, ${profile.mirofish.tier} tier`, 'free-text doubts only, never the verdict')
  } else if (kind === 'copy') {
    if (crowdOn) add('jev', profile.crowd.personas, `${runText(profile.crowd.orders)}; ${deviceText(profile)}`, 'Copy is read, not used, so appeal is the signal')
    if (crowdOn && profile.crowd.panel) add('panel', profile.crowd.panelSize, 'shuffled order per persona so position bias cancels', 'Sees every option in a shuffled order and says why in words')
  } else if (kind === 'flow') {
    if (crowdOn && profile.crowd.panel) add('panel', profile.crowd.panelSize, 'shuffled order per persona so position bias cancels', 'Sees every option in a shuffled order and says why in words')
    if (profile.mirofish.on) add('mirofish', profile.mirofish.agents, `${profile.mirofish.rounds} rounds, ${profile.mirofish.tier} tier`, 'free-text doubts only, never the verdict')
    if (crowdOn) add('jev', profile.crowd.personas, `one = 1 run; ${deviceText(profile)}`, 'Jev rates appeal, not steps')
  } else {
    if (crowdOn) add('jev', profile.crowd.personas, `${runText(profile.crowd.orders)}; ${deviceText(profile)}; next to the hidden-test bench, never instead of it`, 'Which output people would pick; the bench says which one works')
    if (crowdOn && profile.crowd.panel) add('panel', profile.crowd.panelSize, 'shuffled order per persona so position bias cancels', 'Sees every option in a shuffled order and says why in words')
  }
  const jevRuns = crowdOn && (kind === 'layout' || kind === 'visual' || kind === 'copy' || kind === 'skill') ? jevCount(profile.crowd.orders) : 1
  const jev = steps.some(s => s.tool === 'jev') ? 0.05 * profile.crowd.personas / 1000 * jevRuns : 0
  const minutes = steps.reduce((sum, s) => sum + (s.tool === 'jev' ? 3 * s.n / 1000 * jevRuns : s.tool === 'panel' ? 4 * s.n / 30 : profile.mirofish.tier === 'local' ? 60 : 11), 0)
  return { kind, steps, cost: Math.round(jev * 100) / 100, minutes: Math.ceil(minutes) }
}

export function agreement(runs: TestLabRun[]): TestAgreement[] {
  const groups = new Map<string, TestAgreement>()
  for (const r of runs) {
    if (!r.picked || !r.winner || !r.kind) continue
    const key = `${r.tool}:${r.kind}`, a = groups.get(key) ?? { tool: r.tool, kind: r.kind, agreed: 0, total: 0 }
    a.total++
    if (r.winner === r.picked) a.agreed++
    groups.set(key, a)
  }
  return [...groups.values()].sort((a, b) => a.tool.localeCompare(b.tool) || a.kind.localeCompare(b.kind))
}

export function lessons(rows: TestAgreement[], _runs: TestLabRun[], now = Date.now()): { at: number; text: string }[] {
  return rows.filter(a => a.total >= 3 && (a.agreed / a.total < 0.5 || a.agreed / a.total >= 0.8)).map(a => {
    const head = `${TOOL_NAME[a.tool]} matched your pick ${a.agreed} of ${a.total} times on ${a.kind} changes`
    return { at: now, text: a.agreed / a.total < 0.5 ? `${head}, so it now only advises.` : `${head}, so its verdict counts in full.` }
  })
}
const TOOL_NAME: Record<TestTool, string> = { jev: 'Jev', panel: 'The haiku panel', mirofish: 'MiroFish' }
