import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plan, regions, deps, launch, PROBE } from './ui-check.mjs';

test('plan runs each url at every width; a state with its own width keeps it', () => {
  const p = plan({ urls: ['http://x.test/?demo#/today'], widths: [390, 1440], prep: 'close()' });
  assert.equal(p.prep, 'close()');
  assert.deepEqual(p.states.map((s) => [s.name, s.width, s.height, s.url]), [
    ['today@390', 390, 844, 'http://x.test/?demo#/today'],
    ['today@1440', 1440, 900, 'http://x.test/?demo#/today'],
  ]);
  const f = join(mkdtempSync(join(tmpdir(), 'ui-check-')), 'states.json');
  writeFileSync(f, JSON.stringify({ prep: 'p()', states: [
    { name: 'add-sheet', path: '/#/today', setup: 'open()', sheet: true },
    { name: 'cards@430', path: '/#/cards', width: 430, height: 900 },
  ] }));
  const q = plan({ file: f, base: 'http://x.test', widths: [390, 430] });
  assert.equal(q.prep, 'p()');
  assert.deepEqual(q.states.map((s) => [s.name, s.width, s.height, s.url, !!s.sheet]), [
    ['add-sheet@390', 390, 844, 'http://x.test/#/today', true],
    ['add-sheet@430', 430, 932, 'http://x.test/#/today', true],
    ['cards@430', 430, 900, 'http://x.test/#/cards', false],
  ]);
});

test('urls that differ only by query get their own names', () => {
  const p = plan({ urls: ['http://x.test/?demo#/today', 'http://x.test/?demo&look=night#/today'], widths: [390] });
  assert.deepEqual(p.states.map((s) => s.name), ['today@390', 'demo-look-night-today@390']);
});

test('regions merges near changed pixels and splits far ones', () => {
  const w = 64, h = 64, m = new Uint8Array(w * h * 4);
  for (const [x, y] of [[1, 1], [2, 2], [3, 3], [12, 3], [60, 60], [61, 60], [62, 61]]) m[(y * w + x) * 4 + 3] = 255;
  assert.deepEqual(regions(m, w, h).map((r) => [r.x, r.y]), [[0, 0], [56, 56]]);
});

// One planted case per probe rule plus look-alikes it must skip.
const css = `<style>body{margin:0;font:16px/20px sans-serif}
.btn{display:inline-block;box-sizing:border-box;height:48px;padding:0 12px;border:1px solid #333;border-radius:8px;background:#eee;font:16px/20px sans-serif;color:#000;text-decoration:none}</style>`;

const page1 = css + `<main style="padding:8px 8px 240px">
  <div style="position:relative"><h1 id="ov-h" style="font:24px/30px sans-serif;margin:0">Overlap heading</h1>
    <span id="ov-pill" style="position:absolute;left:40px;top:4px">pill text</span>
    <span aria-hidden="true" style="position:absolute;left:120px;top:4px">deco</span>
    <span style="position:absolute;left:60px;top:6px;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">screen reader only</span></div>
  <div style="position:relative;margin-top:8px"><span id="adorn" style="position:absolute;left:8px;top:14px">$</span>
    <input id="amt" style="box-sizing:border-box;height:48px;width:200px;padding-left:20px;border:1px solid #333"></div>
  <a href="#" id="clip" class="btn" style="width:60px;overflow:hidden;white-space:nowrap;line-height:46px">Add a card</a>
  <a href="#" id="ell" class="btn" style="width:60px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;line-height:46px">Add a card</a>
  <button id="offc" class="btn" style="padding:0 12px 20px">Record</button>
  <button id="okc" class="btn">Centered</button>
  <a href="#" id="stack" style="display:inline-flex;flex-direction:column;align-items:center;height:56px;width:60px"><svg aria-hidden="true" width="24" height="24"><rect width="24" height="24"/></svg>Home</a>
  <button id="bar" class="btn" style="height:56px;width:200px;display:inline-flex;flex-direction:column;justify-content:flex-start"><span>Food</span><span aria-hidden="true" style="display:block;height:6px;width:100%;margin-top:4px;background:#3a3"></span></button>
  <button id="tiny" style="width:18px;height:18px;padding:0">?</button>
  <details><summary style="height:44px;line-height:44px">More</summary><div style="margin-top:-40px">Hidden fold text</div><button style="width:10px;height:10px"></button></details>
  <div style="font:40px/36px sans-serif">$1,234.56</div><div>Text right under a big amount</div>
  <p>Read the <a href="#">terms</a> before you start.</p>
  <div id="wide" style="width:480px;height:4px"></div>
</main>
<div style="position:fixed;bottom:0;left:0;right:0;height:64px;background:#fff">Bottom bar</div>
<div id="menu" popover style="inset:auto;left:300px;top:100px;width:200px;margin:0">Menu item</div>
<script>document.getElementById('menu').showPopover()</script>`;

