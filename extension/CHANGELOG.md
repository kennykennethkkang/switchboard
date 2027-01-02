# Changelog

## 0.21.341

- Home: While you were away says what stopped and why, what finished and how many things need you. Got it clears it, with Undo
- Home: a chat that asks to approve a plan shows the plan above the answers, and Send back takes a reason
- Home: Start chat comes into view when you type in the box for a new chat
- Plan: Smart start asks every question first, with a suggested answer. What you leave open the chat decides
- Plan: Smart sort says what moved and why, a failed start gives its reason in the row, and the add box keeps its picks over a reload
- Notifications: Later puts a row off, Ask again tells an open question once more after 10 minutes, and Cleared shows what you cleared. Ending a usage pause adds a line
- Notes in the page have a card and a free place, so they cover no button
- Ship and Chats: Review opens a chat's changed files full screen, with line numbers, colors, side by side, ticks for what you read, and notes that go out in one message
- Ship: a separate copy shows all its work, committed or not. It said 0 files once the chat had committed
- Chats on a phone: the message box stays at the foot and the question at the top
- Chats: a link to History at the top
- Settings, Privacy: every text Switchboard sent to an AI in the last 7 days, word for word, with a switch per kind. What looks like a key is cut out first
- What a chat on a local model writes stays on this computer, its older ideas too
- Security: git settings, hooks and links that a chat in a container can plant no longer run on this computer, and such a repo merges only when you press Merge
- Security: on a shared repo, a to-do that someone else pushed waits for your OK. What was on your list before this version stays yours
- Security: the phone app refuses pages from other sites
- Ship: a merge no longer depends on your own git settings. With an outside diff tool set in git it could say Merged and lose the work, and apply.whitespace could change your text or refuse the merge
- A worktree whose submodule has work of its own is kept after a merge. It was removed before. When only the submodule's commit changed, the result says so, since git does not bring that over
- Tidy, Split, Summary, Jarvis, Discuss and research reports: wrong or half answers no longer go out as yours
- Plain words in more places, such as Cloud routine, Save lessons and Separate copy. Settings search finds them
- Keyboard focus stays in view, page shortcuts rest while a dialog is open, and Usage fits 200% zoom

## 0.21.340

- Windows: merging a worktree keeps the line ends each file has. With Git's Windows defaults a script with Unix line ends came into main with Windows ones, and an undone merge left them that way
- Windows: two chats that change different lines of one file merge again. Every such file was reported as a clash

## 0.21.339

- Mac: a click on a notice opens its chat, in the window that holds it, or its row in Notifications when the chat has ended. It opened Script Editor before. Notices now carry Switchboard's name and icon, so macOS asks once if Switchboard may send them. Without that, no notice shows on the Mac; the bell still has them all

## 0.21.338

- A bell on every page opens one list of notifications, kept for 14 days. What needs you is first, and you answer it there
- Each event is told once: on the page in front of you, on this computer, or on your phone when you are away
- Settings, Notices has where notices show, when the phone gets them, and quiet hours
- Notes in the page come up in one spot and never cover each other
- Sign-ins that ran out show on Home. A phone alert opens the chat or the row it is about
- You did, in Notifications, keeps your last 30 presses. Recent is gone

## 0.21.337

- Plan: every item has a plain title, a sentence on what it is, its kind and size, a due day when there is one, and where it came from
- Plan: one bar over all projects. Smart start shows what starts now, what joins the queue and what stays out and why, then does it in one press, with three to-do chats at most over all projects. Smart remove finds what is done, doubled or out of date, shows the proof and takes off what you tick, with one Undo. Smart sort orders every project and looks at due days
- Plan: the switches of a project sit behind one button, and empty headings are gone
- Ideas: the same clear cards, Best first or Newest, and Smart remove, which moves what is built or doubled to Done
- Ideas: Add to Plan keeps the title and shows you the item there, and Start a project opens New chat with an idea that has no project
- Home shows the same titles as Plan
- Research: a report's title is the question without the words around it. What was asked is one press away
- Workbench: a change that several reports suggest is listed once, each row says what it does, and Skip has an Undo
- An idea with a very long note reaches the Plan too: the note is cut, title and link stay. One from a chat on a local model keeps its mark there, so its text goes to no other AI
- Smart sort waits up to three minutes on a long list, where it gave up after one

## 0.21.336

- Stop on a working chat, first under its title and on its row in Plan. It ends the reply, its agents and its loop; the chat stays open and takes your next message. Also for Codex chats, where a command already running goes on until it is done or you stop it in Live
- A stopped chat keeps its Plan item until you press Put item back. The item then waits under Stopped until you press Start again
- Kit: usage-meter 0.6.44

## 0.21.335

- Auto organize takes items off again when Done already holds ten items your chats finished. In 0.21.334 such a change was dropped without a word

## 0.21.334

- Auto organize takes off steps to release a Switchboard version that is already behind the running one, and no longer adds them from old notes
- An item left by a chat on a local model carries a mark, so it stays away from Claude after the chat is gone and on your other computers
- The Simple view has Settings, Installed: updates, Set up, Local models and Sync
- Start autopilot on a phone keeps its card on the screen, and a dot marks the loop that runs while you look at another one
- Check health has a button for missing hooks
- Plan: older done items open, a row says when your edit is not saved, and what you closed yourself stays in Done longer than what Auto organize took off
- When a phone loses the answer to a button, it says that it may have gone through
- Find knows disk, storage and night

## 0.21.333

- Auto organize keeps the Plan in order: it takes off what is done, repeated or no task, sets aside what cannot run here and adds what is missing. Each change has a reason and Undo
- Every button says what it did or why not, also on the phone. Recent in the bottom bar keeps the last ten
- Approve from a page that is behind no longer closes a chat that works again
- Bring over also installs programs and downloads local models on a second computer, and Move keys sends your API keys there, locked with a code
- Settings, Installed, Local models: what is here, what is missing, and one button to get it
- Check health looks at all of Switchboard and says what to do next. It is in the Simple view too
- The Mac stays awake on power while Autopilot or a goal works
- Claude chats have their task list again
- Find knows settings and how-tos by the word you type
- Items left by a chat on a local model are no longer sent to Claude by the computer that ran it
- Plan: after Done, Accept or Decline the next row has the focus, and a half typed edit is there when you come back

## 0.21.332

- A message a Claude chat turns down is no longer lost. After Esc in its terminal, Claude Code takes nothing from Switchboard until someone types there, and the message box said the message was sent. Now the box says it did not go in and why, and a note on every page keeps the text, with Send again. A phone that slept still hears of it, up to 2 hours later
- The same note shows for check-backs, resume notes after a usage limit and loop retries. A check-back that did not go in no longer counts as one of its 12
- Kit: usage-meter 0.6.42

## 0.21.331

- A Claude chat keeps collecting while one message from Switchboard waits for its turn to end. It stopped after 10 seconds, and then the message box refused every new message, and stop notices, check-backs and handoffs came late
- Messages sent while a chat works go in together, in order, when its turn ends. They took a turn each
- Remote Control clicked while a chat works no longer cuts it off from the message box until the turn ends
- Kit: usage-meter 0.6.41

## 0.21.330

- Codex: a job tab opens also while the lead chat has a message waiting for its turn to end. No window opened one then
- A Codex job without its own screen keeps its one tab when it resumes. A second tab could open in another window

## 0.21.329

- Plan items have New chat's options: AI, model, effort, loop, own branch, container, research, files and line breaks. They stay with the item, and Start and Auto-run use them
- The queue is one line per project. Set each item to start next, at a time, after another item, or not yet, and run up to four at once
- Smart order: Claude puts the queue in order, says why, and learns from the moves you make
- Give an item checks, and a chat closes it only with proof for each one
- A Codex item waits for Codex's limit, no longer for Claude's
- Set up adds NOCA's own skill where NVIDIA NOCA is installed
- Codex: a job tab opens in the window that holds the lead chat's terminal. It could open in another project's window
- A new chat that is refused says why on the phone and in VS Code. The phone showed "Starting your chat", and then the note went away
- A setting changed in one window reaches the other open windows within 15 seconds. Before, they kept the old value until a reload, and the next switch you pressed there put it back
- A Codex chat paused at its usage limit carries on after the reset and keeps its to-do item. It lost both at its next step
- An approved chat that stays open after its last turn closes after 10 quiet minutes, so Ship can merge its worktree. One you open again, write in or send a to-do item to stays. An approved Codex chat no longer comes back at the usage reset
- Ship keeps every byte of a text file that is not UTF-8. It broke letters such as é in new Latin-1 files
- Ship: when a worktree takes out lines that main had added, a chat can confirm that it was on purpose, and the merge goes through. An edit made later on either side cancels it
- Ship keeps the Mac awake while it runs a repo's checks, and a check that runs too long is stopped with everything it started. When the checks cannot start, the merged work comes out of main again
- A message to a chat that waits on another chat arrives in seconds. It could sit there until the wait ended
- "Improve the app for 3 hours. Then stop autopilot." runs for 3 hours. It stopped after the first turn
- Perplexity and Firecrawl start from your home folder on macOS and Linux too, so a cloned repo cannot plant a program that reads their key. Run Set up once to replace the old entries. It names an entry you changed by hand, which it leaves alone, and sees a Codex server written on one line
- Windows no longer stand still for up to a second every 5 minutes while smart select reads its records
- A settings sync with nothing new starts 12 git programs instead of 24
- Settings search in the Simple view says how many more hits the Coder view has, and finds loops and Autopilot. The guide has steps for Codex and Learn
- What a role learned in a worktree chat goes to the project's memory, so it is still there when the worktree is gone
- Guards: a window that hangs no longer holds a tool call for 30 to 60 seconds. Env file reads, piped downloads, commits and AWS changes written in less common ways are caught too
- The status line names the branch in subfolders and worktrees
- Kit: usage-meter 0.6.40, chat-wait 0.2.9, bash-approve 0.1.9, repo-rules 0.2.15, paid-guard 0.2.5, cache-keeper 0.1.4, side-pane 0.1.6, smart-select 0.1.7. Set up installs the newer rules
- The test suites run in a third of the time, in a temp folder of their own that goes when they end

## 0.21.328

- Buttons, menus and fields are 44 px high on every touch screen. On a phone held on its side and on a tablet most were 33 px
- A phone on its side shows more of each page: a one-row header, low counts, project chips in one row, and Ship in one column. The status strip scrolls with the page
- Nothing sits under the notch: the side list, maps, chat view, account menu, Guide and notices keep clear of it
- The chat menu uses the full height of a short screen. It showed two of its eight items
- The Code map keeps its names on narrow screens and when a part is open. The column had shrunk to nothing

## 0.21.327

- Pause near the limit has two numbers in Settings: chats pause at 95% of the 5-hour limit and at 99% of the weekly one, for Claude and for Codex. If you had set one lower number, it holds for both until you change them
- The 5-hour pause no longer comes earlier when many agents run
- Kit: usage-meter 0.6.39 reads both numbers
- Each project's change notes and design rounds sync to your other computers, matched by git remote. When both computers added a design round, both stay whole
- A change note with a key in it stays on its computer, and the Sync row names it

## 0.21.326

- Live lists the runs of a Codex chat under that chat, with their Stop button. They sat under No chat. A Codex you start by hand in a terminal still counts as No chat
- Stop never ends the server that all Codex chats started by hand share

## 0.21.325

- Set up adds Perplexity and Firecrawl on Windows once their keys are saved, for Claude and for Codex. It skipped them there

## 0.21.324

- A chat cut off by a crash that was open in two windows comes back once, also when the Mac stalls at that moment. It could open in both
- A cut-off chat waits when the disk is full, and comes back when there is room. Its window took the old mark for another window's and gave the chat up

## 0.21.323

- Looking at a repository runs none of the programs its own git config names: file watchers, hooks, filters, text converters and merge drivers. The Git buttons still run its hooks and filters
- In a repository with its own filter, such as git-crypt, Changes says that some listed files may not have changed, and Commit leaves those out
- A message, a change or a file that Switchboard refused says why in VS Code windows too, and the send button stays in reach under the note
- Home in Simple view has a line when the computer is flat out or hot, with a button to what runs
- Live says when the VS Code window behind it is too old to send numbers. It promised them in half a minute, and they never came
- A test result on Live keeps the name and folder of its run
- Files opens the tabs you had when you come back to the page
- Chats fits a phone held sideways. It scrolled to the side
- A split card started on Autopilot starts each part on Autopilot, and Past runs no longer lists the run already shown on the chat's page
- A full test suite or a build that a chat starts while the computer is flat out waits for its turn, five minutes at most, and one starts per minute as the load drops. Up to three named test files, type checks and dev servers do not wait
- Settings profiles are saved in one step, so a chat that starts during a save never reads half a file
- Two windows can no longer both take over the same abandoned lock

## 0.21.322

- Live has a Stop button on each run of a chat. It asks once more, then ends that command and everything it started; the chat keeps going. A stopped run leaves the list after a few seconds
- Stop process and Stop also end a child that ignores the first signal after its shell is gone. It used to keep running, off the list

## 0.21.321

- Ask for a change on a closed run opens the new chat in the run's own worktree while it exists. It opened in the main checkout, which lacks the work until the merge
- The same goes for the other buttons that start a chat from a worktree chat's page, such as the conflict help in the Git panel: they were refused as an unknown project

## 0.21.320

- An Autopilot run on its own branch starts with the project's backlog, round log and steps for you. It started from nothing, so it could take up work an earlier run had finished
- What such a run writes there, and its own run file, goes back to the project when its worktree is removed. If the project's copy changed in the meantime, the lines of both stay

## 0.21.319

- Live shows what the Mac works on: every test, build, browser, emulator and server a chat runs, with its share of the work, how long it takes and how it ended. A strip shows the last hour and says how warm the Mac is. Run names hold programs and script files only, never flags, links or prompt text
- Files, a new page in Coder view: the project's folders, a fast search in names and text, the problems the editor knows, and each file with its changes marked. Files that hold secrets show by name only
- Home and Now start with one card, the next thing that waits for you, with its buttons on it. The rest is a short list behind it. An ended loop with steps for you joins that queue
- An answer that was refused or came too late says so, and Show takes you to it
- Escape in a dialog closes that dialog only, not the page behind it
- Touch screens: small buttons on Home, Files and Live are 44 px high
- Windows: a save no longer fails when another window has the file open
- Windows: a chat cut off by a crash gets both of its restart tries
- CI: four tests that failed on Windows or on a slow machine wait for the answer, not for a fixed time

## 0.21.318

- Autopilot runs on its own branch by default, from New chat, the Home box or a phone. New chat has an Own branch switch that says where the work lands and what it starts without
- An Autopilot chat shows its run on top: what it does now, what it kept or took back and what proved it, and what waits for you
- After a run, each kept change has Looks good and Ask for a change. Past runs, under the chat list, keeps the last 20 for 30 days. Got it on Home used to delete the only record
- A chat in its own worktree shows how many files it changed while it runs, with See changes. In Simple view they open right there
- The Agents picture no longer takes the page down in a very small window
- "I want to run Autopilot for 8 hr on the app" starts Autopilot. Tidy could read it as a single answer
- Each run writes its own file, so what an earlier run did no longer shows as this one's. Two runs in one project keep apart
- Your phone gets an alert when an Autopilot run or a goal loop ends, with what was kept, taken back and left for you. A tap on a chat's alert opens that chat, not Home
- A signed-in phone or laptop can change settings, start dev servers, run Set up, switch auto merge and merge. Keys, sign-ins, AWS, the mic, pull requests and discarding work stay at the Mac
- A button that may not work from there says why. It used to do nothing
- Phone popup: Sign out all devices, for a lost phone. The link and the code change, alerts stop, and every device signs in again
- AI, container and GitHub sign-ins, and writing keys into an env file, no longer work from a phone. They did, although the page said they stay at the Mac
- A tool the safety scan holds can no longer be turned on by asking for it as a mod
- Set up pressed on a phone installs right away. It waited for a key typed at the Mac
- A slow Mac reads as slow, not as "No editor window with Switchboard is open", and the page says from when its data is
- The sign-in on a phone or laptop renews each time you open the page. It used to end after 30 days, whatever you did
- Several open pages no longer make each other load the whole state again
- Away from the Mac, an open page takes about 6 to 10 KB a minute while several chats work, and more while the files it shows change (54 KB in the busiest minute measured). It was 600 to 720 KB, since one tool call sent every chat's list again
- A quiet server started with node, Python or PHP and a port no longer shows its chat as Stuck
- Settings, Coder view: Old Switchboard versions shows what they take on disk, with one button to remove them. Versions an open window still runs stay
- Starting or changing a loop no longer reads every saved chat setting. It froze the window for up to a second with 3,500 chats
- The help card on a loop button closes when you pick the loop. It lay over Start autopilot, so a click there did nothing
- Autopilot switched off by mistake: Keep going takes the stop back and keeps the time limit
- The chat page says which branch Autopilot will work on before you start it
- Find in Simple view no longer lists Git commands that lead nowhere
- In a narrow window the Waiting on chip no longer covers the text above it
- Kit: while the Mac is low on memory, Jev's local model leaves memory after 20 seconds, not 5 minutes
- An idle chat with its loop on says it is between rounds, or that nothing has happened for a while

## 0.21.317

- Sync: Bring over. Settings, Sync and the account menu list the repos, plugins and MCP servers your other computers have and this one lacks. One button clones the repos and runs Set up for the rest, Leave these off keeps this computer without them
- Sync: skills you wrote yourself and a short list of Claude Code settings (model, theme, notifications) now reach your other computers
- Sync: a notes folder that goes missing, or a file Windows has locked, no longer deletes those notes on every computer
- Sync: Windows line endings no longer bring deleted lines back into a note
- Sync: a file name Windows cannot hold is left out instead of stopping every sync, and one file that fails no longer stops the rest
- Sync: a switch changed on each computer keeps both changes
- Sync: a run cut off by a restart no longer stops every later one, and a line added to a note while it syncs stays in it
- Sync: an OpenRouter key in an idea or a word is held back like any other key
- Sync: a second backup on the same day no longer replaces the first
- Windows: no console window flashes up when Switchboard runs git, npm or Python, and Python is found as python there
- Windows: Remote Control is named Windows, not Mac
- Updates: rules and role files are reinstalled after claude-mods updates itself. The step failed without a word before

## 0.21.316

- Memory notebook: Escape clears the search first, wherever the focus is. It used to close the whole view
- To-do: a chat stopped by a usage limit keeps its Left lines to itself until it resumes. They come back to Suggested only if its next Done still lists them, or if it never returns
- To-do: a finished chat you write to again takes its Left lines out of Suggested until it is done again

## 0.21.315

- Memory map: the Find a note results stay on the screen and scroll. On a phone on its side the last ones were below the edge
- Memory map: Escape on a search result clears the search. It used to close the whole map

## 0.21.314

- Approve: a scratch file in /tmp written after the aar no longer blocks the Approve question

## 0.21.313

- After a crash or a restart, the chats that were open come back on their own, one at a time once the computer has settled. One cut off mid-work is told to carry on, an idle one just reopens. They used to vanish from every list
- Ship no longer merges the worktree of a chat a crash cut off. It did after 10 minutes, half-done work included
- Low memory: once macOS reports pressure, swap past three quarters of the RAM counts as low. Autopilot, Learn, merges, new subagents, and the test runs, builds and browsers a chat starts then wait. On Windows and Linux, under 6% free counts
- A busy computer no longer blocks every tool call in a chat: Switchboard's hooks get 30 seconds instead of 10
- Memory map: Escape closes only the open note, every time. Before, after two or three searches it could close the whole view
- Memory map: on a phone on its side the header is one row, the map is taller, and an open note is a card on the right
- Code map: on a phone on its side, the title and Find stay clear of the side notches and the Memory button
- Code map: a long project name no longer runs under Find
- Sync: Switchboard's switches, ideas, your words and the test styles now reach your other computers
- Sync: Workbench changes show on your other computers with the device they were made on. Their commands, output and Undo stay on that device
- Sync: ideas, words or test styles with a key in them are not sent, and Settings says which. Ideas added on two computers are joined
- Sync: the permission modes (Bypass, Ask, Auto) are now set on each computer. A link or a hidden file in the sync repo is ignored

## 0.21.312

- Memory map: on a phone, the Legend and note labels sit in the middle of their boxes
- Memory map: on a phone on its side the map shows, and the panels open over it
- Memory map: picking a search result shuts the panels on small screens
- Agents board: the yellow counts are whole and in line with their words
- Code map: the title and Find line up with the switch under a top inset
- Autopilot: switched off, or out of time, it finishes the item it is on and what belongs to it, then stops. End now stops it at once
- Goal loop: switched off mid-item, the chat finishes that item
- New chat and Home: Auto reads what you ask for, so writing about autopilot does not start it. Turn mode always wins
- New chat: a loop picked, or Cancel pressed, while Start waits on Tidy now counts
- Autopilot: "cancel autopilot" or "stop autopilot and fix the header" typed in a Claude chat's own terminal now stops it, the same as in the message box
- Autopilot and Goal: a message you send from Switchboard reaches the chat when its current round ends, and the run goes on after it
- Autopilot: a chat that waits out a usage pause keeps its to-do item, so no second chat starts on it
- Ship: a worktree that edited lines main had changed merges when main left those lines alone since the copy
- Ship: two version bumps of a mod's plugin.json no longer clash
- Kit: usage-meter 0.6.33, and Set up installs the newer rules. The designer role starts on Sonnet, and a short qa brief never goes below the model in the qa role file
- Kit: model-bench and self-improve print a line while they wait or run, so Switchboard no longer stops them as silent

## 0.21.311

- Kit: risk-assess says to score in a clean clone when a worktree also holds main's uncommitted files
- Kit: risk-assess runs faster in a repo with installed packages, and leaves installed, built and worktree copies out of its counts
- Kit: the risk-assess and bug-groups skills carry Switchboard's mark, so a copy installed from this version on gets later updates

## 0.21.310

- A chat restarted during a usage pause carries on after the reset
- Resume now ends only the pauses that are on
- The 5-hour limit pauses earlier when many agents run, by their models
- Run costs use the right prices for Opus 5.6 and Sonnet 5.6
- Autopilot: a time or loop you type in a Claude chat's own terminal ("2 more hours", "run autopilot for 5 hours") now counts, the same as in the message box
- Map: on a phone or tablet, the Agents, Code, Memory switch fits inside its bar
- To-do: marking an item done by its id never closes another item that names that id
- Set up: other computers get changed working rules every time, also after Ship merged them

## 0.21.309

- Home: the card of an ended loop stays away when you press Got it in the first 3 seconds

## 0.21.308

- Agents board: the +, - and Fit labels sit in the middle of their buttons

## 0.21.307

