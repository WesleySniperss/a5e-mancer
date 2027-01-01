/* Can everything be read and pressed? The builder, the level-up window, the
 * three pickers, an elite's sheet, settings and cards and the other chat cards,
 * in real Foundry, look after look.
 *
 * Asked for with the Material look (2026-12-27: "check once more for bugs ...
 * and readability"). Walks every step and mode and asks of each:
 *   - contrast: text 4.5:1 against what is behind it (3:1 when large, and for
 *     icons), with opacity counted in; what is switched off is let be at 2:1;
 *   - no text cut by its box, nothing past the edge of the window;
 *   - a press in the middle of a button lands on that button;
 *   - no text under 11px.
 * Of the elite also: its settings have the fonts, colours and sizes of Foundry's own
 * form, our messages those of a5e's card, and the heading over its maneuvers that of
 * a5e's own headings (2026-12-30: "the interface, please, make it match the general
 * interface").
 *
 * A look is a set of modules and an interface scheme: the user's own (the
 * Carolingian theme, with Your Flavor on the cards), each of those alone, and
 * neither. The world's module setting is changed for it and put back.
 *
 * About two and a half minutes a look with one GM. A user can be in the world
 * once at a time, so with a second GM given the parts go side by side and a
 * look takes about half that. More than two and the browsers only wait for the
 * processor.
 *
 *   node tools/checks/design.mjs --url <a copy's url> --user <a GM's user id>[,<another>]
 *        [--looks theme+yf,theme,plain,plain-light,theme-light]
 *        [--parts builder,levelup,pickers,elite,cards] [--shots <folder>]
 */
import { writeFileSync, mkdirSync } from 'fs';
import { openBrowser } from './lib/cdp.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg('url', 'http://localhost:30011');
const USERS = arg('user', '').split(',').filter(Boolean);
const SHOTS = arg('shots', null);
const LOOKS = {
  'theme+yf':    { 'crlngn-ui': true,  'your-flavor': true,  scheme: 'dark' },
  'theme':       { 'crlngn-ui': true,  'your-flavor': false, scheme: 'dark' },
  'plain':       { 'crlngn-ui': false, 'your-flavor': false, scheme: 'dark' },
  'plain-light': { 'crlngn-ui': false, 'your-flavor': false, scheme: 'light' },
  'theme-light': { 'crlngn-ui': true,  'your-flavor': false, scheme: 'light' }
};
const looks = arg('looks', 'theme+yf,plain').split(',').filter(l => LOOKS[l]);
const wanted = arg('parts', 'builder,levelup,pickers,elite,cards').split(',');
const Q = JSON.stringify;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0, passes = 0;
const check = (ok, label, detail) => {
  ok ? passes++ : failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}`);
  if (!ok) for (const d of detail ?? []) console.log(`          ${d}`);
};

/* A browser with a GM of its own, and what is asked of its page */
const session = async (user, port) => {
  const b = await openBrowser({ port, width: 1500, height: 950 });
  const ev = (expr, ms = 180000) => Promise.race([b.evaluate(expr),
    new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer: ' + expr.trim().slice(0, 90))), ms))]);
  const run = (body) => ev(`(async () => { const D = window.__d, wait = D.wait; ${body} })()`);
  const shot = async (name) => {
    if (!SHOTS) return;
    const r = await b.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(r.data, 'base64'));
  };
  const enter = async (scheme) => {
    await b.send('Page.navigate', { url: `${BASE}/join` });
    await b.sleep(1500);
    await b.evaluate(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'join', userid: ${Q(user)}, userId: ${Q(user)}, password: '' }) }).then(r => r.status)`);
    /* The interface scheme is this browser's own: set here, the page comes up in it */
    await b.evaluate(`(() => { localStorage.setItem('core.noCanvas', 'true'); const u = JSON.parse(localStorage.getItem('core.uiConfig') ?? '{}');
      if (${Q(scheme ?? '')}) { u.colorScheme = { applications: ${Q(scheme ?? '')}, interface: ${Q(scheme ?? '')} }; localStorage.setItem('core.uiConfig', JSON.stringify(u)); } })()`);
    await b.send('Page.navigate', { url: `${BASE}/game` });
    for (let i = 0; i < 600; i++) { await b.sleep(500); try { if (await b.evaluate('!!(window.game?.ready && globalThis.a5eMancer)')) { await b.sleep(3000); return; } } catch {} }
    throw new Error('the world never came up');
  };
  const report = async (look, what) => {
    const { n, l } = await run('return D.take();');
    for (const [kind, says] of Object.entries(REPORT)) {
      const of = l.filter(([k]) => k.startsWith(kind + ' |'));
      if (!of.length && !['pale', 'cut', 'covered', ...(what === 'the elite' ? ['foreign'] : [])].includes(kind)) continue;
      check(!of.length, `${look}, ${what} (${n} views): ${says}`, of.sort((x, y) => y[1] - x[1]).slice(0, 14).map(([k, c, about, at]) => `${c}× ${k.slice(kind.length + 3)}: ${about}  [${at}]`));
    }
  };
  return { b, ev, run, shot, enter, report };
};

