#!/usr/bin/env node
// Layout checks on live pages at phone and desktop widths, open sheets included.
// usage: node ui-check.mjs <url>... | --states <file> [--base <url>]
//   [--prep <js>] [--widths 390,430,1280,1440] [--checkers probe,layout-guards,vlint] [--browser chromium|webkit|firefox]
//   [--baseline <dir> [--rebaseline]] [--out <dir>]
// Exit 0 clean, 1 findings, 2 a state could not be checked.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CACHE = process.env.UI_CHECK_CACHE || join(homedir(), '.cache', 'ui-check');
const PKGS = ['playwright-core@1.66.0', 'layout-guards@0.1.2', 'pixelmatch@8.0.0', 'pngjs@7.0.0'];
// vlint is not on npm; a release asset can be replaced, so its hash is pinned too
const VLINT = { url: 'https://github.com/vaportown/vlint/releases/download/v0.9.4/vaportown-vlint-0.9.4.tgz',
  sha256: 'b7bd40dda209ca77eb99fa92491df3c73513eb8027a9fb3938793d968f53690b' };
const HEIGHT = { 390: 844, 430: 932, 1280: 800, 1440: 900 };
export const PROBE = readFileSync(new URL('./probe.js', import.meta.url), 'utf8');

// Checkers install once into CACHE, never into the project being checked.
export async function deps() {
  const nm = join(CACHE, 'node_modules');
  if (!['playwright-core', 'layout-guards', 'pixelmatch', 'pngjs', '@vaportown/vlint'].every((p) => existsSync(join(nm, p, 'package.json')))) {
    mkdirSync(CACHE, { recursive: true });
    console.error('ui-check: installing checkers into ' + CACHE + ' (first run only)');
    const tgz = Buffer.from(await (await fetch(VLINT.url)).arrayBuffer());
    if (createHash('sha256').update(tgz).digest('hex') !== VLINT.sha256) throw new Error('ui-check: vlint download does not match its pinned hash, not installing');
    const local = join(CACHE, 'vaportown-vlint-0.9.4.tgz');
    writeFileSync(local, tgz);
    execFileSync('npm', ['i', '--prefix', CACHE, '--no-audit', '--no-fund', '--ignore-scripts', '--loglevel=error', ...PKGS, local], { stdio: ['ignore', 'ignore', 'inherit'] });
  }
  const req = createRequire(join(CACHE, 'package.json'));
  const esm = (id) => import(pathToFileURL(req.resolve(id)).href);
  return {
    pw: req('playwright-core'),
    checkLayout: req('layout-guards/playwright').checkLayout,
    inspectPage: (await esm('@vaportown/vlint')).inspectPage,
    pixelmatch: (await esm('pixelmatch')).default,
    PNG: req('pngjs').PNG,
  };
}

