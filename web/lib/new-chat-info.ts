// New chat's info cards. One short line per row, so a card reads at a glance.
/** best: what each choice is best for, in place of For. */
export type Info = { title: string; does: string; use?: string; best?: Array<[string, string]>; note?: string }
export const infoRows = (i: Info): Array<[string, string]> => [['Does', i.does], ...(i.use ? [['For', i.use] as [string, string]] : []), ...(i.best ?? []), ...(i.note ? [['Note', i.note] as [string, string]] : [])]
export const MAX_LINE = 110

export const NEW_CHAT_INFO = {
  research: { title: 'Research', does: 'Looks things up and answers with sources.', use: 'Questions that belong to no project.',
    note: 'Opens in the Research window, a tab beside your projects. Sources and the answer fill in as it works.' },
  workbench: { title: 'Workbench', does: 'Makes changes outside your projects.', use: 'Mac settings and apps, developer setup, the Claude kit, other repos.',
    note: 'Each change is logged on the Workbench page, with Undo.' },
  project: { title: 'Project', does: 'Picks the folder the chat works in.', use: 'Any listed project. New GitHub repo makes one, Clone copies one.',
    note: 'New repo and Clone make the folder when you press Start.' },
  ai: { title: 'AI', does: 'Picks which AI runs the chat.',
    best: [
      ['Claude', 'Long work: many steps, skills, subagents.'],
      ['Codex', 'A strong second engineer and reviewer, on its own limits.'],
      ['Nemotron', 'Small tasks and drafts. Free to try, open weights, untested here on big jobs.'],
    ],
    note: 'Pick a model on this Mac before you type: until then Tidy sends your text to Claude.' },
  model: { title: 'Model and effort', does: 'Picks the model and how hard it thinks.', use: 'Leave Auto on. Turn it off to pick Model and Effort yourself.',
    note: 'Advisor adds a stronger model the chat can ask. Ultracode runs the first message with a team of agents.' },
  attach: { title: 'Attach', does: 'Adds files to the message.', use: 'Screenshots, logs, documents.',
    note: 'You can also drop or paste files into the box.' },
  waitOn: { title: 'Wait on', does: 'Holds this chat until the chats you pick finish.', use: "Work that needs another chat's result first.",
    note: 'Lists the chats running in this project now.' },
  pipeline: { title: 'Multi-step flow', does: 'Runs the chat as a saved series of steps.', use: 'Jobs you run the same way each time.',
    note: 'Just a chat skips it. Shows in Advanced mode only.' },
  worktree: { title: 'Separate copy', does: 'Gives the chat its own copy of the project, on its own branch.', use: 'Code work while other chats edit the same project.',
    note: "Other chats do not see its edits until you merge them on the chat's Git card." },
  container: { title: 'In a container', does: 'Runs Claude inside Docker, shut in to this repo.', use: 'Code you do not trust, or risky commands.',
    note: "Docker must be running. Uses Switchboard's own container, never the repo's devcontainer.json." },
  tools: { title: 'Choose tools', does: 'Lets you turn plugins and skills off for this chat.', use: 'A chat that must not use a tool.',
    note: 'Claude chats only. Skip it and every plugin and skill is on.' },
  newRepo: { title: 'New GitHub repo', does: 'Makes a new repo on GitHub and starts the chat in it.', use: 'A new project.',
    note: 'Private: only you and people you add can see it.' },
  clone: { title: 'Clone from GitHub', does: 'Copies a GitHub repo to this Mac and starts the chat in it.', use: 'A project that is on GitHub but not here yet.',
    note: 'Type owner/repo or paste its link.' },
  split: { title: 'Separate asks', does: 'Your message held more than one ask, so each can be its own chat.', use: 'Edit or remove an ask, or give each one its own loop.',
    note: 'Start all makes one chat per ask. Start as one keeps them in one chat.' },
} satisfies Record<string, Info>
export type InfoKey = keyof typeof NEW_CHAT_INFO
