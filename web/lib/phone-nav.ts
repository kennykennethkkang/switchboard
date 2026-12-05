export type PhoneNavItem = { page: string; label: string; count?: number; hot?: boolean }

export function phoneNav<T extends PhoneNavItem>(items: T[], page: string, simple: boolean) {
  const order = ['now', 'chats', 'plan', ...(!simple && items.some(item => item.page === 'ship') ? ['ship'] : [])]
  const pinned = order.flatMap(key => {
    const item = items.find(candidate => candidate.page === key)
    return item ? [item] : []
  })
  for (const item of items) {
    if (pinned.length === 4) break
    if (!pinned.includes(item)) pinned.push(item)
  }
  const primary = pinned.slice(0, 4)
  const hidden = items.filter(item => !primary.includes(item))
  return {
    primary,
    hidden,
    // plain counts (Research 4, Workbench 15) are almost always set; only a needs-you count earns the dot
    hasHiddenBadge: hidden.some(item => !!item.hot && (item.count ?? 0) > 0),
    activeHidden: hidden.some(item => item.page === page),
  }
}
