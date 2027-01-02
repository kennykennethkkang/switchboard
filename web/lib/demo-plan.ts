// Sample data for the Plan page: item cards, what Clean up finds, and the longer list of ?demo=plan.
import type { ChatRow, HubState, Idea, ItemCard, TodoItem, TodoList, TodoOffer } from './hub-types'

const H = 36e5, DAY = 24 * H
const card = (title: string, kind: ItemCard['kind'], size: ItemCard['size'], worth: ItemCard['worth'], about?: string, more: Partial<ItemCard> = {}): ItemCard => ({ title, kind, size, worth, ...(about ? { about } : {}), ...more })

/** By item id, for the lists every demo shows. */
const CARDS: Record<string, ItemCard> = {
  dt1: card('Add CSV export to the receipts page', 'feature', 'm', 3, 'Accounting can only copy receipts by hand now. After this, one press gives them a file that opens in Xero.', { area: ['receipts page'] }),
  dt4: card('Check the outfit picker on a real phone', 'check', 's', 2, 'It was only tried in a small browser window. This finds out if picks stay after a reload on a phone.'),
  dt5: card('Move the route release preset to the shared kit', 'chore', 's', 1, 'The preset lives in one project only. After this, every project can use it.'),
  dt7: card('Make the receipts export match what accounting asked for', 'feature', 'm', 2, 'The file has one row per receipt now. Accounting needs one row per item, with tax and refunds apart.', { area: ['receipts page'] }),
  dt14: card('Review five merged memory notes', 'check', 's', 1, 'Five notes were joined by a script. A look over them keeps wrong facts out.'),
  dt16: card('Write the release note for the receipts export', 'release', 's', 1),
  dt17: card('Try a darker theme for the outfit cards', 'feature', 's', 1, 'The cards look washed out next to dark photos.', { asks: [{ q: 'How dark should the cards be?', options: ['Dark gray', 'Black'], best: 'Dark gray' }, { q: 'Who sees the darker cards first?', options: ['Only me', 'Everyone'], best: 'Only me' }] }),
  dm1: card('Add a reviewer for each kind of project', 'feature', 's', 2, 'Changes get checked by whoever is free now. After this, each kind of project names who checks it.', { asks: [{ q: 'Which changes should get a reviewer?', options: ['Only big ones', 'Every change'], best: 'Only big ones' }, { q: 'What should the reviewer do with a small problem?', options: ['Fix it', 'Tell the chat', 'Write it down for later'], best: 'Tell the chat' }, { q: 'Where should the reviewer leave its notes?', options: ['In the chat', 'In a file'], best: 'In the chat' }] }),
  dk4: card('Add a test for refunds that cross midnight', 'check', 's', 2, 'A refund after midnight may land on the wrong day. A test shows if it does.'),
  da1: card('Rebuild the VS Code package and reload', 'release', 's', 2, 'The last fixes are not in the installed version yet.', { asks: [{ q: 'Which version number should it get?', options: ['The next small one', 'Keep the same'], best: 'The next small one' }, { q: 'Who reloads the open window?', options: ['The chat', 'I will do it'], best: 'I will do it' }] }),
  da3: card('Add dark mode to the settings page', 'feature', 's', 2, 'Settings is the only page that stays white at night.'),
}
export const demoCarded = (todos: Record<string, TodoList>): Record<string, TodoList> => {
  const on = <T extends { id: string }>(t: T): T => (CARDS[t.id] ? { ...t, card: CARDS[t.id], short: CARDS[t.id].title } : t)
  return Object.fromEntries(Object.entries(todos).map(([f, l]) => [f, { ...l, todo: l.todo.map(on), ...(l.suggested ? { suggested: l.suggested.map(on) } : {}) }]))
}

const OFFERS: Record<string, Omit<TodoOffer, 'id' | 'in'>> = {
  dk5: { k: 'done', why: 'The columns are in the README now', proof: 'Commit 51c0be2: Receipts: note the CSV columns', sure: true },
  dt17: { k: 'old', why: 'The cards got a new look last week' },
  ds3: { k: 'repeat', why: 'The export item covers the same work', proof: 'Same work: Make the receipts export match what accounting asked for', sure: true },
  p14: { k: 'done', why: 'Version 2.4 went out this morning', proof: 'Commit 8d1f2c0: Release 2.4', sure: true },
  p6: { k: 'repeat', why: 'The same button is in another item', proof: 'Same work: Make the pickup button work on small phones', sure: true },
  p9: { k: 'old', why: 'The old map tiles were replaced in October' },
  p16: { k: 'nottask', why: 'It only says that the tests pass', sure: true },
}
export const demoOffers = (l: TodoList): TodoOffer[] => (['todo', 'suggested'] as const).flatMap(where => (l[where] ?? []).flatMap(t => (OFFERS[t.id] && !t.chat ? [{ id: t.id, in: where, ...OFFERS[t.id] }] : [])))