export async function launch(pw, name) {
  try {
    return await pw[name].launch();
  } catch (e) {
    if (!/Executable doesn't exist/.test(e.message)) throw e;
    execFileSync(process.execPath, [join(CACHE, 'node_modules/playwright-core/cli.js'), 'install', name], { stdio: ['ignore', 'ignore', 'inherit'] });
    return pw[name].launch();
  }
}

// One state per url, or per states-file entry, at each width; an entry with its own width keeps it.
export function plan({ urls = [], file, base, widths, prep }) {
  const src = file ? JSON.parse(readFileSync(file, 'utf8')) : { states: urls.map((path) => ({ path })) };
  const slug = (t) => t.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
  const owner = new Map();
  const states = src.states.flatMap((s) => (s.width ? [s] : widths.map((width) => {
    const url = new URL(s.path, base);
    let name = s.name || slug(url.pathname + url.hash) || 'home';
    // two urls that differ only by query (?look=night) would write the same frame
    if (!s.name && owner.has(name) && owner.get(name) !== url.href) name = slug(url.pathname + url.search + url.hash);
    owner.set(name, url.href);
    return { ...s, name: name + '@' + width, width };
  })));
  return {
    prep: src.prep || prep || '',
    states: states.map((s) => ({ ...s, height: s.height || HEIGHT[s.width] || (s.width <= 768 ? 844 : 900), url: new URL(s.path, base).href })),
  };
}

const CELL = 8;
// Changed regions of a pixelmatch diff mask: 8px cells, merged when within two cells of each other.
export function regions(mask, w, h, minPixels = 3) {
  const cols = Math.ceil(w / CELL), rows = Math.ceil(h / CELL), n = new Int32Array(cols * rows);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[(y * w + x) * 4 + 3]) n[((y / CELL) | 0) * cols + ((x / CELL) | 0)]++;
  const seen = new Uint8Array(cols * rows), out = [];
  for (let i = 0; i < n.length; i++) {
    if (!n[i] || seen[i]) continue;
    let x0 = cols, y0 = rows, x1 = 0, y1 = 0, px = 0;
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const c = stack.pop(), cx = c % cols, cy = (c / cols) | 0;
      px += n[c]; x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = cx + dx, ny = cy + dy, j = ny * cols + nx;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && n[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if (px >= minPixels) out.push({ x: x0 * CELL, y: y0 * CELL, w: Math.min(w, (x1 + 1) * CELL) - x0 * CELL, h: Math.min(h, (y1 + 1) * CELL) - y0 * CELL, px });
  }
  return out;
}

const rectOf = (page, sel) => !sel ? null : page.evaluate((s) => {
  try {
    const r = document.querySelector(s)?.getBoundingClientRect();
    return r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null;
  } catch { return null; }
}, sel);

// Both checkers take a selector. Stacked dialogs need not be siblings or have IDs.
const modalScope = (page) => page.evaluate(() => {
  const modal = [...document.querySelectorAll('dialog[open]:modal')].pop();
  if (!modal) return null;
  const path = [];
  for (let el = modal; el.parentElement; el = el.parentElement) {
    path.unshift(':nth-child(' + ([...el.parentElement.children].indexOf(el) + 1) + ')');
  }
  return ':root > ' + path.join(' > ');
});

async function layoutGuards(d, page, scope) {
  const r = await d.checkLayout(page, { verbose: true, root: scope });
  const sc = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
  // its boxes are document coordinates
  return Object.entries(r.results).flatMap(([rule, list]) => (list || []).map((f) => ({
    rule, selector: f.selector || null, message: f.label + ' ' + f.message,
    rect: f.box ? { x: Math.round(f.box.x - sc.x), y: Math.round(f.box.y - sc.y), w: Math.round(f.box.width), h: Math.round(f.box.height) } : null,
  })));
}

async function vlint(d, page, s, scope) {
  const opts = { scope, touch: s.width <= 820, tapTarget: 24, scroll: !s.sheet };
  const r = await page.evaluate('(' + d.inspectPage.toString() + ')(' + JSON.stringify(opts) + ')');
  return Promise.all(r.findings.map(async (f) => ({
    rule: f.kind, selector: f.selector || null, rect: await rectOf(page, f.selector), message: (f.where ? f.where + ': ' : '') + f.message,
  })));
}

async function screens(d, page, png, file, ref) {
  if (!existsSync(file) || ref.rebaseline) { writeFileSync(file, png); return []; }
  const a = d.PNG.sync.read(readFileSync(file)), b = d.PNG.sync.read(png);
  if (a.width !== b.width || a.height !== b.height) return [{ rule: 'size-changed', selector: null, rect: { x: 0, y: 0, w: b.width, h: b.height }, message: 'screenshot ' + b.width + 'x' + b.height + ', baseline ' + a.width + 'x' + a.height }];
  const mask = new d.PNG({ width: a.width, height: a.height });
  d.pixelmatch(a.data, b.data, mask.data, a.width, a.height, { threshold: 0.1, diffMask: true });
  const found = regions(mask.data, a.width, a.height);
  const sels = await page.evaluate((pts) => pts.map(([x, y]) => {
    const parts = [];
    for (let el = document.elementFromPoint(x, y), i = 0; el && el !== document.body && i < 3; i++, el = el.parentElement) {
      parts.unshift(el.id ? '#' + el.id : el.tagName.toLowerCase() + [...el.classList].slice(0, 2).map((c) => '.' + c).join(''));
      if (el.id) break;
    }
    return parts.join(' > ') || null;
  }), found.map((r) => [r.x + r.w / 2, r.y + r.h / 2]));
  return found.map((r, i) => ({ rule: 'changed-region', selector: sels[i], rect: { x: r.x, y: r.y, w: r.w, h: r.h }, message: r.px + ' px differ from ' + file }));
}

function args(argv) {
  const o = { urls: [] };
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) { o.urls.push(argv[i]); continue; }
    const next = argv[i + 1];
    o[argv[i].slice(2)] = next === undefined || next.startsWith('--') ? true : argv[++i];
  }
  return o;
}

