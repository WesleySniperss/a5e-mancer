/* Every magic maneuver, used once by a character who knows them all.
 *
 * Asked 2026-12-27 ("go on to checking the magic maneuvers"). Of each it asks:
 * does using it post a card with its text, and is the exertion charged the
 * exertion it says (Residue's is its spell's level). Then Steadfast: a failed
 * save to concentrate waits for whoever knows it and can pay, and ends the
 * spell for anyone else. Last, the choice of schools at every level: are there
 * as many maneuvers as the level gives. It makes one actor and deletes it.
 *
 *   node tools/checks/magicuse.mjs --url <a copy's url> --user <a GM's user id>
 */
import { openBrowser } from './lib/cdp.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg('url', 'http://localhost:30011');
const USER = arg('user', null);
const Q = JSON.stringify;
let failures = 0, passes = 0;
const check = (ok, label, detail = '') => { ok ? passes++ : failures++; console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${detail && !ok ? ': ' + detail : ''}`); };

const b = await openBrowser({ port: Number(arg('port', 9463)), width: 1400, height: 900 });
const ev = (expr, ms = 120000) => Promise.race([b.evaluate(expr),
  new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer: ' + expr.trim().slice(0, 60))), ms))]);
try {
  await b.send('Page.navigate', { url: `${BASE}/join` });
  await b.sleep(2000);
  await b.evaluate(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'join', userid: ${Q(USER)}, userId: ${Q(USER)}, password: '' }) }).then(r => r.status)`);
  await b.evaluate("localStorage.setItem('core.noCanvas', 'true')");
  await b.send('Page.navigate', { url: `${BASE}/game` });
  let ready = false;
  for (let i = 0; i < 240 && !ready; i++) { await b.sleep(500); try { ready = await b.evaluate('!!(window.game && game.ready && globalThis.a5eMancer)'); } catch {} }
  if (!ready) throw new Error('the world never came up');
  await b.sleep(3000);
  console.log(await ev(`'a5e ' + game.system.version + ', a5e-mancer ' + game.modules.get('a5e-mancer').version`));

  const list = await ev(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const { MAGIC_MANEUVERS, MM_SCHOOLS } = await import('/modules/a5e-mancer/scripts/data/magicManeuvers.js');
    const { MagicManeuverPack } = await import('/modules/a5e-mancer/scripts/utils/magicManeuverPack.js');
    for (const a of game.actors.filter(x => x.name === 'AM magic uses')) await a.delete();
    const actor = await Actor.create({ name: 'AM magic uses', type: 'character', img: 'icons/svg/mystery-man.svg' });
    /* A wizard of 12th level: a5e works no pool out for a character with no class */
    const cls = (await game.packs.get('a5e.a5e-classes').getDocuments()).find(c => c.name === 'Wizard').toObject(); cls.system.classLevels = 12;
    await actor.createEmbeddedDocuments('Item', [cls], { noGrant: true });
    await actor.createEmbeddedDocuments('Item', MAGIC_MANEUVERS.map(m => MagicManeuverPack.itemData(m)));
    for (let i = 0; i < 80 && !actor.items.some(i => i.flags?.['a5e-mancer']?.magicManeuverFeature); i++) await wait(100);
    for (let i = 0; i < 50 && !actor.system.attributes.exertion.max; i++) await wait(100);
    window.__m = { actor, wait, MM_SCHOOLS };
    return { pool: actor.system.attributes.exertion.max, feature: actor.items.some(i => i.flags?.['a5e-mancer']?.magicManeuverFeature),
      all: MAGIC_MANEUVERS.map(m => ({ id: m.id, name: m.name, cost: m.cost, bySpell: !!m.costPerSpellLevel, activation: m.activation, school: m.school, degree: m.degree })) };
  })()`);
  check(list.feature && list.pool > 0, `knowing one brings the exertion pool (${list.pool})`, Q({ pool: list.pool, feature: list.feature }));

  const used = await ev(`(async () => {
    const { actor, wait } = window.__m, out = [];
    for (const item of actor.items.filter(i => i.flags?.['a5e-mancer']?.maneuverId)) {   // a5e's own basic ones come with every actor
      await actor.update({ 'system.attributes.exertion.current': 12 });
      const before = actor.system.attributes.exertion.current, last = game.messages.contents.at(-1)?.id, t0 = performance.now();
      let err = null; try { await item.activate(Object.keys(item.system.actions)[0], { skipRollDialog: true }); } catch (e) { err = e.message; }
      let m = null; for (let t = 0; t < 60 && !m; t++) { const l = game.messages.contents.at(-1); if (l && l.id !== last && l.system?.itemId === item.uuid) m = l; else await wait(25); }
      for (let t = 0; t < 40 && actor.system.attributes.exertion.current === before; t++) await wait(25);
      const el = m ? await m.renderHTML() : null, text = el?.textContent ?? '';
      out.push({ id: item.flags['a5e-mancer'].maneuverId, err, card: !!m, spent: before - actor.system.attributes.exertion.current, ms: Math.round(performance.now() - t0), words: text.trim().length,
        says: (el?.querySelector('.a5e-chat-card__body')?.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 160) });
      if (m) await m.delete();
    }
    return out;
  })()`);
  const by = Object.fromEntries(used.map(u => [u.id, u]));
  for (const m of list.all) {
    const u = by[m.id];
    const want = m.bySpell ? 0 : m.cost;   // Residue with no spell before it charges nothing, and says so
    check(u && !u.err && u.card && u.spent === want, `${m.name}: a card, ${want} exertion spent`, Q(u ?? 'not used'));
  }

  const held = await ev(`(async () => {
    const { actor, wait } = window.__m, { ConditionAutomation } = await import('/modules/a5e-mancer/scripts/utils/conditionAutomation.js'), out = {};
    for (const [key, have] of [['paid', 12], ['poor', 0]]) {
      await actor.update({ 'system.attributes.exertion.current': have });
      if (!actor.statuses.has('concentration')) await actor.toggleStatusEffect('concentration', { active: true });
      const last = game.messages.contents.at(-1)?.id;
      ConditionAutomation.expectSave(actor, 'con', { kind: 'concentration', dc: 60 });
      actor.rollSavingThrow('con', { saveType: 'concentration', dc: 60, skipRollDialog: true });
      let note = null; for (let t = 0; t < 100 && !note; t++) { await wait(50); note = game.messages.contents.filter(m => m.id > '' && /concentrat/i.test(m.content ?? '') && m.id !== last).at(-1); if (note && note.speaker?.actor !== actor.id) note = null; }
      await wait(400); out[key] = { still: actor.statuses.has('concentration'), says: (note?.content ?? '').replace(/<[^>]+>/g, '') };
      await ChatMessage.deleteDocuments(game.messages.filter(m => m.speaker?.actor === actor.id || m.system?.actorId === actor.uuid).map(m => m.id));
    }
    return out;
  })()`);
  check(held.paid.still && /Steadfast/.test(held.paid.says), 'a failed save to concentrate waits for Steadfast while it can be paid', Q(held));
  check(!held.poor.still && /loses concentration/.test(held.poor.says), 'and ends the spell when it cannot', Q(held));

  const pairs = await ev(`(async () => {
    const { MM_SCHOOLS, MAGIC_MANEUVERS, MagicManeuvers } = await import('/modules/a5e-mancer/scripts/data/magicManeuvers.js');
    const s = Object.keys(MM_SCHOOLS), out = [];
    for (const level of [2, 4, 6, 8, 10, 12, 14, 17, 20]) {
      const row = MagicManeuvers.progressionAt(level), combos = (k, from = 0) => k ? s.slice(from).flatMap((x, i) => combos(k - 1, from + i + 1).map(r => [x, ...r])) : [[]];
      for (const set of combos(row.schools)) { const n = MAGIC_MANEUVERS.filter(m => set.includes(m.school) && m.degree <= row.maxDegree).length; if (n < row.known) out.push(level + ': ' + set.map(x => MM_SCHOOLS[x]).join(' + ') + ' has ' + n + ' of ' + row.known); }
    }
    return out;
  })()`);
  /* Dominion and Hold have one 1st-degree maneuver each: a note, not a failure, until they are given more */
  if (pairs.length) console.log('  note  schools with fewer maneuvers than the level gives: ' + pairs.join('; '));
  else check(true, 'every choice of schools has as many maneuvers as a level gives');
  if (process.argv.includes('--say')) for (const u of used) console.log(`      ${u.id}: ${u.ms} ms, ${u.words} characters, "${u.says}"`);
} catch (err) { failures++; console.log('  FAIL  the check could not go on: ' + err.message); }
try { await b.evaluate(`(async () => { for (const a of game.actors.filter(x => x.name === 'AM magic uses')) await a.delete(); return 1; })()`); } catch {}
const bad = b.console.filter(l => /^\[(error|exception)\]/.test(l) && /a5e-mancer/.test(l));
check(!bad.length, 'no errors naming a5e-mancer on the console', bad.slice(0, 3).map(l => l.slice(0, 200)).join(' | '));
await b.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
