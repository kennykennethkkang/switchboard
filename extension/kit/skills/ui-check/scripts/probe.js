// Layout probe. Runs in the page (page.evaluate or an agent-browser eval) and returns
// [{rule, selector, rect: {x, y, w, h} in viewport px, message}].
// Rules: overlap, clipped-text, off-center, popup-offscreen, covered, tap-size, page-scroll.
(() => {
  const vw = innerWidth, vh = innerHeight, phone = vw <= 768, minTap = phone ? 44 : 24;
  const styles = new Map();
  const cs = (e) => { let s = styles.get(e); if (!s) styles.set(e, (s = getComputedStyle(e))); return s; };
  const R = (e) => e.getBoundingClientRect();
  const rc = (r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  const box = (r) => ({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.right - r.left), h: Math.round(r.bottom - r.top) });
  const cut = (a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
  const w = (r) => r.right - r.left, h = (r) => r.bottom - r.top;
  const inside = (a, b, tol = 1) => a.left >= b.left - tol && a.right <= b.right + tol && a.top >= b.top - tol && a.bottom <= b.bottom + tol;
  const sel = (e) => {
    const one = (x) => {
      let s = x.tagName.toLowerCase();
      if (x.id) return s + '#' + CSS.escape(x.id);
      const c = typeof x.className === 'string' ? x.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
      return c.length ? s + '.' + c.map(CSS.escape).join('.') : s;
    };
    const p = e.parentElement;
    return !e.id && p && p !== document.body ? one(p) + ' > ' + one(e) : one(e);
  };
  const say = (e) => ((e.getAttribute && e.getAttribute('aria-label')) || e.innerText || e.value || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const out = [];
  const add = (rule, e, r, message) => out.push({ rule, selector: e ? sel(e) : null, rect: r ? box(r) : null, message });

  const modal = [...document.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).pop();
  const root = modal || document.body;
  const POPUP = ':popover-open, [role=menu], [role=listbox]';

  // Visible part of a box after overflow clipping, following the containing-block chain.
  const clipWalk = (r, a, pos, scrollOnly = false) => {
    for (; a && a !== document.documentElement; a = a.parentElement) {
      if (pos === 'fixed') break;
      const s = cs(a);
      if (pos === 'absolute' && s.position === 'static' && s.transform === 'none') continue;
      pos = s.position;
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      if (scrollOnly && !/auto|scroll|hidden/.test(s.overflow)) continue;
      const ar = R(a), l = ar.left + a.clientLeft, t = ar.top + a.clientTop;
      if (s.overflowX !== 'visible') r = cut(r, { left: l, right: l + a.clientWidth, top: -Infinity, bottom: Infinity });
      if (s.overflowY !== 'visible') r = cut(r, { left: -Infinity, right: Infinity, top: t, bottom: t + a.clientHeight });
    }
    return r;
  };
  // Nearest ancestor (text parent included) that clips, on the same chain as clipWalk.
  const clipperOf = (a) => {
    let pos = 'static';
    for (; a && a !== document.documentElement; a = a.parentElement) {
      if (pos === 'fixed') return null;
      const s = cs(a);
      if (pos === 'absolute' && s.position === 'static' && s.transform === 'none') continue;
      pos = s.position;
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') return a;
    }
    return null;
  };
  const unp = new Map();
  const unpainted = (e) => {
    if (unp.has(e)) return unp.get(e);
    let v = !e.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })
      || !!e.closest('script, style, template, svg title'); // closed <details> content fails checkVisibility
    if (!v) {
      const s = cs(e);
      if (s.clip !== 'auto' || /inset\(50%/.test(s.clipPath)) v = true;
      else { const r = clipWalk(rc(R(e)), e.parentElement, s.position); v = w(r) < 2 || h(r) < 2; }
    }
    unp.set(e, v);
    return v;
  };
  const hidden = (e) => unpainted(e) || !!e.closest('[aria-hidden="true"], [inert]');
  const clear = (c) => !c || c === 'transparent' || /rgba\(.*,\s*0\)$/.test(c);
  // a control whose own box shows (fill, border, shadow or a field); text-only buttons are judged by their text
  const boxed = (e) => { const s = cs(e); return e.matches('input, select, textarea') || !clear(s.backgroundColor) || s.boxShadow !== 'none'
    || ['Top', 'Right', 'Bottom', 'Left'].some((k) => parseFloat(s['border' + k + 'Width']) > 0 && !clear(s['border' + k + 'Color'])); };
  const lay = new Map();
  const layerOf = (e) => {
    if (lay.has(e)) return lay.get(e);
    const p = cs(e).position;
    const v = p === 'fixed' || p === 'sticky' || e.matches(':popover-open') ? e : e.parentElement ? layerOf(e.parentElement) : null;
    lay.set(e, v);
    return v;
  };
  const blockOf = (e) => { while (e.parentElement && cs(e).display === 'inline') e = e.parentElement; return e; };
  const all = [...root.querySelectorAll('*')];

  // Painted text fragments.
  const texts = [];
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = tw.nextNode()); ) {
    const p = n.parentElement;
    if (!n.textContent.trim() || !p || p.closest('option, textarea, noscript') || hidden(p)) continue;
    const rg = document.createRange();
    rg.selectNodeContents(n);
    const raw = [...rg.getClientRects()].filter((r) => r.width >= 1 && r.height >= 1).map(rc);
    if (!raw.length) continue;
    const br = R(blockOf(p));
    // glyphs may overrun their line box by up to 6px without being cut or colliding
    const clamped = raw.map((r) => ({ ...r,
      top: r.top < br.top && br.top - r.top <= 6 ? br.top : r.top,
      bottom: r.bottom > br.bottom && r.bottom - br.bottom <= 6 ? br.bottom : r.bottom }));
    const vis = clamped.map((r) => clipWalk(r, p, 'static')).filter((r) => w(r) > 0 && h(r) > 0);
    if (!vis.length) continue;
    texts.push({ p, raw, vis, layer: layerOf(p), text: n.textContent.trim().replace(/\s+/g, ' ').slice(0, 30) });
  }

  // overlap: text on text, text on control, control on control (same paint layer only).
  const CTRL = 'button, input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=switch]';
  const ctrls = all.filter((e) => e.matches(CTRL) && !hidden(e) && boxed(e)).map((e) => ({ e, r: clipWalk(rc(R(e)), e.parentElement, cs(e).position), layer: layerOf(e) }));
  const seen = new Set();
  const once = (a, b) => { const k = sel(a) + '|' + say(a) + '|' + sel(b) + '|' + say(b); if (seen.has(k)) return false; seen.add(k); return true; };
  const hit = (a, b) => { const i = cut(a, b); return w(i) > 2 && h(i) > 3 ? i : null; };
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const a = texts[i], b = texts[j];
    if (a.p === b.p || a.layer !== b.layer) continue;
    for (const ra of a.vis) for (const rb of b.vis) {
      const x = hit(ra, rb);
      if (x && once(a.p, b.p)) add('overlap', a.p, x, '"' + a.text + '" overlaps "' + b.text + '" (' + sel(b.p) + ') by ' + Math.round(w(x)) + 'x' + Math.round(h(x)));
    }
  }
  for (const c of ctrls) {
    for (const t of texts) {
      if (t.layer !== c.layer || c.e.contains(t.p) || t.p.contains(c.e)) continue;
      for (const r of t.vis) {
        const x = hit(r, c.r);
        // text wholly inside a field is an adornment ($ prefix, floating label)
        if (x && !inside(r, c.r) && once(t.p, c.e)) add('overlap', t.p, x, '"' + t.text + '" overlaps ' + sel(c.e) + ' "' + say(c.e) + '" by ' + Math.round(w(x)) + 'x' + Math.round(h(x)));
      }
    }
    for (const d of ctrls) {
      if (d === c || d.layer !== c.layer || c.e.contains(d.e) || d.e.contains(c.e) || inside(d.r, c.r) || inside(c.r, d.r)) continue;
      const x = hit(c.r, d.r);
      if (x && once(c.e, d.e) && once(d.e, c.e)) add('overlap', c.e, x, sel(c.e) + ' "' + say(c.e) + '" overlaps ' + sel(d.e) + ' "' + say(d.e) + '"');
    }
  }

  // clipped-text: text cut by an overflow hidden or clip box with no ellipsis.
  const cutBoxes = new Set();
  for (const t of texts) {
    const a = clipperOf(t.p);
    if (!a || cutBoxes.has(a)) continue;
    const s = cs(a), ar = R(a), l = ar.left + a.clientLeft, tp = ar.top + a.clientTop;
    const cx = /hidden|clip/.test(s.overflowX) && s.textOverflow !== 'ellipsis';
    const cy = /hidden|clip/.test(s.overflowY) && s.webkitLineClamp === 'none';
    let dx = 0, dy = 0;
    for (const r of t.raw) {
      if (cx) dx = Math.max(dx, r.right - (l + a.clientWidth), l - r.left);
      if (cy) dy = Math.max(dy, r.bottom - (tp + a.clientHeight), tp - r.top);
    }
    if (dx > 2 || dy > 6) {
      cutBoxes.add(a);
      add('clipped-text', a, ar, '"' + say(a) + '" is cut off: text runs ' + Math.round(Math.max(dx, dy)) + 'px past a box with overflow ' + s.overflowX + '/' + s.overflowY);
    }
  }

  // off-center: one-line label off the vertical middle of a button, tab, pill or summary.
  for (const e of all) {
    if (hidden(e) || cs(e).display === 'inline') continue;
    const s = cs(e), r = R(e);
    if (r.height > 64 || r.height < 12) continue;
    const ctl = e.matches('button, [role=tab], [role=button], summary, a[href]');
    const pill = !ctl && r.height <= 56 && (!clear(s.backgroundColor) || (parseFloat(s.borderTopWidth) > 0 && parseFloat(s.borderBottomWidth) > 0))
      && parseFloat(s.borderTopLeftRadius) >= 4 && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!ctl && !pill) continue;
    if (!inside(r, clipWalk(r, e.parentElement, s.position, true), 0)) continue;
    const own = texts.filter((t) => e.contains(t.p) && !(t.p !== e && t.p.closest(CTRL + ', a[href], summary') !== e.closest(CTRL + ', a[href], summary')));
    if (!own.length) continue;
    const rs = own.flatMap((t) => t.raw);
    const top = Math.min(...rs.map((x) => x.top)), bot = Math.max(...rs.map((x) => x.bottom)), lh = Math.max(...rs.map(h));
    if (bot - top > 1.6 * lh) continue;
    // icon above label, label over bar, image over name: stacked by design
    const stacked = [...e.querySelectorAll('*')].some((d) => {
      if (unpainted(d) || d.textContent.trim()) return false;
      if (!d.matches('svg, img, canvas, video, picture') && clear(cs(d).backgroundColor)) return false;
      const dr = R(d);
      return dr.width >= 2 && dr.height >= 2 && (dr.bottom <= top + 1 || dr.top >= bot - 1);
    });
    if (stacked) continue;
    const dy = (top + bot) / 2 - (r.top + parseFloat(s.borderTopWidth) + r.bottom - parseFloat(s.borderBottomWidth)) / 2;
    if (Math.abs(dy) >= 2.5) add('off-center', e, r, '"' + say(e) + '" label sits ' + Math.abs(dy).toFixed(1) + 'px ' + (dy < 0 ? 'above' : 'below') + ' the middle of its ' + Math.round(r.height) + 'px box');
  }

  // popup-offscreen: an open popup or menu past the viewport edge.
  for (const e of document.querySelectorAll(POPUP + ', dialog[open]')) {
    if (hidden(e) || !/fixed|absolute/.test(cs(e).position)) continue;
    const r = R(e);
    if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1)
      add('popup-offscreen', e, r, 'popup spans x ' + Math.round(r.left) + '-' + Math.round(r.right) + ', y ' + Math.round(r.top) + '-' + Math.round(r.bottom) + ' in a ' + vw + 'x' + vh + ' viewport');
  }

  // tap-size: under 44px up to 768 wide, under 24px above (with the WCAG 2.5.8 spacing exception).
  const TAP = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=switch], [role=checkbox], [role=radio], [role=menuitem], [role=link]';
  const taps = all.filter((e) => e.matches(TAP) && !hidden(e)).filter((e) => {
    if (cs(e).display !== 'inline') return true;
    return blockOf(e).textContent.trim() === e.textContent.trim(); // inline link inside a sentence is exempt
  }).map((e) => {
    let r = rc(R(e));
    for (const l of e.labels || []) if (!hidden(l)) { const lr = R(l); r = { left: Math.min(r.left, lr.left), top: Math.min(r.top, lr.top), right: Math.max(r.right, lr.right), bottom: Math.max(r.bottom, lr.bottom) }; }
    return { e, r, cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2, small: w(r) < minTap - 0.5 || h(r) < minTap - 0.5 };
  });
  for (const t of taps) {
    if (!t.small) continue;
    if (!phone) {
      const near = taps.some((o) => {
        if (o === t || o.e.contains(t.e) || t.e.contains(o.e)) return false;
        if (o.small && Math.hypot(o.cx - t.cx, o.cy - t.cy) < 24) return true;
        const nx = Math.max(o.r.left, Math.min(t.cx, o.r.right)), ny = Math.max(o.r.top, Math.min(t.cy, o.r.bottom));
        return Math.hypot(nx - t.cx, ny - t.cy) < 12;
      });
      if (!near) continue;
    }
    add('tap-size', t.e, t.r, '"' + say(t.e) + '" target is ' + Math.round(w(t.r)) + 'x' + Math.round(h(t.r)) + ', under ' + minTap + 'px');
  }

  // page-scroll: the page scrolls sideways (not judged behind an open modal).
  const de = document.documentElement;
  if (!modal && de.scrollWidth > de.clientWidth + 1) {
    const wide = [...document.body.querySelectorAll('*')].filter((e) => !layerOf(e) && R(e).right > de.clientWidth + 1 && !hidden(e));
    const top = wide.filter((e) => !wide.includes(e.parentElement));
    const e = top[0];
    add('page-scroll', e, e ? R(e) : null, 'page is ' + de.scrollWidth + 'px wide in a ' + de.clientWidth + 'px viewport' + (top.length ? '; widest: ' + top.slice(0, 3).map(sel).join(', ') : ''));
  }

  // covered: control still under a fixed or sticky layer at its center after scrolling it into view.
  const scrolled = [de, ...all].filter((e) => e.scrollTop || e.scrollLeft).map((e) => [e, e.scrollTop, e.scrollLeft]);
  const start = taps.map((t) => R(t.e));
  taps.forEach((t, i) => {
    t.e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = R(t.e), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
    if (x < 0 || x >= vw || y < 0 || y >= vh) return;
    const top = document.elementFromPoint(x, y);
    if (!top || t.e.contains(top) || top.contains(t.e)) return;
    if ([...(t.e.labels || [])].some((l) => l.contains(top))) return;
    const layer = layerOf(top);
    if (!layer || layer.contains(t.e) || top.closest(POPUP)) return;
    add('covered', t.e, start[i], '"' + say(t.e) + '" is under ' + sel(layer) + ' at its center even when scrolled into view');
  });
  for (const e of [de, ...all]) if (e.scrollTop || e.scrollLeft) { e.scrollTop = 0; e.scrollLeft = 0; }
  for (const [e, t, l] of scrolled) { e.scrollTop = t; e.scrollLeft = l; }
  return out;
})()
