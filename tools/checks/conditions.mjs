/* Conditions change the rolls their rules say, and Exposed is one of them, in real Foundry
 * (EffectKeys, FallBack, 2026-12-25).
 *
 * "Is there a status for exposed? ... well, add it there" (the user,
 * 2026-12-25). As a GM with the canvas on:
 *   - every condition of a5e's with rules about rolls: the figures a roll reads
 *     change as its text says (a5e writes several to keys it never reads);
 *   - real rolls: an attack on a restrained creature, on an invisible one, on
 *     one both (they cancel), a restrained creature's Dexterity save;
 *   - a paralyzed effect stored as a5e used to make it (-1) gives advantage;
 *   - what is stored, and what an effect's window shows, is a5e's own;
 *   - Exposed and Disarmed are in the token's menu and on our sheet; Exposed
 *     clicked there gives the next attack advantage, once, and clicked again
 *     comes off; put on by an item's effect it is as complete;
 *   - a rattled creature that presses has no expertise die.
 * Everything it makes it deletes.
 *
 *   node tools/checks/conditions.mjs --url <a copy's url> --user <a GM's user id> [--shots <folder>]
 */
import { writeFileSync } from 'fs';
import { openBrowser } from './lib/cdp.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg('url', 'http://localhost:30011'), USER = arg('user', null), SHOTS = arg('shots', null);