/* In the page: what is wrong with what is on the screen inside `root` */
const TOOLS = `(() => {
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await f(); if (v) return v; } catch {} await wait(60); } return false; };
  const cx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }), seen = {};
  const rgb = (s) => seen[s] ??= (() => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = s; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; })();
  const over = (a, c, k = 1) => [0, 1, 2].map(i => a[i] * a[3] * k + c[i] * (1 - a[3] * k)).concat(1);
  const lum = (c) => { const f = c.slice(0, 3).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
  const ratio = (x, y) => { const a = lum(x), c = lum(y); return (Math.max(a, c) + .05) / (Math.min(a, c) + .05); };
  const nameOf = (e) => e.tagName.toLowerCase() + '.' + String(e.className?.baseVal ?? e.className).split(' ').filter(Boolean).slice(0, 2).join('.');
  /* The colours an element's text has behind it, and how faded it is */
  const paint = (e) => {
    const st = []; let fade = 1, picture = false;
    for (let p = e; p; p = p.parentElement) {
      const s = getComputedStyle(p), c = rgb(s.backgroundColor);
      if (/url/.test(s.backgroundImage) || (/gradient/.test(s.backgroundImage) && c[3] < .99)) picture = true;
      st.push([c, fade]);
      if (c[3] >= .99 && +s.opacity >= .99) break;
      fade *= +s.opacity;
    }
    let bg = matchMedia('(prefers-color-scheme: light)').matches && document.body.classList.contains('theme-light') ? [240, 238, 232, 1] : [20, 18, 24, 1];
    for (const [c] of st.reverse()) if (c[3]) bg = over(c, bg);
    return { bg, fade, picture };
  };
  const off = (e) => !!e.closest(':disabled, .am-step-na, .am-already-known, .am-badge-already, [aria-disabled="true"], .lu-build-future, .disabled');
  const audit = (root, where) => {
    const found = {}; const add = (kind, e, about) => { const k = kind + ' | ' + nameOf(e) + ' in ' + nameOf(e.parentElement ?? e); (found[k] ??= { n: 0, about, where }).n++; };
    const box = root.getBoundingClientRect();
    for (const e of root.querySelectorAll('.standard-form select')) {
      const cs = getComputedStyle(e); cx.font = [cs.fontStyle, cs.fontWeight, cs.fontSize, cs.fontFamily].join(' '); const room = e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - (cs.appearance === 'none' ? 0 : 18);
      for (const o of e.options) { const w = cx.measureText(o.text).width; if (w > room) add('cut', e, Math.round(w) + ' of ' + Math.round(room) + 'px "' + o.text + '"'); }
    }
    for (const e of root.querySelectorAll('*')) {
      if (!e.getClientRects().length) continue;
      const cs = getComputedStyle(e); if (cs.visibility === 'hidden') continue;
      if (e.matches('.message-timestamp, .track-icon, .action-button--activation-cost')) continue;   // Foundry's own, on every card; a5e's own, on every row of its sheet
      const own = [...e.childNodes].filter(n => n.nodeType === 3 && n.data.trim());
      const icon = !own.length && e.tagName === 'I' && /\\bfa-/.test(e.className);
      if (!own.length && !icon) continue;
      const { bg, fade, picture } = paint(e);
      if (fade < .05) continue;
      const size = parseFloat(cs.fontSize), large = size >= 24 || (size >= 18.6 && +cs.fontWeight >= 700);
      const r = ratio(over(rgb(cs.color), bg, fade), bg), need = off(e) ? 2 : icon || large ? 3 : 4.5;
      const words = own.map(n => n.data.trim()).join(' ').slice(0, 36);
      if (e.tagName === 'OPTION') continue;
      if (r < need - .05 && !picture) add('pale', e, r.toFixed(1) + ':1 ' + cs.color + ' on ' + bg.slice(0, 3).map(Math.round).join(',') + ' "' + words + '"');
      if (!own.length) continue;
      if (size < 10.9) add('small', e, size.toFixed(1) + 'px "' + words + '"');
      /* Cut: the words reach past a box that hides what is outside it */
      const range = document.createRange(); range.selectNodeContents(own[0]); const t = range.getBoundingClientRect();
      if (!t.width) continue;
      for (let p = e; p && p !== root.parentElement; p = p.parentElement) {
        const s = getComputedStyle(p), pb = p.getBoundingClientRect();
        const hideX = /hidden|clip/.test(s.overflowX), hideY = /hidden|clip/.test(s.overflowY);
        if (/auto|scroll/.test(s.overflowY + s.overflowX) || pb.height < 4) break;   // it scrolls, or is folded away on purpose
        if (hideX && (t.right > pb.right + 2 || t.left < pb.left - 2) && s.textOverflow !== 'ellipsis') { add('cut', e, 'by ' + nameOf(p) + ' "' + words + '"'); break; }
        if (hideY && (t.bottom > pb.bottom + 3 || t.top < pb.top - 3) && s.webkitLineClamp === 'none') { add('cut', e, 'height, by ' + nameOf(p) + ' "' + words + '"'); break; }
      }
      if (t.right > box.right + 2 || t.left < box.left - 2) { let scrolls = false; for (let p = e; p && p !== root; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth) scrolls = true; if (!scrolls) add('outside', e, Math.round(t.left - box.left) + '..' + Math.round(t.right - box.left) + ' of ' + Math.round(box.width) + ' "' + words + '"'); }
    }
    return found;
  };
  /* A press in the middle of every control, in view */
  const presses = async (root) => {
    const found = {}; const scrollers = new Map(); ui.notifications.clear(); await wait(60);
    for (const e of root.querySelectorAll('button, input, select, textarea, a[data-action], [data-action].am-card, .am-card, .am-maneuver-card, .am-spell-card')) {
      if (!e.getClientRects().length || e.type === 'hidden') continue;
      const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.pointerEvents === 'none' || +cs.opacity < .05) continue;
      let folded = false; for (let p = e.parentElement; p && p !== root && !folded; p = p.parentElement) folded = p.getBoundingClientRect().height < 2 && getComputedStyle(p).overflowY !== 'visible'; if (folded) continue;   // a row's details, not opened
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (p.scrollHeight > p.clientHeight + 1 && !scrollers.has(p)) scrollers.set(p, p.scrollTop);
      e.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
      const x = r.left + r.width / 2, y = r.top + r.height / 2; if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) { (found['off the screen | ' + nameOf(e)] ??= { n: 0, about: Math.round(x) + ',' + Math.round(y) }).n++; continue; }
      const hit = document.elementFromPoint(x, y);
      if (hit && (hit === e || e.contains(hit) || hit.contains(e) && hit.matches('label, .am-card, button') || hit.closest('label')?.contains(e) || e.closest('label')?.contains(hit))) continue;
      (found['covered | ' + nameOf(e)] ??= { n: 0, about: 'by ' + (hit ? nameOf(hit) : 'nothing') + ' "' + (e.textContent.trim() || e.name || e.placeholder || '').slice(0, 30) + '"' }).n++;
    }
    for (const [p, top] of scrollers) p.scrollTop = top;
    return found;
  };
  const quiet = async () => {
    for (const w of [...foundry.applications.instances.values()]) if (w.hasFrame) await Promise.race([w.close({ animate: false }).catch(() => {}), wait(400)]);
    for (const w of Object.values(ui.windows)) await Promise.race([w.close({ animate: false }), wait(400)]);
    ui.notifications.clear(); document.querySelectorAll('dialog[open]').forEach(d => d.close());
  };
  const D = window.__d = { wait, until, audit, presses, quiet, all: {}, places: 0 };
  /* Audited, scrolled to the bottom and audited again: what is below counts too */
  D.look = async (root, where) => {
    root = typeof root === 'string' ? document.querySelector(root) : root;
    if (!root) { D.all['missing | ' + where] = { n: 1, about: 'no such window', where }; return; }
    await wait(250); D.places++;
    for (const found of [audit(root, where), await presses(root)]) for (const [k, v] of Object.entries(found)) { v.where ??= where; (D.all[k] ??= { ...v, n: 0, at: [] }).n += v.n; if (!D.all[k].at.includes(where)) D.all[k].at.push(where); }
  };
  /* Ours beside theirs, part by part: whatever of these is not the same */
  D.same = (where, pairs) => {
    D.places++;
    for (const [name, ours, theirs, props] of pairs) {
      const say = (about, n = 1) => { D.all['foreign | ' + name] = { n, about, at: [where] }; };
      if (!ours || !theirs) { say('no ' + (ours ? 'part of theirs' : 'part of ours') + ' to look at'); continue; }
      const a = getComputedStyle(ours), c = getComputedStyle(theirs), off = props.split(' ').filter(p => a[p] !== c[p]);
      if (off.length) say(off.map(p => p + ' ' + a[p].slice(0, 60) + ' and theirs ' + c[p].slice(0, 60)).join('; '), off.length);
    }
  };
  /* A heading the styles draw over a row: read against its own ground, and in the type of the headings beside it, its picture too */
  D.drawn = (row, theirs, where) => {
    D.places++; const a = row && getComputedStyle(row, '::before'), c = theirs && getComputedStyle(theirs), say = (kind, about) => { D.all[kind + ' | ' + where] = { n: 1, about, at: [where] }; };
    if (!a || !c || ['none', 'normal'].includes(a.content)) { say('missing', 'no heading drawn'); return; }
    const ground = over(rgb(a.backgroundColor), [20, 18, 24, 1]), r = ratio(over(rgb(a.color), ground), ground), first = (s) => s.fontFamily.split(',')[0].replaceAll('"', '');
    if (r < 4.45) say('pale', r.toFixed(1) + ':1 ' + a.color + ' on ' + a.backgroundColor);
    const off = ['fontSize', 'fontWeight', 'color'].filter(p => a[p] !== c[p]).map(p => p + ' ' + a[p] + ' and theirs ' + c[p]).concat(first(a) === first(c) ? [] : ['font ' + first(a) + ' and theirs ' + first(c)]);
    const pic = getComputedStyle(row, '::after'), icon = theirs.closest('.a5e-section-header')?.querySelector('i, .a5e-section-header__icon'), t = icon && getComputedStyle(icon, '::before');
    if (['none', 'normal'].includes(pic.content)) off.push('no picture before it');
    else if (t) off.push(...['fontSize', 'fontWeight'].filter(p => pic[p] !== t[p]).map(p => 'its picture ' + p + ' ' + pic[p] + ' and theirs ' + t[p]));
    if (off.length) say('foreign', off.join('; '));
  };
  D.take = () => { const l = Object.entries(D.all).map(([k, v]) => [k, v.n, v.about, (v.at ?? []).slice(0, 3).join('; ')]); const n = D.places; D.all = {}; D.places = 0; return { n, l }; };
  return 1;
})()`;