const page2 = css + `<h1 style="margin:0">Behind</h1><span style="position:absolute;top:10px;left:20px">behind overlap</span>
<dialog id="d" style="margin:auto 0 0;width:100%;max-width:none;padding:0;border:0">
  <div style="padding:16px"><p>Sheet body</p></div>
  <div id="fbar" style="position:fixed;bottom:0;left:0;right:0;height:80px;background:#fff">New accounts start at $0</div>
  <div style="padding:16px"><button id="save" class="btn">Save</button></div>
</dialog><script>document.getElementById('d').showModal()</script>`;

test('only the top modal is checked, including a button under its fixed bar', (t) => {
  const html = `<title>Stacked sheets</title><meta name="viewport" content="width=device-width">
    <style>
      body{margin:0} section{background:#ddd;margin:16px;height:180px}
      dialog{margin:auto 0 0;padding:0;border:0;width:100%;max-width:none}
      button{display:block;height:48px;width:100%;border:1px solid}
      #confirm{width:calc(100% - 64px);margin:0 32px}
      footer{position:sticky;bottom:0}
    </style>
    <section>Accounts</section><section>Payments</section>
    <dialog><footer><button id="cancel">Cancel</button></footer></dialog>
    <dialog><button id="confirm">Confirm</button></dialog>
    <script>for (const d of document.querySelectorAll('dialog')) d.showModal()</script>`;
  const out = mkdtempSync(join(tmpdir(), 'ui-check-'));
  t.after(() => rmSync(out, { recursive: true }));
  const file = join(out, 'states.json');
  const sheet = { path: 'data:text/html,' + encodeURIComponent(html), width: 390, sheet: true };
  writeFileSync(file, JSON.stringify({ states: [
    { ...sheet, name: 'clean' },
    { ...sheet, name: 'covered', setup: `document.querySelector('#confirm').insertAdjacentHTML('afterend',
      '<div style="position:fixed;bottom:0;left:0;width:100%;height:48px;background:white"></div>')` },
  ] }));
  const run = spawnSync(process.execPath, [join(import.meta.dirname, 'ui-check.mjs'), '--states', file, '--out', out], { encoding: 'utf8' });
  assert.equal(run.status, 1, run.stderr || run.stdout);
  const { findings } = JSON.parse(readFileSync(join(out, 'findings.json')));
  assert.deepEqual(findings.map((f) => [f.state, f.checker, f.rule, f.selector]), [
    ['covered', 'probe', 'covered', 'button#confirm'],
    ['covered', 'vlint', 'covered', '#confirm'],
  ]);
});

test('off-center waits until the whole button is visible', async () => {
  const b = await launch((await deps()).pw, 'chromium');
  try {
    const p = await b.newPage();
    await p.setContent(css + `<div style="height:48px;overflow:auto">
      <div style="height:24px"></div><button id="edge" class="btn" style="display:block;padding-bottom:10px">Record</button>
    </div>`);
    const offCenter = async () => (await p.evaluate(PROBE)).filter((f) => f.rule === 'off-center').map((f) => f.selector);
    assert.deepEqual(await offCenter(), []);
    await p.evaluate(() => document.querySelector('#edge').scrollIntoView());
    assert.deepEqual(await offCenter(), ['button#edge']);
  } finally {
    await b.close();
  }
});

test('probe flags each planted case and skips the look-alikes', async () => {
  const cases = [
    [page1, ['clipped-text a#clip', 'off-center button#offc', 'overlap h1#ov-h', 'page-scroll div#wide', 'popup-offscreen div#menu', 'tap-size button#tiny']],
    [page2, ['covered button#save']],
  ];
  const b = await launch((await deps()).pw, 'chromium');
  try {
    for (const [html, want] of cases) {
      const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
      await p.setContent(html);
      assert.deepEqual((await p.evaluate(PROBE)).map((f) => f.rule + ' ' + f.selector).sort(), want);
    }
  } finally {
    await b.close();
  }
});
