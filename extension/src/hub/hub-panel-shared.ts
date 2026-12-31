import * as vscode from 'vscode'

/** What handleHubMessage answers: true, a string for why it was refused, or either later. */
export type HubReply = boolean | string | Promise<boolean | string>

/** Warns on the Mac and returns the problem, so a refusal reads the same everywhere. */
export function refuse(problem: string): string {
  void vscode.window.showWarningMessage(`${problem}.`)
  return problem
}

export const reply = (problem: string | void) => problem ? refuse(problem) : true
export const failed = (err: unknown) => refuse((err as Error)?.message || String(err))

/** Long jobs report their result in hub state. Return early failures before releasing the button. */
export function started(job: Promise<unknown>) {
  return Promise.race([job.then(() => true, failed), new Promise<boolean>(done => { setTimeout(done, 1000, true).unref() })])
}
