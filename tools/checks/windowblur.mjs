/* No blur behind windows unless this browser asked for it, in real Foundry
 * (setting windowBlur, 2026-12-26).
 *
 * "Why didn't you look at why the platform itself is slow": Foundry blurs the
 * map behind every window, and one dialog took the graphics card from 24 W to
 * 45 W on a laptop that is played on its battery. With a dialog, a5e's own
 * sheet, a journal and a tooltip open:
 *   - as it comes, nothing on the page blurs what is behind it;
 *   - the setting on: Foundry's blur is back at once, with no reload; off: gone;
 *   - the windows keep a background of their own, so text stays readable;
 *   - a theme's glass windows, which are see-through by choice, keep theirs.
 * It writes this browser's client setting only, and puts it back.
 *
 *   node tools/checks/windowblur.mjs --url <a copy's url> --user <a GM's user id>
 */
import { openBrowser } from './lib/cdp.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg('url', 'http://localhost:30011');
const USER = arg('user', null);

let failures = 0, passes = 0;
const check = (ok, label, detail = '') => {
  ok ? passes++ : failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${detail && !ok ? ': ' + detail : ''}`);
};

const b = await openBrowser({ port: 9479, width: 1500, height: 900 });
try {
  await b.send('Page.navigate', { url: `${BASE}/join` });
  await b.sleep(2500);
  await b.evaluate(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'join', userid: ${JSON.stringify(USER)}, userId: ${JSON.stringify(USER)}, password: '' }) }).then(r => r.status)`);
  /* The windows are the page's, not the map's: without the canvas it is ready sooner */
  await b.evaluate("localStorage.setItem('core.noCanvas', 'true')");
  await b.send('Page.navigate', { url: `${BASE}/game` });
  let ready = false;
  for (let i = 0; i < 200 && !ready; i++) { await b.sleep(700); try { ready = await b.evaluate('!!(window.game?.ready && globalThis.a5eMancer)'); } catch { /* loading */ } }
  if (!ready) throw new Error('the world never came up');
  console.log(await b.evaluate("'a5e ' + game.system.version + ', a5e-mancer ' + game.modules.get('a5e-mancer').version"));

  const r = await b.evaluate(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const real = (v) => v && v !== 'none' && !/^blur\\(0(px)?\\)$/.test(v);
    const blurred = () => { const o = []; for (const e of document.querySelectorAll('body, body *')) for (const p of [null, '::before', '::after']) {
      const s = getComputedStyle(e, p); if (p && (!s.content || s.content === 'none')) continue;
      if (real(s.backdropFilter)) o.push((e.id ? '#' + e.id : '.' + String(e.className?.baseVal ?? e.className).trim().split(/\\s+/).slice(0, 2).join('.')) + (p ?? '')); } return [...new Set(o)]; };
    const out = { set: game.settings.get('a5e-mancer', 'windowBlur') };
    for (const w of [...foundry.applications.instances.values()]) if (w.hasFrame) await w.close({ animate: false }).catch(() => {});
    const actor = game.actors.find(a => a.type === 'character');
    const Sheet = Object.values(CONFIG.Actor.sheetClasses.character).find(c => c.id.startsWith('a5e.') && c.cls.prototype instanceof foundry.applications.api.ApplicationV2)?.cls;
    const opened = [];
    if (Sheet) { const s = new Sheet({ document: actor }); await s.render(true); opened.push(s); }
    out.sheet = Sheet?.name ?? null;
    const d = new foundry.applications.api.DialogV2({ window: { title: 'AM blur' }, content: '<p>AM</p>', buttons: [{ action: 'ok', label: 'OK' }] }); await d.render({ force: true }); opened.push(d);
    const j = game.journal.contents[0]; if (j) { await j.sheet.render(true); opened.push(j.sheet); }
    game.tooltip.activate(document.querySelector('#sidebar') ?? document.body, { text: 'AM blur' });
    await wait(2500);
    out.windows = document.querySelectorAll('.application .window-content').length;
    out.asItComes = blurred();
    const back = (e) => { for (; e && e !== document.body; e = e.parentElement) { const s = getComputedStyle(e), m = /rgba?\\(([^)]+)\\)/.exec(s.backgroundColor), a = m ? (m[1].split(/[ ,/]+/).filter(Boolean).map(Number)[3] ?? 1) : (/transparent/.test(s.backgroundColor) ? 0 : 1); if (a >= .75 || s.backgroundImage !== 'none') return true; } return false; };
    out.bare = opened.map(a => a.element?.[0] ?? a.element).filter(e => e && !back(e.querySelector('.window-content') ?? e)).map(e => e.id);
    await game.settings.set('a5e-mancer', 'windowBlur', true); await wait(200); out.on = blurred();
    await game.settings.set('a5e-mancer', 'windowBlur', false); await wait(200); out.off = blurred();
    document.body.classList.add('crlngn-glass-effect'); await wait(200); out.glass = blurred(); document.body.classList.remove('crlngn-glass-effect');
    await game.settings.set('a5e-mancer', 'windowBlur', out.set); game.tooltip.deactivate();
    for (const a of opened) await a.close({ animate: false }).catch(() => {});
    return out;
  })()`);
  check(r.set === false, 'off as it comes');
  check(r.windows >= 2, `windows of the new kind are open (${r.windows}, a5e's sheet ${r.sheet})`);
  check(r.asItComes.length === 0, 'nothing blurs what is behind it', r.asItComes.join(', '));
  check(r.bare.length === 0, 'every window has a background of its own', r.bare.join(', '));
  check(r.on.some(x => /window-content/.test(x)), `turned on: Foundry's blur is back without a reload (${r.on.length} kinds)`, r.on.join(', '));
  check(r.off.length === 0, 'turned off again: gone', r.off.join(', '));
  check(r.glass.length > 0, 'a theme with glass windows keeps the blur');
  const errors = b.console.filter(m => /a5e-mancer|a5e mancer/i.test(m) && /^\[(error|exception)\]/.test(m));
  check(errors.length === 0, 'no errors of the module', errors.slice(0, 3).join(' | '));
} catch (err) { failures++; console.log('  FAIL  ' + err.message); }
await b.close();
console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