- Phone Home: the Show all label under Needs you sits in the middle of its button
- Home: the card of an ended loop also says about how much of a 5 hour limit the run took
- Ship: a worktree that copied main's uncommitted files in merges from those copies, so later edits to them in main no longer clash
- Ship: a merge fix-up chat also updates the other worktrees that hold main's old copy of a file it changed, so they no longer clash next
- Kit: chats copy main into a worktree with ~/.claude/switchboard/ask/copy-main.mjs in place of rsync

## 0.21.306

- Home: a card shows when a Goal or Autopilot loop ends, with the time, each change kept or taken back and its check, and what waits for you. Autopilot also shows its rounds. Got it takes it away
- New chat: a note says Started once the chat is in the list, and Show it jumps to its card
- Keyboard: focus moves to the next card after Approve, an answer or Got it, and into a chat you pick from the list
- Claude chats write what the card shows with usage-meter 0.6.29
- Kit: on a machine set up from a claude-mods clone, the skills in ~/.claude/skills are brought up to the clone's last commit when a window starts. A skill you edited stays as it is
- Kit: risk-assess no longer counts an edited if, for, while, switch or catch line as a changed function

## 0.21.305

- Nemotron: chats on NVIDIA's servers answer again. Codex sent a tool type that NVIDIA refuses, so every hosted chat stopped at its first message

## 0.21.304

- Learn: a tested kit edit is offered only when its gain on the held-out checks is more than chance (its 95% interval stays above zero). The rest go to the to-do with the interval in the text
- Learn: a result file whose rows do not pair up is refused

## 0.21.303

- Kit: Set up installs the newer rules. In Code Mode a chat reads another worktree by its full path, because a `cd` moved the whole chat to that folder
- Kit: aar writes straight to the vault page. A scratch file written after it used to block the Approve question
- Kit: model-bench stops every process of a hung run, also one that starts while the run is being stopped

## 0.21.302

- Autopilot: the time you name is the time it runs. "Autopilot for 5 hours", "a 3 hour autopilot session", "until 6am" and "until I tell it to stop" used to start a 3 hour run every time. The time shows before you start, and with none named it is now 8 hours
- Autopilot: a message to a running chat changes its time ("run autopilot for 5 hours", "2 more hours", "until I stop it") or stops it after the round ("stop autopilot", or just "stop", which a Codex chat used to ignore). Set time on the chat page does the same. Naming a new time takes back a Stop
- Autopilot: a time or a "stop" that belongs to the task ("add a 14 day trial", "the stop autopilot button is broken") does not touch the run, and "fix the autopilot bug" or "don't use autopilot" no longer starts one
- Autopilot: it no longer ends early because the chat wrote its closing line with time left. "Stop" typed in the terminal ends it after a last check
- Autopilot and Goal: a turn cut off by a lost connection, a server error or a sleeping Mac is tried again after 1 minute, then 2, up to 30. The loop used to sit idle until you came back
- Autopilot and Goal: a chat that answers a few rounds in a row within seconds, for example because it thinks a usage limit is on, rests 5 minutes and tries again by itself, then 10, up to 30. Claude Code used to end such a loop for good after 9 answers
- Autopilot and Goal: a usage pause that lands between two rounds resumes after the reset. It could stay paused
- New chat: a message that asks for autopilot stays one chat instead of being split
- Claude chats get the run fixes with usage-meter 0.6.28

## 0.21.301

- Nemotron: a chat starts when Codex has ChatGPT apps, plugins or many MCP servers. Codex sent all their tools with every message, over 160,000 tokens on one Mac, which no local model takes. Nemotron chats now start without the ChatGPT apps, and on this Mac also without plugins, subagents and other MCP servers
- Nemotron: chats can edit files. Codex's own instructions named an edit tool that it does not give these models. They get short instructions of their own now
- Nemotron: setup names the Bolt size that fits the NVIDIA card or the memory of this machine (the 2B for a Mac with 16 GB, where the 4B took all free memory in a test), and says when Ollama is too old for it. With two local models the one that fits comes first
- Nemotron: the hosted model's note says that NVIDIA may use your text to improve its models

## 0.21.300

- Nemotron: NVIDIA's open models are a third AI beside Claude and Codex. Save an NVIDIA key in Sign-ins to run them on NVIDIA's servers, or pull one with Ollama to run it on this Mac. The chats run in the Codex CLI, so they get its terminal, footer, loops, worktrees and handoff, and use none of your Codex limits
- Settings: Main AI also offers Nemotron, with its model in the row below. New chat picks the AI per chat, and the AI info card says what each one is best for
- Nemotron on this Mac: the chat's title comes from your first words, and Tidy, the split check and the to-do check at the end stay off, because those send text to Claude. A full chat is shortened by Codex and gets no fresh chat, since a new one starts partly full
- Usage: Nemotron tokens show in the Breakdown without a price and are left out of the Codex card

## 0.21.299

- Stuck job check: an idle Vite server started as `node node_modules/vite/bin/vite.js --port 5173` is left running. It used to be stopped after 30 minutes without output

## 0.21.298

- Loop: a chat that runs on its own (Goal, Autopilot or Timer) shows it under its card on Home, Chats and the Coder board, with a switch that turns it off. Turn all off over the chat list stops every one of them and asks once. A reply in progress is finished first
- Loop: a Codex chat keeps its loop on screen after a window reload. It used to show none while the rounds went on
- Settings: Main AI picks Claude or Codex for New chat and Home, when Codex is installed. Research, Workbench and to-do runs still start on Claude
- Codex: the footer shows the model and effort, how full the context is, and the loop with its time left, as the Claude terminal does. Words in it no longer run together
- Handoff: when the context fills, the fresh chat also gets the rules that still hold, what is done with its check, what is not done, dead ends, files and results. A worktree chat's branch is no longer "unknown". Claude chats get it with usage-meter 0.6.27
- Codex: when the fresh chat for a full Codex chat fails to start, Switchboard tries again after 3 minutes. It used to give up
- Kit: self-improve shows each gain with its 95% interval and says when it could be chance

## 0.21.297

- Kit: Set up installs the newer rules. A to-do that waits on a Ship merge reads Ship's own row, qa and designer starts check which model they got, and an unanswered Left question goes on to Approve instead of being asked again
- Kit: engineer reads and tests in fewer calls, growth runs on Haiku, and engineer-codex and qa-codex end on their Report instead of a design triage
- Kit: new ui-check skill measures a web page at phone and desktop widths for overlaps, cut-off text, covered buttons and small tap targets. designer and qa run it on UI changes. Its first run downloads Playwright and three checkers into `~/.cache/ui-check`
- Kit: model-bench has seven harder tasks, stops a run that hangs, and keeps scores of an older model apart. Its TypeScript tasks used to arrive without their code
- Settings: the Codex model and effort of engineer-codex and qa-codex show and change again with the newest role files

## 0.21.296

- Approve: a chat you approved keeps its approval when its context fills, and no fresh chat opens for it. It used to open a v2 with nothing to do that held the worktree. Claude chats get it with usage-meter 0.6.26
- Approve: a finished chat that only waits for your answer gets no context pause either, also with usage-meter 0.6.26
- Codex: a full chat you approved is not handed to a fresh chat
- Codex: the empty worktree of a closed chat goes about two minutes later, as for a Claude chat. It used to stay for up to a day. A chat waiting on a usage limit keeps its worktree, so it can resume there

## 0.21.295

- Codex: after /clear, /new, /fork or /resume in a Codex terminal, the chat list follows the terminal to the new chat with your next prompt, and the old chat goes to History. A message, loop or Close on the old chat used to land in the new one
- Codex: a chat goes to History about a second after its terminal closes, also after a window reload; other windows follow within half a minute. It used to show as running for up to 10 minutes, or up to 2 hours after a reload
- New chat: with Codex picked, In a container and Choose tools show switched off, with the reason under them. In a container used to vanish without a word
- Loop: Autopilot sends its wrap-up once under 15 minutes of the time cap are left, instead of starting rounds too short to finish; Claude chats get it with usage-meter 0.6.24

## 0.21.294

- To-do: the arrow beside Start offers Codex when it is installed, and the item starts there with its own Codex model and effort. It used to start on Claude every time. The item stays in progress while Codex starts, then follows the chat. Autopilot still starts items on Claude

## 0.21.293

- Codex: a chat counts as running for as long as its terminal does. After ten quiet minutes it used to show as ended, refuse messages, skip its Timer loop and drop what it waited on. Other windows show it running too

## 0.21.292

- Codex: a message that starts with a Claude command such as /aar or /code-review reaches the chat as text. Codex used to reject it, show nothing in Switchboard and stick it to the next message. /compact, /plan, /goal and the other Codex commands that open no screen still run; use the terminal for the ones that do (/status, /model)
- Codex: "You asked" on a chat's card shows the message, not the Switchboard brief in front of it

## 0.21.291

- Codex: No on a command prompt sends on a message queued behind it, which Codex used to put back in its box while Switchboard showed it as sent
- Container chats: a message is refused while the chat has a question open, since Enter would pick an answer

## 0.21.290

- Codex: New chat offers Loop, Wait on, a group and a title for Codex chats, and a message that names a loop switches a Codex chat too; both reach the chat once its terminal is tied to its session
- Codex: a chat can start in its own worktree, and every window keeps the folder of an open Codex terminal from being merged or removed
- Codex: a folder Switchboard may trust no longer stops the start at "Trust this folder?", and the update screen is off for these runs
- Codex: a message sent to a Codex chat can no longer approve the command it is asking about; "@" and "!" at the start stay plain text, and a message to a busy chat waits for the turn to end
- Codex: skills synced from claude.ai are copied to ~/.agents/skills; Health shows plugins Codex lacks (with Fix) and an old Codex version
- Security: 23 more hub commands and typing keys into a chat need the panel secret, not the token every chat holds
- Two windows saving limits, approvals, starred chats, tabs or research marks at once no longer drop each other's write
- New chat: switching AI no longer sends the other AI's model; "i" cards stay inside the window, and Escape closes the card first; the loop buttons fit a phone

## 0.21.289

- Loop: naming a loop ("timer mode", "put it on a timer", "switch to goal", "turn mode") picks it over every other Auto rule; "keep reiterating", "repeatedly", "periodically" and "every hour" pick Timer
- Loop: Auto now also runs in the Simple view's New chat and the Home ask box, with its pick shown under the box; a message to a running Claude chat that names a loop switches the chat's loop as it sends
- Tidy: runs on its own once typing pauses, and Send takes the clean version; the line under the box shows it, with Send as typed. No button
- Tidy: remembers your words in ~/.claude/switchboard/vocab.json, knows Switchboard's terms and your project names, asks what an unknown word means, and sends a saved meaning to Claude with each message that uses the word
- scripts/tidy-eval.ts scores Tidy on your own typed messages with a blind judge

## 0.21.288

- Loop: Autopilot, a fifth loop that improves the app on its own in rounds for 1, 3, 8 or 24 hours or until you press Stop; it never asks questions, scouts for ideas every fourth round, parks big features on the Ideas board, and ends with the checks and one release. The map tags it "autopilot 3h"
- Ideas: chats add ideas with the switchboard MCP's idea_add tool; Autopilot parks features too big for one round there
- Kit: usage-meter 0.6.23 runs Autopilot rounds, scout rounds and the wrap-up for Claude chats, denies questions at once under Autopilot, and never blocks a usage hold, pause or handoff with a round

## 0.21.287

