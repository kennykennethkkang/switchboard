declare module 'claude-code' {
  export type EngineInterface = any
  export type Register = (on: (...args: any[]) => any, options?: any) => void
  export type Timer = any
  export type SessionUsage = any
  export type SessionContextBreakdown = any
  export const atom: any
  export const read: any
  export const update: any
}
