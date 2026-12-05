export type PlanTab = 'decide' | 'queue' | 'running' | 'done' | 'stopped'

const PLAN_TABS: PlanTab[] = ['decide', 'queue', 'running', 'done', 'stopped']

export function planTabOf(value: string | null): PlanTab {
  return PLAN_TABS.includes(value as PlanTab) ? value as PlanTab : 'decide'
}

export function planAddAction(narrow: boolean): 'tab' | 'scroll' {
  return narrow ? 'tab' : 'scroll'
}

export function matchingChangeFiles<T extends { path: string }>(files: T[], query: string): T[] {
  return query.trim() ? files.filter(f => f.path.toLowerCase().includes(query.trim().toLowerCase())) : files
}

export function visibleChangeFiles<T extends { path: string }>(files: T[], all: boolean, query: string): T[] {
  const filtered = matchingChangeFiles(files, query)
  return all ? filtered : filtered.slice(0, 20)
}