async function main() {
  const o = args(process.argv.slice(2));
  if (o.help || (!o.urls.length && !o.states)) {
    console.error('usage: node ui-check.mjs <url>... | --states <file> [--base <url>] [--prep <js>] [--widths 390,430,1280,1440] [--checkers probe,layout-guards,vlint] [--browser chromium|webkit|firefox] [--baseline <dir> [--rebaseline]] [--out <dir>]');
    process.exit(2);
  }
  const widths = String(o.widths || '390,430,1280,1440').split(',').map(Number);
  const checkers = new Set(String(o.checkers || 'probe,layout-guards,vlint').split(','));
  const browserName = typeof o.browser === 'string' ? o.browser : 'chromium';
  const { prep, states } = plan({ urls: o.urls, file: o.states, base: o.base, widths, prep: typeof o.prep === 'string' ? o.prep : '' });
  const out = typeof o.out === 'string' ? o.out : join(tmpdir(), 'ui-check', new Date().toISOString().replace(/[:.]/g, '-'));
  mkdirSync(out, { recursive: true });
  if (o.baseline) mkdirSync(o.baseline, { recursive: true });
  const d = await deps();
  const browser = await launch(d.pw, browserName);
  const t0 = Date.now(), findings = [], errors = [];
  try {
    for (const s of states) {
      const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      const add = (checker, list) => list.forEach((f) => findings.push({ state: s.name, checker, ...f }));
      try {
        await page.goto(s.url, { waitUntil: 'load', timeout: 30000 });
        await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {}); // apps with live sockets never go idle
        await page.waitForTimeout(1500);
        if (prep) await page.evaluate(prep);
        if (s.setup) await page.evaluate(s.setup);
        await page.waitForTimeout(800);
        if (s.sheet && !(await page.$('dialog[open]'))) throw new Error('setup left no dialog[open]');
        const safe = s.name.replace(/[^a-z0-9@._-]+/gi, '_');
        const png = await page.screenshot({ animations: 'disabled', caret: 'hide' });
        writeFileSync(join(out, safe + '.png'), png);
        if (o.baseline) {
          // keyed without the origin so a before on one dev server compares with an after on another
          const u = new URL(s.url);
          const key = createHash('sha1').update(JSON.stringify([u.pathname + u.search + u.hash, s.width, s.height, prep, s.setup, browserName])).digest('hex').slice(0, 8);
          add('screens', await screens(d, page, png, join(o.baseline, safe + '-' + key + '.png'), o));
        }
        add('probe', await page.evaluate(PROBE));
        const scope = await modalScope(page);
        if (checkers.has('layout-guards')) add('layout-guards', await layoutGuards(d, page, scope));
        if (checkers.has('vlint')) add('vlint', await vlint(d, page, s, scope));
      } catch (e) {
        errors.push(s.name + ': ' + String(e.message).split('\n')[0]);
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
  }
  for (const f of findings) console.log([f.state, f.checker + '/' + f.rule, f.selector || '-', f.message, f.rect ? '[' + [f.rect.x, f.rect.y, f.rect.w, f.rect.h].join(',') + ']' : ''].join('  '));
  for (const e of errors) console.log('ERROR ' + e);
  const count = (c) => findings.filter((f) => f.checker === c).length;
  const by = ['probe', ...[...checkers].filter((c) => c !== 'probe'), ...(o.baseline ? ['screens'] : [])].map((c) => c + ' ' + count(c)).join(', ');
  writeFileSync(join(out, 'findings.json'), JSON.stringify({ browser: browserName, ms: Date.now() - t0, states: states.map((s) => s.name), errors, findings }, null, 2) + '\n');
  console.log('ui-check: ' + findings.length + ' findings (' + by + '), ' + errors.length + ' errors, ' + states.length + ' states, ' + browserName + ' -> ' + join(out, 'findings.json') + '; frames in ' + out);
  process.exit(errors.length ? 2 : findings.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) await main();
