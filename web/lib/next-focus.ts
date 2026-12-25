/** Which row takes focus once the pressed one is gone: the next one still on screen, else the one before. */
export function nextRow<T extends { on: boolean }>(rows: T[], at: number): T | undefined {
  return rows.slice(at).find(r => r.on) ?? rows.slice(0, at).reverse().find(r => r.on)
}
