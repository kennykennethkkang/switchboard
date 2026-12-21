import { pageTitle, type Page } from './route'

/** target: CSS selectors tried in order, first one that can be shown wins. coder: only the Coder view shows it.
 *  where: how to find it when it is not on screen. open: [selector, text] of a button to press first, such as a tab. */
export type GuideStep = { id: string; page: Page; title: string; text: string; target: string; coder?: true; where?: string; open?: [selector: string, text: string] }

/** The whole page; the panel ticks these on a visit, not a click. */
export const PAGE = '.hub-page'

export const GUIDE: GuideStep[] = [
  { id: 'home', page: 'now', title: 'Home', text: 'What needs you, what is running and what just finished, on one page.', target: PAGE },
  { id: 'new-chat', page: 'now', title: 'New chat', text: 'Start a chat and say what you want done. Claude works on it on its own.', target: '.hub-new', where: 'Top right of every page. On a phone it floats above the tab bar; scroll up if it slid away.' },
  { id: 'message', page: 'now', title: 'The message box', text: 'Type the job and press Enter. You can attach files and pick a model here too.', target: '.sh-ask, .cp-say', where: 'On Home in the Simple view. In the Coder view, open a chat: the box sits under it.' },
  { id: 'needs', page: 'now', title: 'Needs you', text: 'Questions and finished work wait here. The number on Home says how many.', target: '[aria-label="Needs you"], .sh-needs-list, .now-lanes', where: 'On Home, once a chat asks something or finishes.' },
  { id: 'approve', page: 'now', title: 'Approve', text: 'When a chat is done, look over the change and press Approve. Nothing is committed until you press Commit.', target: '.hub-approve, [aria-label="Needs you"]', where: 'Under Needs you on Home, once a chat finishes.' },
  { id: 'find', page: 'now', title: 'Find', text: 'Press \u2318K, or Ctrl K, to find any chat or command.', target: '.nav-find, .hub-top-find', where: 'The search button at the top of the page.' },
  { id: 'coder-view', page: 'now', title: 'Coder view', text: 'Adds Live, Ship, Map, models and every setting. Turn it off any time.', target: '.nav-coder', where: 'At the foot of the left rail. On a phone, in More at the bottom of the screen, or in the account menu.' },
  { id: 'account', page: 'now', title: 'Account and sign-in', text: 'Sign in with GitHub, see your version and get updates.', target: '.acct-btn', where: 'The round account button at the top right.' },
  { id: 'sync', page: 'now', title: 'GitHub sync', text: 'Once you sign in, memory, the vault and settings copy to your other computers every 15 minutes.', target: '.acct-btn', where: 'In the account menu: press the round account button, then Sign in with GitHub.' },
  { id: 'phone', page: 'now', title: 'Phone', text: 'Scan the QR code to open Switchboard on your phone. Phone alerts, in Settings, ring you when a chat needs you.', target: '.sb-phone', where: 'In VS Code, the phone button in the status bar shows the QR code. Phone alerts are in Settings, under Windows and phone.' },
  { id: 'chats', page: 'chats', title: 'Chats', text: 'Every chat in every project, with its status and changes. Open one to read it and reply.', target: '.hub-rail' },
  { id: 'loops', page: 'chats', title: 'Loops', text: 'Under a chat title. Turn answers each message, Goal keeps going until done, Autopilot works on its own, Timer repeats a prompt, Proactive runs in the cloud.', target: '.cv-seg', where: 'Open a chat on Chats: the loops sit under its title.' },
  { id: 'autopilot', page: 'chats', title: 'Autopilot', text: 'Pick Autopilot and how long to run. The chat fixes and adds small things in rounds without asking you anything. Stop lets it finish the round and run the checks first.', target: '.cv-seg', where: 'Open a chat on Chats: Autopilot sits with the loops under its title.' },
  { id: 'research', page: 'research', title: 'Research', text: 'Ask a question that needs real digging. Reports fill in as they are written, with sources.', target: '.rl, ' + PAGE },
  { id: 'workbench', page: 'workbench', title: 'Workbench', text: 'Turns research into changes on this Mac. Each change has a log and an Undo.', target: '.wb-composer, ' + PAGE },
  { id: 'plan', page: 'plan', title: 'Plan', text: 'The shared to-do. Work saved here opens in its own chat later.', target: '.pl, ' + PAGE },
  { id: 'tidy', page: 'now', title: 'Tidy', text: 'Tidy cleans typos, filler and repeats on its own once you stop typing, and Send takes the clean version. The line under the box shows it; Send as typed keeps your words. It learns your words: when it meets one it does not know, it asks what it means, and Claude gets that meaning with your messages.', target: '.hub-tidy-line, .sh-ask, .cp-say', where: 'On Home in the Simple view, and in New chat. In the Coder view, open a chat: the line sits under the message box.' },
  { id: 'ideas', page: 'ideas', title: 'Ideas', text: 'Save things to add to a project later, and ideas for new projects. Send one to Plan when it is time to build it.', target: '.idp, ' + PAGE },
  { id: 'usage', page: 'usage', title: 'Usage', text: 'What Claude and Codex used, what it would cost and how much of each plan is left.', target: '.us-limits, ' + PAGE },
  { id: 'settings', page: 'settings', title: 'Settings', text: 'Sign-ins, limits, updates and how Switchboard behaves.', target: PAGE },
  { id: 'live', page: 'live', coder: true, title: 'Live', text: 'Tests as they run, step by step, with their results.', target: PAGE },
  { id: 'ship', page: 'ship', coder: true, title: 'Ship', text: 'Pick a repo or worktree, then commit, push or merge it, with or without a chat.', target: '.sp-list, ' + PAGE },
  { id: 'deploy', page: 'ship', coder: true, title: 'Deploy', text: 'Deploy now puts the site live. Auto deploy is on until you switch it off: each push to the default branch goes live.', target: '.sp-deploy-go, .sp-deploy-auto, .sp-deploy', where: 'On Ship, pick a repo that has a deploy target.' },
  { id: 'map', page: 'map-board', coder: true, title: 'Map', text: 'Agents shows chats at work. Code shows how the files connect. Memory shows what Claude remembers.', target: '.map-modes' },
  { id: 'lab', page: 'lab', coder: true, title: 'Lab and A/B tests', text: 'How each project is tested and what past tests taught. With A/B testing on, chats test design options on crowd-ab and MiroFish before they ask you. Local models only, on by default, runs both on Ollama on this Mac and blocks OpenRouter for every chat.', target: '.lab-ab, ' + PAGE, open: ['.pk-seg button', 'Setup'] },
]

/** Steps by page title in list order; the three map modes share Map. */
export function guideGroups(steps: GuideStep[]): [string, GuideStep[]][] {
  const by = new Map<string, GuideStep[]>()
  for (const s of steps) by.set(pageTitle(s.page), [...(by.get(pageTitle(s.page)) ?? []), s])
  return [...by]
}