const IDEA_CARDS: Record<string, ItemCard> = {
  i1: card('Remove hidden characters from pasted text', 'feature', 's', 2, 'Text from other AI tools carries characters nobody sees. One press cleans it before you paste it on.'),
  i2: card('Explain what makes a rival ad work', 'feature', 'l', 2, 'You drop in a screenshot. It tells you the hook, the offer and what the ad asks people to do.'),
  i3: card('Find people who already want to buy', 'research', 'l', 2, 'You say what you sell. It lists forum threads where people ask for it.'),
  i4: card('Tell where a photo was taken', 'research', 'm', 1, 'Finds the street corner of an outdoor photo.'),
  i6: card('Add dark mode to the order menu', 'feature', 's', 3, 'Customers asked for it twice this week.'),
  j1: card('Let customers tip the baker', 'feature', 's', 3, 'People ask at the counter each week. A tip goes on the card with the order.'),
  j2: card('Send the weekly menu by mail', 'feature', 'm', 2, 'Regulars find out about new cakes too late. They get the list each Monday.'),
  j3: card('Show the order total under the cart', 'feature', 's', 2, 'On a phone you scroll to the end to see what you pay.'),
  j4: card('Share a hike with a link', 'feature', 'm', 3, 'Friends open the route without an account.'),
  j5: card('Show a map of the quiet trails', 'feature', 'l', 2, 'People want to know where few others walk on a weekend.'),
}
export const demoIdeas = (ideas: Idea[] = []): Idea[] => ideas.map(i => (IDEA_CARDS[i.id] ? { ...i, card: IDEA_CARDS[i.id] } : i))
const IDEA_OFFERS: Record<string, Omit<TodoOffer, 'id' | 'in'>> = {
  i5: { k: 'old', why: 'The kit has roles for this now' },
  j3: { k: 'done', why: 'The total is under the cart since last week', proof: 'Commit 7be2d10: Cart: keep the total in view', sure: true },
  j6: { k: 'repeat', why: 'The menu mail covers the same wish', proof: 'Same work: Send the weekly menu by mail', sure: true },
}
export const demoIdeaOffers = (ideas: Idea[] = []): NonNullable<HubState['ideaOffers']>['rows'] => ideas.flatMap(i => (IDEA_OFFERS[i.id] && i.status !== 'done' ? [{ id: i.id, ...IDEA_OFFERS[i.id] }] : []))