- Learn: memory consolidation no longer lists reworded lines as Added claims (ranges such as 11-84 for "11 to 84", ~60, designer/qa, 257's, a \u2014 escape for a dash, a word after an escaped newline in a transcript); new numbers, paths and code words are still flagged. The proposals file is dated to the run's start
- Kit: memory-fix skips a proposal whose note changed after the proposals file and names it as skipped

## 0.21.286

- Deploy: a Cloudflare project with a package.json build script now builds before `wrangler deploy` (wrangler uploads assets as they are), unless its wrangler config sets its own build command; the run log names the build and commit. Netlify needs no change: `netlify deploy` already runs the site's build

## 0.21.285

- Deploy: a Firebase project with a package.json build script now builds before `firebase deploy`, so Deploy no longer uploads a stale dist/; without one the row reads "Firebase, no build step"
- Deploy: each Firebase run log starts with the build and commit it shipped (plus uncommitted changes when the folder is dirty)

## 0.21.284

- Ideas page: things to add to a project later and ideas for new projects, on a board by status (New, Soon, Someday, Done) with notes, links, project and To Plan; kept in ~/.claude/switchboard/ideas.json
- Tidy button in the message box, New chat and the Home ask box: one quick Haiku call fixes typos, filler and repeats and keeps your wording; keys never leave the Mac, ultrathink and ultracode are kept, Undo puts the text back

## 0.21.283

- qa-codex and engineer-codex no longer return another Codex job's Report: the screen bridge only reads a rollout that started with this run and holds its brief, not an older one Codex has open

## 0.21.282

- Desktop click targets reach 24 px: the New chat (i) buttons, the Plan stat filters, the Waiting on chip and its stop button, the Summary toggles, the Turn/Goal/Timer/Proactive buttons and the status bar usage strip
- The usage strip drops its bars when the bar is short of room (an open Guide, a narrow window) instead of cutting off Codex week
- Phone at 200% zoom: chat names, the group status line, the Archive label and Research titles show in full, and the Waiting on chip sits under its card instead of over it

## 0.21.281

- Set up installs web-agent-testers and mobile-agent-testers (Pierre Raffalli, MIT); mobile-agent-testers starts off until a chat names mobile app testing
- Kit: new bug-groups skill: groups a tester run's bugs, checks the to-do for each group's bug-group tag and sends only new groups with todo_add
- The guide no longer opens by itself on a fresh load; it opens from Help or the first-run card. It used to cover Home on phones and take about a third of the desktop width
- Phone at 200% zoom: the bottom tabs keep their full labels and swipe sideways; Home, Plan and Settings no longer scroll sideways or draw text over text

## 0.21.280

- Set up installs Reverse API Engineer (uv tool) and its skill, which turns a site with no public API into a typed client from its browser traffic

## 0.21.279

- Codex pause lifts as soon as Codex reports the window reset, instead of waiting for the old reset time, and the held Codex chats resume

## 0.21.278

- Deploy now and auto deploy pick the signed-in Firebase account that owns the project and pin it to the folder, so a second account no longer fails with a permission error
- Research: folders on the page are now real folders in ~/Documents/Research (Unfiled for the rest); Finder drags join a folder

## 0.21.277

- Research: Archive and Unarchive on a report; archived reports leave the lists and show under Archived in the folder rail
- Research: a chat that rewrites its report for the same question replaces the saved report instead of saving a second copy

## 0.21.276

- Auto pick no longer starts code work on Codex while a Codex 5h or week window is over 85%
- A Codex chat that stops on its usage limit with over an hour to wait (or an unknown wait) continues in a fresh Claude chat; shorter waits still resume on Codex
- A context-full Codex chat hands off to Claude when Codex is near its limit
- Codex jobs that stop on the usage limit report blocked instead of returning a half-done message as the Report
- Lab: a control too wide to sit beside its label drops to its own line
- Kit: usage-meter 0.6.22: engineer-codex and qa-codex starts are held back while Codex is over 85% or just hit its limit in the chat, Codex reset times in epoch seconds are read right, and when Switchboard stops a silent background job the chat sees it on its next tool call instead of after its turn ends
- Kit: local Jev runs and MiroFish sims share one Ollama queue, so a job on another model waits its turn and says so; crowd-ab no longer reads a queue wait as Ollama down
- Kit: the rules say an open ask holds every Poll event, so a cheap-to-flip pick goes in the reply as decided

## 0.21.275

- Lab: Local models only switch for every project, on by default. crowd-ab's Jev ratings run on Ollama (qwen3 4b, about 20 min for 1000 personas x 4 options), MiroFish sims run on the local tier, and chat briefs say so; Auto pick and smart select skip Jev while it is on
- Live: the How it works view shows the local MiroFish tier while Local models only is on
- Kit: jev.py answers on a local Ollama model while Local models only is on, with Jev's answer shape from token logprobs; crowd-ab checks Ollama instead of an OpenRouter key and estimates the run time from the pilot; paid-guard 0.2.4 refuses OpenRouter calls while the switch is on; the rules say no --important or other --tier then

## 0.21.274

- Deploy now and Auto deploy per site on Ship: an auto deploy runs after a clean push to the default branch, else it logs a Skipped run with the reason
- A/B testing switch per project in the Lab, and chat briefs say A/B on or off
- Guide panel and Help list every feature with Show me; the guide opens once for new users
- Kit: the rules skip crowd-ab and the MiroFish sim when the brief says A/B testing is off

## 0.21.273

- Codex footer: Switchboard Codex chats show the to-do, what waits on you, running roles, Claude and Codex usage, ponytail level and mods on, through Codex 0.177's custom status line

## 0.21.272

- Smart select tools: the same first message always gets the same tools. Jev's answer is kept per message and tool list until the window reloads; before, about one borderline tool flipped between identical starts (replay of 106 prompts: 106 stable, was 38)

## 0.21.271

- Smart select: the terminal, the subagent model rows and the Live page share one task label, read from your own words only, so To-do and Run indefinitely text no longer makes every goal chat "audit"; close-out talk, releases and question-only prompts get their own labels
- Smart select tools: words inside links, paths and file names turn nothing on (DESIGN.md, aws-prefs.json), a skill named in the message stays on, memory-fix and crowd-ab stay on like aar and humanizer, and Jev can no longer turn Workflow on
- New chat loop: a bare daily, weekly or monthly no longer starts a scheduled chat
- Kit: smart-select 0.1.6 and usage-meter 0.6.19 use the same task label as Switchboard; usage-meter keeps learned subagent models inside the role's range

## 0.21.270

- Codex jobs run in Codex's own terminal screen: the job tab attaches live (type to steer, Esc stops), and the Report still returns to the lead. Activation installs the bridge at ~/.claude/switchboard/codex-screen.py
- Kit: engineer-codex and qa-codex start Codex through codex-screen.py and print the log tail when Codex exits non-zero or writes no Report; engineer-codex uses gpt-6.3-astra

## 0.21.269

- Kit: new risk-assess skill scores how risky a change is (breaking surface, blast radius, scope) with a script
- Run indefinitely rounds run risk-assess before the done line (usage-meter 0.6.18)

## 0.21.268

- Codex chats and engineer-codex/qa-codex runs start with -p switchboard: ~/.codex/switchboard.config.toml turns off the gated plugins (marketing-skills, aws-core, bland, auth0, playwright, founder, claude-seo), about 8k fewer characters on every Codex request.
- Codex tool map says where the off plugins' SKILL.md files are.
- Kit: engineer-codex and qa-codex take a `Brief file: <path>` line and append that file to the prompt; the rules say to brief Codex roles by file; researcher Reports stay under 3000 characters

## 0.21.267

- Codex chats resume on their own after a usage limit: the limit is read from Codex's turn end, timed by Codex's windows or its "try again at" time, and the continue is typed into the chat's terminal or sent with codex resume
- Codex auto pause: a second pause banner with Codex labels and its own off switch, a held mark on paused Codex chats, and a Codex pause notice on the phone
- A Codex chat card shows its limit line with the Codex reset
- Token costs know gpt-6.3-astra

## 0.21.266

- Codex picks gain gpt-6.3-astra and the Persistent effort (gear Codex menus, role rows, New chat)
- A Codex job tab marks a failed step in red: a command Codex reports failed shows "failed, exit N", a failed file change shows "failed to edit"

## 0.21.265

- Set up installs Cloudflare's security-audit skill (cloudflare/security-audit-skill, MIT) into ~/.claude/skills and ~/.agents/skills; credited in README, NOTICE and Credits.
- Settings and other selects are 44px tall on touch phones: WebKit kept them 26px under its native select style, so phones now draw the arrow themselves

## 0.21.264

- Two windows on the same folder no longer both open a tab for one Codex job: the first window to claim the run opens it

## 0.21.263

- Set up updates the skills it fetches from other repos: a copy is replaced with the repo's current one only when every file in it is one the repo once had, so a copy you edited stays

## 0.21.262

- Phone: one-row header with a round New chat button, solid tab bar with badges on the icon corner, usage strip at the page end
- Phone: Chats shows the list or the open chat, Back closes the chat
- Phone: compact stat tiles on Plan, Ship, Live and Map; Plan tabs share the width; Ship files show name over folder; 16px fields so iOS does not zoom

## 0.21.261

- Research: PDFs a chat makes are pinned to their report and open from a button on it
- Codex jobs open a terminal tab with the brief, Codex's messages, commands with output and changed files, closing when the job ends
- The Live role row and map desk of a Codex job show its current step
- Codex chat permissions (Bypass, Ask, Auto), with Codex approval prompts as cards
- A Codex chat started from Switchboard runs in a shell, so its Screen tab works on Mac and Linux

## 0.21.260

- Research runs show live on the Research page: researchers, searches and pages read, then the report as it is written. The separate Research editor tab no longer opens
- A Research-space chat shows on the Research page from its first search, before it writes anything, and the map's Research island names it
- Ship's research tracker opens the run on the Research page, or a project chat's research under that chat

## 0.21.259

- Done today lists what each approved chat did: its standup Done items fold under the row on Home, phone included

## 0.21.258

- Terminal questions show on cards: Code Mode asks, plan and folder trust prompts answer from the screen, and plain-text asks get a reply field
- Research library lives in ~/Documents/Research, with a one-time copy of the old reports
- New research offers a 5, 15, 30 or 60 min time budget
- Research reports get their links checked
- Phone layout fixes

## 0.21.257

- Research drafts skip a symlinked draft on Windows too (no O_NOFOLLOW there, so the link is checked first)
- Tests pass on Windows and slow macOS CI runners: no POSIX mode checks on Windows, native worktree paths in the history and merge-back tests, a 1 s ttl in the shared-run cache test

## 0.21.256

- Learn consolidation finds the old notes when a proposal writes the project folder in another case (-GitHub-Switchboard vs -GitHub-switchboard), so their notes no longer get false "Added claims" and status: unproven
- Kit: bash-approve 0.1.8 refuses git reset --hard, checkout or restore of ., and clean -f in a main checkout; worktrees and /tmp copies are fine

## 0.21.255

- Kit: the comment rule keeps license headers, public API docs, notes on behavior a dependency or platform forces, and style-only lint suppressions, and asks for a rename or reshape instead of a comment for a surprise in our own code. On a planted-comment test it deleted no good comments; the old rule deleted 3 in every run
- Kit: model-bench takes `--agents <dir>` to compare role-file variants, and its run folders moved to the system temp dir: Claude Code refuses edits under ~/.claude, so Claude engineer runs there scored 0

## 0.21.254

- New chat starts as research only when opened on the Research tab. Opened anywhere else (another project's window, the Home page) it starts as a normal chat with the Research switch off
- Kit: engineer-codex and qa-codex ignore design-hook triage prompts and end on the Report

## 0.21.253

- Saved research titles and the research tab header drop the Depth chip prefix ("Standard level: ")

## 0.21.252

- A research chat in Code Mode that writes its report only into the live draft still saves it: when the reply holds no report, the save reads that chat's draft (research-drafts.ts readDraft)

## 0.21.251

- A research report saves, and the Research done notice fires, as soon as the chat asks its closing question, not after you answer; a follow-up report after Send back saves at the next one. Only an AskUserQuestion (or a Code Mode script calling it) counts
- Kit: deep-research keeps the live draft at every level, Quick included, and fills it before the reply; the research note asks for it too

## 0.21.250

- New chat opened on the Research page, or in the Research window, starts as research with no switch to flip. It opens as "New research" with Depth chips (Auto, Quick, Standard, Deep); the Research and Workbench switches stay to switch out
- Research reports show on the Research page while they are written: the deep-research skill keeps its draft in ~/Documents/Research/.drafts/<chat id>.md, every window watches that folder (hub state researchDrafts), and a pinned Writing row types the draft out in the reader with what the chat is doing now. The saved report takes its place when the chat finishes; a draft goes when its report saves or its chat ends
- Research chats now end by asking "Research is done. Ask more, or Approve this chat as finished?": Approve closes the chat like any other, Send back (or a typed question) keeps it going.- The map's Research island names a report being written
- Kit: deep-research writes the live draft (step 11)

## 0.21.249

- Settings > Chats has an Auto resume after usage limit switch (on by default). On, a chat the limit cut off resumes a minute after the reset, every time; off, Switchboard queues no continue and the chat note says so. A pause set by Pause near the limit always resumes
- The resume prompt names cut-off workflow agents apart from other subagents: SendMessage cannot reach them, so it asks the lead to rerun each Workflow with resumeFromRunId, which replays finished steps and reruns the cut-off and failed agents

## 0.21.248

- New worktree chats no longer stop with "The current directory no longer exists": an auto merge could remove a worktree made seconds earlier, before its claude showed up live. Worktrees under 5 minutes old now count as in use (extension/src/hub/git.ts)
- A new worktree chat's up arrow starts with the last 5 prompts sent in that window's project, instead of none (extension/src/hub/prompt-history.ts)
- Kit: a twin rule (a to-do chat runs ListAgents first; of two chats on one task only one builds), and the gemini skill tries IPv4 first so calls no longer stall on networks where IPv6 does not route

## 0.21.247

- The usage meter no longer reads "Limit reached" for a day after a 5-hour limit message arrives past its reset: a stale "resets 1:40pm" was read as tomorrow at 1:40pm. A window reload also fixes a limits.json saved that way
- Tool profiles of ended `claude -p` runs (panel voters, benches) drop out of hub state; one window had piled up 582 of them (8.9 MB sent on every update)
- Ship's merge check names a timed-out check ("pnpm run test timed out after 10 min") instead of a bare "failed", keeps the worktree to try again when the Mac is less busy, and holds a merge while load is high

## 0.21.246

- Load guard: while the 1-minute load is over twice the core count, Learn runs, Live test runs and self-improve or model-bench claude calls wait, and the hub shows one "held for load" line until load drops
- Headless runs start lean: Learn keeps only usage-meter, repo-rules and the switchboard MCP; Discuss, self-improve and the model-bench judge load no user plugins or MCP servers
- crowd-ab waits out the same load guard before it starts claude -p voters

## 0.21.245

- The browser app no longer crashes with ERR_STREAM_UNABLE_TO_PIPE when a page closes in the middle of a request (app/src/hub-proxy.ts)
- A plugin made only of tool servers that need an unset key, such as github without GITHUB_PERSONAL_ACCESS_TOKEN, starts off in new chats, so chats no longer open with "failed to connect" (extension/src/hub/tools.ts)
- done-check 0.1.16: writes to a scratch folder kept in a shell variable ($(mktemp -d), /tmp) no longer hold the chat for checks; heredoc text and quoted words no longer count as cp or mv writes
- crowd-ab: without a Jev key the haiku fallback panel is capped at 30, not 1000, and says a winner still needs Jev; a blank key file counts as no key
- Mods type-check on their own, so the Problems panel no longer fills with missing engine types; Tailwind at-rules in globals.css are no longer flagged

## 0.21.244

- The Approve question is no longer denied when the aar ran in an earlier turn; an edit after the aar still denies it, but memory, vault and change note writes do not count (closingGate, extension/src/hub/approve.ts)

## 0.21.243

- A chat's Terminal button in the app and on the phone opens its live terminal in Switchboard; the old button that raises it on the Mac reads On Mac, and Screen and outputs reads Outputs
- Answer in terminal opens that live terminal too, so a phone can answer without the Mac
- Plan on a phone no longer scrolls sideways when an Up next line holds a long word
## Unreleased

- Load guard: while the 1-minute load is over twice the core count, Learn runs, Live test runs and self-improve or model-bench claude calls wait, and the hub shows one "held for load" line until load drops
- Headless runs start lean: Learn keeps only usage-meter, repo-rules and the switchboard MCP; Discuss, self-improve and the model-bench judge load no user plugins or MCP servers
- After a usage limit, Switchboard no longer resumes headless claude -p runs (crowd-ab panel voters, benches) as idle terminal chats, and the pause skips chats that had already finished their reply
## Unreleased

- The usage meter no longer reads "Limit reached" for a day after a 5-hour limit message arrives past its reset: a stale "resets 1:40pm" was read as tomorrow at 1:40pm. A window reload also fixes a limits.json saved that way
- Tool profiles of ended `claude -p` runs (panel voters, benches) drop out of hub state; one window had piled up 582 of them (8.9 MB sent on every update)

## 0.21.242

- Ship removes a merged worktree whole or not at all: the folder moves out in one rename before git drops it, so a cut-off delete no longer leaves a half-empty worktree that a later merge would use to delete main's files
- Ship skips a worktree it already merged (a copy in .git/switchboard-merged newer than the folder), and auto merge stops retrying a worktree it could not read until its own Merge is pressed

## 0.21.241

- Learn and self-improve count a checklist item as regressed only when it loses 2 passes over 2+ runs; one flipped run is judge noise
- The self-improve writer pays for added text by cutting as much (from Google's Harness2)

## 0.21.240

- Headless claude -p runs (Learn, Discuss, quick asks, crowd-ab, self-improve) write the 5-minute cache
- tool_on refuses Workflow unless the user asked for it
- claude-seo starts off and SEO words turn it on
- posthog MCP starts off
- Smart picks skip Switchboard's own Run indefinitely text
- The Usage page says how many cache tokens Claude read for each one written

## 0.21.239

- Merge fix-ups: the fix-up chat also writes a cleanly merging file to both trees when a merged clashing copy needs it, so main's checks stay green until the merge

## 0.21.238

- Worktree merges no longer delete most of main when a worktree was left half removed: such a worktree is kept, and its removal no longer times out after 15 s
- Merge fix-ups: a kept worktree gets one fix-up chat per failed merge again. Other windows no longer merge it a second time while that chat is still starting, which opened a duplicate fix-up chat
- Phone: the tab bar shows Now, Chats, Plan and Ship (Home, Chats, Research and Plan in Simple view) plus More, which lists the other pages with full names and counts and holds the Coder view switch
- Phone: Simple Home shows 3 Needs you cards first, with Show all, then the ask box and setup
- The Research finished notice hides after 10 s (it waits while you point at it or tab into it), sits under the page header on phones, and does not come back after View
- New chat is a real dialog: focus stays inside, Esc or Cancel closes it, and phones no longer pop the keyboard at once
- Map and Memory map show "Loading map" instead of a blank page while they load
- Plan: a Stopped tab on phones, the picked tab stays after a reload, and Add says "Added to Queue" with a View Queue button
- Ship: Changes shows 20 files with Show all and a filter; Worktrees says which branch merges go to when it is not main
- Stuck chats: the Waiting on link opens the chat it names even with a project filter on, and Simple view says why a chat is stuck
- A finished chat opens on Outputs, a working one on Screen
- Research says "Report ready, follow-up researching" while Ask more runs on a finished report
- Usage tables take keyboard focus, menus point aria-controls only at open panels, dimmed terminal text and light theme green chips pass contrast, and Plan key hints are 11px
- Memory map numbers wrap on phones, project chips fade at the edge that scrolls, and phone pages leave room under the New chat button
- Security: chats can no longer run Commit and Push, key, setting, Approve or open-link commands through the hub with the token their mods read. Those take a new ~/.claude/switchboard/panel.secret, which the app and other windows send
- Updates reach other devices again: the release tests that hung on GitHub's runners (sign-in windows) and failed on Windows (short temp paths, exec bit) are fixed, so a push to main publishes a release. With VS Code and Cursor on one device, each editor now installs the update instead of only the first

## 0.21.237

- Lighter fixed prompt: each chat hides synced claude.ai skills that copy a local one and lists the rest by name only, denies unused ecc-agents agents, and starts Claude Docs off. Create ~/.claude/switchboard/full-prompt to turn it all back on
- crowd-ab Haiku votes run with no tools, MCP or skills
- New house look, Ion: navy glass with ion cyan in place of Folio's warm paper and persimmon. Layout fixes: Ship badges no longer run off the list, Usage values stop wrapping into three lines, the Research rail foot is no longer cut, the Now Ask Jarvis bar is one field, Now step labels read in full, Chats rail heads and cards line up, the Plan Add row is one height, and no text is under 12px.

## 0.21.236

- Design library: 51 more DESIGN.md brands (138 in all), among them Anthropic, Arc, Docker, GitHub and Gemini

## 0.21.235

- Worktree merges: when the repo's checks already fail in the main checkout, one fix-up chat now starts in the main checkout to fix them (before, nothing merged and nothing started)

## 0.21.234

- Worktree merges fix themselves: a worktree kept for a clash or for failing checks gets a fix-up chat in it (at most two), and the merge runs again as soon as that chat ends
- A worktree whose patch is over 8 MB no longer fails with "stdout maxBuffer length exceeded"

## 0.21.233

- A finished chat no longer drops its Approve button a few minutes later: a cache keep-alive ping no longer flips it back to working

## 0.21.232

- `$BROWSER` in a running chat follows the folder's current Chrome pick: the opener script reads aws-prefs.json when it runs, so a pick saved after the terminal started (a clearcard chat opened bank pages in the Work profile) no longer goes stale

## 0.21.231

- Sign-ins: the Mac window watch from 0.21.230 now counts windows through CoreGraphics; System Events saw no window in Chrome for Testing, so closing it still did not run the check

## 0.21.230

- Sign-ins: closing a Sign in for agents window on a Mac now runs the check (Chrome kept running with no window, so the check waited forever), and a signed-in GitHub page with its 2FA "security measure" banner no longer reads as a robot check

## 0.21.229

- Sign-ins, Web apps: Sign in for agents gives a saved login its own browser profile that chats open signed in with agent-browser; Switchboard checks it every few hours and sends a notice, a phone push and a Sign-ins banner when it needs signing in again. Add eBay, AWS console, Firecrawl, GitHub and Google with one click
## Unreleased

- Live > Smart now tunes Smart select. Hit rates per kind sit at the top, then an All settings list shows each kind (ponytail, model, effort, loop, question) with its mode (learn, fixed on its rule, or off) and your per-task values; pick a kind to open its steps, with its per-task picks and the learning thresholds (judged picks needed, lead over the rule) set inside them. Auto pick per task, Smart model switch and Codex first flip from the same place. Settings are saved in `~/.claude/switchboard/smart-settings.json` and read at every pick, so a running chat uses a change at its next pick. Hand-set model and effort stay inside each role's floor and ceiling
- Live > Smart draws how a pick is made, from the task label to the learned table, lit by the newest pick and redrawn as you change a setting
- Every Live run shows its steps: crowd tests, MiroFish sims, tests started from Setup, source checks and local models get a step strip with the current step lit, and a new How it works tab shows each process in full with the settings that steer it. A haiku panel run counts one pick per persona and has no pilot step
- Live's Running tab shows a run started from Setup once: when the crowd or MiroFish row already shows it, that row gets its Stop button, so the cards match the Running count
- Live has a Setup tab: the crowd A/B and MiroFish switches and settings from Lab now sit inside Live, with a Run form that starts a crowd test or a MiroFish sim on a project's profile. A run started there shows the last lines its program printed and a Stop button
- Live's running rows say more: MiroFish shows its round, run time, time left and the newest agent posts; a crowd test shows vote bars per option, no-preference share and the newest ratings with their reasons
- A new chat in a repo with no commit yet starts in the main folder instead of failing with "invalid reference: HEAD"

## 0.21.228

- A MiroFish card on Live no longer sits on "Writing" for good after the MiroFish backend stops: after 2 minutes with no answer it turns into a problem you can dismiss

## 0.21.227

- Stopped container chats no longer linger on the board as ghost rows; a failed Docker check no longer hides a live one

## 0.21.226

- The Research window no longer closes a chat that waits on you, a question asked in plain text included

## 0.21.225

- A window reload no longer kills a chat that is waiting on a question, running subagents or holding background jobs. After a reload, Switchboard restarts a chat to bring back its Terminal view only when the chat sits idle at its prompt with nothing open. Before, a chat on its Approve or another open question was killed and resumed, its question gone, and needed a typed "Continue"
- Autopilot no longer restarts an item whose chat ended without Done (reload, kill); it shows as stopped until Start

## 0.21.224

- A Code Mode question that was answered but whose answer the hub missed no longer stays on Switchboard until the next prompt: once the turn is over, the hub reads the answer from the chat's transcript and drops it

## 0.21.223

- The container sign-in now writes the container config under the same lock as a chat start, so finishing a sign-in while a container chat starts no longer drops the folder trust mark

## 0.21.222

- An end-of-chat question asked from Code Mode (Left, Approve) now stays on Switchboard after the turn ends, until it is answered. Before, the chat showed as done and an update reload could close the question
- A typed prompt that shares almost no words with its chat's topic gets a hint to file it as its own chat with todo_add
- A container chat no longer stops on Claude's "trust this folder" screen before its first message: starting one marks the folder trusted in the container sign-in folder too, by the same rules as a chat on the Mac

## 0.21.221

- Learn's contradiction probe no longer flags two notes that say the same thing (a memory note and its wiki page, say). Old verdicts are judged again once

## 0.21.220

- A chat waiting on a permission prompt now holds an update reload too, the same way an open question does (up to 30 minutes)

## 0.21.219

- An update reload no longer kills a chat waiting on a question: a live chat in the window with an open question holds the reload for up to 30 minutes. The Approve question holds nothing, since chats can sit on it for hours

## 0.21.218

- A worktree merge undone because the worktree changed during its checks no longer wipes edits main made meanwhile (the 0.21.215 bump was lost this way); an auto merge queued at chat end is skipped once auto merge is off

## 0.21.217

- New look, Ion Glass: glass panels with a crisp edge and small corner marks, one cyan accent, numbered sections, big light numbers on stat tiles and lane heads, and a fainter grid. A light version for daylight follows the system or VS Code theme. The status bar no longer moves, pages fade in once only when motion is allowed, and a red or yellow state also shows a word or a mark
- Memory map has second brain panels: a stats strip (notes, links, places, how many name their chat, how many need a look, unproven), notes per day over 30 days, the newest rules learned from corrections with the chat that wrote them, the newest vault pages and vault log lines, and a Latest strip. Hide panels tucks them away. A note with no modified line takes its file date
- Clearer words across pages. Now's lanes read Needs you and Working, and stopped items fold under Up next as Stopped (N). Ship says "No changes on main" with the worktree count, and a change over 500 files asks for a check before merging but can still merge. Usage says "new this week" or "more than 10x", and status bar meters say how much of the weekly or 5 hour limit is used
- A to-do chat is named with the same title as its Plan row, short title first, without the "(from chat ...)" note or the "On or after" date
- Research chat titles drop the wrapper text around a prompt, fallback chat titles drop filler words, and MiroFish reports get a real title
- Unused code removed
- Worktree auto merges no longer fail and undo on a busy machine because of a strict redaction speed test

## 0.21.216

- Same code as 0.21.215. The worktree merge-undo fix meant for this build was undone by a flaky test before packaging; it ships in a later version

## 0.21.215

- Smart select no longer turns off aar or humanizer when a chat starts. Every chat calls them at close-out; with aar off, the Skill call failed and chats retried it two or three times. 0.21.213 carried this fix from a worktree and 0.21.214 left it out, so the aar and humanizer fix ships here

## 0.21.214

- Learn no longer marks a memory note unproven when its claim cuts a term with a glob or a {a,b} list (`fit-of-the-day-*`): the cut term now matches the start of the longer source word
## Unreleased

- A typed prompt that shares almost no words with its chat's name and first prompt (8+ words, close-out and resume prompts skipped) gets a hint to file it with todo_add as its own chat; calibrated on 368 replayed follow-ups, where it fired on 68, mostly real new tasks

## 0.21.212

- Ship shows a running worktree merge as it happens: the current step, how many worktrees are done, a timer and a bar; the worktree being merged reads Merging now, and the repo row reads Merging 1 of 2. The list refreshes every tick while a merge runs, not once a minute
- Auto merge queues every worktree whose chat has ended, not only ones this window saw end, so leftovers from before a reload or a failed try merge too
- A merge reads each worktree for clashes before running the repo's checks, so a run where every worktree clashes takes seconds, not a full test run
- A worktree that keeps failing to merge is retried after 10 minutes, then 20, 40, up to 160

## 0.21.211

- Worktree auto merge no longer keeps every parallel worktree over the release files: a CHANGELOG.md clash keeps both entries, and a package.json clash on the version line alone takes the higher version

## 0.21.210

- Live shows a Local model row while Ollama holds a model in RAM: name, size, unload time
- Chats whose terminal came back after a window reload (an update reload, say) start again in the same terminal with --resume and their model and effort, once they are not mid-turn: Switchboard's Terminal view and typing were empty and off for them

## 0.21.209

- Auth0 is a gated bundle like aws-core: off in a new chat until a prompt says "auth0" (Smart select), or tool_on turns it on

## 0.21.208

- New model watch: after each Claude Code update Switchboard asks each alias (haiku, sonnet, opus, fable, and any new family the CLI names) which model it runs. A changed id runs Check health and starts a Models update chat: `claude doctor`, the model-bench skill, role picks applied, and Auto's base model per role saved to ~/.claude/switchboard/model-watch.json. Auto uses those bases from the next chat on
- Settings > Models > Update models runs the same check by hand and shows what each alias runs and when it was checked
- New chat, To-do and role model menus list a new alias family as soon as the watch finds it
- Help lists Loops and Sync, and the To-do sync line says when a project has no origin remote to sync to

## 0.21.207

- Sign-ins: a "Claude in containers" row under AI sign-ins. Sign in runs claude auth login in a throwaway container bound to the container login folder, opens the claude.ai page in Chrome and takes the code in a box, so container chats need no /login in their own terminal (works from the phone too). After it, container chats skip Claude's first-run theme screen
- New chat split: each ask card has its own loop picker (Auto picks per ask, a pick by hand is kept), and each chat from a split is told the other asks and that it does only its own (splitNote in web/lib/split-plan.ts). A Goal, Timer or Proactive picked by hand keeps the message whole
- Settings: the rules button reads Re-sync rules, sync's off button reads Turn off sync (tooltip: your files stay as they are), and the Sync row and account card say it syncs every 15 minutes

## 0.21.206

- In a container: chats always run on Switchboard's own container config (passed with --override-config), never the repo's devcontainer.json. The 0.21.195 key scan missed build, dockerFile and context and could be fooled by an escaped key name; a repo with its own config now gets a notice that it is not used
- In a container: npx starts the devcontainer CLI with --prefix on Switchboard's container folder, so a CLI the repo ships in node_modules, or the repo's .npmrc, can no longer run on the Mac

## 0.21.205

- Smart select picks Code Mode per chat: a first message that needs Claude in Chrome or computer use (signed-in Chrome, a Chrome profile, scrolling an Instagram feed, "code mode off") starts the chat with Code Mode off in its own settings, kept on resume and handoff. "code mode on" keeps it on. Code Mode chats are told to hand a Chrome step to a new chat with todo_add

## 0.21.204

- New chat: every option has a small i button with a short card (Does, For, Note) in place of long hover titles. Escape closes an open card first. The text lives in web/lib/new-chat-info.ts, and a test keeps each line short

## 0.21.203

- MiroFish Set up writes LLM_MODEL_NAME=qwen3-mirofish: sb-pilot's local tier moved from gemma3:12b (no tool calls, 8.1 GB loaded, about 4 tok/s) to qwen3 4b instruct (tool calls for OASIS actions, 3.9 GB, about 17 tok/s on the M2)

## Unreleased

- Chats whose terminal came back after a window reload (an update reload, say) start again in the same terminal with --resume and their model and effort, once they are not mid-turn: Switchboard's Terminal view and typing were empty and off for them
## 0.21.203

- Screen tab: click the terminal (or focus it and press Enter) to type straight into it, keys and pastes included; F6 hands the keyboard back. A pasted block keeps its line breaks instead of sending each line
- Screen tab keys: Backspace and Shift-Tab join the row, and More keys adds New line, Delete, Home, End, Page up and down and Ctrl-A, B, D, E, G, K, L, O, R, T, U and W
- Windows: Screen typing works. The check for claude or codex in the terminal used ps and a tty, so every key was refused; it now walks the shell's process tree. The screen is parsed wide and shown as wide as it is drawn, since Windows has no stty to give the real size

## 0.21.202

- Set up no longer installs skills that went unused for a month or repeat others: ten from emilkowalski/skills (animate, apple-design and emil-design-eng stay), minimalist-ui and industrial-brutalist-ui, caveman and find-skills
- Kit skills gsap-greensock, hover-interactions, page-transitions, scroll-animations and e2e-testing are gone; design and browser-test picks no longer turn them on
- Kit text fixes from a prompt audit: extract-static-html picks its strategy itself instead of stopping twice to ask, dead file and skill links are out, accessibility cites the right WCAG numbers, deep-research gives each researcher about 15 calls, taste-design writes no em dashes and loops only when reduced motion is off, web-design-guidelines reviews the diff instead of asking, Jev runs as /claude-x-jev <task>
- Role files: plain skill names (no anthropic-skills: prefix), qa answers to the lead and drops the Switchboard-only 380px check

## 0.21.201

- Windows: Learn finds the kit file a self-improve run changed when the run did not name it, so its card shows instead of "target not found in claude-mods"
- Screenshot links in a chat's outputs also work for paths with a short-name part such as RUNNER~1
- Backups: `snapshot.mjs save --reason` and memory-fix's reasons.txt are back; a kit sync had dropped them after 0.21.199's merge
- Windows CI: the remaining test failures were test setup (8.3 temp paths, USERPROFILE, file modes, POSIX-only commands, a 5 s timeout on the first ask-server spawn), fixed in the tests

## 0.21.200

- Advisor: New chat and To-do Start have an Advisor select (Fable, Opus, Sonnet) that starts Claude with `--advisor`, so the chat's model consults a stronger one at key moments. Only advisors ranked at or above the picked model are listed; Auto never picks one. Claude only

## 0.21.199

- In a container: a chat container with no claude in it is also removed once it has run 15 minutes, so one whose chat ended before a window reload, or ran under 30 s, no longer stays running
- repo-rules 0.2.13: a prose write (.md, .mdx, .txt) under the repos, Documents/Research or Claude's memory that reads as AI-written gets a note listing the tells to fix. The write is never held. The detector is avoid-ai-writing (MIT), vendored in the mod
- repo-rules 0.2.14: the Codex guard copy now copies the detector's vendor folder with register.ts, so repo-rules loads for Codex chats

## 0.21.198

- In a container: a running container chat now shows as running on the board, and the message box reaches it. Switchboard reads the session files claude writes in there and asks Docker which of them still run, at most every 10 s and only when container chats exist. Messages are typed into the chat's terminal, since no mods run inside the container

## 0.21.197

- In a container: a chat's container is removed (docker rm -f) once claude in it exits, on SessionEnd or Approve. Switchboard checks the running containers every 30 s and only removes one where it saw claude run, so a container that is still starting stays
- hub_recall seed lines show each note's date (modified, else mtime)

## 0.21.196

- In a container: a repo with no .devcontainer folder no longer stops at a devcontainer-lock.json error (Switchboard's own container config skips the lockfile; a repo's own lockfile still pins its features), and git works in there (the repo shows as root-owned, so git refused it). git config stays read-only inside

## 0.21.195

- In a container: a repo devcontainer.json that sets initializeCommand, runArgs, privileged, capAdd, securityOpt, mounts, workspaceMount, dockerComposeFile or ports is skipped for Switchboard's default container, with a notice, since the chat runs with permissions bypassed

## 0.21.194

- New chat: In a container runs a Claude chat inside the repo's devcontainer through Docker, or a Node 22 one Switchboard keeps outside the repo. Each chat folder gets its own container, the chat shows on the board as usual, and it runs with permissions bypassed since the container is the guard. Git hooks and git config in there are copies, so nothing it writes there runs on the Mac. Needs Docker running; the first container chat asks for /login once

## 0.21.193

- New chat: a Claude chat whose task reads as code work (fix, build, add, a UI change) starts in its own worktree even when nothing else runs in the project, like Cursor and Conductor; To-do runs with code items do too. Settings > Chats > Code chats in their own worktree turns it off; New chat can untick it per chat

## 0.21.192

- Home: chats waiting on your review (finished, or asking to be approved) sit at the top of Needs you, oldest wait first

## 0.21.191

- Account menu at the foot of the rail (a header icon on phones): Sign in with GitHub, Sync now, Turn off sync, the installed version and one Update button (Check for updates, Reload once a newer release is in). The same Updates row sits in Settings, Installed and About; the palette's Check for updates still prompts as before
- Updates: a check while another window holds it reads that window's install and offers Reload, instead of doing nothing
- Help: a short "How Switchboard works" dialog from the rail or the account menu
- Simple view: plain words on held Approve ("Not checked yet. Still needed: ..."), one status per chat card (Waiting on you, Working, Stuck, Done), AI sign-ins only, General and Sign-ins tabs, no dev server chip; Coder view keeps the precise text
- A disabled Approve says why in its tooltip and to screen readers
- Nav: the same page names at every width (Research and Workbench, not Reports and Bench); 44 px targets on touch screens
- Coder view: `?` lists shortcuts, `g` then a letter jumps to a page, `n` starts a chat, a skip link jumps past the rail; Find adds Check for updates, Sign in, Commit, Push and Open diff; the Git panel shows the git command each button runs; the chat view shows session id, cwd, model and cost, click to copy
- Usage: Cache read and Cache write instead of Reread and Saved to cache

## 0.21.190

- New chat: the model title gets 5 s instead of 20 s; a slower answer gives the goal's first words, so a busy Mac no longer holds the terminal back for the title

## 0.21.189

- New chat: the loop picker starts on Auto, which picks Turn, Goal, Timer or Proactive from the message and says why before Start (Timer takes its interval from "every 2 h"). Smart select logs the pick and any mode chosen by hand over it, and switches Auto's pick once another mode has clearly held up better for that kind of task
- Loop picker: hovering or focusing Auto, Turn, Goal, Timer or Proactive shows what it is for, when it stops and an example, in New chat and on the chat page

## 0.21.188

- Review notes: on a finished chat's Changes diff, tap a line (or Enter on it), write a note and Send to chat; the chat gets "Review note on file:line" with the line's text. Removed lines give the old file's line number

## 0.21.187

- New chat: the title, the model pick and the tool pick now run at the same time before the terminal opens, so a chat starts after the slowest of the three calls instead of all three in a row
- Map: the court draws at 15 fps while the page has no focus (typing in another window or in the terminal beside the panel) and 30 fps when it has focus; drag, zoom and hover still draw at once

## 0.21.186

- Windows: Commit, Discard and Push in the Git panel found no picked files, because the repo-relative check resolved its placeholder root to a drive path
- Windows: the hook forwarder checks window pids with process.kill(pid, 0) instead of one PowerShell per pid, which ran past the hook's 1.5 s exit
- Windows: screenshot paths with drive letters and backslashes show in the chat view; bare commands resolve to C:\dir\cmd.exe, not mixed separators; Learn finds kit targets and the memory graph labels ~/.claude/CLAUDE.md
- Release workflow: pnpm 12 installs again (esbuild builds allowed in pnpm-workspace.yaml), Windows checks out with LF, and the tests that assumed macOS or POSIX paths, modes and tools are platform-correct

## 0.21.185

- Stuck notes: a quiet subagent's note waits for the lead's turn to end too, so a subagent that finished by then sends none

## 0.21.184

- Stuck notes: a quiet job with nothing to stop waits for the lead's turn to end before its note is sent, and the sample then checks the job again. Claude Code holds a plugin prompt until the turn ends, so a note sent mid-turn reached the chat up to 2 h later, after the job had ended with exit 0
- A job also counts as ended when its output file ends with "[exited with code N]", and the lead's Stop drops subagent jobs its transcript says ended

## 0.21.183

- Rules audit: two kit rules that lived only in the prompt now have hooks. repo-rules refuses `pkill -f` (it matches other chats' processes) and System Events keystrokes (they land in the window the user is typing in). done-check holds a lead reply that has an em dash or a commit message attribution trailer (Co-Authored-By, Generated with Claude Code), Codex chats included

## 0.21.182

- Reply style: with a name set, chat replies are written in ASD-STE100 Simplified Technical English (short sentences, one fact per sentence, common words except exact technical names, active voice). The aide tone stays, and files, code and commits are untouched

## 0.21.181

- Loop picker: the chat page and New chat get one Loop control with the four kinds from Anthropic's loop engineering post. Turn does the task and waits. Goal is Run indefinitely with an optional "Done when" that the goal skill turns into the goal file and its Check; limits and the gate moved under it. Timer repeats a prompt of your own every 10 min, 30 min, 1 h, 3 h or daily (up to 12 times), and a custom prompt fires even with no open tasks. Proactive starts a Claude chat that makes a cloud routine with /schedule, which runs with this Mac off; See routines opens claude.ai/code/routines
- The Run indefinitely switch, Set limits and the Check back menu are gone from the chat head; the map yard tag reads "goal" and "timer 3/12", the flow view "timer every 30 min 3/12", the chat card "Goal loop"

## 0.21.180

- Worktree merges get past clashes: when a worktree's work does not apply over edits in the main checkout, each file is merged three-way from where the worktree started. It lands only when no file has both sides changing the same lines, then the repo checks run as before and a failure puts main's files back byte for byte. Otherwise the worktree stays and the note names the files ("both changed the same lines in README.md") instead of "patch failed". Renames, mode changes, binaries and links still wait for you

## 0.21.179

- Sync across computers: Settings, Sync signs in with GitHub (VS Code's own sign-in) and keeps Claude memory notes, the vault, Jev presets and Switchboard's settings the same on every computer through a private `switchboard-sync` repo in your account. Memory is matched by each project's git remote, so a Mac and a Windows path share notes. Nothing is deleted on a first sync, a new or recreated repo, or when a project's folder changes; files both computers edited are merged (notes) or kept in `~/.claude/switchboard/backups/sync/` (settings). A public repo of that name is refused
- Updates itself: a push to main with a new version publishes a GitHub release (tests on Linux, macOS and Windows; Windows does not block yet). Each window checks a minute after start and every 6 hours, installs a newer VSIX after a SHA-256 check from GitHub's download hosts only, and asks before reloading. It also pulls claude-mods when that repo has no local edits. Off with `agentVisualizer.autoUpdate`; Switchboard: Check for updates runs it by hand
- Windows: claude, codex, npm and pnpm shims start through `cmd.exe` with cross-spawn's escaping (a user's text can no longer break out); the browser app, process checks and a new chat with no editor window work without lsof, ps or osascript; Windows paths show by their file names; `pnpm dev` and `dev:demo` set their env the same way on every OS
- Bundled mods: bash-approve refuses Windows deletes of a drive root, the home folder or Documents\GitHub in cmd, PowerShell and Git Bash forms, plus format, Clear-Disk and diskpart; done-check, usage-meter, account-guard, side-pane, chat-wait, repo-rules and phone-mode handle Windows paths, USERPROFILE, cmd.exe and the py launcher

## 0.21.178

- Phone alerts cover finished Claude chats too, not only Codex: a push goes out when a chat asks its closing question, or when it is done without asking; none follows your Approve
- A closing question Switchboard refuses (no aar yet) no longer marks the chat as waiting on you or notifies
- The rules no longer tell chats to send their own phone push
- Less memory: an open view drops the usage history between its five-minute reads (about 18 MB a window); before, only a window with no view open did

## 0.21.177

- Less CPU: the pixel map draws 30 times a second instead of 60; dragging and zooming keep the screen's rate
- The browser app reads transcripts only once something opens its event stream

## 0.21.176

- Skill copies stay current without Set up: half a minute after a window starts, Codex's copies (`~/.agents/skills`) and Switchboard's bundled skills are refreshed in the background, by one window. None is added, and an edited copy stays

## 0.21.175

- Memory page: the Back / Agents / Code / Memory bar stays when you switch between Map and Notebook; before, the switch left its place empty

## 0.21.174

- Workbench and research chats that changed something now end with the adjust skill's finish steps (aar, standup, Approve question); one that changed nothing still ends without them
- AWS Sign in runs `aws sso login` for a single sign-on profile; `aws login` refuses those. Such a profile gets no 12 hour session or heads-up, and the map no longer counts it as a problem when signed out

## 0.21.173

- Less CPU: an unchanged repo costs one git call instead of 16 each time the changes panel refreshes, and every window shares one ps, lsof, pgrep, sysctl and tailscale read
- Less memory: Codex transcript tails and the usage history no longer stay in memory between reads
- A window watches transcript folders instead of checking every file each second; a full check runs every 10 s
- One hook process per event instead of two: hook.js v14 also posts to the browser app, and the app's own entries come out of settings.json and Codex's hooks.json
- The browser app no longer crashes when a page closes before the window answers
- A hidden Switchboard view stops its animations, timers and once-a-minute memory read
- Chats idle for three hours, with nothing running or owed, get one notice per window with the memory they hold: Suspend (resume it from History), Close or Not now
- Now board: lanes lose a stray divider, padding and right border, and cards fill the lane; the memory notebook shared its class names and now has its own
- Plan page: a memory hold's dot is red, as on the Now board; every other hold stays yellow
- Set up refreshes a Codex skill copy (`~/.agents/skills`) that nobody edited when Claude's changed; before, it only added missing ones. An edited copy stays
- Codex's tool map says how to list and message chats, so a Codex chat no longer takes its own subagents for every busy chat

## 0.21.172

- A subagent's answer to the closing question never approves or sends back its chat; before, it approved one that was waiting on you, idle or done. approve.log says "a subagent asked it"

## 0.21.171

- An Approve or Send back whose hook a busy window missed is read from the chat's transcript once its turn is over; answers from before the window started, or with anything typed after them, are left alone

## 0.21.170

- A new chat no longer starts the playwright and scrapling servers (about 130 MB and 70 MB each): they go on when the first message asks for them, or with `tool_on`, which points to agent-browser until the chat's next start
- Autopilot waits to start the next to-do while the Mac is short of memory and many chats are open (8 at a warning, 4 when critical); the to-do list says so
- Idle chats use far less CPU: the bundled usage-meter 0.6.13 and side-pane 0.1.4 back off after a quiet minute
- A done chat's tab no longer stays because a For you line names a file like page.tsx

## 0.21.169

- Chrome tabs a chat opens (through `$BROWSER` or Claude in Chrome) close once it finishes, ends, or gets the answer to the question that named the page (macOS). A tab you are looking at, one a question or a For you step needs, and one you took to another site stay
- The setting is now "Stop dev servers and close tabs when a chat ends"; off turns both off

## 0.21.168

- Workbench: a Codex chat is refused a patch outside the Workbench folder until the change is logged, as Claude chats already were (bundled repo-rules 0.2.8)

## 0.21.167

- To-do: a chat you approved no longer gets missed suggestions when Jev's score lands after Approve, and any it left are cleared

## 0.21.166

- An Approve is taken even when the hub never saw the question open (its hook timed out) or it was asked through Switchboard's own ask tool; before, it was refused as "the chat is still working". Open tasks and running subagents still refuse

## 0.21.165

- Learn starts no run in a window that still has to reload into a newer Switchboard, so an old build no longer saves notes where no chat loads them
- Chats waiting for a Learn review are kept across a reload

## 0.21.164

- Research: Ask more on a saved report adds the new answer to the same file, with its sources merged in
- Research folders: make, rename and delete them, move reports by menu, and see folders, reports and the open one in three panes
- Smart organize sorts reports into folders, with Undo; new reports file themselves (a switch turns that off)
- Two reports saved at the same moment with the same name no longer overwrite each other
- Bundled mods: usage-meter 0.6.12 (hub_recall asks the window that started last, then older ones)
- Chats in Code Mode are no longer refused when the Mac is loaded: Switchboard's hooks get 10 s instead of 2 (existing installs are raised on activation), still exit 1.5 s after they start, and read only window files

## 0.21.163

- A Workbench undo that stops halfway can be run again without forcing, and shows as failed until then
- adjust refuses token files (.netrc, .npmrc and the like) and secrets folders

## 0.21.162

- Much less lag: the 27 MB usage cache moved out of the folder that every window, hook, mod and the browser app parsed over and over
- Ended Codex chats in temp folders are no longer archived again every 15 s by every window
- A reloaded window reads only new transcript lines instead of two weeks of them (about 4 GB)
- The panel gets only the fields that changed instead of the whole 1.3 MB state
- A window that is not focused reads git, servers and to-do lists once a minute; the Ship list and other projects' lists are read once a minute everywhere
- The shipped check on to-do items matches each item once per release note, and looks once a minute
- The Usage page's records leave memory ten minutes after the last visit
- Bundled mods: chat-wait 0.2.7 (asks for the few fields it reads)
- A late pick never brings an older chat's terminal back up

## 0.21.161

- Workbench: research that changes things. A report can list Actions, each with Apply and Skip; Apply starts a chat that checks the change still fits this device, makes it and proves it
- The Workbench page lists suggested changes and every change made outside a project, with its check and Undo, which shows what it will run first and stops when the file has newer edits
- New chat has a Workbench switch, and the map's Research island a Change it button
- New kit skill adjust: backs up, logs, checks and undoes each change; undoable ones run, the rest asks first, root commands are handed over
- Bundled mods: repo-rules 0.2.7 (a Workbench chat's edit needs a logged change), chat-wait 0.2.7, usage-meter 0.6.11
- A chat whose hook a busy window missed reads what its terminal shows within half a minute, in every window: idle, working, done or waiting for you
- Clicking a chat's terminal opens that chat on every Switchboard page not in use, and picking a chat on a page brings up its terminal
- A done chat still running stays on the Chats page
- A late request score no longer leaves an ended chat listed as working

## 0.21.160

- A web-fetch agent ends when its call returns, follow-up messages included: no more "has been quiet" notes about a finished one, and its chat settles at its Stop instead of showing as working for up to an hour

## 0.21.159

- A waiting question stays on the hub while Code Mode runs or polls code
- Results and answers of calls made by Code Mode show in the chat view and live panel
- Remote Control reads as off and refuses to turn on while Code Mode is on
- Bundled mods: done-check 0.1.12, tab-close 0.1.5, usage-meter 0.6.10

## 0.21.158

- Deep research with background researchers saves its report: a researcher that returns no longer resets the run
- A background agent that returns mid-turn closes its lane in the live panel
- A saved research report opens without its file header
- Bundled rules: work done after Finish here also goes into the aar, and the standup is reprinted

## 0.21.157

- hub_recall ranks by how rare each word is, reads the whole note instead of its name and description, and shows the lines that match
- hub_recall and hub_ask wait long enough for a slow answer (2 seconds cut every hub_ask off), say when nothing answered in time, and recall works from a folder no window holds
- A note with `status: unproven` ranks lower, says so in recall, stays out of MEMORY.md, and is a health issue after 14 days; recall also says when a project note is over 90 days old
- Memory health lists notes naming files that moved or were deleted, with the new place when there is one

## 0.21.156

- A to-do item whose text starts with "On or after" or "Not before" and a future date (2026-11-30) waits for that day; auto-start leaves it until then

## 0.21.155

- Learn's aar on a worktree or subfolder chat reads and saves notes in the main checkout's memory, the folder Claude loads there, instead of one no chat reads
- Bundled rules: "To-do later" on the Left question calls nothing; the standup's Left lines fill the Suggested tray

## 0.21.154

- Smart select also covers Claude Code's own heavy tools (Artifact, Workflow, ScheduleWakeup, ReportFindings, SendFeedback) and MCP servers: built-ins start off and go on when the first message needs them, servers go off when it clearly does not
- tool_on turns one on for the chat's next start and says how to use it until then; a chat's Tools card lists them, and Settings, Installed has the Always on, Auto and Never switch for each
- A smart pick mid chat no longer drops the chat's Run indefinitely, budget or check-back settings

## 0.21.153

- Usage page: Claude and Codex side by side, with tokens by kind, list-price cost, cache savings, plan limits and a cost chart per day, over today, 7 or 30 days, then by model, project and role, and the costliest chats
- Codex runs count: their limits and daily totals are read from the Codex account every 10 minutes, and role runs leave a record without showing up as chats
- Codex first, a switch under Models: an engineer or qa start goes to Codex while Codex has more of its week left than Claude, unless the brief says why it needs Claude
- Token, cost and spend numbers left the Plan stats, the Today card and the Now page's Jev tile; the limit meters in the status bar open Usage

## 0.21.152

- Clearing a merged worktree copies its git-ignored files (env files, local settings) to `.git/switchboard-merged` first, and leaves the worktree if the copy fails

## 0.21.151

- Ship lists every repo with uncommitted or unpushed work, and the worktrees under it, with or without a chat open; pick any of them to commit, push or merge
- Ship has a Worktrees card: merge one, merge all that are ready, or merge one when its chat ends, with the last result shown in every window
- A worktree merges on its own about 2 minutes after its chat ends, with a switch per repo on Ship; off there also stops the merge on Approve
- Worktrees merge into whichever branch the repo is on, and every label names it; if the repo moved to another branch since, the old branch's commits stay out
- Git buttons other than push and pull request wait while a worktree merge runs its checks

## 0.21.150

- Run indefinitely rounds that touch UI build a Safe and an Explore version behind a toggle, test both with crowd-ab and a MiroFish sim, keep the winner and log it in .switchboard/design-rounds.md
- Design library ships SOURCES.md, a list of inspiration sites the Explore version draws from (library stamp local-3)

## 0.21.149

- Research chats close on their own, as approved, after 10 idle minutes with nothing waiting; ask a follow-up before then to keep one open
- The Research window's tab is titled Research and opens on the research reports, and the window has its own slate color instead of a project's

## 0.21.148

- Merge back also skips renamed files and files with non-ASCII names that main already holds the same, instead of calling them a clash

## 0.21.147

- Kit rules: the code review qa pass goes to qa-codex by default, and one engineer part on disjoint files goes to engineer-codex, so Codex usage stops sitting idle

## 0.21.146

- Approving a chat that ran in a worktree merges its work into main as uncommitted changes once the chat ends; the band above the Approve question says so
- Merge into main pressed while a worktree chat waits on you queues the merge instead of refusing
- Merge back and Merge all skip files main already holds byte for byte, so a worktree copied in by hand merges and goes away instead of being kept as a clash

## 0.21.145

- hub_recall scores 1-2 letter query words ("a", "in", "do") as whole words only, so notes with many aliases stop outranking the note a question names

## 0.21.144

- Every map theme has its own cast: Neon Harbor (Harbor Boss, Netrunner, Bug Hunter, Tagger, Info Broker, Dock Mech, Hawker, Courier) and Orbital Fleet (Captain, Flight Engineer, Safety Officer, Holo Designer, Science Officer, Deck Chief, Comms Officer, Cadet) no longer borrow the Journey to the West characters
- Lantern Sea is its own world: Harbor Master, Lamp Smith, Night Watch, Lantern Painter, Stargazer, Ferryman, Koi Spirit and Firefly Child, drawn as anime ink characters with their own work moves and live lantern light
- Theme menu: Journey West (Pilgrim Road) and Dragon Palace sit under one Journey to the West group, same cast in two looks; arrow keys open the menu from the button
- Lantern Sea figures bake at half the canvas cost, so a busy map no longer rebakes every frame

## 0.21.143

- Screen tab now shows in the VS Code Switchboard panel, read only; it reads the chat's terminal from this window or whichever window holds it
- Terminal / Text toggle on the Screen tab, kept per browser; Text wraps the screen at a reading size and drops box drawing, keeping every word
- Screen readers get the readable text
- Research reports are named by the local day, not the UTC one

## 0.21.142

- Research page: every window relists the library when any window saves, marks seen or deletes a report, so a report shows in all windows at once
- The browser app no longer shows sample reports on the Research page while its window runs an older Switchboard

## 0.21.141

- Research page in the left rail, in both views: finished reports newest first, read in place, opened on the hub's own data, and deletable (moved to a `.trash` folder)
- Finished research is saved from the hooks in every window, so a report lands even when no Research view is open; the "Research finished" toast shows once for each new report and goes away on its own
- The browser app reads a report's markdown through `/hub/command`

## 0.21.140

- A finished chat no longer sits on Working when cache-keeper pings it, so its window takes the next update reload instead of waiting forever

## 0.21.139

- A project chat's finished research report reaches its project memory even when no Switchboard view is open: the extension folds the events and saves, the view no longer does

## 0.21.138

- Research typed as /deep-research now saves its report to the project memory, even when the run only used Bash and no web tools

## 0.21.137

- Chat terminals start in fullscreen when Controls has the layout on fullscreen, even after Claude Code turned fullscreen off on its own following two early exits

## 0.21.136

- Agents map on a phone: name tags no longer stack on other labels when the court is crowded, and the details sheet opens above the tool belt instead of covering it

## 0.21.135

- Lantern Sea map: the tea garden and armory get smooth drawings like the other ring places: tea bushes with a stone lantern, and a lit tool rack

## 0.21.134

- Lantern Sea map: islands and bridges stay sharp up to max zoom; the court bakes denser, and once zoomed in past it the view rebakes at full density after the zoom settles

## 0.21.133

- Lantern Sea map: each agent is drawn as its own character (Tang Sanzang, Wukong, Erlang Shen, Nezha, Guanyin, Sha Wujing, Bajie, pilgrim) with its own prop and work move, plus live light: fire wheels, a third-eye scan, a spinning staff trail, willow dew and halos

## 0.21.132

- Worktree cleanup: a chat killed by a window reload (no SessionEnd) keeps its worktree while its progress row lasts, so resuming it no longer fails with "folder is gone"; only a chat that ended cleanly takes the 2 minute fast path

## 0.21.131

- Research chats (Research switch, board Research desk, moved offers) start in the window that has ~/Documents/Research open, opening one if needed, so their Research tab fills
- The Research tab opens on its own only for Research-space chats; a project chat's research shows inline under the chat on its Chats page
- The Research panel keeps every chat's searches and sources from the moment the page loads, so a panel opened later is not empty
- A project chat's finished research report is saved to that project's Claude memory as a research note

## 0.21.130

- Learn and self-improve: a role or skill counts as a new version only after 30 approved held-out results; self-improve reruns enough times that 30 passes are reachable at 80%

## 0.21.129

- Agents map: a new theme, Lantern Sea, drawn as smooth illustrated art instead of pixels. Night islands on a moonlit sea, lantern keepers at lit desks whose lamp pulses with the chat's state, a shape per state in each bubble (dots, pause, check, cross, bang), and sky lanterns that rise when a chat finishes. Picked by Kenneth over Painted Diorama and Low-poly Calm after crowd A/B
- Map themes: the belt's Theme item opens a picker to choose any theme, with its colors and a line about it; it no longer only cycles
- Map themes: each theme now restyles the labels, plates, legend, top bar and side panel in its own colors and font, and has its own finish celebration (peach petals, rising bubbles, neon sparks, a star burst, sky lanterns)
- Map art kits can draw high resolution, smooth art: a kit sets res and smooth, and can redraw figures, badges, bubbles, desks, landmarks, gates and places through new optional hooks; the pixel themes look the same
- Abyss is now the Dragon Palace: a Journey to the West undersea court with its own palette, art and sea cast (Ao Guang, Turtle Chancellor, Dragon Princess, Patrol Yaksha, Crab General, Carp Spirit, Shrimp Soldier; Wukong stays as engineer).

## 0.21.128

- New chat's Pick tools shows the same Jev pick a chat gets at start, not only keyword picks
- Auto pick: the role label Jev call no longer reads every saved key from the Keychain first (a cold read stalled new chats about 4 s); jev.py looks up its own key

## 0.21.127

- Live: source checks in Results fold their sources behind "Show N sources". Phone status bar hides the Codex meters unless they are near the limit, so the meters no longer run under Keep awake
- Merge back: a worktree chat's band (in the open chat) and the Git card fold its work into main even when it is uncommitted, the same way as Merge all: checks first, undone if they break, nothing committed or pushed. It waits while the chat runs, says so for a worktree outside .claude/worktrees, and keeps a worktree that holds a nested git repo instead of deleting it (Merge all and the automatic merge too). Its chat card shows Worktree, not merged
- Smart select: a new Claude chat asks Jev once which plugins and skills its first message needs and turns the rest off for that chat; core plugins, keyword picks and Always on stay, Never stays off, and a slow or failed Jev keeps today's set. The chat's note lists what is off so it can call tool_on
- Settings, Installed: Smart select per tool sets each tool to Always on, Auto or Never, with Jev's last reason ("needed, 91% sure"). Picked by Kenneth after crowd A/B and a MiroFish run
- Clean up: about 95 unused imports and locals removed across the extension and web, and an import cycle through idle.ts broken

## 0.21.126

- Pages: Live, Plan, Ship and the Map's Code mode reworked; each opens with a row of key numbers, and every page has a one-line subtitle under its title
- Live: one column with tabs Running, Results, Reports and Smart, each with a count; Running lists only runs still going, a stalled MiroFish run sits at the top of Results with Dismiss
- Plan: two columns with Today and Jev in a side rail on wide screens, status tabs and project chips on phones; every done line names its project and projects with nothing queued fold into one line
- Ship: pick any chat, grouped by project, to see its uncommitted files, commits ahead, PR, CI and the next step; on phones the list folds behind Switch chat
- Code map: starts on a list of parts ranked by recent changes (Graph one click away), says how long ago each part changed in words, and uses "used by / uses" throughout
- Shell: pages sit in a centred column with even spacing, and the status bar no longer covers the last row. Picked by Kenneth after crowd A/B and a MiroFish run

## 0.21.125

- Updates: a window holds its update reload while one of its own chats is mid-turn. VS Code drops a reloading window's terminals after a minute, so a slow reload (85 s on 2026-11-22) killed busy chats
- Resume: a chat a reload dropped from every list resumes in the folder its transcript names, instead of "That chat's folder is gone"

## 0.21.124

- To-do: ticking a chat's Release, Merge back, Ship or Publish item also ticks that chat's missed asks that share a distinctive word with it; to-do run prompts never become missed asks and old ones are cleared
- To-do shipped check: reads tracked CHANGELOG.md files one folder down (extension/CHANGELOG.md, never vendor or node_modules), sends at most 1500 characters of new notes per look, and remembers the commits and release lines it has seen across reloads, saved only after the check succeeds

## 0.21.123

- Kit: the designer role, like qa, ends with its full Report again when a hook makes it reply after the Report, so the lead never gets a "report stands" stub

## 0.21.122

- Agents map: two new themes, Orbital Fleet (planets on station decks, nebula, warp lanes, a ringed gas giant) and Neon Harbor (rooftop platforms, a synthwave grid and skyline, light rails); Orbital Fleet is the new default and the belt's Theme item cycles all four. Picked by Kenneth after crowd A/B
- Themes are now a system: a skin names an art kit (web/components/switchboard/art) whose hooks redraw islands, halls, bridges, realms, sky and motion; adding a theme is a skin file plus a kit file
- Realm labels take their theme's realm colors

## 0.21.121

- Research tabs close when their chat ends, and any whose chat has not been live for 2 minutes; a Research tab left from before a VS Code reload no longer sits there blank
- The Research tracker moved from Now to Ship, above Changes

## 0.21.120

- Code map: lines into or out of one part land at spread points with one fixed arrowhead size, corners rounded, thinner strokes; links back to an earlier column are dashed; links keep 12 px clear of every box
- Code map: hover counts sit at the end of each link by the box it touches, so they no longer stack mid-route
- Code map: a part with no README reads as the file other parts import most ("hook.ts: ...") instead of a nested folder blurb such as a bench fixture; a part with no blurb lists its files
- Code map: a repo with no imports between parts lays out as a grid, not one tall column

## 0.21.119

- To-do no longer feeds itself: a to-do chat's own run prompt ("Switchboard to-do, in this order: ...") and other Switchboard prompts (handoff, resume, usage limit, pipeline seeds) no longer count as your asks, so they are never suggested back as missed work. Rows already nested this way heal on the next load and take their real item text and title
- Suggestions that repeat work finished in the last week are dropped instead of shown
- A to-do chat that reaches Done has its own items checked against its report: covered ones are ticked, the rest stay as Stopped instead of vanishing
- To-do rows show what they wait on: "Waits on X" (jumps to that row), "Running in X" (only while that chat is live) and "From X"; chat cards show "To-do N" for a to-do run and "→ N to To-do" for lines a chat left. Picked over a rail layout by crowd A/B
- Terminal: the wait band says "Waiting on X to finish, then this to-do runs" and "Sends N lines to To-do" (chat-wait 0.2.6); the to-do band says "left by X" (todo-band 0.2.3)
- Agents map: new Abyss Station theme (undersea station, domes, kelp, bubbles, sonar ping for needs you, submarine arrival), now the default; the belt's Theme button switches to Journey West and remembers it
- Journey West upgrade: sun and moon, mountain range and cloud sea, 4-frame walk, idle breathing, somersault-cloud arrival, lamp light on working desks, needs-you ripple, staff and lanterns at the council hall, 600 ms day/night fade
- Map speed: layout is cached, so a state update costs about 0.4 ms instead of 180 to 340 ms; no per-frame blur or pattern rebuilds; ambient motion holds still on a quiet board. Stuck and Needs you colors are further apart, and belt tips stay on screen on a phone
- Phone popup: type your email and Send link opens a draft in your mail app with your Tailscale device link and the steps; the address stays in that panel

## 0.21.118

- Merge all worktrees: a Git card button folds every worktree with no running chat into the main checkout as uncommitted changes (committed and uncommitted work alike), then removes it. The repo's typecheck and test scripts run first and after each one; a worktree that breaks them, or clashes with main, is undone and kept. One that changes while its checks run, or gains a chat (open Codex terminals count), is undone and kept too. The patch and the worktree's gitignored files (not node_modules or build output) are copied to .git/switchboard-merged before the folder goes. One run per repo at a time across windows. Never commits or pushes
- Merge worktrees automatically (gear, on by default): runs Merge all after 15 minutes with no new chat in the repo, once per quiet spell in any window, with a notice saying what went in and what stayed

## 0.21.117

- Home shows a Research tracker while any chat does web research: which chat it is for, who is searching (the chat or its researcher), what it is reading, and your ask, with Open research and Chat buttons
- Fewer false "Move it to Research?" offers: asks about the Research panel, tab or tracker, and "what is going on", no longer count as research (usage-meter 0.6.6)

## 0.21.116

- Split asks on New chat splits again: the message is cut into numbered pieces and Haiku only groups piece numbers, so each ask keeps your own words and comes back in 6 to 8 s; the deadline is 20 s (25 s in the editor and from the browser or phone). The pre-check also catches "1. ... 2. ..." on one line, "also" after a break or comma, and "Second"/"Third"

## 0.21.115

- Memory note panel: notes render Markdown, the panel scrolls back to the top when you open another note, and the close button stays pinned while you scroll

## 0.21.114

- Research opens as a VS Code tab beside the chat instead of a floating always-on-top window
- Research also opens on any web search or fetch from a chat in ~/Documents/Research

## 0.21.113

- Agent drawer: opens on one plain sentence about what the agent did and how it went, then fact chips, How it went (Changed, Checked, Still open), what it was asked, files, and every tool call folded under Details
- Outputs: opens on an In short card (Needs you first, a one-line headline, chips colored only for a problem); reports are readable cards with their real status; the transcript folds tool calls into one row
- Live page is a scoreboard: a headline sentence, a crowd board with labelled vote bars and a verdict in plain words, a MiroFish board with a round ring and elapsed time, then reports with their takeaway. Smart select and Source check stay on the page. The old Live cards are gone
- Next to-do hold: when the next to-do can't start (a to-do chat waiting on another chat, the usage limit, a failed start, paused autopilot), Plan says why under Auto-run and Now says it under the first Up next item, instead of "starts by itself"

## 0.21.112

- Research window: when a chat starts deep-research, /deep-research or a researcher makes its first web call, a compact always-on-top window shows the run live: the question, state and clock, searches, sources by site and researcher, researcher lanes and the cited answer. Opens once per chat; after you close it, it can come back for that chat after 30 min
- Set up installs the founder plugin (emotixco/claude-skills-founder): /pricing-strategy, /pitch-deck, /go-to-market and 11 more. It starts off like marketing-skills; a chat naming pricing strategy, a pitch deck, fundraising or go-to-market turns it on

## 0.21.111

- Status bar: Keep awake, Call me and the Phone button no longer push the page sideways. It happened at 380px on every page (the Memory map included) and from 761 to about 1290 with the side rail. When the bar runs out of room the Ship chip shortens first (never under 64px, so "Push N" stays readable), then the usage meters swipe sideways with a fade on the cut edge; the toggles keep their size. The meters strip is a Tab stop only while some meters are hidden

## 0.21.110

- Memory: the cluster map is back as the only map (Kenneth's pick after crowd-ab: Constellations won every run over Comets). The comet world, beams, strikes and level labels are gone. One Switchboard cluster instead of two (a lowercase memory folder now joins its project), projects with no notes left out, rings sit round each cluster with its name on top, click a project name to open it, no note names cluttering the map at rest, the whole map fits on screen, a shorter legend, and the note panel and legend no longer show the map through them. A project's panel says "Project" instead of "Projects in Shared"
- Terminal layout C (pane first), picked after crowd-ab: with the side pane open only the to-do row stays above the prompt and the pane gains Smart (ponytail, model, why, roles) and Cache sections; without a pane one row carries Smart button, to-do, ponytail and cache. One style: dim labels, plain values, bold only on To-do N and Smart, color only on role names and status. New role palette, one hex set for both themes (codex roles share their base role's). side-pane 0.1.2, smart-select 0.1.4, todo-band 0.2.2, cache-keeper 0.1.1 (its row now stacks with other mods' rows), role-rows 0.3.2

## 0.21.109

- Memory: comets. Each project is a glowing comet head over a dark world, higher the longer since it changed; recent projects strike the world, new links pulse along one string per project pair, and heads level up (lvl 1 to 4) with notes and links. Darker than before (mean brightness about 9 on desktop, under 11 on phones), draws nothing while idle between 15 s bursts, no leak when leaving and coming back, projects with chats but no notes left out, future dates clamped
- Smart select: model, effort, ponytail level, subagent role and model, and question answers are smart picks with a reason, logged in ~/.claude/switchboard/smart-picks.jsonl (mods write per-chat files in smart-picks.d) and scored against how each chat ended; a pick that keeps doing better for a kind of task takes over, never below a role's floor. Live page section, Smart pick mark on question options, "Smart:" reason line. Backfilled from past chats (848 rows, questions grouped into 8 kinds); per-chat pick files untouched for 60 days are skipped
- smart-select 0.1.2 (new mod): picks the ponytail level per task, never overrides a level set by hand (a typed /ponytail included, even before the first pick) until /smart, never fights another chat over the shared level; one-line Smart row that hides on short terminals
- side-pane 0.1.0 (new mod): a pane beside the chat with what waits on you, running agents with their full task, Claude and Codex usage bars, smart picks and the mods that are on; /side opens or closes it, /side mods shows the list. Docks beside the chat from 110 columns; while it is open the rows above the prompt hide. Picked by crowd-ab (persona panel 84%) over three other layouts
- role-rows 0.3.1, todo-band 0.2.1: fold to fit short terminals and stack with other mods' rows instead of hiding them
- usage-meter 0.6.5: logs each subagent's role and model pick and its escalations for Smart select
- Codex usage meters stay on the bar after their window resets (reading 0%) instead of disappearing until the next Codex chat
- Codex parity: context7 over stdio for Codex, and code-simplifier, auth0, aws-core, bland, i-have-adhd and marketing-skills set up for Codex too

## 0.21.108

- account-guard 0.1.11: an aws call whose output has one of the CLI's own signed-out error lines (session expired, ExpiredToken, no credentials, SSO token errors; a log line that only shares a phrase does not count) gets a note: skip AWS-only reads (prod logs, status probes) and list them as skipped, ask the user to sign in only when the task needs AWS (a deploy or an asked-for change)
- Memory: the upgraded 3D map is the default (Kenneth's pick over the 2D star map). Projects spread into their own glowing clusters with the name above, brighter links that hold up at any zoom, a "!" badge on notes that need a look, pick to focus and glide, slow idle orbit on desktop only. It draws only while something moves, lays out once and remembers it, and on phones uses fewer stars, at most 8 names and 1.5x sharpness. Notebook stays the second tab; the 2D star map is gone
- Faster on phones and other devices: the proxy sends only the hub state fields that changed (about 207 KB down to about 2 KB per update), the court map runs at 30 fps and 1.5x sharpness on touch screens, and the app loads as split modules so 3D, terminal and map code load only when opened (first load 631 KB to 233 KB of script, about 5.3 s to 3.3 s to interactive on a throttled phone)

## 0.21.107

- Memory: a new star map is the default (projects as glowing clusters, labels that never overlap, pick a note to focus it and read it in a side panel), with a Notebook tab for reading notes and their links. Picked by crowd-ab and MiroFish over the flat map, an upgraded 3D graph and three other maps. The old 3D graph stays at ?mem=3d; ?big=1 loads 120 demo notes
- Same state everywhere: one rule decides working, waiting, stuck, needs you and done for every page (Now, Chats, Map, Plan counts, orbits, switcher). Only the window that runs a chat decides if it is stuck, so the VS Code panel, the web hub and the phone agree; a done or idle chat never shows Stuck
- Auto pick shows its reason in New chat and To-do Start ("Auto: sonnet · medium, small change"), from the same rules the extension uses (pick-run.ts). Rules tuned on 150 real prompts: 10 wrong picks down to 1
- Clearer screens: New chat keeps the main controls and tucks the rest under More options with plain labels; Screen and outputs button; Simple home puts Needs you first on a phone; first run asks without a preselected choice; every Now card names all five stations; the New chat button no longer covers content; one needs-you count; Plan shows the To-do first with Today collapsed; Map gets plain subtitles; Settings grouped into Chats, Notices, Windows and phone, Advanced
- role-rows 0.2.0: subagent rows under the prompt draw as a tree grouped by role, like the workflow progress tree, so every role stays in view; finished agents fold into one line before a running one is ever dropped
- repo-rules 0.2.5: Codex chats write and respect the same file claims as Claude chats
- usage-meter 0.6.1: the picker rule fixes above
- source-check: retries and a Bing fallback when DuckDuckGo throttles; GDELT news coverage and ClaimReview fact-check signals

## 0.21.106

- usage-meter 0.6.3: a subagent round that qa or the gate sent back reruns one model step above its auto pick (up to opus), instead of waiting three rounds for the learned escalation. Sent back means the last round was not clean, qa since found problems, or the new brief carries the gate's failure

## 0.21.104

- Auto pick per task: each new chat, To-do run and subagent gets a model, effort, ultrathink and ultracode picked from the task, with a one-line reason; your own pick always wins. xhigh, max, fable and ultracode are only picked while 5h usage is under 60%, else one level lower and the reason says so
- Model and effort picker (Auto, low to max, xhigh included, Ultracode) on New chat, To-do Start and the deep-research box; Settings > Models: "Auto pick per task" switch, old effort "Auto" renamed "Model default"
- Chat message row: Effort select and a sticky Ultracode switch per chat; picking an effort no longer changes the default for new chats
- Simple view by default for new users, Coder view switch in Settings and at the foot of the rail; plain names, fewer pages and settings in Simple
- Home: setup checklist above the ask box until setup is done, then the ask box first with Needs you, Working and Done today; empty states name the next step
- Research mode: Research switch in New chat runs the chat in ~/Documents/Research with its own memory and no aar, standup or Approve gate; a chat that looks like research offers to move; hub_recall takes scope research
- Now: every Working card has a stations track (Research, Build, Gate, Review, Your call) with round chips and a Verified badge; Done split into merged, approved and stopped
- To-do: one Decide inbox (Accept, Decline, Snooze), Running, Queue by project and Waiting with reasons; status chips with counts, collapsible sections, Move up and down on touch, short titles, Start again for stopped items, Needs your OK items, model and effort on Start
- To-do logic: stale suggestions close when their source is done or committed (Sonnet check), duplicates checked against the last 7 days, start dates
- Screen tab: a chat's live terminal in the app, colored on desktop and fit to width on phones, secrets masked; typing only when switchboard.screenTyping is on in this Mac's settings
- Live: Source check section showing source-check runs, each source with a band, score bar and reasons
- Mods: role-rows (one aligned colored line per subagent), repo-rules file claims (one chat writes a file at a time), done-check and repo-rules skip the Research folder, role colors in agent files
- qa reviews blind: the brief carries the task, checks and diff, not the engineer's report
- Site fixes: Your moves count, Chats detail column, phone gaps and 44px targets, map labels and counts, copy

## 0.21.103

- Phone: the floating New chat button steps aside while you scroll down and comes back when you scroll up, so it no longer covers what you are reading

## 0.21.102

- Phone: Settings > Models no longer scrolls sideways; the Settings tabs sit in one row that scrolls; switches, tabs and link pills are easier to tap
- Phone: Ship's Create pull request, Open on GitHub and Undo last commit are full-size buttons
- Phone: the New chat button clears the status bar and tab bar
- Phone: picking a chat lands on its details with a Back to chats button; the chat header wraps instead of cutting off Terminal and Outputs; small controls on Chats are 44px on touch
- Now on a phone: the "N need you" chip shows once Your call has scrolled out of view

## 0.21.101

- Sweep review chats open the Approve dialog for you when their review is done (switchboard sweep tool, offer_approve), instead of telling you where to click; only your Yes approves
- Approve is greyed out with its reason on every Approve button, the Chats view included
- New chat: the box takes focus when it opens, and Esc closes it
- Settings search: each result names its pane on its own line; Pause near the limit reads on its own and shows %
- Now on a phone: a sticky "N need you" chip jumps to the next card that needs you
- Map on touch: places and zoom buttons are at least 44px and the buttons no longer cover labels; a near miss picks the closest place
- Plan's Yesterday row: one chip per number, wrapping on a phone without running off the card
- Ship: one Push button instead of three; Keep awake and Call me show when they are on
- Demo: stops asking for /hub/state once it is clearly a demo, and no longer flashes "Only works inside VS Code" on load
- Code map columns say how far they are from the entry instead of Layer 2, Layer 3
- Reload markers older than 20 seconds are cleared on the next reload instead of piling up

## 0.21.100

- Memory 3D view (?mem=3d): a tap picks the dot under your finger after a zoom, instead of a bigger dot nearby or a hidden one; first load names only the projects, with room between labels; on a phone the details sheet takes at most 40% of the screen and the Health chips hide while a note is open, so the graph keeps more height

## 0.21.99

- Approve says why it is held: when a chat still has open tasks, live subagents or is still working, its Approve button is greyed out with the reason next to it, instead of a click that silently does nothing
- A to-do you start leaves Up next and shows in Cooking with its full title
- On a phone the Your call lane shows 3 cards and a Show more row
- Memory map: clicking a dot picks it; Fit centres the whole map; Fit, Close details and Esc clear a Health highlight; the 3D view has zoom and fit buttons too

## 0.21.98

- Now is a pass board by default: Your call (questions, approvals, stuck items, each with its button), Cooking (each chat with its stage chips, its own cost and time, and a red Stuck row with Fix), Up next and Done today. On a phone Up next and Done today fold to one count row. The old page is at ?layout=classic
- Map > Memory is a flat cluster map by default: one cluster per project plus Shared, a fixed layout that does not drift, labels that do not flicker, hover or pick dims the rest, zoom buttons and + / - / 0, light and dark. A Health list names broken links, contradictions and other issues; clicking one opens the note. The calmer 3D view is at ?mem=3d; the old spinning glow view is gone
- The Map's Jev pavilion says when a Crowd A/B run stopped
- crowd-ab names a winner only when Jev agrees in both option orders and the haiku panel agrees (checked on two rounds of screens with a known better side: 7 of 8 right, no wrong winners); MiroFish is for written doubts, not the verdict

## 0.21.97

- Nothing stays stuck: a handoff whose fresh chat never posts gives up after 30 minutes and leaves the old chat in the list; Approve on a chat waiting on you closes it (a live question or permission prompt is never killed) and a close that fails is retried, then a notice says to close it by hand
- MiroFish and Crowd A/B cards say Stalled (no progress for 30 minutes) or Stopped (no new ratings for 5 minutes) with a Dismiss button instead of Running forever; a dismissed sim still gets its report, and a stopped run comes back if new ratings arrive
- Two VS Code windows no longer overwrite each other's saved usage retries and open questions, and an answered question never comes back; two windows never start or save the same MiroFish report twice
- A usage-limit retry saved without its folder finds it from the chat's transcript instead of being dropped
- Settings: search finds every block (Sweep, Set up, Export kit, API keys, sign in, spend, health); the Chats pane is split into Usage limits, Notices, Phone, Permissions, Upkeep, Look and Windows; usage-limit and notice wording matches what they do; Pause near the limit keeps your value; Codex pickers are greyed out with a link when Codex is not installed; the Roles heading sits above the role pickers
- Now shows Stuck on stuck chats; Plan's Up next skips the item already running; Now, Plan, the Map header and the Council count needs you, working and done today the same way
- Map: Usage opens a Usage and limits dialog; Esc after jumping to a card fits the board again; the Cast legend no longer covers the tool belt; the Night button says what it does; Code search dims non-matches and keeps layers, links and counts right
- Phone: room under the last row for the New chat button, 32px tap targets on small controls, answer options wrap instead of running off screen
- Run indefinitely's tooltip says "No limit set" when it has no hours, cost or gate
- New layouts to try, the current ones stay the default: Now as a pass board (?layout=line) or a list with a detail pane (?layout=focus); Memory as a flat cluster map (?mem=a) or a calm 3D view (?mem=b), both following the light or dark theme with a Health list

## 0.21.96

- Phone viewing over Tailscale keeps working when a `tailscale status` read hangs or fails: Switchboard keeps the last tailnet name instead of dropping it (which refused the phone with a 403), and while it has no name it tries again every 10 seconds
- Own worktree chats start in a worktree Switchboard makes itself (git worktree add) instead of claude --worktree, so Claude Code's worktree guard stops refusing ordinary shell commands in them
- A chat's worktree is removed on its own once its branch is merged into main or its pull request is merged, right after its chat ends; every project is checked, not only ones with an open chat, and a lock left by an ended chat no longer blocks removal. Uncommitted or unmerged work is never removed
- A chat's worktree is removed only after its chat has been gone for 2 minutes, so a brief hiccup never pulls the folder out from under a running chat
- Two unused settings (agentVisualizer.eventLogPath, agentVisualizer.autoOpen) are gone

## 0.21.95

- Live page is tidier: a MiroFish section (status beside agent activity, then a report reader with the list on the left and the picked report on the right) and a Crowd A/B section (votes beside the newest ratings); everything stacks on a phone
- MiroFish reports come out in English: Switchboard asks MiroFish for English, and reports already saved in Chinese get an English copy (<simId>.en.md) made once in the background, shown as translated from Chinese. A failed translation waits 10 minutes before the next try
- Chinese agent posts in the activity feed show in English a few at a time
- Switchboard checks once more right before asking for a report, so two windows do not start the same one

## 0.21.94

- MiroFish card shows its stage as a three step tracker (Rounds, Report, Saved) with one plain line on what is happening now: running round 7 of 10, writing the report, finished and saved, or what went wrong
- Switchboard makes sure every finished sim gets a report: two minutes after the rounds end with no report, it ends the idle runner and asks MiroFish to write one; a stalled or failed report is redone, at most 3 tries 5 minutes apart, then the card asks you to look
- Finished reports are saved in ~/.claude/switchboard/mirofish and shown on the Live page: the newest in full, older ones open in VS Code

## 0.21.93

- New Live page in the sidebar (and the phone tab bar) for MiroFish sims and crowd-ab runs, side by side, with a count of runs still going; the cards left Plan. With nothing running it says so
- Feeds show the newest 12 agent actions and persona ratings
- Open MiroFish works: it starts MiroFish's web app when it is down (found from the running backend, npm looked up even when VS Code was opened from the Dock) and opens the running sim's page; a problem shows instead of a dead tab. Mac only, like other links

## 0.21.92

- MiroFish card shows a live feed of the newest agent actions (who posted, commented or liked, on which platform, and what they wrote) while the rounds run
- New Crowd A/B card on the Plan tab follows a crowd-ab run live: ratings in so far, running vote share per option, no-preference count and the newest persona ratings, for Jev runs and the haiku panel alike; the map's Jev pavilion shows the count while it runs
- crowd-ab tags its items with the option label and a call id, so the card names options and joins the pilot to the main run

## 0.21.91

- Chat notices (done, question, stuck, paused, AWS sign-in) go to the Mac or Windows notification center by default and fade on their own; Settings > Chats > Chat notices can add a VS Code pop-up (gone after about 10 seconds once VS Code has focus) or a status bar line instead. An old "Pop-up notices" on still reads as VS Code pop-up
- VS Code pop-ups move to the top right by default, out of the way of the terminal and chat input; Settings > Chats > Where pop-ups show picks top right, bottom left or bottom right, and a pick from VS Code's own bell menu sticks
- Switchboard pop-ups are shorter: no "Switchboard:" prefix (VS Code already names the source), one line, cut at 140 characters; status bar notices get a bell icon

## 0.21.87

- Design library in Tools has All and None, like the other groups; with a search typed they act on the matching looks only

## 0.21.86

- Worktrees left behind after a window reload, or by a chat that moved into one after it started, are now found on disk and removed after 10 idle minutes when their branch is already in the main checkout and nothing is uncommitted

## 0.21.85

- Set up installs the ui-sdk skill from vercel-labs/ui (UI SDK: keyboard, focus, popups, drag and drop and ARIA as behaviors for React, Vue, Svelte, Solid and web components), for Claude and Codex
- Designer and engineer kits name ui-sdk for those behaviors, and pin a page with no build step to jsDelivr @ui-sdk/web@<version>, never the unpinned ui-sdk.dev/web.js; credited in Settings, the README and both NOTICE files
- A chat started or handed off in a project with @ui-sdk/* in package.json (root or web, app, frontend, client, site or ui) is told to invoke the ui-sdk skill and name it in UI briefs; without it a smoke run hand-rolled role= markup, with it the run built from ui-sdk components and passed the agent test

## 0.21.84

- Second untangle pass: unused code and test-only exports removed, one isRecord and readPal, isTempDir imported from its own module

## 0.21.83

- Hub message cases for sweep, dev servers and sign-ins live with their own panel parts
- Web: Next 16.4.5 (fixes GHSA-mfr8-8qww-v76h and GHSA-vc7v-qv4w-wrv8)

## 0.21.82

- Set up installs the untangle-codebase skill (caldoai/skills, MIT): /untangle-codebase lists hidden links, needless links and surplus in a repo, then fixes them
- Untangle pass, no behavior change: hub-panel split into state, sweep, dev, sign-ins and Codex parts; one kit path; shared deadline and JSON read helpers; one to-do fetch
- Web: shared dialog, flash, storage, frame-loop and duration helpers; orbit views in one folder; unused Sheet and skin registry removed
- Contract tests tie the standup and Approve text to the kit rules and the hook rule copies to setup and uninstall

## 0.21.80

- A worktree kept by Merge back is removed once no chat has run in it for 10 minutes, if its branch is merged and the tree is clean (no force); case twins count as one folder
- Denied card note puts the reason in parentheses; the Auto permissions hint says a classifier blocks risky actions beyond the task and asks after 3 blocks in a row
- Demo shows a worktree chat with Merge back and the new card notes

## 0.21.79

- Own worktree: a Claude chat started in a project that already has a live chat can run in its own git worktree (ticked by default); the Git panel gets Merge back, which merges the branch into the main checkout, never pushes, and keeps the worktree while a chat still runs in it
- Settings, Claude chat permissions: Bypass, Ask or Auto (Claude Code's classifier mode, no prompts; a classifier blocks risky actions beyond what the chat was asked)
- Cards note context compactions, denied tool calls and loaded rule files (PostCompact, PermissionDenied, InstructionsLoaded hooks); TaskCompleted ticks the task list
- Path-scoped kit rules: rules for some files only install to ~/.claude/rules and load when a chat touches a match; Codex keeps them inline

## 0.21.78

- To-do suggestions keep any imperative, not only lines that start with a listed verb ("Debounce the save", "Re-run the chain", "Also wire the map"); lines that read as a status report ("X still says...", "Your list is empty...", "The saved list could...") are dropped
- Repos with no open chat get their to-do cleanup written to the local list too (no push); the next sync carries it

## 0.21.77

- Two open windows no longer share a title bar color: when a saved color clashes with another open window, the later one moves to a free color

## 0.21.76

- To-do shows every listed repo that has work, not just this window's project and those with a chat; other repos are read from their local list (no fetch, never auto-started)

## 0.21.75

- To-do panel redesigned: every project with work on one page, your own steps first, then Running, Queue and an add box, then suggestions with Add, Dismiss and Add all; a "N suggested" link in each project title jumps to them; done items sit in a "done this week" fold with Undo
- Suggestions take only real action lines (a verb and a target, after any "Label:" or "Before ...," lead-in); status remarks, fragments and steps addressed to you are dropped, and old ones are cleared on the next read
- Your typed questions and complaints no longer turn into "missed" to-do items
- An item whose words match a recent commit or a CHANGELOG line is ticked as shipped, with the commit shown and Undo; Put back keeps it open for good
- Left lines keep their full text instead of stopping at 160 characters; "can't" in a line no longer marks it blocked
- Test and temp folders (~/.cache, tmp) no longer show up as to-do projects
- Panel controls get 44px touch targets on phones

## 0.21.74

- Every chat that finishes now updates the Source Control commit box, even when it already holds text: the new message goes on top and what was there (earlier chats, your own words, a box kept from before a reload) stays below as bullets

## 0.21.73

- A chat that runs the real Chrome app headless now has that browser stopped when the chat ends, like Playwright and Chrome for Testing; a leftover one caught link clicks from other apps, so links opened nothing

## 0.21.72

- Codex chats follow `/goal` too: the hub finds the goal file from the chat folder up, its Check is the gate, the done line alone cannot end the run while it fails, and the round names the goal file (Codex writes it under its `CODEX_THREAD_ID`)
- A handoff to a fresh chat copies the old chat's goal file to the new one, so Run indefinitely keeps working toward the same goal; a Codex handoff note names the goal file for the new chat to copy
- Run indefinitely for Codex: a new turn that lands while the gate still runs gets its round on a later poll instead of being dropped
- Run indefinitely ask rule says to ask every question up front in one round, then decide; it used to say only "decide yourself" while the up-front round was still open

## 0.21.71

- `/goal <spec>` kit skill: writes how each function must work, what done looks like and a Check command to `.switchboard/goals/<chat id>.md`; asks every open question up front under Run indefinitely, as it goes in a normal chat
- Run indefinitely follows a chat's goal file: each round works toward it, and its Check line is the gate (a hub gate still wins) and the done line cannot end the run while it fails, so the run ends when the goal holds; goal files and the Check use the project root

## 0.21.70

- Run indefinitely for Codex chats honours the time cap and gate: the gate runs in the background, a pass or a spent cap ends the run with the reason and usage, a failing gate's redacted tail goes into the next round
- Undo says which files it skipped (outside your home folder), as a notice and under the snapshot in History
- Send back is recorded: the answer to "Approve this chat as finished?" counts onto the chat's History row, and the daily trend counts real send backs (rows from before keep the old guess)
- Codex chats' limits form hides the cost cap (Codex reports no cost) and says to use hours or a gate
- Undo's "before undo" snapshot keeps the skipped paths, so History still lists them after a refresh
- The map shows a chat's Run indefinitely limits and check-back quietly: a short line in its courtyard tag ("4h $5 gate · back 3/12") and the full one under the chat in a part's list of changers ("limit 4h / $5, gate · check back 30m 3/12")

## 0.21.69

- Run indefinitely budgets and gates: optional time cap, cost cap and gate command; the gate passing or a cap reached ends the run with the reason, and a failing gate's output tail goes into the next round
- Goal budget card, check-back (10, 30 or 60 minutes, at most 12), and Refine now on the chat card
- Undo points: `snapshot.mjs` (aar skill) and Learn copy kit, rules, agent and memory files to `~/.claude/switchboard/snapshots/` before editing them; History lists them with Undo, which snapshots the current state first
- Check health and Fix safe ones in Settings (hook server, hub port, kit, mods, claude and codex on PATH, MCP config)
- Daily summary and Today card show yesterday's chats, cost, approved and sent back with arrows against the day before and last week
- Saved pipelines: Save as pipeline from a stages run, seed a new Advanced chat from one; the stages skill reads a seeded run
- `.switchboard/` is excluded in git worktrees too (the exclude file comes from `git rev-parse --git-path`)
- Run indefinitely now ends with a notice naming the reason and the usage (cost and hours)
- discuss: Codex runs with `--sandbox read-only`, so the read-only discussion cannot change files
- usage-meter 0.5.2 (bundled): model-learn.json is reread and merged before each write, so two chats finishing together no longer drop an entry

## 0.21.68

- Hook forwarder v12: Bash is no longer auto-allowed in a chat running in default or plan mode, or while Ask before actions is on; before, Switchboard's hook allowed every Bash call, so those prompts never showed
- bash-approve 0.1.3 (bundled): turns a Bash ask into an allow only in acceptEdits, auto, dontAsk or bypassPermissions mode
- done-check 0.1.8 (bundled): python and node one-liners that write files count as edits; reads and writes outside the repo do not
- model-bench: role runs are sandboxed (Codex workspace-write, Claude acceptEdits with the Bash sandbox), so a bench agent cannot write outside its run folder

## 0.21.67

- Set up now installs done-check and bash-approve, which the rules already promised: a fresh machine gets the finish hold and the Bash guard (bash-approve still honors Ask before actions)
- Every repo Switchboard lists gets `.switchboard/` in .git/info/exclude, not only Advanced mode projects
- Codex chats get the phone push from Switchboard when they finish, and the Codex tool map says to skip the push step and that request_user_input is a fallback taking title and options
- ask-server comment lists the Codex tools correctly
- ask-server takes the Codex thread id from each call before CODEX_THREAD_ID, so a server started from inside another Codex shell files questions under the right chat
- done-check 0.1.6 (claude-mods, bundled): files written by shell commands (redirects, tee, cp/mv, sed -i, apply_patch) count as edits; writes outside the repo or under .switchboard/ do not; hook-refused calls are neither edits nor checks; a turn that launched background agents is waiting; a chat that edited and checked but stops without the aar, standup and Approve question is held once to finish (main chat only); the hold cap counts per prompt; Windows paths and Codex patch moves and async asks are read right

## 0.21.66

- Run indefinitely switch moved out of the Tools popover into the chat header, next to Terminal, so it is always in view; hover it for the status line

## 0.21.65

- Codex questions go through Switchboard's ask tool (Codex only allows request_user_input in Plan mode): shown on the card and phone, answered there, and an Approve answer closes the chat like Claude's. The ask server reads the Codex thread id from the MCP call and skips Codex's own dialog, which declined under the bypass flags
- Codex chats keep Switchboard's title (saved in codex-titles.json), and their terminal ties to the chat by first message, not display name, so Approve closes it again
- Codex chats get what Claude chats get at start: persona, accounts and tools notes, the to-do env, and New chat's Wait on
- Run indefinitely works on Codex chats: the next round is typed into the chat's terminal when its turn ends, with the usage-meter's stop rules
- Codex guard hooks (claude-mods kit) also run account-guard, phone-mode, paid-guard and tab-close, and treat the Switchboard ask tool as the question tool

## 0.21.64

- Codex chats get names on the board: Codex's own thread title, else the first real message (the AGENTS.md and environment injections are skipped)
- Codex closing question: an "Approve" answer to request_user_input closes the chat and its terminal, read from the rollout since Codex fires no hook for it (plain and exec code mode)
- Ended Codex chats leave the board: archived once their terminal exits, or after 2h quiet with no running terminal; a resumed one comes back
- ~/.codex/AGENTS.md ends with a Codex tool map (request_user_input, spawn_agent, skills under ~/.agents/skills), so Codex asks the Approve question with its own tool
- Rules sync keeps a newer rules copy even when its text matches

## 0.21.63

- Codex chats: Approve closes the terminal and the message box types into it after a window reload too; the tie now falls back to the saved terminal memo, as Claude chats do

## 0.21.62

- Closing question gate: no longer looks for the standup text. Claude Code leaves some assistant text out of the transcript (the standup printed just before the question among them), so 0.21.61 refused a chat that had done both. The aar check stays

## 0.21.61

- Closing question gate: a chat that changed files and asks "Approve this chat as finished?" before it ran the aar and printed a standup with For you and Left gets the question refused, with "Run the aar skill and print the standup (done, for you, left, risks) before the Approve question." Only the turn since the last typed prompt counts; chats that edited nothing skip it

## 0.21.60

- New chat, Related: links, filler words (please, sure, these, ask questions...) and the project's own name no longer count toward a match; a 28-day replay showed every 0.2 hit on typed prompts came from them

## 0.21.59

- model-bench: role runs skip prompts, so they now get only the Claude and Codex sign-in variables; other tokens, keys, passwords and AWS variables are left out of their environment
- Codex meters stay after the Codex chat goes quiet: the last Codex limits are kept in ~/.claude/switchboard/codex-limits.json until their window resets, apart from Claude's kept limits and never in a pause decision
- Codex guard hooks (claude-mods kit): the installed copy in ~/.codex/switchboard-guard rebuilds itself on its next call when a file in the repo is newer, so mod edits reach Codex without rerunning setup

## 0.21.58

- Codex usage meter: Codex chats feed "Codex 5h" and "Codex week" meters from the rate limits in their rollouts. They stay apart from Claude's: they never pause chats, hold auto-start or Learn, or land in limits.json
- Codex chat model and effort: two Settings rows after Lead effort. Default leaves config.toml in charge; a pick adds -m and -c model_reasoning_effort to new and resumed Codex chats
- Codex guard hooks (claude-mods kit): setup installs a plain JS copy in ~/.codex/switchboard-guard, so the hook runs on any Node and survives the repo moving; if its mods fail to load, a built-in list still refuses the worst commands

## 0.21.57

- Open terminal on a chat with no terminal: a chat whose process is gone (killed with no SessionEnd), or that is no longer listed, moves to History as ended instead of sitting on the board as idle, and the toast says so; resuming it brings it back. A running chat started in a plain terminal is found by its pid, and one in another window is shown there. A Codex chat is only warned about, never archived, since a quiet one may still be open. Before, the button did nothing
- Memory health reports supersede loops (`loops`: groups of notes whose supersedes edges run in a circle), counted in the Memory view's health line
- New kit skill memory-fix: a script applies the safe repairs (MEMORY.md drift, superseded notes to archive/, unambiguous dangling links) with backups in ~/.cache/memory-fix, then lists the issues that need judgment; the aar skill points at it
- Learn automatically: after improve-system, a sleep-time memory consolidation pass (after Letta) reads every project's memory notes and proposes rewrites and merges, never edits. It runs as a headless job with no shell and writes only its proposals file, which Switchboard keeps in ~/.claude/switchboard/consolidate/ and files as one to-do; the memory-fix skill holds its instructions
- aar skill: memory-gold.mjs scores a gold set of hub_recall queries (~/.claude/memory-gold.json, query plus expected note slugs) against the running hub; `--save` before a note merge or archive, `--base` after lists lost hits and exits 1

## 0.21.56

- Run indefinitely: a switch on each Claude chat (chat view, under the message box; a tag on its card). On, the chat gets one prompt to ask all its questions in one round, then audits, fixes and checks in rounds with no more questions, until it ends an answer with `Run indefinitely: done`. The flag is kept in the chat's saved profile and in ~/.claude/switchboard/indefinite.json for the usage-meter mod, and follows a handoff to the fresh chat

## 0.21.55

- Set up registers the Codex ask entry with --codex, and re-registers an older entry that lacks it. Without the flag Codex never had chats_check, chats_wait, hub_ask or hub_recall, so the 0.21.53 wait fix could not work; run Set up once to repair an existing install

## 0.21.54

- Skill routing: chats loaded about 200 skills, past Claude Code's listing budget (1% of context), so most descriptions were dropped and chats could not tell when to use a skill. New chats now start with marketing-skills, aws-core and bland off (about 66k of 111k description chars). Smart turns one on from a goal or first message that names its field (AWS service names, Bland pathways, marketing terms such as SEO, cold email or competitor research), and the tools note names each off bundle so tool_on finds it. Every chat's settings also raise skillListingBudgetFraction to 0.02, written again on resume
- Settings, Installed: the sweep's Needs review list and counts skip records for tools no longer installed or for an older plugin version
## 0.21.53

- A Codex chat can be told to wait on another chat (card link and the Wait for picker): it calls chats_wait through the switchboard MCP, which it has had since 0.21.x. The old refusal said it had none. A new Codex chat still cannot start with waits, since its id is only known once it runs
- Checked the cross-chat edit guard against Codex's PreToolUse format: it already answers hookSpecificOutput with permissionDecision deny, and apply_patch paths (including Move to) are caught, so no change there
- discuss tool and POST /hub/discuss: a chat's AI asks the other one (Claude or Codex) headless and read-only in the chat's folder, a few rounds, ending with Agreed on / Disagreed on lines (discuss.ts)
- Sign in to an AI opens its terminal at the project folder and refuses an AI with no sign-in command; sign-in state is read again when the terminal closes (codex-login.ts)
- New chat AI pick Auto: the project's Jev route preset labels the task with a role (a word table when Jev is unsure or off), code roles go to Codex and the rest to Claude, and a notice says which and why (picker.ts)

## 0.21.52

- qa-codex runs gpt-5.6-luna at high effort: it scored 100% on the qa bench (q1, q3) against 88% for gpt-6-luna@high, with half the tokens. engineer-codex stays on gpt-6-luna@high (99% on t12, t13, p2)

## 0.21.51

- Set up installs the Codex plugin for Claude Code (openai/codex-plugin-cc), so every chat has /codex:rescue, /codex:setup and the codex-cli-runtime skill. Claude only: the Codex mirror skips it

## 0.21.50

- Approve closes chat terminals that came back from a window reload with the warning icon: VS Code restores their name and icon after the open event, so they were taken for user terminals and left open. Each sync now claims them back

## 0.21.49

- Transcripts: one bad line no longer drops the rest of a read; null content blocks and tool calls without input are skipped; a watcher that errors closes and is set up again
- Hook server: refuses a non-loopback Host; uploads that fail answer 500 instead of hanging; bodies are read as bytes, so text split across chunks stays intact
- Changes view says why it cannot read a folder instead of staying on Reading; diff cards keep their open file per chat
- Today: no duplicate row keys; 999,500 tokens reads 1.0M, not 1000K; CI jobs that ended neutral or stale show grey, not failed
- AWS delete refusals match the command, not its text

## 0.21.48

- Role models: the Codex roles (engineer-codex, qa-codex) get a Codex model and a Codex effort pick in Settings, Models, written as -m and -c model_reasoning_effort flags on the role's codex exec line. Default drops the flag so config.toml decides. A Codex pick is not an edit, so kit updates still reach the role and keep it. Before, their row only changed the Sonnet relay's model

## 0.21.47

- To-do without git: two windows writing one list take a lock, so neither loses an item; a window that stalls past the lock's timeout re-reads instead of overwriting
- A To-do chat stays off Remote Control even when writing its settings fails
- Old first-message temp files (a day or more) are swept once per window
- Browser app: a loopback request must also carry a loopback Host; -p/--port no longer swallows the next flag and a bad port says so
- Ship card: a failed commit no longer clears the form on the next good result; branch links escape #; the memory view shows an error instead of hanging; Add tenants no longer reuses a hidden Chrome pick

## 0.21.46

- Ship and Commit record only the files you confirmed; a pre-commit hook's fixes reach the real index, a refused hook leaves staging as it was, and a partial staging on an unpicked file survives
- Discard works on a newly added file; git exiting early no longer throws in the extension host; a failed git status shows an error instead of a partial list
- AWS sign-in keeps the real error when it cannot start; closed Codex terminals are let go
- New chat: Escape, Merge back and Start as one keep edited split asks; the first ask gets focus instead of Start all
- Layout: Agents board zoom (+, -, Fit) and its keys sit in the canvas corner like the Code map's, 44px on touch and shown on phones; Needs you leads the header; the map's title and Find share the mode bar; map details keep Close in view; phone New chat is a pill above the usage strip; tool chip tips show on tap and Tab
- Header New repo removed (New chat's "New GitHub repo..." does it); tabbing the agent list no longer opens each panel; phone mic turns off if recording fails
- Kit rule: each chat writes a plain change note in .switchboard/changes

## 0.21.45

- chat-wait 0.2.2: a waiting chat cannot end its turn while a chat it waits on still works (told to call chats_wait again, up to about three hours; never during a usage pause or limit), and once they finish the stop hands it their reports and ends the link, even when the target closed or handed off
- chat-wait: a target with subagents or shells still running counts as working; one at its Approve question or approved counts as finished clean, so the waiter continues instead of stopping to ask

## 0.21.44

- Approve after a reload: a revived terminal whose old chat ended and now runs a new chat belongs to the new one, so approving the old chat leaves it open

## 0.21.43

- Approve closes chat terminals after a window reload too: each chat terminal is remembered by its shell pid in workspace state, so a revived one keeps its chat and first-seen time (before, it came back unbound and looked newer than the approval)

## 0.21.42

- New chat, Split asks: a message with several unrelated asks shows a split preview on Start (one editable card per ask, Start all or Start as one). Chats from one split share a group. One quick model call, skipped when the text holds a secret; works from the phone through POST /hub/split
- New chat, Related: "Related: <chat>" with Send there when a live chat in the project looks like the same work (TF-IDF, threshold 0.2). On a split card it sends that ask and keeps the rest
- New chat, Wait on: a chip row of live chats; the new chat waits on the ones picked, new repo and clone too
- Map: waiting yards say "Starts after X" or "Waiting on X" in their own tag, split siblings get a cord and "Split with X"; Code view shows the group in a part's chat list

## 0.21.41

- Role models: every role starts on its agent file model; usage-meter no longer forces its own table. Engineer now defaults to Sonnet
- Smart model switch (Settings, Models): a role that redesigns the same component three rounds and still fails moves up one model (Haiku, Sonnet, Opus, Fable) for that component, remembers the fix per project in a memory note, and drops back after 5 clean runs. Debugging never counts. A raised role shows its reason and a Reset in its row
- Advanced mode (Settings, Chats, per project): big tasks run as numbered stage folders in .switchboard/stages (kept out of git) with the new stages skill. The chat card shows the current stage and opens into the list, with Looks good and Redo between stages

## 0.21.40

- Map, Agents: a chat is its AI's realm, lead included. Claude and Codex chats look the same; only work handed to another AI (engineer-codex, helpers) docks a separate realm. Each yard keeps a free slot for its landmark so it never covers a desk
- Map, Agents: tapping an agent opens its details on the map instead of the terminal. Live chats get a reply box (no focus change), a question without choices is answered there, research stays open after it starts, notice rows have Done. Open terminal is still in the panel
- Map, Code: rebuilt as an architecture map. The app's parts in flow order with import links routed around boxes; a part's panel lists what it is, files, connects to and used by, the chats that changed it, the skills, plugins, mods and roles they used, and memory notes that name it

## 0.21.39

- Role models: qa and designer default to Sonnet after the model bench (qa 94% vs Opus 93% at under half the cost; designer 92% vs 88%). Engineer stays on Opus
- model-bench: the judge no longer stalls on an unread stderr pipe, and a stuck judge call retries after 4 min instead of 15

## 0.21.38

- Approve: the closing question answered from Switchboard (phone or panel) is taken again; the tap marked the chat working first, so the Approve was refused and the chat never closed. A refused Approve is also written to ~/.claude/switchboard/approve.log with its reason, so it survives a reload

## 0.21.37

- Memory: notes in a project's memory/archive/ folder are read as superseded history; links to them still resolve, but they never show in the health line (broken links, unlinked, superseded, stale, contradictions). Their own supersedes and contradicts no longer touch live notes
- Smart switch: a plain claude chat started in the wrong project's terminal is checked on its first prompt; when it clearly belongs to another listed project, it closes and starts again in that project's window with the same prompt. Named chats, Codex, slash commands, pasted images and folders outside a listed project stay put; the prompt is also left on the clipboard in case the start fails
- Settings: Test models button in Role models starts a chat that runs the new model-bench skill (each role on every Claude model over hidden-test tasks, suggests the cheapest model within 5 points of the best)

## 0.21.36

- Auth0: a sign-in adopts a hand-added login whose dashboard url names the tenant, so one tenant never shows twice

## 0.21.35

- Auth0: Sign in runs `auth0 login` (device login, page opens in the picked Chrome profile behind the front window); its tenants become saved Auth0 logins with a domain and a Signed in, Expired or Not signed in chip, checked on the AWS cadence. Hand-added logins and emails stay; tenants the CLI drops show Not signed in. The CLI part is one table entry per app, so other apps keep opening their URL
- Auth0: a tenant whose check gets no answer keeps its last status (none for a new one) instead of reading Signed in; one auth0 login runs at a time, and Sign in reads Waiting for Chrome until it ends

## 0.21.34

- AWS account name prefers the account alias, then the company name, then the contact name
- account-guard 0.1.3: also checks commands run inside bash -c, sh -c, zsh -c and eval strings

## 0.21.33

- Accounts: no default anywhere. Make default and the Default chip are gone, any AWS profile can be deleted, and a project picks a specific web login or Not used (old Default picks read as Not used)
- AWS: adding a name that already exists signs in again under it with the new region, so a failed sign-in can be retried; Rename renames the profile in ~/.aws/config (backed up first) and moves its project, Chrome and session picks
- AWS: after a sign-in the account name and email come from AWS (alias or contact name, primary email) when it answers; rows show the profile name, then the email, then account name and id; Set email covers accounts AWS gives none for
- Web logins: an optional email, set when adding or from the row menu, shown under the login name
- AWS: no hidden '*' profile for folders without a pick (the browser '*' fallback stays); an email AWS returns wins over a typed one; Rename refuses a name ~/.aws/credentials already has and moves a typed email kept by name; config backups made in the same second no longer collide

## 0.21.32

- Projects: a folder opened under another case (switchboard vs Switchboard) lists once
- Accounts: AWS is optional per project like a web app (Not used until picked); profile rows lead with the profile name and show the account name beside it; Rename is now Name account
- AWS: signing in again as the same user overwrites instead of stacking copies; a new profile that turns out to be the same login folds into the existing one, and Make default keeps no backup of the same login

## 0.21.31

- Set up installs the new tab-close mod: when a chat or role subagent ends its turn, its agent-browser sessions are closed, and an open Playwright browser, Chrome MCP tab, Scrapling session or Firecrawl browser holds the stop once until the agent closes it
- New chats: when no window has the chat's project open, Switchboard opens one and starts the chat there, instead of in the window you clicked from (not for a folder a move is closing)

## 0.21.30

- Folder moves: a window closes itself when ~/.claude/close-window-for-move names its folder, so the agent-flow to switchboard move only waits for chats in that folder instead of quitting VS Code once every project is quiet

## 0.21.29

- Plan page: the To-do project follows the VS Code window used last, in the browser and phone app too; a hand pick holds until another window gets focus
- To-do: after an add, the box stays under the finger through every update that grows the page above it (new row, chain chips, Running row), and lets go once you scroll or click

## 0.21.28

- New repo: a window open on a parent folder (all of ~/Documents/GitHub) no longer takes the new repo's chat; it waits for the repo's own window, also when the click came from that parent window

## 0.21.27

- Brief: the files another chat holds now read "was editing at chat start (check it is still in ListAgents before waiting on it)", so a chat no longer waits on a holder that already ended

## 0.21.26

- Closing question: while a chat asks "Approve this chat as finished?", Needs you and the chat view show its done-check stamp under the question (green Verified, or red Unverified with what is missing), same as the done cards

## 0.21.25

- Chat view: a Codex chat's Transcript tab labels its replies Codex instead of Claude, and keeps the label after Load earlier

## 0.21.24

- Any VS Code family editor: Switchboard names the editor it runs in (Cursor, Windsurf, Antigravity, VSCodium, Insiders) in its notices, buttons and sign-in pages, finds pending reloads in that editor's extensions folder, and the stuck check knows each editor's helper process
- Without an editor: the browser app serves chats, projects and to-do from its own hub when no editor window is open, starts New chat in tmux or a background Terminal window, and gets hook events from chats in any folder; it hands back to the editor once a window opens
- toolchain skill: reads a repo's manifests (JS/TS, Python, Go, Rust, Swift, Java/Kotlin, Ruby, PHP, .NET, C/C++, Dart/Flutter) and prints its test, lint, typecheck and build commands with the matching ecc-agents reviewer; engineer, qa and the lead use it when a repo's CLAUDE.md names no checks

## 0.21.23

- Approve closes the chat's terminal even when the last turn runs past a minute (done-check hold, aar, standup) or a background job is still tracked: every window closes a Switchboard terminal once its approved chat has exited
- New repo button beside New chat: name the repo, pick Private or Public, say what the chat should do; gh makes the repo, it opens in its own VS Code window and the chat starts there
- Links open in the folder's Chrome profile: hub links, git PR pages and the browser app use the folder's Chrome pick (Sign-ins, else the default) instead of Chrome's last used profile
- Board: Claude realms use their own clay palette, and each AI pavilion stands its landmark (Claude spark, Codex monolith, Jev balance, Gemini spires)

## 0.21.22

- Learn automatically: scheduled improve runs save memory notes too; they write a staged copy of the Switchboard project's memory that is copied back, the same way the aar does
- Research island on the board: click it, type any question, and it starts a Claude chat that runs the deep-research skill on it (always present, like the Jev and Gemini islands)
- harden skill: a /harden skill that runs BLA (bla-agents) to harden a build against AI reverse-engineering before a release; the Ship card's Harden build check already runs it on a throwaway copy

## 0.21.21

- Learn automatically: scheduled aar runs save memory notes again; they edit a copy in ~/.cache/switchboard/learn and Switchboard copies new and changed notes back to the project (headless claude refuses writes under ~/.claude)

## 0.21.20

- To-do redesign: an Autopilot bar on top says what is running, what starts next and why, with a To-do 1, 2, 3 chain; then Only you can do these, For your OK (Approve, Dismiss, Approve all), Running, a numbered Queue with Next and Start now, and the add box
- Auto-run next and Pause per project: Pause holds new starts while running chats finish; a project you never set follows Settings, Auto-start chats
- Auto-start no longer waits for other chats in the project, only for a running to-do chat, and starts the next item when that one is done
- Chats started from the to-do are named "To-do N: ..." and keep it through handoffs; the new todo-band mod shows To-do N, auto, the item and who left it above the prompt, also after a resume or handoff
- Blocked items, items behind your own step and items whose chat stopped show as held, never as Next; a stopped one waits for Start again
- Plan page: an Autopilot card with one lane per project (done, running, next, queued, paused)

## 0.21.19

- Approve closes chat terminals again after a window reload, including ones named "Claude Code: ..."
- New chat: the Project list has New GitHub repo (private unless you pick Public) and Clone from GitHub; Start makes or clones it in ~/Documents/GitHub and opens the chat there, and a failure also goes to your phone

## 0.21.18

- A chat approved through its closing question now exits and its terminal closes at the end of that turn; before, the answer arrived mid-turn and the chat stayed open
- Approving a chat clears the requests Jev had marked as missed for it from Suggested, so the Plan page stops listing work that was already accepted as done
- Now: each Your OK row folds open the chat's changes with their diffs above Approve, Needs you rows carry their project's color, and every Jump or Open chat button names its chat for screen readers

## 0.21.17

- Layout: chat names show in full (the cache warm chip moved to the meta line), project headers wrap on a phone, the tab bar drops the brand so Settings and 3-digit badges fit, orbit labels hold their side and Done has its own corner, Find keeps the version chip, Ship keeps file names, and Code map opens fitted to a narrow width, and on a phone the chat menu keeps a 16px gutter, the orbit turns square, Jarvis and terminal rows no longer push the page sideways and Memory filter chips wrap

## 0.21.16

- Map, Code: big repos open as a folder tree (top level first, open one level at a time), search finds any file and opens its folders, file hits show their folder, dense import lines rest until hover, the legend sits below the map, keys work on open and Esc clears search first; opens on this window's project
- Map, Code data: full folder paths, chat names from Claude's titles instead of raw prompts, the map is cached per 5 minutes, and folders that only hold other projects are skipped
- Map, Agents: Fit frames the court beside an open card and fills a phone, labels stay on stage, counts use chats and say done, Treasury ignores old backup profiles and unset keys, empty pavilions say No chats yet
- Map, Memory: project tags always show, rows and cards name their project, superseded notes are marked and sorted last, health counts filter the list, the graph centres on screen; fake broken links from code spans and archived bench or temp chats are gone
- Headless `claude -p` runs (bench runs) and Remote Control's unused standby session no longer show as chats

## 0.21.15

- Chrome pages open in a default profile (`*` in the browser picks) for folders without a pick of their own, instead of Chrome's last used one
- Chat waits: a wait ends as removed only when you unlink it; links survive a window reload, follow a handoff to the next chat, and a chat at its usage limit still counts as working
- A waiting chat that gets a failure or question asks you with a question card, and repeated waits no longer show as a stuck loop
- A new chat started while its project's window reloads opens in that window
- An update registered after its folder appears, or a stray folder from a failed install, no longer leaves a window on the old version
- Keep awake only trusts its own caffeinate, so a reused pid never shows it on or stops another app's
- History keeps the Verified or Unverified stamp when a chat is approved through the closing question
- The git guard stays on its process markers alone, as in 0.21.12

## 0.21.14

- Code map: the footer hint sits on its own backdrop so it no longer runs over the bottom row

## 0.21.13

- Code map: a big map grows downward to fit the screen width at a readable zoom, scrolls with the wheel, and keeps its changed-by and import lines visible at rest

## 0.21.12

- Maps: Code map hides chat-to-tool lines on big maps until a node is hovered, shows each tool's chat count and opens at a readable zoom; Agents board yards with subagent realms sit next to their window instead of far out
- To-do keeps no hand steps: For you lines stay on the chat card, chats open the page for them, and old Finish up rows are cleared
- The done-check ticks any open item or tray line a chat's work covered, also when the chat ends without Done
- System notices pasted into a turn (idle notices, stopped jobs, quiet subagents) no longer land in the tray
- Usage pause: Resume holds across a window reload and in every other window; auto start, the open-tasks nudge, handoffs and the stuck auto-fix wait while chats are paused, and auto start comes back once the limit resets
- done-check lets a paused chat stop, and cache-keeper sends no pings while paused
- Updates reload a window only after 2 idle minutes (no typing, no Commit or Push running, no open question); Install clicked in a window still reloads it at once
- Open questions survive a reload: they are kept on disk and the ask tool posts again to the same project's window
- Keep Switchboard app running off now holds on every window load; the keeper waits longer each time the app crashes soon after starting
- Ask before actions brings back Bash prompts too; phone mode places one call per question, and the closing Approve question works with phone mode on
- Bundled rules and mod hints read gender neutral

## 0.21.11

- Learn finds the clone as switchboard or agent-flow, so it keeps running after the folder rename

## 0.21.10

- Map cleanup: Agents is the board's name (Celestial Court stays as a subtitle), Back is the one exit in every mode, Esc closes a card first, and + - 0 zoom and fit in Agents, Code and Memory
- Code drops its Code/Work/Both switch for the legend chips, Enter in search opens the first match and an open folder lights its files, and the phone list gets the same chips; Memory fills the screen on open and Rules reads CLAUDE.md files
- Agents strip: Commit lands on the git card and Usage shows both windows in its tip
- A finished update reloads every window by itself, no Reload ready click; terminal chats keep running
- Chats in the temp folder itself (Codex runs in /private/tmp) stay out of the lists, and temp folders leave Connections

## 0.21.9

- New layout: a labelled rail of pages (Now, Chats, Plan, Ship, Settings, Map), a status bar with usage, Keep awake and Call me, and Cmd+K Find; on a phone or narrow sidebar the pages sit in a bottom tab bar
- Now page: Needs you, Working and Done today side by side; the project filter has an All projects chip and filters the whole page
- Needs you reads as one list: one heading, "Ready for your OK" with Approve first, answer choices in one row
- Map is one view with an Agents, Code and Memory switch and a Back button
- Write commit message on Ship fills the repo's Source Control box from every changed file; secret files are named, never sent
- "Ready for your OK" everywhere a finished chat waits on you; the ship chip leads with Push so a narrow status bar keeps it
- Set up installs agent-browser and agent-desktop (skipped when already installed); rules pick the cheapest tool first, CLI before MCP

## 0.21.8

- Phone alerts: the phone web app can be added to the home screen and turn on Phone alerts in Settings, Chats; the AWS sign-in heads-up now reaches the phone as a push, about 30 minutes before the session ends
- Pushes only go to Apple, Google, Mozilla and Microsoft push services, and only a signed-in phone or the Mac can subscribe

## 0.21.7

- Git guard: Switchboard installs a pre-commit and pre-push guard in every project repo it lists, refusing commits and pushes from Claude and Codex chats; the Commit and Push buttons, the phone and your own terminals still work
- Chat terminals carry SWITCHBOARD_CHAT so Codex chats are covered; a repo with core.hooksPath or its own hooks is left alone; uninstall removes only Switchboard's guard; a hook symlink is never written through
- Switchboard's own git ops drop chat markers, so Commit and Push still work in a window opened from a chat

## 0.21.6

- One layout: Classic is back as the only design, cleaned up; the Desk layout and its Settings switch are gone
- "Ready to approve" everywhere a finished chat waits on you, with a yellow warning when a request is not covered; Today's Done counts only approved chats and "Your moves" lead with what to do
- Ask cards name the asking chat, show option descriptions, wrap on phones and send every answer path; multi-question cards say how many
- Finished and stopped chats say what they did and what is left; clearer ages ("last reply 21 min ago") and counts that agree
- Celestial Court: a Claude realm for Claude's agents (Codex-led chats too), a memory library with health warnings, and places for keys, to-do, Remote Control, learn runs, projects and uploads; labels never cover each other, and 90 chats lay out
- MiroFish card: rounds, elapsed and estimate, report stage and a preview while a crowd run works; saving the OpenRouter or Zep key fills MiroFish's .env
- Temp chats and learn runs stay out of the chat list and Flow tabs; the stuck watcher leaves quiet dev servers alone

## 0.21.5

- Phone over Tailscale: works on plain http (no Secure cookie there) and the short MagicDNS name; Send, Commit, Push, uploads and the mic all pass from the phone
- Source Control: one pending message per repo grows with every finished chat until the commit, an "Also changed" line names files no chat covered, every change is included by default, Push shows after Commit and after a reload
- Busy bar across the top and a pulse on the pressed button while a command runs
- Nothing an agent or timer does takes focus; updates show Reload ready instead of reloading
- No permission prompts in any start, resume or handoff path; Settings toggles bring them back for Claude or Codex, and Keep Switchboard app running turns the keeper off (with crash backoff)
- To-do: Needs you, Up next, From finished chats and Finished; 5 s Undo (Undo all), 2000 character items that expand on click, no duplicates or chatty asks, a note when old items are cleared
- Flow map: code, work (chats, skills, plugins, mods) or both, with a plain card per part; only known project folders
- Drafts: the message box, New chat, the to-do add box and the commit message keep what was typed
- Usage limits: the meter says Limit reached with the reset time instead of no data; at 99% (Settings) chats pause and resume on their own after the reset
- Spend limits in Settings: tools with prepaid credit run without asking, Gemini runs under a monthly cap, AWS and Stitch still ask
- Needs you strip, Ready to ship chip and the next to-do on the home screen; the open chat survives a reload
- Codex Transcript tab, Jarvis mic on the phone, Test anti-copy hardening (experimental, off), About and credits, skill sources by author, deep-research skill
- Sweep: a triage verdict (APPROVE, CAUTION or REJECT with a why) shows a Reviewed badge with the why as its tooltip until the files change; holds still need Approve, and an approval for older files brings back Review and its Approve button; Settings counts reviewed items
- Chats: idle chats never auto-hide; Archive in each card's menu; History becomes Archive with Bring back and Resume
- Codex chats start and resume with --dangerously-bypass-approvals-and-sandbox, so Bash never asks
- Stuck items: quiet subagents, idle background jobs, CPU and memory hogs in a chat's process tree
- Board page with the Silkscreen font and the journey-west pixel skin
- Set up adds ecc-agents, crowd-ab and self-improve, plus pixelfx, humanizer, last30days, archify, diagram-design, find-skills, Scrapling and Agent Reach; own skills mirrored to ~/.agents/skills for Codex
- Uninstall removes Codex hooks.json entries and the switchboard-app folder
- Renamed to Switchboard: switchboard-app and switchboard-web packages, SWITCHBOARD_* env vars (AGENT_FLOW_RUNTIME still read), discovery folder ~/.claude/switchboard-app
- repo-rules: decodes \u and \x escapes before the hub check, and refuses hub posts whose body or URL is built at run time ($(...), backticks, $VAR, @file, a variable holding /hub/ when the command posts); reading hub state through a variable stays open, and a 50 KB command checks in under a millisecond
- Calm desk: header cut to Find, meters, Push, New chat and one menu; Jarvis and the project filter inside Cmd+K; chat list grouped as Needs you, Ready to approve, Working, Idle and History; Tools behind a button by Send; Today, To-do, Git and Dev servers in a right drawer; Classic unchanged
- Board: Celestial Court with chat courtyards, a petition path the camera follows, and realms for Codex, Jev, Perplexity and Gemini work beside the chat that started it
- Chat-wait: a chat can wait on another (Wait for... in the chat menu, chips, an Orbit arc, auto links when two chats edit one file) and continues when the other ends clean
- Usage pause: frosted pause banner with Resume now and Cancel; a hand resume is no longer undone by the next tick
- Phone mode: Call me rings the phone for questions, stuck, done and pause events, one call per machine
- Codex roles: engineer-codex and qa-codex run Codex with full bypass, no second chat; apply_patch edits go through the same-file guard
- Learning ready card: self-improve wins wait for Approve or Discard, applied only against the candidate's hash
- Keys: Perplexity and Zep with live checks; saving OpenRouter or Zep fills listed MiroFish projects' .env without overwriting set values
- Temp chats and learn runs hidden from the hub; Approve only on the kit closing question; reaped pids checked by start time
- Commit cleaner strips invisible watermark characters from added lines and the message

## 0.21.4

- To-do redesigned as a compact list: one line per item, a round tick to finish, click the text to edit, one short note per row, counts as badges, no hint paragraphs
- Picking items to run is a "Select to run" mode whose run bar takes the add field's place, so the list no longer jumps
- Finish up and Suggested are compact groups at the top; every Finish up step, older accepted ones included, has Dismiss
- Project, "elsewhere" and tab counts leave out Needs you steps that only show under Finish up; long items no longer push the page wider than the window
- Suggestions skip pasted blocks, other chats' messages, usage-limit prompts and follow-up nudges; real requests, questions included, stay
- A suggestion that points at an open to-do item or repeats one is dropped, matched on whole words, and every device keeps the same copy
- For you steps expire after 3 days and a project keeps one of each hand step, matched on verb and object
- Lists are cleaned when the hub loads them; accepted and typed items are never removed, only a chat's exact repeat
- A test no longer writes temp repos into the real todo-sync.json, and temp paths there are ignored
- Sweep: plugins and skills Set up installs are scanned with NVIDIA SkillSpector (no LLM) and badged; anything added from outside the kit that the sweep flags, or that cannot be scanned, stays off until you approve it in a VS Code dialog
- Settings, Installed: Add a plugin or skill from a GitHub repo, swept on the way in; a repo holding a symlink is refused
- Settings, Installed: Sweep all runs in the background with progress, badges on swept plugins and skills, and Rescan, Approve and Fix in a chat for flagged ones; turning a flagged tool on asks first
- New `sweep` tool for chats: rescan one tool or start Sweep all; approving stays with you
- Set up adds the improve-system and awwwards skills and the Cloudflare MCP (https://mcp.cloudflare.com/mcp, OAuth on first use)
- Header shows both the 5-hour and the weekly limit, each with % used and when it resets; yellow from 80%, red only at a real 100%, "no data" when no chat reports a window; meters show on phone too
- Limit reset times read from ISO, epoch seconds or epoch ms, so auto-continue waits for the real reset instead of falling back to 30 minutes
- The usage-limit card's reset line uses the same 12-hour wording as the header
- Sweep: a tool held at intake stays off in every chat and in tool_on until you approve it, and an approval lapses if its files change
- Chats can no longer run any Switchboard git button (commit, undo, discard, stash, branch ops) through /hub/command; only you press them
- On the phone, the Git tab and Ship card hide the ops only the Mac may run (push, sync, commit and push, discard, PR, ship, delete branch); Commit stays
- The API key error states the real rule: 16 to 128 characters, letters, digits, '.', '-' or '_'
- The Classic layout's Settings has a heading and a Close button
- Demo: New chat Tools loads, and Put back keeps a Finish up step in Finish up

## 0.21.3

- A chat's Done fills Source Control in every repo it names: `Commit message (<repo folder>):` blocks go to that repo in whichever window has it open (claude-mods in its own window too), the plain `Commit message:` block to the chat's own repo
- A new message is merged into one Switchboard wrote that is not committed yet: the new summary line, then its lines and the old ones it lacks; your own text in the box is still never touched, and after a commit the box starts fresh
- Kit skills: a UTF-16 text file is scanned for keys too, and a skill folder that is a symlink is refused before the bundled copy is touched

## 0.21.2

- A window opened on a repo subfolder or a worktree trusts that repo's root for Claude, so chats there start without the trust dialog; matched by the repository's git dir, so a nested repo, a submodule or an unrelated parent repo is never trusted this way
- Memory graph route test fixture carries the health field
- Switchboard's own skills ship in the vsix (kit/skills): aar, and animation-styles with its gallery, 20 reel clips and 20 frames
- Set up copies each one to ~/.claude/skills when it is missing, and replaces an older copy Switchboard put there; a symlinked skill folder or one you wrote yourself is never touched
- The build takes them from claude-mods/kit/skills, keeps the bundled copy when claude-mods is missing, scans text files for keys and leaves clips and frames byte for byte

## 0.21.1

- Memory is a knowledge graph: notes can say `supersedes`, `depends-on`, `part-of`, `contradicts` and `related` (comma, `[a, b]` or `- a` lists, at the top or under metadata), take `aliases`, and link to the chat that wrote them; links resolve by name, then alias, ignoring case
- Frontmatter is read only at the top level and directly under metadata, so a `description: |` block or a nested key can no longer set a note's name, type or relations
- Memory health: broken links, unlinked notes, names shared within a folder or the vault, contradictions, superseded, invalid (no description or type) and stale project notes (90 days, by modified or the file's time); counted in the list view
- Memory view colors edges by relation, fades superseded notes, lists typed relations in the details and finds notes by alias
- `hub_recall` tool: a chat searches memory and the vault before researching, free and local; the best three notes and how they relate within two hops, the chat's own project first on a tie, superseded notes only by name, any script, about 1500 characters; the graph is read at most once per 30 s and kept in memory only
- Lock tests for chains and window colors no longer race a timer under the full suite
- Auto-start claims on a git-synced to-do are confirmed by the remote before a chat starts, so two machines cannot start the same item; an offline or rejected claim starts nothing and that project waits 5 minutes
- A Run press during an auto-start claim wins cleanly instead of both launching
- Trust is written on the repo root (the main checkout for a worktree), which is what Claude checks, so chats started in a repo subfolder no longer stop at the trust dialog
- A folder open in any trusted Switchboard window can be trusted from another window, so resumes and handoffs into other projects start without the dialog

## 0.21.0

- Auto-start chats (Settings, Chats, on by default): an idle project with no usage limit hit starts a chat for its next ready to-do item, one chat per project, only from the window that owns the project
- A chat that hit a usage limit and then closed is resumed after the reset with the continue prompt; ending it with clear or logout drops the retry
- Folders are marked trusted in Claude before a chat starts there, so the trust dialog no longer stops new chats, resumes, handoffs or the RC server; only inside a workspace VS Code already trusts
- To-do claims are checked against the file before a chat starts, so Run and auto-start cannot put one item in two chats; Run can take over another machine's claim after 2 minutes
- After an update the browser app keeps retrying its restart for about 2 minutes, so it no longer stays on the old version when every window reloads at once
- Kit: aar skill (After Action Review into memory, the vault and proposed to-do edits) runs on handoff and before the standup when installed; animation-styles skill with 20 styles and a live gallery; gemini skill falls back to ffmpeg contact sheets

## 0.20.1

- Apple Notes access note is "Switchboard Access", tagged #SwitchboardAccess, with the address to type and the one-tap link; it is checked against the live address every 30 minutes and fixed when stale
- Access note sync works again on iCloud: notes are found folder by folder, skipping Recently Deleted (reading a note's container failed there, so the note had not updated since the move to Tailscale serve)
- The app's own phone page gets the same viewport-fit cover and theme colors as the hub

## 0.20.0

- Phone link works without Tailscale HTTPS certs: the app falls back to `tailscale serve --http=80` inside the tailnet, accepts the plain Host and Origin, drops `Secure` from the sign-in cookie in that mode, and moves to https within a minute once certs are on
- UI pass over the hub in VS Code, the browser and on phones:
  - Phone: inputs 16px on touch (no iOS zoom), viewport-fit cover and theme color, no tap flash or pull-to-refresh, `dvh` heights, 44px touch targets on small buttons, chips, git rows, orbit and lanes nodes
  - Needs attention and Jarvis show only on the Chats tab on phones
  - Focus rings on every button, contrast fixes for light Desk green and amber, the dark switch knob and placeholders, color-scheme per theme
  - One small button style, one popover shadow, radii and type sizes on the design scale
  - Header tab order matches what you see; chat names no longer squeezed by status chips
  - First to-do item can be added for a project with no list
  - Uncommitted files listed once and one primary commit button per view; Git shows a loading line
  - Git commit form strips Co-Authored-By and session trailers, like Ship
  - Branch menu and git confirms close on Escape; destructive confirms focus Cancel
  - Enter no longer submits mid-composition (Korean, Japanese, Chinese input) in New chat, Find and Memory
  - A failed send puts the message and attachments back in the box
  - Hand off and Compact ask for a second press
  - Settings search matches whole keywords; popovers never scroll the page sideways
  - Demo data gives each chat its own transcript

## 0.19.0

- Gemini skill in the kit: images, video and YouTube summaries, and answers cited from a folder of sources
- Sign-ins hold the Gemini and Jev API keys: macOS Keychain (a 0600 file elsewhere), the UI only sees the last four
- ECC skills added (accessibility, click-path-audit, e2e-testing) and the skill picker audited
- Suggested to-do tray: what finished chats left behind waits for Accept or Dismiss
- Ship card on a finished chat: Pull, Merge main, or Commit & push from its git state and test run
- Memory view: memory files, projects, chats, to-do and CLAUDE.md files as one 3D graph
- Jev per project: Set up Jev drafts presets for one repo and checks them on real items
- Busy state on chat cards with an estimate of time left
- Node detail drawer in the orbit view
- Stuck detection: chats that stop making progress show in a strip
- Design library list no longer comes up empty while the library is being copied
- Comments and docs swept of em dashes

## 0.18.1

- File upload: attach files in the message box and New chat by click, drag and drop or paste, from VS Code or the phone (100 MB cap). Saved under `~/.claude/switchboard/uploads/<project>/<date>/` with an `INDEX.md` per project; the message carries the saved paths
- Security: the app rejects requests with a foreign Host (DNS rebinding could read `/events`); paid-guard catches AWS changes with flags before the service or verb and `rm`, `sync`, `cp`, `mv`, `mb`, `rb`, `invoke`
- Telemetry removed
- Transcripts: half-written lines are read again instead of dropped; ended sessions release their watchers and polls; permission waits detected reliably; Codex no longer rescans on every write
- Hub: History no longer double counts on overlapping scans; chats and plugins load in windows where the panel was never opened; unchanged state is not re-posted; refreshes no longer stack; to-do writes outside git are queued; `claude` found when VS Code's PATH lacks it
- App: proxied replies end cleanly when a window dies, static files served gzipped with ETag, `--port=N` accepted
- UI: sheets focus their first field, readable switches and field borders in Desk dark, stable hub state and send, compact to-do rows, message box above Tools, orbit labels fit on phones, fixed Settings height, red destructive git confirms, Classic uses the loaded font
- Uploads from VS Code go in 4 MB slices with a percentage; removing a chip cancels the upload on both routes
- usage-meter: window calls time out after 2 s and fan out; a refused handoff says so, is retried after 5 minutes, and no longer winds the chat down
- Rules sync skips a damaged block instead of deleting text, and handles CRLF files
- Self-update pulls in one window at a time with jitter and retries a failed install
- Ended chats stay listed (last 50); a resumed chat no longer repeats its last turn
- Relay live feed sends a heartbeat and drops stalled clients
- Shared file lock for chains, archive, colors, access note and self-update
- AWS checks skip backup profiles, two at a time; sign-in links like ?authuser=1 are allowed while run-together secret names are still refused
- Removed five hub commands nothing sent (refresh, stop server, open in VS Code, open project, clone)
- Path matching folds case on Windows for handoff closing and jev runs
- Light Desk field borders reach 3:1
- `build:extension` and `dev:extension` scripts point at the right package

## 0.9.2

- Fix: hook setup no longer removes other tools' hooks from `~/.claude/settings.json` (#73)
  - Setup (`npx agent-flow-app`, `pnpm run setup`, and the VS Code extension) treated any hook URL starting with `http://127.0.0.1:` as its own, so loopback HTTP hooks registered by other tools were deleted on install. On every activation, the VS Code extension also rewrote them into Agent Flow command hooks
  - Only Agent Flow's own command hook and its legacy bare-origin HTTP hook (`http://127.0.0.1:<port>`) are matched now. This also fixes setup being skipped when another tool's loopback hook made it look already installed
  - A `settings.json` that can't be parsed is now left untouched with an error, instead of being replaced by a file that only contains hooks
  - Settings are written via a temp file and rename, so an interrupted write can't truncate them
- Fix: uninstalling the VS Code extension now removes its hooks. The uninstall script was excluded from the packaged extension, so `vscode:uninstall` had nothing to run and Agent Flow's hooks stayed in `settings.json`
- Fix: background subagents were marked done the moment they launched (#92)
  - Claude Code runs `Agent`/`Task` subagents in the background by default. Their immediate tool_result only confirms the launch, but Agent Flow treated it as the finish, so the node completed at once and then looked busy again on its next tool call, or vanished and silently dropped the rest of its events
  - Background subagents now complete when their `<task-notification>` arrives, including ones launched before Agent Flow attached. Failed or killed runs are marked in the return summary
- Fix: per-agent model detection (#91)
  - Subagents get their model from the parent transcript (`resolvedModel` on the launch result), so replayed or branched sessions and subagents whose transcript is never tailed now show a model
  - Placeholder `<synthetic>` model ids (written on API errors and interrupts) no longer replace the real model
- Fix: in review mode, the elapsed time, scrubber knob and counters stood still while playback ran through a stretch with no events, and only caught up on the next event or on pause (#90)
- Fix: session switching and replay races in the web view (#78)
  - Re-selecting the session already on screen no longer freezes event delivery, and live events no longer skip events that hadn't been replayed yet
  - Restoring a paused snapshot no longer plays it at 1x under the LIVE badge, and the snapshot cache is cleared on reset

## 0.9.1

- Fix: Claude Code session discovery on Windows: workspace-to-project-dir matching is now case-insensitive on win32 (#57, part of #4)
  - VS Code reports drive letters lowercase (`c:\...`) while Claude Code encodes them uppercase (`C--...`), so the encoded-directory lookup, the subfolder-session prefix check, and the cwd containment check could all silently miss, no sessions appeared at all
  - The workspace project dir is now resolved to its actual on-disk casing at startup, and all path comparisons are case-folded on Windows (matching the Codex-side fix from 0.9.0)

## 0.9.0

- **New model support: Claude Fable 5 / Mythos 5, Sonnet 5, Opus 4.8, GPT-5.x Codex** (#57)
  - Context window sizing: `fable`/`mythos` family recognized as 1M context (previously fell back to 200k, showing the gauge 5× overfull); `gpt-*` family recognized as 400k as the fallback when Codex doesn't report its own authoritative window. Sonnet 5 / Opus 4.8 already matched the existing family patterns
  - Cost display: per-model-family blended $/M rates (Fable/Mythos $10/$50, Opus $5/$25, Sonnet $3/$15, Haiku $1/$5, GPT-5.x Codex $1.75/$14) replace the single Sonnet-class rate that was applied to every agent. Agents now carry the detected model ID, and the cost pill, summary panel, and per-tool breakdown all use the owning agent's rate
- **Codex session discovery fixes**: addresses reports of Codex sessions not appearing
  - Windows: workspace/cwd matching is now case-insensitive on win32 (VS Code reports `c:\...`, Codex writes `C:\...`, so sessions never matched)
  - Large `session_meta`: the first-line reader now grows up to 1MB instead of a fixed 64KB. Newer Codex versions embed full base instructions and AGENTS.md content, which silently broke cwd extraction and skipped the session
  - Silent cwd mismatch: when recent Codex sessions exist but none ran in the current workspace, a warning now says so (the most common cause: launching `npx agent-flow-app` from a different directory than the Codex session). Warnings are visible without `--verbose`
- Fix: assistant messages in Codex sessions were labeled "CLAUDE" in the transcript panels and canvas bubbles; the label now follows the session runtime ("CODEX") (#49)

## 0.8.1

- **Opt-out anonymous usage telemetry**: Agent Flow now tracks whether people come back after day 1 so we can tell whether it's actually useful. Only aggregate session metadata is sent, never prompts, file paths, or code
  - What's sent: session count, duration, event count, OS/arch, Agent Flow version, distinct Claude/Codex model IDs observed during each session, which runtimes were watched (`claude`, `codex`, or `claude,codex`), and error class names on crashes
  - What's NEVER sent: prompts, tool calls, tool responses, file paths, repo names, user name/email/hostname, environment variables, error messages or stack traces
  - Turn off: `export AGENT_FLOW_TELEMETRY=false` or `export DO_NOT_TRACK=1`. Disabled installs write nothing to disk: no `~/.agent-flow/` state file, no telemetry dir
  - Only the published `npx agent-flow-app` binary emits. `pnpm run dev` stays silent so contributor iterations don't land in the data
  - Inspect the exact payload locally: `cat ~/.agent-flow/telemetry/events.jsonl`
- Remove `@vercel/analytics`; it conflicts with the first-party-only commitment in the privacy doc

## 0.8.0

- **Codex runtime support**: available in all three entry points (VS Code extension, `pnpm run dev`, and `npx agent-flow-app`). Agent Flow now watches Codex rollouts at `~/.codex/sessions/**/rollout-*.jsonl` alongside Claude Code sessions
  - New `agentVisualizer.runtime` setting (VS Code only): `"auto"` (default, watches both), `"claude"`, or `"codex"`
  - `AGENT_FLOW_RUNTIME` environment variable (`claude` / `codex` / `auto`) gives the same opt-out in `pnpm run dev` and `npx agent-flow-app`
  - Respects `CODEX_HOME` for non-default installs
  - Parses all five Codex rollout record types (`session_meta`, `turn_context`, `response_item`, `event_msg`, `compacted`) and surfaces tool calls (`exec_command`, `apply_patch`, `write_stdin`, `update_plan`), reasoning, web searches
  - Uses Codex's own authoritative token counts (`event_msg.token_count.info.last_token_usage.input_tokens` and `model_context_window`) instead of estimating
  - Handles auto-compaction via the `compacted` event; the context gauge resets cleanly instead of staying frozen
  - Filters Codex's IDE-context wrapper (`# Context from my IDE setup:` + `## My request for Codex:`) and pure injections (AGENTS.md, environment_context, turn_aborted) from user messages
- Refactor: new `AgentSessionWatcher` interface and shared watcher→panel wiring (`session-runtime.ts`) replaces per-runtime duplication. The Codex watcher is vscode-free so it works in the relay/CLI without modification
- Parser unit test suite with real-shape rollout fixture, run with `pnpm test`

## 0.7.0

- **Opus 4.7 support** (#43)
  - Context window sizing now uses family-based pattern matching, so new Opus/Sonnet releases (4.7, future 4.x / 5.x) pick up their 1M context without a code change
  - Redacted thinking blocks (Opus 4.7 returns thinking as an encrypted signature by default) now show a "Thinking..." placeholder bubble instead of being silently dropped
- Fix: Windows hook deduplication: `isAgentFlowHook` now normalizes path separators before matching, so old entries are correctly replaced on re-registration (prevents settings.json from accumulating duplicates) (#42)
- Fix: respect `CLAUDE_CODE_DISABLE_1M_CONTEXT` env var and setting; the context gauge caps to 200k when set (#39)
- Fix: relay path encoding for non-ASCII workspace paths (CJK, Cyrillic, accented Latin) (#38)
- Fix: duplicate subagent nodes from hook server and transcript parser race (#34)
- Fix: duplicate React key warning on session switch (#33)
- Fix: web app SSE connection failure in standalone dev mode (#32)

## 0.6.2

- Fix: session detection for workspace paths containing underscores or other special characters (#18, #19)

## 0.6.1

- npx support: `npx agent-flow-app` starts the visualizer without cloning the repo
- Internal refactor: shared relay module and build config

## 0.6.0

- Standalone web app: run Agent Flow in the browser without VS Code (`pnpm run dev`)
- pnpm workspace monorepo setup
- VS Code debug and dev configuration
- Fix: event loss from React strict mode double-invocation
- Fix: SSE relay security hardening (localhost-only binding, restricted CORS, bounded event buffer)

## 0.5.0

- Fix: heavy performance degradation during long sessions with many agents (#20)
  - Decouple canvas rendering from React state: canvas reads from a ref at 60fps, React re-renders only on data changes
  - Virtualize transcript and message feed panels for constant render cost regardless of message count
  - Replace timeline panel DOM with canvas rendering
  - Fix tool call cleanup leak that caused unbounded object growth after ~5000 events
  - Fix event log cap causing mass event replay in mock/stress mode
  - Cap simulation loop at 60fps to reduce CPU/GPU usage
- Add stress test scenarios for profiling (`?stress=light|medium|heavy|extreme`)
- Add performance overlay for debugging (`?perf`)
- Fix passive event listener warning when panning canvas
- File attention panel: show agent count instead of full name list

## 0.4.7

- Fix: reset button in review mode no longer breaks the extension
  - Active agents are preserved across reset; only completed state and visual history are cleared
  - Event log is trimmed to retain agent_spawn events so review mode seeking works correctly

## 0.4.6

- Updated README: clarified automatic hook configuration behavior
- Updated description and tagline

## 0.4.5

- Initial public release
- Real-time visualization of Claude Code agent execution flows
- Auto-detection of Claude Code sessions via transcript watching
- Claude Code hooks integration for live event streaming
- Multi-session support with session tabs
- Interactive canvas with agent nodes, tool calls, and particles
- Timeline, file attention, and transcript panels
- JSONL event log file watching