const REPORT = { pale: 'every text can be read', small: 'no text under 11px', cut: 'no text is cut', outside: 'nothing reaches past its window', covered: 'every control can be pressed', 'off the screen': 'every control is on the screen', missing: 'every window opened', foreign: 'looks as the interface around it does' };
/* Who levels up: the biggest caster and the biggest fighter there are */
const WHO = `const cls = (a) => Object.keys(a.classes ?? {}).join(' '); const list = game.actors.filter(a => a.type === 'character' && Object.keys(a.classes ?? {}).length).sort((x, y) => y.items.size - x.items.size);
      D.caster = list.find(a => /wizard|cleric|sorcerer|bard|druid/i.test(cls(a))) ?? list[0]; D.fighter = list.find(a => /fighter|berserker|ranger|herald|marshal|gambler/i.test(cls(a)) && a !== D.caster) ?? list[0]; return [D.caster.name, D.fighter.name];`;

const PARTS = {
  async builder(look, { run, shot, report }) {
  /* ── the builder ── */
  await run(`await D.quiet(); const { SavedOptions } = await import('/modules/a5e-mancer/scripts/utils/savedOptions.js'); SavedOptions.clear();
    document.querySelector('.am-actortab-button').click(); await D.until(() => document.querySelector('#a5e-mancer-app nav .item')); await wait(600);
    const q = (s) => document.querySelector('#a5e-mancer-app ' + s), qq = (s) => [...document.querySelectorAll('#a5e-mancer-app ' + s)];
    const idle = async () => { await wait(150); await D.until(() => !document.querySelector('.am-busy, .am-card-loading')); await wait(200); };
    D.b = { q, qq, idle, go: async (t) => { q('nav [data-tab="' + t + '"]').click(); await wait(350); },
      pick: async (type, name) => { await D.b.go(type); if (!q('.am-card-browser .am-card-grid[data-type="' + type + '"]')) { q('[data-action="clearCardSelection"][data-type="' + type + '"]')?.click(); await wait(400); }
        const c = qq('.am-card-browser .am-card-grid[data-type="' + type + '"] .am-card').find(c => c.dataset.name === name); c?.click(); await D.until(() => !document.querySelector('.am-card-loading') && q('[data-tab="' + type + '"] .am-detail-view')); await idle(); } };
    return 1;`);
  const seen = async (where) => { await run(`await D.look('#a5e-mancer-app', ${Q(where)}); return 1;`); };
  await seen('start');
  for (const t of ['heritage', 'culture', 'background', 'destiny', 'class']) { await run(`await D.b.go(${Q(t)}); return 1;`); await seen(t + ', cards'); if (t === 'heritage') await shot(`${look}-cards`); }
  for (const [t, n] of [['heritage', 'Elf'], ['culture', 'Blood Pack'], ['background', 'Folk Hero'], ['destiny', 'Knowledge'], ['class', 'Cleric']]) { await run(`await D.b.pick(${Q(t)}, ${Q(n)}); return 1;`); await seen(`${t}: ${n}`); if (t === 'heritage' || t === 'class') await shot(`${look}-${t}`); }
  for (const t of ['abilities', 'spells', 'equipment', 'biography', 'finalize']) { await run(`await D.b.go(${Q(t)}); await wait(500); return 1;`); await seen(t); if (['abilities', 'spells', 'finalize'].includes(t)) await shot(`${look}-${t}`); }
  await run(`await D.b.pick('class', 'Fighter'); await D.b.go('maneuvers'); await wait(500); return 1;`); await seen('maneuvers of a fighter'); await shot(`${look}-maneuvers`);
  await run(`D.b.q('[data-action="randomize"]').click(); await wait(400); await D.until(() => !document.querySelector('.am-busy'), 60000); await wait(400); return 1;`);
  for (const t of ['heritage', 'background', 'class', 'abilities', 'maneuvers', 'finalize']) { await run(`await D.b.go(${Q(t)}); await wait(300); return 1;`); await seen(`${t}, all chosen`); }
  /* As small as a laptop makes it */
  await run(`a5eMancer.AM.app.setPosition({ width: 760, height: 560 }); await wait(400); return 1;`);
  for (const t of ['heritage', 'class', 'abilities', 'equipment', 'finalize']) { await run(`await D.b.go(${Q(t)}); await wait(300); return 1;`); await seen(`${t}, a small window`); if (t === 'abilities') await shot(`${look}-small`); }
  await run(`await a5eMancer.AM.app.close(); return 1;`);
  await report(look, 'the builder');
  },
  async levelup(look, { run, shot, report }) {
  /* ── the level-up window ── */
  const who = await run(WHO);
  for (const w of ['caster', 'fighter']) {
    await run(`await D.quiet(); a5eMancer.AM.openLevelUp(D.${w}); await D.until(() => document.querySelector('.am-levelup-dialog .lu-section')); await wait(1800); return 1;`);
    const lv = async (where) => run(`await D.look('.am-levelup-dialog', ${Q(`level up of a ${w}`)} + ${Q(where)}); return 1;`);
    await lv(''); await shot(`${look}-level-${w}`);
    await run(`const m = [...document.querySelectorAll('.am-levelup-dialog input[name="hp-method"]')]; m.find(i => i.value === 'roll')?.click(); await wait(300); document.querySelector('.am-levelup-dialog .lu-roll-btn')?.click(); await wait(900); return m.length;`); await lv(', hit die rolled');
    await run(`const s = document.querySelector('.am-levelup-dialog .lu-up-to select'); if (s && s.options.length > 3) { s.value = s.options[3].value; s.dispatchEvent(new Event('change', { bubbles: true })); await wait(1800); } return s?.options.length;`); await lv(', several levels');
    await run(`const l = document.querySelector('.am-levelup-dialog .lu-level:not(.lu-level-active)'); l?.click(); await wait(1500); return !!l;`); await lv(', a level had'); await shot(`${look}-build-${w}`);
    for (const [i, name] of [[1, 'a new class'], [2, 'lower level']]) { await run(`document.querySelectorAll('.am-levelup-dialog .lu-mode-btn')[${i}]?.click(); await wait(1500); return 1;`); await lv(', ' + name); if (w === 'caster') await shot(`${look}-mode${i}`); }
  }
  await run(`await D.quiet(); return 1;`);
  await report(look, `the level-up window (${who.join(', ')})`);
  },
  async pickers(look, { run, shot, report }) {
    await run(WHO);
  /* ── the pickers ── */
  for (const [k, a] of [['Maneuver', 'fighter'], ['Maneuver', 'caster'], ['Spell', 'caster'], ['Feat', 'fighter']]) {
    await run(`await D.quiet(); const m = await import('/modules/a5e-mancer/scripts/app/${k}Dialog.js'); const C = m.${k}Dialog; const d = D.p = new C(D.${a}${k === 'Maneuver' && a === 'caster' ? ', { manage: true }' : ''}); await d.render({ force: true }); await D.until(() => d.element?.querySelector('.am-card, .am-maneuver-card, .am-spell-card')); await wait(900); return 1;`);
    await run(`await D.look(D.p.element, ${Q(`${k} picker of a ${a}`)}); const c = [...D.p.element.querySelectorAll('.am-card, .am-maneuver-card, .am-spell-card')].filter(x => !x.matches('.am-already-known')); c[1]?.click(); await wait(700); await D.look(D.p.element, ${Q(`${k} picker, one chosen`)}); return c.length;`);
    await shot(`${look}-${k}-${a}`);
    await run(`D.p.setPosition({ width: 640, height: 480 }); await wait(400); await D.look(D.p.element, ${Q(`${k} picker, a small window`)}); return 1;`);
  }
  await run(`await D.quiet(); return 1;`);
  await report(look, 'the pickers');
  },
  async elite(look, { run, shot, report }) {
  /* ── a monster made elite: what is on its sheet, ours and a5e's; its settings; its cards ── */
  await run(`await D.quiet(); const M = 'a5e-mancer', clear = async () => { for (const a of game.actors.filter(a => /^AM look /.test(a.name))) await a.delete(); }; await clear();
    const pack = game.packs.get('a5e.a5e-monsters'), make = async (n, sheet) => { const d = game.actors.fromCompendium((await pack.getDocuments({ name: n }))[0]); d.name = 'AM look ' + n; foundry.utils.setProperty(d, 'flags.core.sheetClass', Object.keys(CONFIG.Actor.sheetClasses.npc).find(k => /A5eNPCSheet/.test(k) === sheet)); return Actor.create(d); };
    const { EliteDialog } = await import('/modules/a5e-mancer/scripts/app/EliteDialog.js');
    const win = () => foundry.applications.instances.get('a5e-mancer-elite'), root = (s) => s.element instanceof HTMLElement ? s.element : s.element?.[0];
    D.e = { clear, EliteDialog, win, root, M, ogre: await make('Ogre', true), snow: await make('Abominable Snowman', false), choose: async (a, c) => { await a.update({ ['flags.' + M + '.elite']: c }); await wait(500); } };
    const o = D.e.ogre; await o.sheet.render(true); await D.until(() => root(o.sheet)?.querySelector('.am-skull')); await wait(500); await D.look(root(o.sheet).querySelector('.level-container'), 'an ordinary monster, our sheet');
    root(o.sheet).querySelector('.am-skull').click(); await D.until(() => root(o.sheet).querySelector('[data-tidy-section-key="elite"] .tidy-table-row')); await wait(700);
    await D.look(root(o.sheet).querySelector('.level-container'), 'an elite, our sheet'); await D.look(root(o.sheet).querySelector('[data-tidy-section-key="elite"]'), 'what is its own, our sheet'); return 1;`);
  await shot(`${look}-elite-ours`);
  await run(`const e = D.e, o = e.ogre, s = e.root(o.sheet); s.querySelector('nav [data-tab="martial"]').click(); await wait(400); await D.look(s.querySelector('.tab.martial'), 'its page of maneuvers, our sheet'); await o.sheet.close(); await wait(400);
    /* One of the book, on a5e's own sheet: it is given its maneuvers as that is opened */
    const rows = () => [...e.root(e.snow.sheet)?.querySelectorAll('.a5e-item:has(> .a5e-item__roll-button > .a5e-item__image[src*="?elite"])') ?? []], title = (h) => [...h.querySelectorAll('*')].find(x => [...x.childNodes].some(n => n.nodeType === 3 && n.data.trim()));
    await e.snow.sheet.render(true); await D.until(() => rows().length >= 4); await wait(900); const list = rows()[0].closest('.category-container');
    await D.look(list, "what is its own, a5e's sheet"); D.drawn(rows()[0], title(list.querySelector('.a5e-section-header')), "the heading over it, a5e's sheet"); rows()[0].scrollIntoView({ block: 'center' }); await wait(200); return 1;`);
  await shot(`${look}-elite-a5e`);
  await run(`const e = D.e, s = e.root(e.snow.sheet); [...s.querySelectorAll('.a5e-nav-item')].find(b => /^maneuvers$/i.test(b.dataset.tooltip ?? ''))?.click(); await D.until(() => s.querySelectorAll('.a5e-item__image[src$="?elite-maneuver"]').length === 3); await wait(500);
    await D.look(s.querySelector('.a5e-item__image[src$="?elite-maneuver"]').closest('.category-container'), "its page of maneuvers, a5e's sheet"); await e.snow.sheet.close(); await wait(400); await e.EliteDialog.show(e.ogre); await wait(600); return 1;`);
  /* beside a form of Foundry's own */
  await run(`const w = D.e.win().element, sheet = new foundry.applications.sheets.PrototypeTokenConfig({ prototype: D.e.ogre.prototypeToken }); await sheet.render({ force: true }); await D.until(() => sheet.element?.querySelector('.form-footer button, footer button')); await wait(500);
    const f = sheet.element, tab = f.querySelector('.tab.active') ?? f, type = 'fontFamily fontSize fontWeight', field = type + ' color backgroundColor borderRadius borderTopColor height';
    D.same('the window', [['the ground', w.querySelector('.window-content'), f.querySelector('.window-content'), 'backgroundColor color fontFamily fontSize'], ['the head', w.querySelector('.window-header'), f.querySelector('.window-header'), 'backgroundColor color height'],
      ['a label', w.querySelector('.form-group > label'), tab.querySelector('.form-group > label'), type + ' color'], ['a field', w.querySelector('select'), tab.querySelector('select'), field],
      ['a tick', w.querySelector('input[type="checkbox"]:not(:checked)'), tab.querySelector('input[type="checkbox"]:not(:checked)'), 'width height color']]);
    await sheet.close({ animate: false }); return 1;`);
  await run(`const e = D.e; await D.look(e.win().element, 'the settings of an elite'); await e.choose(e.ogre, { who: 'alone', strike: 'half', answer: true }); await D.look(e.win().element, 'its settings, more damage, legendary'); return 1;`);
  await shot(`${look}-elite`);
  await run(`const e = D.e; await e.win().close(); await e.EliteDialog.show(e.snow); await wait(700); await D.look(e.win().element, 'the settings of an elite of the book'); await e.win().close(); return 1;`);
  /* a fight of it: what it gets ready with the GM's part, its second turn, an ability on the card before and after, a hero held */
  await run(`const e = D.e, M = e.M, S = 100; const n0 = game.messages.size, hero = (n) => Actor.create({ name: 'AM look ' + n, type: 'character', prototypeToken: { actorLink: true, disposition: 1, name: n }, system: { attributes: { hp: { value: 90, baseMax: 90 } } } });
    const a = await hero('Thorn'), b = await hero('Mira'); e.stage = await Scene.create({ name: 'AM look stage', width: 2000, height: 1500, padding: 0, grid: { size: S, type: 1, distance: 5, units: 'ft' }, tokenVision: false }); // no canvas here: the cards need only the tokens
    const tokens = await e.stage.createEmbeddedDocuments('Token', await Promise.all([[e.ogre, 5, 5], [a, 9, 5], [b, 9, 6]].map(async ([x, i, j]) => (await x.getTokenDocument({ x: i * S, y: j * S, ...(x === e.ogre ? { actorLink: false, name: 'Ogre' } : {}) })).toObject())));
    tokens.sort((x, y) => ['Ogre', 'Thorn', 'Mira'].indexOf(x.name) - ['Ogre', 'Thorn', 'Mira'].indexOf(y.name)); // they come back in any order
    e.combat = await Combat.create({ scene: e.stage.id, active: true }); await e.combat.createEmbeddedDocuments('Combatant', tokens.map((t, i) => ({ tokenId: t.id, sceneId: e.stage.id, actorId: t.actorId, initiative: 20 - i }))); await e.combat.startCombat();
    const { EliteCard } = await import('/modules/a5e-mancer/scripts/utils/eliteCard.js'), { EliteTurns } = await import('/modules/a5e-mancer/scripts/utils/eliteTurns.js'), first = e.combat.combatants.find(c => c.token === tokens[0]);
    /* Not nextTurn(): Monk's Combat Details looks for the token on a map there */
    const next = () => { const c = e.combat, turn = (c.turn + 1) % c.turns.length; return c.update({ turn, round: c.round + (turn ? 0 : 1) }); };
    await tokens[0].actor.update({ ['flags.' + M + '.elite']: { kind: 'giant', who: 'last', strike: 'acts', answer: false }, 'system.details.elite': true }); await D.until(() => EliteTurns.secondOf(first)); await first.update({ ['flags.' + M + '.act']: { id: 'quake', used: [], spot: null, done: false } });
    ui.sidebar?.expand?.(); ui.sidebar?.changeTab?.('chat', 'primary'); const card = async (m) => { const at = await D.until(() => document.querySelector('#chat [data-message-id="' + m.id + '"]'), 6000); if (!at) throw new Error('no card of ' + JSON.stringify(m.flags[M]).slice(0, 60) + ' in the log: ' + [...document.querySelectorAll('[data-message-id="' + m.id + '"]')].map(x => x.parentElement?.className).join() + ' | ' + [...document.querySelectorAll('.chat-log')].map(x => x.className + ' ' + x.childElementCount + ' ' + !!x.offsetParent + ' in #' + x.closest('[id]')?.id).join('; ') + ' | tab ' + ui.sidebar?.tabGroups?.primary + ' ' + ui.sidebar?.expanded); return at; }, last = (k) => game.messages.contents.findLast(m => m.flags?.[M]?.[k]); await wait(500);
    /* a card of a5e's own to lay ours beside: its greatclub's */
    const club = tokens[0].actor.items.getName('Greatclub'), seen = new Set(game.messages.keys()); await club.activate([...club.actions.keys()][0], { skipRollDialog: true }); const theirs = await D.until(() => game.messages.contents.find(x => !seen.has(x.id) && x.type === 'item')); await wait(900);
    const type = 'fontFamily fontSize fontWeight lineHeight fontStyle color', q = (r, s) => r.querySelector(s);
    if (last('eliteReady')) await D.look(await card(last('eliteReady')), 'what it gets ready');
    for (let i = 0; i < 5 && !EliteTurns.isSecond(e.combat.combatant); i++) { await next(); await wait(300); } await D.until(() => last('eliteTurn')); await wait(300); await D.look(await card(last('eliteTurn')), 'its second turn, for the GM');
    { const o = await card(last('eliteTurn')), t = await card(theirs); D.same('its second turn', [['a row to press', q(o, '.am-chat-press'), q(t, '.save-prompt'), 'backgroundColor borderRadius width'], ['its name', q(o, '.am-chat-press .title'), q(t, '.save-prompt .title'), type], ['the line under it', q(o, '.am-chat-press .subtitle'), q(t, '.save-prompt .subtitle'), type]]); }
    const m = await EliteCard.play(first, 'bury'); await wait(600); await D.look(await card(m), 'an ability to be rolled for');
    const o = await card(m), t = await card(theirs), HEAD = '.a5e-chat-card__header', NAME = '.a5e-chat-card__body__header';
    D.same('a card', [['the card', o, t, 'backgroundColor borderRadius padding'], ['its body', q(o, '.a5e-chat-card__body'), q(t, '.a5e-chat-card__body'), 'padding gap textAlign alignItems width'], ['its head', q(o, HEAD), q(t, HEAD), 'backgroundColor padding height fontFamily'],
      ['the portrait', q(o, HEAD + '__img'), q(t, HEAD + '__img'), 'width height borderRadius'], ['who speaks', q(o, HEAD + '__title'), q(t, HEAD + '__title'), type], ['a button of the head', q(o, HEAD + '__button--delete'), q(t, HEAD + '__button--delete'), 'width height color fontSize backgroundColor'],
      ['its picture', q(o, NAME + '__img'), q(t, NAME + '__img'), 'width height'], ['its name', q(o, NAME + '__title'), q(t, NAME + '__title'), type], ['its words', q(o, '.description-block p'), q(t, '.description-block p'), type],
      ['a row', q(o, '.roll-container'), q(t, '.roll-container'), 'backgroundColor borderRadius padding minHeight width'], ['a number', q(o, '.roll'), q(t, '.roll'), 'fontFamily fontSize fontWeight height minWidth borderRadius'], ['the name of a row', q(o, '.roll-label'), q(t, '.roll-label'), type],
      ['a round button', q(o, '.am-chat-round'), q(t, '.roll-mode-button'), 'width height borderRadius backgroundColor color']]);
    const dice = CONFIG.Dice.randomUniform; CONFIG.Dice.randomUniform = () => 0.999; // everybody fails, and is held
    (await card(m)).querySelector('[data-am-deed="deal"]').click(); await D.until(() => game.messages.get(m.id).flags[M].deed.done); CONFIG.Dice.randomUniform = dice; await wait(500); await D.look(await card(m), 'an ability done');
    const gaze = await EliteCard.play(first, 'gaze'); await wait(500); await D.look(await card(gaze), 'an ability with answers'); for (let i = 0; i < 3 && !last('tieNote'); i++) { await next(); await wait(600); } if (last('tieNote')) await D.look(await card(last('tieNote')), 'a hero held, at the start of their turn');
    e.cards = game.messages.contents.slice(n0).map(x => x.id); return [!!last('eliteReady'), !!last('tieNote')];`);
  await shot(`${look}-elite-cards`);
  await run(`const e = D.e; await e.combat.delete(); await wait(500); const old = e.cards.filter(i => game.messages.has(i)); if (old.length) await ChatMessage.deleteDocuments(old); await e.stage.delete(); await e.clear(); return 1;`);
  await report(look, 'the elite');
  },
  async cards(look, { run, shot, report }) {
  /* ── the chat cards: one of each kind the world has ── */
  const kinds = await run(`ui.sidebar?.expand?.(); ui.sidebar?.changeTab?.('chat', 'primary'); await wait(500); const log = document.querySelector('.chat-scroll > .chat-log') ?? document.querySelector('.chat-log'); const by = {};
    /* a spell's row of magic maneuvers is drawn for ten minutes: here, in this page only, the newest spell is a moment old again */
    const cast = game.messages.contents.filter(m => m.flags?.['a5e-mancer']?.cast), late = Date.now() - 1000 - (cast.at(-1)?.timestamp ?? 0); for (const m of cast) m.updateSource({ timestamp: m.timestamp + late });
    for (const m of game.messages.contents.slice().reverse()) { if (!/^(item|roll|abilityCheck|hitDice|rest|.*)$/.test(m.type) || (m.type === 'base' && !m.flags?.['a5e-mancer'])) continue; let item = null; try { item = m.system?.itemId ? fromUuidSync(m.system.itemId) : null; } catch {} const rolls = (m.system?.rollData ?? []).map(r => r.type).sort().join('+');
      const k = [m.type, m.system?.rollType ?? '', item?.type ?? '', rolls, Object.keys(m.flags?.['a5e-mancer'] ?? {}).sort().join('+'), m.whisper?.length ? 'whisper' : ''].join('/'); if ((by[k] ??= []).length < 2) by[k].push(m); }
    const list = Object.values(by).flat().slice(0, 70); [...log.children].forEach(c => c.style.display = 'none'); D.log = log; D.cards = [];
    for (const m of list) { let el; try { el = await m.renderHTML(); } catch { continue; } el.classList.add('am-probe-card'); log.append(el); D.cards.push(el); }
    await wait(1500); const has = (q) => D.log.querySelectorAll('.am-probe-card ' + q).length; return [Object.keys(by).length, D.cards.length, has('.am-magic-row') + ' rows of magic maneuvers with ' + has('.am-magic-row .am-magic-chip') + ' chips, ' + has('.am-magic-done') + ' parts done, ' + has('.am-spell-conditions') + ' rows of any kind'];`);
  console.log(`        ${kinds[2]}`);
  await run(`for (const c of D.cards) { c.querySelectorAll('.collapsed, [class*="summary"]').forEach(() => {}); } const f = {}; for (const c of D.cards) { const kind = 'card'; for (const found of [D.audit(c, kind)]) for (const [k, v] of Object.entries(found)) (D.all[k] ??= { ...v, n: 0, at: [kind] }).n += v.n; } D.places = D.cards.length; return 1;`);
  await run(`for (const c of D.cards.slice(0, 25)) { const f = await D.presses(c); for (const [k, v] of Object.entries(f)) (D.all[k] ??= { ...v, n: 0, at: ['card'] }).n += v.n; } return 1;`);
  await run(`D.log.closest('.chat-scroll')?.scrollTo(0, 0); D.cards[0]?.scrollIntoView({ block: 'start' }); await wait(300); return 1;`); await shot(`${look}-chat`);
  await run(`D.cards.forEach(c => c.remove()); [...D.log.children].forEach(c => c.style.display = ''); return 1;`);
  await report(look, `chat cards of ${kinds[0]} kinds`);
  }
};

