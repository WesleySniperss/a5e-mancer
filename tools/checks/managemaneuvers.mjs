/* The sheet's maneuver window, and a pool that is there to be used
 * (2027-01-02, "what about the last magic maneuvers we added?").
 *
 * They were in the module and worked, and a hero could still meet none of them:
 * the six schools stood by the alphabet among forty combat traditions, and the
 * exertion pool a caster's first one brings came empty, 0/6, so a spell's card
 * offered nothing until the next rest. In real Foundry:
 *   - a wizard's window opens on the schools of magic, all of them, with how
 *     many the class tables give; a fighter's on the combat traditions;
 *   - the count follows the ticks, and the rest is one press away;
 *   - the first magic maneuver brings a pool that is full;
 *   - a pool that was there before is left as it is, spent or not.
 * It makes its own two characters and removes them.
 *
 *   node tools/checks/managemaneuvers.mjs --url <a copy's url> --user <a GM's user id> [--shot <png>]
 */
import { openBrowser } from './lib/cdp.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg('url', 'http://localhost:30011'), USER = arg('user', null), SHOT = arg('shot', null);

let failures = 0, passes = 0;
const check = (ok, label, detail = '') => {
  ok ? passes++ : failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${!ok && detail !== '' ? ': ' + JSON.stringify(detail) : ''}`);
};

const b = await openBrowser({ port: 9481, width: 1500, height: 900 });
const run = (body) => b.evaluate(`(async () => { ${body} })()`);
try {
  await b.send('Page.navigate', { url: `${BASE}/join` });
  await b.sleep(2500);
  await b.evaluate(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'join', userid: ${JSON.stringify(USER)}, userId: ${JSON.stringify(USER)}, password: '' }) }).then(r => r.status)`);
  await b.evaluate("localStorage.setItem('core.noCanvas', 'true')");
  await b.send('Page.navigate', { url: `${BASE}/game` });
  let ready = false;
  for (let i = 0; i < 200 && !ready; i++) { await b.sleep(700); try { ready = await b.evaluate('!!(window.game?.ready && globalThis.a5eMancer)'); } catch { /* loading */ } }
  if (!ready) throw new Error('the world never came up');
  console.log(await b.evaluate("'a5e ' + game.system.version + ', a5e-mancer ' + game.modules.get('a5e-mancer').version"));

  await run(`
    const T = globalThis.AMT = { wait: (ms) => new Promise(r => setTimeout(r, ms)) };
    T.until = async (f, ms = 15000) => { const t = Date.now(); let v; while (!(v = await f()) && Date.now() - t < ms) await T.wait(60); return v; };
    T.Dialog = (await import('/modules/a5e-mancer/scripts/app/ManeuverDialog.js')).ManeuverDialog;
    T.Pools = (await import('/modules/a5e-mancer/scripts/utils/freshPools.js')).FreshPools;
    for (const w of [...foundry.applications.instances.values()]) if (w.hasFrame) await w.close({ animate: false }).catch(() => {});
    for (const a of game.actors.filter(a => /^AM manage/.test(a.name))) await a.delete();
    T.hero = async (name, level) => {
      const data = (await game.packs.get('a5e.a5e-classes').getDocuments()).find(c => c.name === name).toObject();
      const a = await Actor.create({ name: 'AM manage ' + name, type: 'character' }); const [c] = await a.createEmbeddedDocuments('Item', [data], { noGrant: true });
      /* a5e makes a class at 1st level whatever it is told; raised here alone, so its grant window stays away */
      c.updateSource({ 'system.classLevels': level }); a.reset(); return a; };
    T.open = async (actor) => { const d = new T.Dialog(actor, { manage: true }); await d.render(true); await T.until(() => d.element?.querySelector('.am-maneuver-card')); T.d = d; return d; };
    T.cards = () => [...T.d.element.querySelectorAll('.am-maneuver-card')];
    T.view = () => ({ title: T.d.title, groups: [...T.d.element.querySelectorAll('.am-maneuver-sidebar [data-kind].am-sidebar-section')].map(s => [s.dataset.kind, s.querySelector('h4 span').textContent.trim(), s.querySelector('.am-kind-tally')?.textContent.trim() ?? '', s.querySelectorAll('.am-tradition-btn').length - 1]),
      on: [...T.d.element.querySelectorAll('.am-tradition-btn.am-active')].map(e => e.dataset.tradition).join(), cards: T.cards().length, schools: [...new Set(T.cards().map(c => c.dataset.traditionLabel))] });
    T.press = async (key) => { T.d.element.querySelector('.am-tradition-btn[data-tradition="' + key + '"]').click(); await T.wait(500); return T.view(); };`);

  console.log('\na wizard');
  const w = await run(`const T = AMT, a = T.a = await T.hero('Wizard', 6); await T.open(a); const out = { view: T.view(), before: [a.system.attributes.exertion.current, a.system.attributes.exertion.max] };
    const { MAGIC_MANEUVERS } = await import('/modules/a5e-mancer/scripts/data/magicManeuvers.js'); out.all = MAGIC_MANEUVERS.length;
    out.combat = await T.press('@combat'); out.none = await T.press('@combat'); out.one = await T.press('utrymannia'); await T.press('@magic'); return out;`);
  if (SHOT) await b.shot(SHOT);
  const names = ['Breach', 'Dominion', 'Elements', 'Essence', 'Foresight', 'Hold'];
  check(/^Manage Maneuvers/.test(w.view.title), 'the window is called for what it is', w.view.title);
  check(w.view.groups[0]?.[0] === 'magic' && w.view.groups[0][3] === 6 && w.view.groups[1]?.[0] === 'combat' && w.view.groups[1][3] > 10, 'the six schools stand apart, before the combat traditions', w.view.groups);
  check(w.view.on === '@magic' && w.view.cards === w.all && w.view.schools.every(s => names.includes(s)), `it opens on the magic maneuvers, all ${w.all} and nothing else`, [w.view.on, w.view.cards, w.view.schools]);
  check(w.view.groups[0][2] === '0/5' && w.view.groups[1][2] === '', 'it says how many the tables give: none of five yet', w.view.groups);
  check(w.combat.on === '@combat' && w.combat.cards > 100 && !w.combat.schools.some(s => names.includes(s)), 'the combat ones are one press away', [w.combat.on, w.combat.cards]);
  check(w.none.on === '' && w.none.cards === w.combat.cards + w.all, 'pressed again, everything', [w.none.cards, w.combat.cards]);
  check(w.one.on === 'utrymannia' && w.one.schools.join() === 'Hold', 'one school shows its own', w.one);

  const pick = await run(`const T = AMT, a = T.a, tally = () => T.d.element.querySelector('.am-kind-tally[data-kind="magic"]').textContent.trim(), out = { t: [] };
    for (const n of ['Stay', 'Cleansing']) { T.cards().find(c => c.dataset.name === n).click(); out.t.push(tally()); } T.cards().find(c => c.dataset.name === 'Stay').click(); out.t.push(tally()); T.cards().find(c => c.dataset.name === 'Stay').click();
    out.redrawn = (await T.press('@magic'), await T.press('@magic')).groups[0][2];
    T.d.element.querySelector('.am-maneuver-confirm').click(); await T.until(() => Number(a.system.attributes.exertion.max) > 0); await T.until(() => a.system.attributes.exertion.current > 0, 3000); await T.wait(300);
    const ex = () => [a.system.attributes.exertion.current, a.system.attributes.exertion.max]; out.pool = ex(); out.got = a.items.filter(i => i.flags?.['a5e-mancer']?.maneuverId).map(i => i.name).sort();
    /* spent, and then another one learned: what is left stays left */
    await a.update({ 'system.attributes.exertion.current': 2 }); await T.open(a); out.again = T.view().groups[0][2]; T.cards().find(c => c.dataset.name === 'Exchange').click(); T.d.element.querySelector('.am-maneuver-confirm').click();
    await T.until(() => a.items.some(i => i.name === 'Exchange')); await T.wait(1200); out.after = ex();
    out.fills = [T.Pools.update(a, {}), T.Pools.update(a, T.Pools.of(a))]; await a.update({ 'system.attributes.exertion.current': 20 }); out.more = T.Pools.update(a, {}); return out;`);
  check(pick.t.join(' ') === '1/5 2/5 1/5' && pick.redrawn === '2/5', 'the count follows the ticks, and stays when the list is drawn again', [pick.t, pick.redrawn]);
  check(pick.got.join() === 'Cleansing,Stay', 'the two are on the sheet', pick.got);
  check(pick.pool[1] === 6 && pick.pool[0] === 6, 'and the exertion pool they bring is full', pick.pool);
  check(pick.again === '2/5' && pick.after.join() === '2,6', 'one more learned later leaves a spent pool spent', [pick.again, pick.after]);
  check(pick.fills[0]['system.attributes.exertion.current'] === 6 && !Object.keys(pick.fills[1]).some(k => /exertion/.test(k)), 'only a pool that was not there before is filled', pick.fills);
  check(!Object.keys(pick.more).some(k => /exertion/.test(k)), 'and never down to its size', pick.more);

  console.log('\na fighter');
  const f = await run(`const T = AMT, a = T.f = await T.hero('Fighter', 5); await T.open(a); const v = T.view(); await T.d.close({ animate: false }); return v;`);
  check(f.groups[0]?.[0] === 'combat' && /^0\/[1-9]/.test(f.groups[0][2]) && f.groups[1]?.[0] === 'magic' && f.groups[1][2] === '', 'combat traditions first, with the number of their table; the schools after', f.groups);
  check(f.on === '@combat' && !f.schools.some(s => names.includes(s)), 'and it opens on the combat maneuvers', [f.on, f.schools.length]);

  console.log('\na rogue who reaches 2nd level');
  const r = await run(`const T = AMT, a = T.r = await T.hero('Rogue', 1), AM = a5eMancer.AM, ex = () => [a.system.attributes.exertion.current, a.system.attributes.exertion.max], out = { before: ex() };
    AM.openLevelUp(a); const button = () => AM.levelUpDialog?.element?.querySelector('button[data-action="submit"]'); await T.until(button, 20000); await T.until(() => AM.levelUpGrants?.absorb, 20000); await T.wait(1200);
    button().click(); const yes = () => document.querySelector('dialog button[data-action="yes"], .application.dialog button[data-action="yes"]');
    await T.until(() => { yes()?.click(); return a.items.find(i => i.type === 'class').system.classLevels === 2; }, 25000); await T.until(() => ex()[0] > 0, 8000); await T.wait(300);
    out.level = a.items.find(i => i.type === 'class').system.classLevels; out.after = ex(); for (const w of [...foundry.applications.instances.values()]) if (w.hasFrame) await w.close({ animate: false }).catch(() => {}); return out;`);
  check(r.before[1] === 0 && r.level === 2 && r.after[1] > 0 && r.after[0] === r.after[1], 'the exertion pool the level brings is full', r);

  const left = await run(`for (const a of [AMT.a, AMT.f, AMT.r]) await a?.delete(); return game.actors.filter(a => /^AM manage/.test(a.name)).length;`);
  check(left === 0, 'nothing is left behind', left);
} catch (err) { failures++; console.log('  FAIL  the check broke:', String(err?.message ?? err).slice(0, 600)); try { await run("for (const a of game.actors.filter(a => /^AM manage/.test(a.name))) await a.delete();"); } catch { /* the page is gone */ } }
const errors = b.console.filter(l => /a5e-mancer/.test(l) && /error/i.test(l)).slice(0, 6);
if (errors.length) console.log('\nconsole:\n  ' + errors.map(e => e.slice(0, 300)).join('\n  '));
console.log(`\n${passes} passed, ${failures} failed`);
await b.close();
process.exit(failures ? 1 : 0);
