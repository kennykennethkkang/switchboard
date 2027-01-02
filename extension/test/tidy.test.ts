import { describe, it, test } from 'node:test'
import assert from 'node:assert/strict'
import { keepers, tidyMessage, tidyPrompt, tidyText } from '../src/hub/tidy'

const reply = (s: string) => async () => s

describe('tidyText', () => {
  it('uses the tidied text from the tags', async () => {
    const out = await tidyText('um so fix the the login bug in src/auth/login.ts pls', reply('<tidied>Fix the login bug in src/auth/login.ts.</tidied>'))
    assert.deepEqual(out, { text: 'Fix the login bug in src/auth/login.ts.' })
  })

  it('keeps the text when a path, URL or code span is lost', async () => {
    const out = await tidyText('see https://x.dev/a and `npm test`', reply('<tidied>See the page.</tidied>'))
    assert.equal(out.text, 'see https://x.dev/a and `npm test`')
    assert.match(out.note!, /dropped https:\/\/x\.dev\/a/)
  })

  it('keeps the text on a slow answer, an empty one and one that grew too much', async () => {
    assert.match((await tidyText('fix it', () => new Promise(r => setTimeout(() => r('late'), 100)), 10)).note!, /in time/)
    assert.match((await tidyText('fix it', reply('<tidied></tidied>'))).note!, /in time/)
    assert.match((await tidyText('fix it', reply(`<tidied>${'x'.repeat(400)}</tidied>`))).note!, /too much/)
  })

  it('keeps the text when the reply is no rewrite: no tags, a cut off one, or a refusal', async () => {
    const draft = 'Scrape the login page of the demo shop and save every link to a list'
    for (const answer of ["I can't help with scraping a login page.", '<tidied>Scrape the login page of the demo', "<tidied>I can't help with scraping the login page of a shop and its links.</tidied>"]) {
      const out = await tidyText(draft, reply(answer))
      assert.equal(out.text, draft, answer)
      assert.match(out.note!, /your text is kept/, answer)
    }
    // His own words may open that way.
    assert.equal((await tidyText('i cant help the shop users, add a help page', reply("<tidied>I can't help the shop users. Add a help page.</tidied>"))).note, undefined)
  })

  it('keeps the text when sentences went missing', async () => {
    const five = 'Fix the size chart on the product page. The cart badge shows the wrong count. Add a dark theme to the settings screen. Move the newsletter box under the footer. Write tests for the coupon code.'
    const all = five.split(/(?<=\.) /)
    for (const kept of [all.slice(0, 1), all.slice(0, 3), all.filter((_, i) => i !== 2)]) {
      const out = await tidyText(five, reply(`<tidied>${kept.join(' ')}</tidied>`))
      assert.equal(out.text, five)
      assert.equal(out.note, 'Tidy may have left something out, so your text is kept.')
      assert.equal(out.offer, kept.join(' '))
    }
    const rule = 'Fix the size chart on the product page. Do not commit.'
    assert.equal((await tidyText(rule, reply('<tidied>Fix the size chart on the product page.</tidied>'))).text, rule)
    const run = 'so the export button does nothing on tablets and the invoice total ignores discounts and search forgets filters after a reload and avatars look blurry'
    assert.equal((await tidyText(run, reply('<tidied>The export button does nothing on tablets.</tidied>'))).text, run)
  })

  it('keeps the text when a number or quoted words are lost', async () => {
    assert.match((await tidyText('wait 45 seconds then retry 3 times', reply('<tidied>Wait, then retry 3 times.</tidied>'))).note!, /dropped 45/)
    assert.match((await tidyText('rename the button to "Save draft" on the editor page', reply('<tidied>Rename the button on the editor page.</tidied>'))).note!, /dropped Save draft/)
  })

  it('takes a good tidy: filler, typos, repeats and list marks gone, points put together', async () => {
    const good: Array<[string, string]> = [
      ['ok so um basically the the serch box is realy slow pls fix it', 'The search box is really slow. Please fix it.'],
      ['The header overlaps the logo on phones. Also the footer is too tall. And yeah the header thing again, it overlaps the logo on phones, please fix that.', 'The header overlaps the logo on phones; please fix that. The footer is also too tall.'],
      ['1. fix the cart badge 2. add a “Clear all” link 3. cap the list at 1000 rows', 'Fix the cart badge, add a "Clear all" link and cap the list at 1,000 rows.'],
      ['Couple of things. Dont commit anything. Balances for the savings acount seem all messed up lets start counting from this year and ignore the years before this.', "Don't commit anything. Balances for the savings account seem messed up. Start counting from this year and ignore earlier years."],
      ['Make it possible to open the terminal from the phone rather than having to walk to the laptop every time. This lets people use it anywhere anytime.', 'Let people open the terminal from the phone, so they can use it anywhere, anytime, without walking to the laptop.'],
    ]
    for (const [draft, tidied] of good) assert.deepEqual(await tidyText(draft, reply(`<tidied>${tidied}</tidied>`)), { text: tidied })
  })

  // Each rewrite is taken or refused. A rule he gave must come back as a rule about the same thing.
  const GOOD: Array<[string, string]> = [
    ['teh serach feild shoud retrun reslts fastre', 'The search field should return results faster.'],
    ['ok so can u make the settings page load faster its like really slow and also the save button dosnt work sometimes', "Make the settings page load faster; it is really slow. Also, the save button sometimes doesn't work."],
    ['fix teh login buttn on the hme page plz, it dosent do anythng wen u click', "Fix the login button on the home page; it doesn't do anything when you click it."],
    ['pleese udpate teh raedme', 'Please update the README.'],
    ['teh serach bxo shoud retrun resluts form the databse fastre', 'The search box should return results from the database faster.'],
    ['Make the header blue. Aslo udpate the fotoer colro.', 'Make the header blue. Also update the footer color.'],
    ['so i dont know whats going on but the save button is broken can you fix it', 'The save button is broken. Can you fix it?'],
    ["if you don't mind, rename the Plan page to Roadmap", 'Rename the Plan page to Roadmap.'],
    ['make the header blue. the header should be blue. i want the header blue and the footer grey', 'Make the header blue and the footer grey.'],
    ['do not use any new packages when you build the chart', 'Build the chart. Avoid new packages.'],
    ['load 10000 rows in under 2 secs', 'Load 10,000 rows in under 2 seconds.'],
    ['rename the button "save it" to "Save"', 'Rename the button \u201cSave it\u201d to \u201cSave\u201d.'],
    ['1. fix the login 2. fix the footer 3. ship it', '- Fix the login\n- Fix the footer\n- Ship it'],
    ['show 5 rows, no wait 6 rows in the table', 'Show 6 rows in the table.'],
    ['the chart is slow. the table is slow too. can we make both of them fast', 'The chart and the table are slow. Can we make both fast?'],
    ['dont touch the api folder and dont commit, just fix the footer', 'Fix the footer. Do not touch the API folder or commit.'],
    ['never deploy on fridays pls. also the cron job is late', 'Never deploy on Fridays. The cron job is also late.'],
    ['dont worry about the tests for now, make the chart taller', 'Make the chart taller; skip the tests for now.'],
    ['no popups pls. make the list load 20 rows', 'Do not add popups. Make the list load 20 rows.'],
    ["i dont want ads on the home page, and the logo is blurry", "The logo is blurry. I don't want ads on the home page."],
    ['its driving me crazy. the modal closes when i scroll', 'The modal closes when I scroll.'],
    ['dont push the branch and never delete the old logs', 'Avoid pushing the branch, and never delete the old logs.'],
    ['do not ship it without a test', "Don't ship it without a test."],
    ['why dont we add a toggle for sounds', 'Add a toggle for sounds.'],
    ['do not touch the api, fix the form on it', 'Leave the API alone. Fix the form on it.'],
    ['dont use tabs use spaces in the yaml', 'Use spaces in the YAML, not tabs.'],
    ['Do not commit, push or deploy. Fix the footer.', 'Fix the footer. Do not commit, push, or deploy.'],
    ['no the header is fine, fix the footer on phones', 'The header is fine. Fix the footer on phones.'],
    ['hey can u check why the emails arent going out since yesterday, i think its the smtp thing', "Check why the emails haven't been going out since yesterday. I think it's the SMTP setup."],
    ['the dropdown on settings is cut off on my iphone, dont change the desktop one tho its fine', "The dropdown on settings is cut off on my iPhone. Don't change the desktop one; it's fine."],
    ['add a csv export to the orders table n make sure it doesnt include deleted ones', 'Add a CSV export to the orders table and make sure it excludes deleted ones.'],
    ['pls dont redesign anything just make the buttons bigger', "Don't redesign anything; just make the buttons bigger."],
    ['move the search bar above the tabs and kill the second filter row, we dont need it', 'Move the search bar above the tabs and remove the unneeded second filter row.'],
    ['do not break the old links when u rename the routes', 'Rename the routes without breaking the old links.'],
    ['when u upload a pic bigger than 5mb it just spins forever, show an error instead', 'When you upload a picture bigger than 5 MB, it spins forever. Show an error instead.'],
    ['same thing on the billing page btw. n the totals r wrong, should be 2 decimals not 3', 'The same thing happens on the billing page. The totals are also wrong: they should have 2 decimals, not 3.'],
    ['i dont think the cache works, the page is slow every time. can u look into it', 'The cache does not seem to work; the page is slow every time. Please look into it.'],
    ['dont let ppl submit twice, disable the btn after the first click', "Don't let people submit twice. Disable the button after the first click."],
    ['dont touch the nav btw, and make the cards smaller', "Don't touch the nav. Make the cards smaller."],
    ['dont use the old logo lol. put the new one on the about page', "Put the new logo on the about page. Don't use the old one."],
    ['dont merge it til i say so, just open the pr', "Just open the PR. Don't merge it until I say so."],
    ['never mind the colors. fix the spacing in the sidebar', 'Fix the spacing in the sidebar.'],
    ['we dont have much time so just fix the crash on the cart page', 'Just fix the crash on the cart page; time is short.'],
    ['it doesnt save and i dont get any error, fix it', "It doesn't save and there is no error. Fix it."],
    ['dont add any more deps pls, use what we have', "Use what we have; don't add more dependencies."],
    ['dont delete my stuff when u clean the downloads folder', "Clean the downloads folder, but don't delete my files."],
    ['use the staging db, not prod, for the import', 'For the import, use the staging DB and not prod.'],
    ['ship it on the 4th not the 14th', 'Ship it on the 4th, not the 14th.'],
    ['stop sending the weekly email, and add an unsubscribe link', "Don't send the weekly email, and add an unsubscribe link."],
    ['make the header sticky. only on desktop tho', 'Make the header sticky on desktop only.'],
    ['delete every branch except main', 'Delete every branch but not main.'],
    ['leave the footer alone n fix the header', 'Fix the header. Do not touch the footer.'],
    ['use pnpm instead of npm', 'Use pnpm, not npm.'],
    ['only show the banner to new users', 'Show the banner only to new users.'],
    ['i dont like the blue, try something warmer but keep the logo as is', "I don't like the blue. Try something warmer, but keep the logo as it is."],
    ['when i hit enter it sends twice sometimes. no idea why', "Pressing Enter sometimes sends the message twice. I don't know why."],
    ['make it so you cant delete a project if it still has chats running', 'Prevent deleting a project while it still has chats running.'],
    ['why is there no back button here. add one', "Add a back button here; there isn't one."],
    ['max 200 chars in the bio, min 10', 'Allow at most 200 characters in the bio and at least 10.'],
    ['wait 30 secs then retry, two times max', 'Wait 30 seconds, then retry at most 2 times.'],
    ['raise it 5 percent, 20 bucks a month is fine', 'Raise it 5%. $20 per month is fine.'],
    ['the sync takes 2 min, should be 10 on battery', 'The sync takes 2 minutes. It should be 10 minutes on battery.'],
    ['rename getUser to fetchUser on my iphone branch.its in user_store.ts', 'Rename getUser to fetchUser on my iPhone branch. It is in user_store.ts.'],
    ['change the title and dont change the url', 'Change the title. Keep the URL unchanged.'],
    ['keep the sidebar as is but make the top bar thinner', "Don't change the sidebar, but make the top bar thinner."],
    ['there is no way to close the popup on a phone', 'The popup cannot be closed on a phone.'],
    ['there are no more than 5 rows on the page and it still lags', 'The page has at most 5 rows, yet it still lags.'],
  ]
  const BAD: Array<[string, string]> = [
    ['show 25 rows and sort by date', 'Show rows and sort by date.'],
    ['rename it to "Plan page" and sort by date', 'Rename it and sort by date.'],
    ['Add a dark mode toggle to the settings page. Write Playwright coverage for keyboard navigation.', 'Add a dark mode toggle to the settings page.'],
    ['Add a dark mode toggle to the settings page. Then run the tests.', 'Add a dark mode toggle to the settings page.'],
    ['Fix the login page. Update the changelog.', 'Fix the login page.'],
    ['Fix the login page. It crashes on phones.', 'Fix the login page.'],
    ...["I'm sorry, but I can't help with that.", 'I cannot assist with this request.', "I can't fulfill this request.", 'I am unable to process this request.', "Unfortunately, I can't help with that.", 'I cannot rewrite this message.', "I'm sorry, but this is not something I can assist with.", "I won't be able to do this."].map((r): [string, string] => ['fix teh login buttn', r]),
    ['cap uploads at 20 mb and keep 3 backups', 'Cap uploads at 200 MB and keep 3 backups.'],
    ['ship it on the 4th not the 14th', 'Ship it on the 14th.'],
    ['wait 10 secs before the retry and stop after 100 tries', 'Wait 100 seconds before the retry and stop after 100 tries.'],
    ['wait a bit before the retry', 'Wait 30 seconds before the retry.'],
    ['move the 2 buttons 10px left', 'Move the 10 buttons 2px left.'],
    ['no more than 3 retries', 'At least 3 retries.'],
    ['fix the import in src/app.ts', 'Fix the import in src/app.tsx.'],
    ['help me write the release notes', "I'm sorry, but I can't help with that request."],
    ['process the request queue faster', 'I am unable to process this request.'],
    ['i cant log in, fix the login page', "I can't help with that."],
  ]
  const RULES_LOST: Array<[string, string]> = [
    ['Fix the login page. Do not push.', 'Fix the login page.'],
    ['Fix the login page, it shows no error. Do not push.', 'Fix the login page, it shows no error.'],
    ['Do not touch the API. Fix the header. Do not push.', 'Do not touch the API. Fix the header.'],
    ['Do not delete the old logs. Stop the dev server when you finish.', 'Delete the old logs. Stop the dev server when you finish.'],
    ['Do not delete logs. Do not delete backups. Fix the footer.', 'Do not delete logs. Fix the footer.'],
    ['Do not delete logs. Do not delete backups. Fix the footer.', 'Do not delete logs. Delete backups. Fix the footer.'],
    ['Do not push to main. Fix the footer.', 'Fix the footer, then push to main.'],
    ['Never deploy on Fridays. Fix the cron job.', 'Deploy on Fridays. Fix the cron job.'],
    ['no popups on the home page, and fix the logo', 'Add popups to the home page and fix the logo.'],
    ['Do not commit, push or deploy. Fix the footer.', 'Do not commit or push. Fix the footer.'],
    ['Do not touch the API and the database. Fix the form.', 'Do not touch the API. Fix the form.'],
    ['Do not change the header color.', 'Change the header color, not the footer.'],
    ['Do not change the button. Fix the form.', "Change the button, don't add a button. Fix the form."],
    ['Fix the login page. Do not push.', "Fix the login page. Don't forget to push."],
    ['Fix the login page. Do not push.', 'Fix the login page. Do not stop pushing.'],
    ['Fix the login page. Do not push.', "Fix the login page. Don't worry, push when you are done."],
    ['Do not use the new API. Fix the form.', 'Use the new API. Do not use the old API. Fix the form.'],
    ['Dont run the migrations yet, fix the seed file first', 'Fix the seed file, then run the migrations.'],
    ['You must not restart the server. Update the docs.', 'Restart the server. Update the docs.'],
    ['Do not skip the tests. Fix the form.', 'Skip the tests. Fix the form.'],
    ['fix the form dont push it and dont touch the nav', 'Fix the form and touch the nav. Do not push it.'],
    ['No new pages. No new buttons. Fix the form.', 'No new pages. Fix the form.'],
    ['ship it on the 4th not the 14th', 'Ship it on the 14th, not the 4th.'],
    ['use the staging db, not prod, for the import', 'Use the prod DB, not staging, for the import.'],
    ['remove the banner from checkout but not from the home page', 'Remove the banner from checkout and from the home page.'],
    ['stop sending the weekly email, and add an unsubscribe link', 'Send the weekly email and add an unsubscribe link.'],
    ['stop sending the weekly email, and add an unsubscribe link', 'Do not stop sending the weekly email, and add an unsubscribe link.'],
    ['keep the old endpoint working while u add the new one', 'Add the new endpoint.'],
    ['keep the old endpoint working while u add the new one', 'Keep the new endpoint working while you add the old one.'],
    ['make the header sticky. only on desktop tho', 'Make the header sticky.'],
    ['make the header sticky. only on desktop, the phone is fine', 'Make the header sticky only on the phone. The desktop is fine.'],
    ['Ask me before you delete anything. Clean up the uploads folder.', 'Clean up the uploads folder.'],
    ['refund anyone charged after march 3 but dont email them', 'Refund anyone charged after March 3 and email them.'],
    ['it should work without signing in', 'It should work after signing in.'],
    ['do not email users before monday. send the report to me', 'Do not email users. Send the report to users before Monday.'],
    ['the api must stay read only. add the list page', 'Add the list page and write access to the API.'],
    ['only admins can see the export button', 'Everyone can see the export button.'],
    ['only admins can see the export button', 'Admins can only see the export button.'],
    ['delete every branch except main', 'Delete every branch, main too.'],
    ['delete every branch except main', 'Delete main except every branch.'],
    ['leave the footer alone n fix the header', 'Leave the header alone and fix the footer.'],
    ['use pnpm instead of npm', 'Use npm instead of pnpm.'],
    ['change the title to "My Orders" and the button to "Pay now"', 'Change the title to "Pay now" and the button to "My Orders".'],
    ['rename getUser to fetchUser everywhere except in the tests', 'Rename fetchUser to getUser everywhere except in the tests.'],
    ['move user_id over to account_id', 'Move account_id over to user_id.'],
    ['start it on port 3000 then open /settings', 'Start it on port 3000, then open /setup.'],
    ['start it on port 3000 then open /settings', 'Start it on port 3000, then open /settings and /setup.'],
    ['refresh the board every 5 min, 10 on battery', 'Refresh the board every 5 seconds, 10 on battery.'],
    ['the export should have a 5% discount column next to the price', 'The export should have a $5 discount column next to the price.'],
    ['set the spend limit to $20 a month', 'Set the spend limit to $20 a day.'],
    ['send the digest at 9am', 'Send the digest at 9 PM.'],
    ['let me know when its done, i wanna test it on my phone before u deploy', "Let me know when it's done and deployed. I want to test it on my phone."],
    ['the totals are wrong for customers with more than one address', 'The totals are wrong for customers with one address.'],
    ['ask me first if u need to install anything', 'Install anything you need first.'],
    ['make two versions of the hero, one dark one light', 'Make three versions of the hero, one dark and one light.'],
    ['the search is super slow with 2k items, can we cache it', 'The search is very slow with 2k items. Remove the cache.'],
    ['show the hint until they type', 'Show the hint when they type.'],
    ['max 200 chars in the bio, min 10', 'Allow at least 200 characters in the bio and at most 10.'],
    ['add a dark mode toggle, no need for a system option', 'Add a dark mode toggle and a system option.'],
    ['change the title and dont change the url', 'Change the URL and keep the title unchanged.'],
    ['the export no longer works on phones', 'The export works on phones.'],
    ['delete the old logs and fix the form', 'Do not delete the old logs. Fix the form.'],
    ['i cant log in, fix the login page', "I can't fix the login page."],
  ]
  const taken = async (rows: Array<[string, string]>) => {
    const out: string[] = []
    for (const [draft, tidied] of rows) if ((await tidyText(draft, reply(`<tidied>${tidied}</tidied>`))).text !== draft) out.push(`${draft} -> ${tidied}`)
    return out
  }

  it('takes a good rewrite: typos, filler, repeats and reworded rules', async () => {
    const ok = new Set(await taken(GOOD))
    assert.deepEqual(GOOD.map(([d, t]) => `${d} -> ${t}`).filter(x => !ok.has(x)), [])
  })

  it('keeps the text on a lost number, quote or sentence, and on a refusal', async () => assert.deepEqual(await taken(BAD), []))

  it('keeps the text when a rule is dropped or turned around', async () => assert.deepEqual(await taken(RULES_LOST), []))

  it('holds a right rewrite that swaps "after" for "then": it cannot tell it from a turned order', async () => {
    const draft = 'dont forget to run teh tests after u fix the form', good = 'Fix the form, then run the tests.'
    const r = await tidyText(draft, reply(`<tidied>${good}</tidied>`))
    assert.deepEqual([r.text, r.offer], [draft, good])
  })

  it('offers the rewrite it held back, never for a refusal, a key or an empty answer', async () => {
    const held = await tidyText('ultrathink wait 45 seconds then retry 3 times', reply('<tidied>Wait, then retry 3 times.</tidied>'))
    assert.deepEqual(held, { text: 'wait 45 seconds then retry 3 times ultrathink', note: 'Tidy dropped 45, so your text is kept.', offer: 'Wait, then retry 3 times. ultrathink' })
    const vocab = { words: { BH: 'Bounty Hunter' }, skip: [] }
    assert.match((await tidyMessage('file it under bh. do not push', reply('<tidied>File it under BH.</tidied>'), [], vocab)).offer!, /^File it under BH\.\n\n\(My words: BH/)
    for (const [draft, answer] of [['fix teh login buttn', "<tidied>I can't help with that.</tidied>"], ['fix teh login buttn', '<tidied>That request goes against my guidelines.</tidied>'], ['fix teh login buttn', ''], ['fix teh login buttn', '<tidied></tidied>'], ['use sk-ant-api03-' + 'a'.repeat(40), '<tidied>Use it.</tidied>']]) {
      const r = await tidyText(draft, reply(answer))
      assert.deepEqual([r.text, r.offer], [draft, undefined], answer)
      assert.ok(r.note)
    }
  })

  it('never sends a secret or a slash command, and only fixes spacing on them', async () => {
    let asked = false
    const spy = async () => { asked = true; return '' }
    const key = await tidyText('use sk-ant-api03-' + 'a'.repeat(40) + '   \n\n\n\nnow', spy)
    assert.equal(asked, false)
    assert.match(key.note!, /key/)
    assert.match((await tidyText('key AIzaSyA' + 'b'.repeat(32) + ' here', spy)).note!, /key/)
    assert.equal((await tidyText('/effort high  ', spy)).text, '/effort high')
    assert.equal(asked, false)
  })

  it('keeps ultrathink and ultracode out of the rewrite and puts them back once at the end', async () => {
    let sent = ''
    const out = await tidyText('ultrathink why is mirofish in ship ultrathink', async p => { sent = p; return '<tidied>Why is MiroFish in Ship?</tidied>' })
    assert.equal(out.text, 'Why is MiroFish in Ship? ultrathink')
    assert.doesNotMatch(sent, /ultrathink/)
    assert.equal((await tidyText('Ultracode', async () => { throw new Error('no call') })).text, 'ultracode')
  })

  it('returns blank text as it was without a call', async () => {
    assert.deepEqual(await tidyText('  \n ', async () => { throw new Error('no call') }), { text: '  \n ' })
  })
})

describe('tidy with Kenneth\'s words', () => {
  const vocab = { words: { BH: 'Bounty Hunter, a Clearcard spending category' }, skip: ['pls'] }

  it('sends the known words and the meanings this draft uses, and reads back new words it cannot place', async () => {
    let sent = ''
    const out = await tidyText('tag the mirofsh run as BH and ping zorp pls', async p => { sent = p; return '<tidied>Tag the MiroFish run as BH and ping zorp.</tidied>\n<unknown>zorp, BH, pls, Ship, gone</unknown>' }, 1000, { vocab, names: ['Armasu'] })
    assert.match(sent, /<words>[\s\S]*Armasu[\s\S]*MiroFish[\s\S]*BH: Bounty Hunter/)
    assert.match(sent, /<unknown> tags/)
    assert.deepEqual(out, { text: 'Tag the MiroFish run as BH and ping zorp.', unknown: ['zorp'] })
  })

  it('says how the writer wants the chat to run, also when the text is kept as typed', async () => {
    let sent = ''
    const ctx = { vocab }, ask = (a: string) => async (p: string) => { sent = p; return a }
    assert.equal((await tidyText('go on alone, i nap', ask('<tidied>Go on alone, I nap.</tidied><loop>autopilot</loop>'), 1000, ctx)).loop, 'autopilot')
    assert.match(sent, /<loop> tags/)
    assert.equal((await tidyText('fix src/a.ts pls', ask('<tidied>Fix it.</tidied><loop>turn</loop>'), 1000, ctx)).loop, 'turn')
    assert.equal((await tidyText('fix the header', ask('<tidied>Fix the header.</tidied><loop>forever</loop>'), 1000, ctx)).loop, undefined)
  })

  it('drops an unknown word Tidy rewrote (a typo) and a term the draft defines', async () => {
    const out = await tidyText('Os tjos done, also tira is traditional ira', reply('<tidied>Is this done? Also, tira is a traditional IRA.</tidied><defined>tira: traditional IRA</defined><unknown>tjos, tira</unknown>'), 1000, { vocab })
    assert.deepEqual(out, { text: 'Is this done? Also, tira is a traditional IRA.', defined: [{ word: 'tira', means: 'traditional IRA' }] })
  })

  it('tidyMessage saves terms the message defines, names them, and sends their meaning along', async () => {
    const saved: string[] = []
    const save = (w: string, m: string) => { saved.push(`${w}=${m}`); return { words: { ...vocab.words, [w]: m }, skip: [] } }
    const out = await tidyMessage('rira is roth ira, move rira money', reply('<tidied>rira is a Roth IRA. Move the rira money.</tidied><defined>rira: Roth IRA\nBH: something else</defined>'), [], vocab, save)
    assert.deepEqual(saved, ['rira=Roth IRA'])
    assert.deepEqual(out.learned, ['rira'])
    assert.equal(out.defined, undefined)
    assert.match(out.text, /\(My words: rira means Roth IRA\.\)$/)
  })

  it('without words the prompt and the reply stay as before', async () => {
    assert.doesNotMatch(tidyPrompt('hi'), /<words>|<unknown>/)
    assert.deepEqual(await tidyText('fix it', reply('<tidied>Fix it.</tidied><unknown>zz</unknown>')), { text: 'Fix it.' })
  })

  it('tidyMessage adds one line with the taught words the message uses, never on a slash command', async () => {
    const out = await tidyMessage('file it under bh', reply('<tidied>File it under BH.</tidied><unknown></unknown>'), [], vocab)
    assert.equal(out.text, 'File it under BH.\n\n(My words: BH means Bounty Hunter, a Clearcard spending category.)')
    assert.equal((await tidyMessage('/effort high', reply(''), [], vocab)).text, '/effort high')
    assert.equal((await tidyMessage('fix it', reply('<tidied>Fix it.</tidied>'), [], vocab)).text, 'Fix it.')
  })
})

describe('keepers and prompt', () => {
  it('finds paths, URLs, file names and code spans, minus trailing punctuation', () => {
    assert.deepEqual(keepers('Open web/lib/route.ts, then https://a.b/c. Run `pnpm test` on nav.css!'), ['web/lib/route.ts', 'https://a.b/c', '`pnpm test`', 'nav.css'])
  })

  it('wraps the draft after the rules', () => {
    assert.match(tidyPrompt('hi'), /Fix typos[\s\S]*<draft>\nhi\n<\/draft>$/)
  })
})

test('POST /hub/tidy answers the tidied text to the token holder, checks size, keeps the text on error', async () => {
  const { HubService } = await import('../src/hub/hub-service')
  const { handleHub } = await import('../src/hub/routes')
  const hub = new HubService()
  let fail = false
  const tidy = async (t: string) => { if (fail) throw new Error('down'); return { text: `tidied: ${t}` } }
  const call = (body: string, token = hub.token) => handleHub(hub, 'POST', `/hub/tidy?token=${token}`, body, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, tidy)
  assert.equal((await call('{"text":"a"}', 'nope'))?.status, 403)
  assert.deepEqual(JSON.parse((await call('{"text":"a"}'))!.body), { text: 'tidied: a' })
  assert.equal((await call('{"text":"  "}'))?.status, 400)
  assert.equal((await call(JSON.stringify({ text: 'x'.repeat(8001) })))?.status, 400)
  fail = true
  assert.deepEqual(JSON.parse((await call('{"text":"a"}'))!.body), { text: 'a', note: 'Tidy failed, so your text is kept.' })
})