let modules0 = null;
const sessions = [];
try {
  if (!USERS.length) throw new Error('--user <a GM\'s user id> is needed');
  const first = await session(USERS[0], Number(arg('port', 9495)));
  sessions.push(first);
  let entered = LOOKS[looks[0]].scheme;
  await first.enter(entered);
  modules0 = await first.ev(`JSON.stringify(game.settings.get('core', 'moduleConfiguration'))`);
  console.log(await first.ev(`'a5e ' + game.system.version + ', a5e-mancer ' + game.modules.get('a5e-mancer').version`));
  const parts = Object.keys(PARTS).filter(p => wanted.includes(p));
  for (let i = 1; i < Math.min(USERS.length, parts.length); i++) sessions.push(await session(USERS[i], Number(arg('port', 9495)) + i));

  for (const look of looks) {
    const { scheme, ...mods } = LOOKS[look];
    /* Modules are read as the world loads: loaded anew only when they change */
    const anew = await first.ev(`(async () => { const c = game.settings.get('core', 'moduleConfiguration'), m = ${Q(mods)}; if (Object.keys(m).every(k => !!c[k] === m[k] && !!game.modules.get(k)?.active === m[k])) return false;
      await game.settings.set('core', 'moduleConfiguration', { ...c, ...m }); return true; })()`);
    const queue = [...parts];
    await Promise.all(sessions.map(async (s, i) => {
      if (i) await s.b.sleep(i * 1200);
      if (i || anew || entered !== scheme) await s.enter(scheme);
      if (!i) entered = scheme;
      await s.ev(TOOLS);
      if (!i) console.log(`\n${look}: ${await s.ev("['crlngn-ui', 'your-flavor'].filter(id => game.modules.get(id)?.active).join(' + ') || 'no theme'")}, ${await s.ev("document.body.classList.contains('theme-light') ? 'light' : 'dark'")}`);
      for (let p = queue.shift(); p; p = queue.shift()) await PARTS[p](look, s);
      const errs = s.b.console.filter(l => /^\[(error|exception)\]/.test(l) && /modules\/a5e-mancer/.test(l));
      check(!errs.length, `${look}${sessions.length > 1 ? ', window ' + (i + 1) : ''}: no errors naming a5e-mancer on the console`, [...new Set(errs.map(e => e.slice(0, 220)))].slice(0, 6));
    }));
  }
} catch (err) {
  failures++;
  console.log('  FAIL  the check could not go on: ' + err.message);
} finally {
  try { if (modules0) await sessions[0].b.evaluate(`game.settings.set('core', 'moduleConfiguration', JSON.parse(${Q(modules0)})).then(() => 1)`); } catch (err) { console.log('  the module setting was NOT put back: ' + err.message); }
  await Promise.all(sessions.map(s => s.b.close()));
}
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