const BAKERY = '/Users/k/GitHub/Bakery', TRAIL = '/Users/k/GitHub/TrailMap', INVOICES = '/Users/k/GitHub/Invoices', CLUB = '/Users/k/GitHub/BookClub'
const endOf = (at: number) => new Date(at).setHours(23, 59, 59, 999)
/** Four projects the way a busy week leaves them: most of it noted by chats and never queued. */
export function demoPlanHub(h: HubState, now: number): HubState {
  const it = (id: string, ago: number, text: string, c?: ItemCard, more: Partial<TodoItem> = {}): TodoItem => ({ id, text, at: now - ago, ...(c ? { card: c, short: c.title } : {}), ...more })
  const parked = { when: { parked: true as const } }, left = (name: string) => ({ from: 'd-gone', name })
  const todos: Record<string, TodoList> = {
    [BAKERY]: { seq: 4, pilot: { on: true, at: now - DAY }, todo: [
      it('p1', 26 * H, 'For Kay: run the deploy before the end of the month, else order dates for next month do not open. pnpm deploy:prod needs the owner login.', card('Open next month for orders', 'release', 's', 3, 'Customers cannot pick a date in the new month until this is live.', { who: 'you', step: 'Run the deploy from your account', due: endOf(now + DAY) }), { ...parked, ...left('Order calendar') }),
      it('p2', 30 * H, 'priceOf() in cart.ts reads weekday rates on Sunday, cart total differs from the receipt by the Sunday surcharge', card('Fix the Sunday price in the cart', 'fix', 's', 3, 'On Sundays the cart shows a lower price than the receipt. Customers see the right total before they pay.', { area: ['cart.ts'] }), { ...parked, ...left('Sunday opening') }),
      it('p3', 3 * DAY, 'pickup-button.tsx: min-width 180 clips the label under 360 px, use the shared button', card('Make the pickup button work on small phones', 'fix', 's', 2, 'The word on the button is cut off on small phones, so people miss it.', { area: ['pickup-button.tsx'] }), { ...parked, ...left('Pickup times') }),
      it('p4', 5 * DAY, 'Let people save a favorite order and add it to the cart again with one tap', card('Let customers save a favorite order', 'feature', 'm', 2, 'Regulars type the same order each week. One tap puts it in the cart again.')),
      it('p5', 2 * H, 'Chat ended during the photo upload work, 2 of 3 checks proven', card('Make cake photo uploads faster', 'fix', 'm', 2, 'A photo takes up to a minute on a phone. It should take a few seconds.'), { stopped: true, ...left('Cake photos') }),
      it('p6', 6 * DAY, 'Pickup button text cut off on iPhone SE', undefined, { ...parked, ...left('Small screens') }),
    ], suggested: [
      it('p14', 23 * H, 'Make the release after the merge. The changelog lines are in the change note.', card('Release the new version', 'release', 's', 1), { why: 'later', ...left('Order calendar') }),
    ] },
    [TRAIL]: { seq: 11, pilot: { on: true, max: 2, at: now - DAY }, todo: [
      it('p7', 50 * 60e3, 'offline tiles: cache first, then network, keep 200 MB', card('Keep maps working with no signal', 'feature', 'l', 3, 'The map goes blank in the valley. Saved maps stay on the phone and open without a signal.', { area: ['map page'] }), { chat: 'd-work', run: 11 }),
      it('p8', 2 * DAY, 'elevation chart: y axis starts at 0 so a 900 to 1100 m hike is a flat line', card('Show real hills in the height chart', 'fix', 's', 2, 'Most hikes look flat, because the chart starts at sea level.', { area: ['height chart'] }), {}),
      it('p9', 40 * DAY, 'Move to the new tile server when the old one closes', card('Move to the new map server', 'chore', 'm', 1, 'The old server closes this fall.', { area: ['map page'] }), { ...parked, ...left('Map tiles') }),
      it('p10', 4 * DAY, 'Release 3.0 with offline maps', card('Release version 3.0', 'release', 's', 2, 'Ships the offline maps to everyone.'), { when: { after: 'p7' } }),
    ], suggested: [
      it('p15', 5 * H, 'Ask users before a big map download on mobile data', card('Ask before a big download on mobile data', 'feature', 's', 2, 'A map can be 200 MB. People on a small data plan get a choice first.'), { why: 'scope', ...left('Offline maps'), from: 'd-work' }),
      it('p16', 5 * H, 'None for this chat. All 42 tests pass.', undefined, { why: 'later', ...left('Offline maps'), from: 'd-work' }),
    ] },
    [INVOICES]: { seq: 2, pilot: { on: true, at: now - DAY }, todo: [
      it('p11', 20 * H, 'vat rounding per line vs per total, 1 cent off on 3 of 40 samples', card('Fix invoices that are one cent off', 'fix', 's', 3, 'About one invoice in twelve is a cent wrong, and customers write in about it.', { area: ['totals'] }), { ...parked, ...left('Yearly export') }),
      it('p12', 21 * H, 'win32 only: the print dialog opens behind the window', card('Show the print window in front', 'fix', 's', 2, 'On Windows it opens behind the app, so it looks like nothing happened.', { who: 'elsewhere' }), { ...parked, ...left('Printing') }),
    ] },
    [CLUB]: { pilot: { on: true, at: now - DAY }, todo: [
      it('p13', 9 * DAY, 'poll closes at midnight utc, members in Lisbon and Tokyo saw different days', card('Close the book vote at the same time for all', 'fix', 's', 2, 'Members in other countries see a different last day. Everyone gets the same one.'), { ...parked, ...left('Book votes') }),
      it('p17', 9 * DAY, 'Compare three ways to send the reminder: mail, push, calendar', card('Find the best way to send reminders', 'research', 's', 1, 'Half the members miss the meeting. This compares mail, phone alerts and calendar entries.'), { ...parked, ...left('Book votes') }),
    ] },
  }
  const chats = h.chats.map((c): ChatRow => (c.sessionId === 'd-work' ? { ...c, name: 'Offline maps', cwd: TRAIL } : c))
  const idea = (id: string, ago: number, title: string, more: Partial<Idea> = {}): Idea => ({ id, title, status: 'new', at: now - ago, updatedAt: now - ago, ...more })
  const ideas = demoIdeas([
    idea('j1', 3 * DAY, 'Tips at checkout', { project: BAKERY, status: 'soon' }),
    idea('j2', 2 * DAY, 'Weekly menu as an email, cron on Monday 7:00, reuse receipt template', { note: 'Needs an opt-in on the account page. The receipt mail already has the right header and footer.', project: BAKERY, from: 'Receipt mail' }),
    idea('j3', 6 * DAY, 'sticky total: cart footer position: sticky under 640 px', { project: BAKERY, from: 'Small screens' }),
    idea('j6', DAY, 'Newsletter with new cakes', { project: BAKERY }),
    idea('j4', 5 * H, 'Share a hike', { note: 'A link that opens the route in the browser.', project: TRAIL, status: 'soon' }),
    idea('j5', 8 * DAY, 'heatmap of public tracks per weekend, invert for quiet ones', { project: TRAIL, status: 'someday', from: 'Offline maps' }),
    ...(h.ideas ?? []).filter(i => !i.project),
  ])
  return { ...h, chats, todos, ideas, projects: [...Object.keys(todos).map(path => ({ name: path.split('/').pop()!, path, kind: 'repo' as const, isOpen: path === BAKERY })), ...h.projects] }
}