let failures = 0, passes = 0;
const check = (ok, label, detail = '') => {
  ok ? passes++ : failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${detail && !ok ? ': ' + detail : ''}`);
};
const J = JSON.stringify;

/* What each condition's text says of rolls; all of the four attack types, "melee" the two melee ones */
const all = (side, v) => ['meleeWeaponAttack', 'rangedWeaponAttack', 'meleeSpellAttack', 'rangedSpellAttack'].map(t => `${side}.${t}=${v}`);
const checks = (v, ...abs) => abs.map(a => `check.${a}=${v}`);
const RULES = {
  blinded: [...all('out', -1), ...all('in', 1)],
  invisible: [...all('out', 1), ...all('in', -1)],
  paralyzed: all('in', 1),
  stunned: all('in', 1),
  unconscious: all('in', 1),
  restrained: [...all('out', -1), ...all('in', 1), 'save.dex=-1'],
  poisoned: [...all('out', -1), ...checks(-1, 'str', 'dex', 'con', 'int', 'wis', 'cha')],
  prone: ['out.meleeWeaponAttack=-1', 'out.meleeSpellAttack=-1'],
  hungover: ['skill.prc=-1'],
  'fatigue*6': checks(-1, 'str', 'dex', 'con'),
  'strife*6': checks(-1, 'int', 'wis', 'cha'),
  'corruption*5': ['save.con=-1', 'save.wis=-1']
};

const b = await openBrowser({ port: 9483, width: 1500, height: 900 });
const ev = (expr, ms = 200000) => Promise.race([b.evaluate(expr),
  new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer: ' + expr.trim().slice(0, 70))), ms))]);
const shot = async (name) => { if (!SHOTS) return; const r = await b.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(r.data, 'base64')); };

try {
  await b.send('Page.navigate', { url: `${BASE}/join` });
  await b.sleep(3000);
  await b.evaluate(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'join', userid: ${J(USER)}, userId: ${J(USER)}, password: '' }) }).then(r => r.status)`);
  await b.evaluate("localStorage.setItem('core.noCanvas', 'false')");
  await b.send('Page.navigate', { url: `${BASE}/game` });
  let ready = false;
  for (let i = 0; i < 400 && !ready; i++) { await b.sleep(1000); try { ready = await b.evaluate('!!(window.game?.ready && globalThis.a5eMancer && canvas?.ready)'); } catch {} }
  if (!ready) throw new Error('the world never came up');
  await b.sleep(1500);
  console.log(await ev(`'a5e ' + game.system.version + ', a5e-mancer ' + game.modules.get('a5e-mancer').version`));

  await ev(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const until = async (ok, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (ok()) return true; } catch {} await wait(80); } return false; };
    const base = '/modules/a5e-mancer/scripts/utils/';
    const { FallBack } = await import(base + 'fallBack.js'); const { PressAttack } = await import(base + 'pressAttack.js'); const { EffectKeys } = await import(base + 'effectKeys.js');
    document.querySelectorAll('.application.dialog, dialog.application').forEach(el => el.remove());
    for (const a of game.actors.filter(x => /^AM cond/.test(x.name))) await a.delete();
    const ours = Object.keys(CONFIG.Actor.sheetClasses.character).find(k => k.startsWith('a5e.A5e'));
    const mk = (name) => Actor.create({ name: 'AM cond ' + name, type: 'character', prototypeToken: { actorLink: true }, flags: { core: { sheetClass: ours } }, system: { attributes: { hp: { value: 60, baseMax: 60 } } } });
    const [target, ally] = await Promise.all([mk('target'), mk('ally')]);
    await until(() => [target, ally].every(a => a.items.some(i => PressAttack.isPress(i))), 40000); await wait(400);
    const pk = [...game.packs].find(p => p.metadata.packageName === 'a5e' && p.documentName === 'Item' && p.index.some(e => e.name === 'Dagger'));
    const [w] = await ally.createEmbeddedDocuments('Item', [(await pk.getDocument(pk.index.find(e => e.name === 'Dagger')._id)).toObject()]);
    const toks = await canvas.scene.createEmbeddedDocuments('Token', await Promise.all([target, ally].map(async (a, i) => (await a.getTokenDocument({ x: 600 + i * 100, y: 500 })).toObject())));
    const read = (a) => { const s = a.system, o = {}; for (const [t, v] of Object.entries(s.rolls.attack)) { o['out.' + t] = v.outgoing.rollMode; o['in.' + t] = v.incoming.rollMode; } for (const [k, v] of Object.entries(s.abilities)) { o['save.' + k] = v.save.rollMode; o['check.' + k] = v.check.rollMode; } for (const [k, v] of Object.entries(s.skills)) o['skill.' + k] = v.rollMode; return o; };
    const clear = async (a) => { await a.update({ 'system.attributes.fatigue': 0, 'system.attributes.strife': 0, 'system.attributes.corruption': 0 }); await wait(80); if (a.effects.size) await a.deleteEmbeddedDocuments('ActiveEffect', a.effects.map(e => e.id)); await wait(60); };
    const attack = async () => { canvas.tokens.setTargets([toks[0].id]); await until(() => game.user.targets.size === 1); const seen = new Set(game.messages.map(m => m.id)); await w.activate([...w.actions.keys()][0], { skipRollDialog: true });
      let c = null; await until(() => (c = game.messages.contents.findLast(m => !seen.has(m.id) && m.system?.itemId === w.uuid)), 9000); return c?.rolls?.[0]?.formula ?? null; };
    globalThis.__c = { wait, until, FallBack, PressAttack, EffectKeys, target, ally, w, toks, read, clear, attack, exposed: () => FallBack.exposedOf(target) };
    return 1;
  })()`);

  /* Before the menu is opened for the first time: the list is a Proxy whose keys a sort in place used to drop */
  const keys = await ev(`(() => { const l = CONFIG.statusEffects; return { n: l.length, values: Object.values(l).length, lost: l.map(s => s.id).filter(id => !l[id]), name: l.find(s => s.id === 'exposed')?.name }; })()`);
  check(keys.n > 30 && keys.values === keys.n && !keys.lost.length && keys.name === 'Exposed', 'every status in the list can be found by its id', J(keys));

  const table = await ev(`(async () => { const c = __c, out = {}; const base = c.read(c.target);
    for (const key of ${J(Object.keys(RULES))}) { const [id, n = 1] = key.split('*'); for (let i = 0; i < n; i++) { await c.target.toggleStatusEffect(id, { active: true }); if (n > 1) await c.until(() => c.target.system.attributes[id] === i + 1); }
      const did = () => { const now = c.read(c.target); return Object.entries(now).filter(([k, v]) => v !== base[k]).length; }; await c.until(() => did() === (${J(Object.fromEntries(Object.entries(RULES).map(([k, v]) => [k, v.length])))})[key], 3000);
      const now = c.read(c.target); out[key] = { did: Object.entries(now).filter(([k, v]) => v !== base[k]).map(([k, v]) => k + '=' + v),
        own: c.target.effects.contents.every(e => e.system.changes.every(x => !/\\.incoming\\.|\\.outgoing\\./.test(x.key))) };
      await c.clear(c.target); }
    return out; })()`);
  for (const [k, want] of Object.entries(RULES)) {
    const did = table[k].did.slice().sort().join(' '), need = want.slice().sort().join(' ');
    check(did === need, `${k}: ${want.length > 4 ? want.length + ' figures' : want.join(' ')}`, `did ${did || 'nothing'}; wanted ${need}`);
  }
  check(Object.values(table).every(t => t.own), 'an effect keeps showing a5e\'s own keys', J(Object.entries(table).filter(([, t]) => !t.own).map(([k]) => k)));

  const r = await ev(`(async () => { const c = __c, out = {}, on = (id) => c.target.toggleStatusEffect(id, { active: true });
    out.plain = await c.attack();
    await on('restrained'); out.restrained = await c.attack();
    const s0 = new Set(game.messages.map(m => m.id)); await c.target.rollSavingThrow('dex', { skipRollDialog: true }); await c.until(() => game.messages.contents.some(m => !s0.has(m.id) && m.rolls?.length)); out.save = game.messages.contents.findLast(m => !s0.has(m.id) && m.rolls?.length)?.rolls[0].formula;
    await on('invisible'); await c.wait(100); out.both = await c.attack(); await c.clear(c.target);
    await on('invisible'); out.invisible = await c.attack(); await c.clear(c.target);
    await c.target.createEmbeddedDocuments('ActiveEffect', [{ name: 'Paralyzed', statuses: ['paralyzed'], system: { changes: [{ key: 'flags.a5e.effects.grants.rollMode.attack.all', type: 'override', value: -1, phase: 'initial' }] } }]);
    out.oldParalyzed = c.read(c.target)['in.meleeWeaponAttack']; await c.clear(c.target);
    /* The rattled creature that presses */
    canvas.tokens.setTargets([c.toks[0].id]); await c.PressAttack.press(c.ally, c.target); out.pressDie = await c.attack(); await c.ally.toggleStatusEffect('rattled', { active: true }); await c.wait(100); out.rattledDie = await c.attack(); await c.clear(c.ally);
    /* What it costs: every actor's effects read three times (once a phase), as one preparation of the whole world does */
    const t0 = performance.now(); let n = 0; for (let i = 0; i < 3; i++) for (const a of game.actors) for (const e of a.allApplicableEffects()) { n++; c.EffectKeys.mended(e); } out.cost = [Math.round((performance.now() - t0) * 10) / 10, n / 3, game.actors.size];
    return out; })()`);
  const adv = /kh|adv/, dis = /kl|dis/;
  console.log('        ' + J(r));
  check(!adv.test(r.plain) && adv.test(r.restrained), 'an attack on a restrained creature: advantage', J([r.plain, r.restrained]));
  check(dis.test(r.save), 'its Dexterity save: disadvantage', r.save);
  check(dis.test(r.invisible), 'an attack on an invisible creature: disadvantage', r.invisible);
  check(!adv.test(r.both) && !dis.test(r.both), 'on one both restrained and invisible: neither', r.both);
  check(r.oldParalyzed === 1, 'a paralyzed effect made long ago: advantage', String(r.oldParalyzed));
  check(/d4/.test(r.pressDie) && !/d4/.test(r.rattledDie), 'a rattled creature that presses: no die', J([r.pressDie, r.rattledDie]));

  /* The token's menu */
  await ev(`(async () => { const c = __c; canvas.pan({ x: 650, y: 550, scale: 1 }); const t = canvas.tokens.get(c.toks[0].id); t.control({ releaseOthers: true }); await canvas.hud.token.bind(t); await c.wait(500);
    const b = canvas.hud.token.element.querySelector('[data-palette="effects"], [data-action="togglePalette"][data-palette="effects"]'); b?.click(); await c.wait(400); return 1; })()`);
  const find = `(id) => { const root = canvas.hud.token.element; return root.querySelector('[data-status-id="' + id + '"]') ?? root.querySelector('img[src*="' + id + '.svg"]'); }`;
  const menu = await ev(`(async () => { const c = __c, find = ${find}; const out = { exposed: !!find('exposed'), disarmed: !!find('disarmed') };
    find('exposed')?.click(); out.on = await c.until(() => c.exposed().length === 1); const e = c.exposed()[0];
    out.made = e ? { name: e.name, in: c.read(c.target)['in.rangedSpellAttack'], expiry: e.duration?.expiry, flag: !!e.flags['a5e-mancer']?.fallBackExposed, status: c.target.statuses.has('exposed'), text: /next attack roll/.test(e.description) } : null; return out; })()`);
  await b.sleep(400); await shot('hud');
  Object.assign(menu, await ev(`(async () => { const c = __c, find = ${find}, out = {};
    out.attack = await c.attack(); out.spent = await c.until(() => !c.exposed().length); out.after = await c.attack();
    const t = canvas.tokens.get(c.toks[0].id); await canvas.hud.token.bind(t); await c.wait(400); canvas.hud.token.element.querySelector('[data-palette="effects"]')?.click(); await c.wait(300);
    find('exposed')?.click(); const a = await c.until(() => c.exposed().length === 1); await c.wait(300); find('exposed')?.click(); out.off = a && await c.until(() => !c.exposed().length);
    find('disarmed')?.click(); const d = await c.until(() => c.target.statuses.has('disarmed')); await c.wait(300); find('disarmed')?.click(); out.disarmed2 = d && await c.until(() => !c.target.statuses.has('disarmed'));
    canvas.hud.token.close?.(); await c.clear(c.target);
    /* By the rule: the menu shows it as on */
    await c.FallBack.expose(c.target, c.ally); out.byRule = c.target.statuses.has('exposed') && c.exposed().length === 1; await c.target.toggleStatusEffect('exposed', { active: false }); out.byRuleOff = !c.exposed().length;
    /* By an item's effect, with only the status on it */
    await c.target.createEmbeddedDocuments('ActiveEffect', [{ name: 'Feint', statuses: ['exposed'], system: { changes: [] } }]); out.byItem = [c.read(c.target)['in.meleeWeaponAttack'], c.exposed()[0]?.duration?.expiry]; await c.clear(c.target);
    /* Exposed together with another status: an attack takes neither off */
    await c.target.createEmbeddedDocuments('ActiveEffect', [{ name: 'Tripped', statuses: ['exposed', 'prone'], system: { changes: [] } }]); const m = c.read(c.target)['in.meleeWeaponAttack']; await c.attack(); await c.wait(700); out.both = [m, c.target.effects.size]; await c.clear(c.target);
    return out; })()`));
  check(menu.exposed && menu.disarmed, 'the token\'s menu has Exposed and Disarmed', J(menu));
  check(menu.on && menu.made?.in === 1 && menu.made.expiry === 'turnStart' && menu.made.flag && menu.made.status && menu.made.text, 'Exposed clicked: advantage against it, until the start of its next turn, its text', J(menu.made));
  check(adv.test(menu.attack) && menu.spent && !adv.test(menu.after), 'the next attack has advantage and spends it', J([menu.attack, menu.spent, menu.after]));
  check(menu.off && menu.disarmed2, 'clicked again: off, Disarmed too', J([menu.off, menu.disarmed2]));
  check(menu.byRule && menu.byRuleOff, 'put on by the rule it is the same status, and comes off there', J([menu.byRule, menu.byRuleOff]));
  check(menu.byItem[0] === 1 && menu.byItem[1] === 'turnStart', 'put on by an item\'s effect: as complete', J(menu.byItem));

  check(menu.both[0] === 1 && menu.both[1] === 1, 'put on together with another status: an attack takes neither off', J(menu.both));

  const sheet = await ev(`(async () => { const c = __c, out = { cls: c.target.sheet.constructor.name }; await c.target.sheet.render(true); const root = () => { const e = c.target.sheet.element; return e instanceof HTMLElement ? e : e?.[0]; };
    const q = () => root()?.querySelector('[data-action="toggle-condition"][data-id="exposed"]'); out.there = await c.until(() => q(), 10000); await c.wait(400); q()?.click(); out.on = await c.until(() => c.exposed().length === 1); await c.wait(400); q()?.click(); out.off = await c.until(() => !c.exposed().length); await c.target.sheet.close(); return out; })()`);
  check(sheet.there && sheet.on && sheet.off, 'on our sheet: there, on, off', J(sheet));
} catch (err) {
  failures++;
  console.log(`  FAIL  the check could not go on: ${err.message}`);
}
try { await ev(`(async () => { const c = globalThis.__c; if (!c) return; canvas.tokens.setTargets([]); canvas.hud.token.close?.(); await canvas.scene.deleteEmbeddedDocuments('Token', c.toks.map(t => t.id)); await Actor.deleteDocuments([c.target.id, c.ally.id]);
  const ids = game.messages.filter(m => /AM cond/.test((m.speaker?.alias ?? '') + (m.content ?? ''))).map(m => m.id); if (ids.length) await ChatMessage.deleteDocuments(ids); })()`); } catch {}
const bad = b.console.filter(l => /^\[(error|exception)\]/.test(l) && /a5e-mancer|k\.update|reading 'update'|Exposed|exposed|disarmed/i.test(l));
check(!bad.length, 'no errors of ours on the console', bad.slice(0, 4).map(l => l.slice(0, 300)).join(' | '));
await b.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
