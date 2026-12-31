/* A wound to a monster's token without its actor being built twice (QuickTokens),
 * in real Foundry with a GM and a player, both with the canvas:
 *   - after the first change of each sort, which is done both ways and compared,
 *     a wound builds no actor at all, on either client, nor does the first one of a
 *     token that was put back to its monster and has nothing of its own;
 *   - whatever is changed, the token's actor is to the last value what Foundry
 *     would put together from the monster and the token's difference, and so is
 *     everything a5e works out of it: wounds,
 *     flags, conditions, items, a name, a key taken away, a change through the
 *     token, a change to the monster itself;
 *   - bloodied and dead come by themselves, and both sheets show the new figure;
 *   - with the setting off everything is Foundry's again; and when the quick way
 *     comes out wrong, it is put right and not used any more;
 *   - what a new token's creature was given first is still on the server after it
 *     got an effect or an item (A5eFixes.ownDelta), the hit points a5e rolled for
 *     it too; Foundry 14.370 alone forgets it, and the check says when it stops.
 * It prints how long the page stood still for a wound, with it and without.
 * Everything it makes it deletes.
 *
 *   node tools/checks/quicktokens.mjs --url <a copy's url> --user <a GM's user id>
 */
import { openBrowser } from './lib/cdp.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg('url', 'http://localhost:30011');
const USER = arg('user', null);

let failures = 0, passes = 0;
const J = (x) => JSON.stringify(x);
const check = (ok, label, detail = '') => {
  ok ? passes++ : failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${detail && !ok ? ': ' + (typeof detail === 'string' ? detail : J(detail)) : ''}`);
};

async function enter(b, user) {
  await b.send('Page.navigate', { url: `${BASE}/join` });
  await b.sleep(3000);
  await b.evaluate(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'join', userid: ${J(user)}, userId: ${J(user)}, password: '' }) }).then(r => r.status)`);
  await b.evaluate("localStorage.setItem('core.noCanvas', 'false')");
  await b.send('Page.navigate', { url: `${BASE}/game` });
  for (let i = 0; i < 400; i++) {
    await b.sleep(500);
    try { if (await b.evaluate('!!(window.game && game.ready && globalThis.a5eMancer && (canvas?.ready || !game.scenes.active))')) return true; } catch {}
  }
  return false;
}
const timed = (b, expr, ms = 120000) => Promise.race([b.evaluate(expr),
  new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer: ' + expr.trim().slice(0, 70))), ms))]);

const LIB = `(async () => {
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 8000) => { const t = Date.now(); let v; while (!(v = await f()) && Date.now() - t < ms) await wait(30); return v; };
  const { QuickTokens } = await import('/modules/a5e-mancer/scripts/utils/quickTokens.js');
  const q = window.q = { wait, until, QuickTokens, M: 'a5e-mancer', built: 0 };
  q.scene = () => game.scenes.getName('AM quick check');
  q.token = (n) => q.scene().tokens.getName(n);
  q.hp = (n) => [q.token(n).actor.system.attributes.hp.value, q.token(n).actor.system.attributes.hp.max];
  /* Every building of a token's actor out of its monster goes through this */
  const proto = CONFIG.ActorDelta.documentClass.prototype, apply = proto.apply;
  proto.apply = function (...a) { if (!q.quiet) q.built++; return apply.apply(this, a); };
  /* What Foundry would make of it now, against what is there: the first thing that differs */
  const byId = (o) => Array.isArray(o) && o.length && o.every(x => x?._id) ? Object.fromEntries(o.map(x => [x._id, x])) : o;
  const flat = (o, at = '', out = {}) => { if (o && typeof o === 'object') { o = byId(o); const k = Object.keys(o); if (!k.length) out[at] = Array.isArray(o) ? '[]' : '{}'; for (const key of k) if (key !== '_stats') flat(o[key], at + '.' + key, out); } else if (o !== undefined) out[at] = o; return out; };
  /* What a5e works out of it: every plain value in the prepared data, the statuses, the items' and effects' own */
  const worked = (o, at, out, seen, deep = 0) => { if (o === null || typeof o !== 'object') { if (typeof o !== 'function' && o !== undefined) out[at] = o; return out; } if (deep > 9 || seen.has(o) || o instanceof foundry.abstract.Document) return out; seen.add(o); const list = o instanceof Set ? [...o].map((v, i) => [i, v]) : o instanceof Map ? [...o] : Object.entries(o); for (const [k, v] of list) worked(v, at + '.' + k, out, seen, deep + 1); return out; };
  const whole = (a) => { const out = { statuses: [...a.statuses].sort().join() }; worked(a.system, 'system', out, new Set()); for (const i of a.items) worked(i.system, i.id, out, new Set()); return out; };
  q.differs = (n) => { const d = q.token(n).delta; q.quiet = true; try { const now = d.syntheticActor, anew = d.apply(); for (const [a, b] of [[flat(now.toObject()), flat(anew.toObject())], [whole(now), whole(anew)]]) for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!Object.is(a[k], b[k])) return k + ': ' + a[k] + ' and not ' + b[k]; return null; } finally { q.quiet = false; } };
  q.size = (n) => Object.keys(whole(q.token(n).actor)).length;
  /* The longest the page stood still while something was done */
  q.still = async (f) => { const long = [], po = new PerformanceObserver(l => { for (const e of l.getEntries()) long.push(Math.round(e.duration)); }); po.observe({ entryTypes: ['longtask'] }); await f(); await wait(500); po.disconnect(); return Math.max(0, ...long); };
  q.wound = (n, by = 1) => { const a = q.token(n).actor; return a.update({ 'system.attributes.hp.value': a.system.attributes.hp.value - by }); };
  return true;
})()`;

const gm = await openBrowser({ port: 9485, gpu: true });
let player = null, made = null;
const ev = (code) => timed(gm, `(async () => { const q = window.q; ${code} })()`);
const pv = (code) => timed(player, `(async () => { const q = window.q; ${code} })()`);
/** The same asked of both clients; the player's once it has what the GM did */
const both = async (code, ready = 'true') => [await ev(code), await pv(`await q.until(() => ${ready}); ${code}`)];

try {
  if (!await enter(gm, USER)) throw new Error('the GM never got in');
  console.log(await timed(gm, `'a5e ' + game.system.version + ', a5e-mancer ' + game.modules.get('a5e-mancer').version + ', Foundry ' + game.version`));
  await timed(gm, LIB);
  made = await ev(`
    for (const u of game.users.filter(u => u.name === 'AM quick player')) await u.delete();
    for (const s of game.scenes.filter(s => s.name === 'AM quick check')) await s.delete();
    for (const a of game.actors.filter(a => /^AM quick /.test(a.name))) await a.delete();
    const was = (game.scenes.active ?? game.scenes.find(s => s.navigation) ?? game.scenes.contents[0])?.id ?? null, on = game.settings.get(q.M, 'quickTokens'); if (!on) await game.settings.set(q.M, 'quickTokens', true);
    const player = await User.create({ name: 'AM quick player', role: CONST.USER_ROLES.PLAYER });
    const pack = game.packs.get('a5e.a5e-monsters'), data = game.actors.fromCompendium((await pack.getDocuments({ name: 'Ogre' }))[0]);
    const ogre = await Actor.create({ ...data, name: 'AM quick Ogre', ownership: { default: 2 }, flags: foundry.utils.mergeObject(data.flags ?? {}, { a5e: { disableRandomizedHP: true } }) });
    const hero = await Actor.create({ name: 'AM quick Hero', type: 'character', ownership: { default: 2 }, system: { attributes: { hp: { value: 30, baseMax: 30 } } }, prototypeToken: { actorLink: false } });
    const scene = await Scene.create({ name: 'AM quick check', width: 2400, height: 1200, padding: 0, grid: { size: 100, type: 1, distance: 5, units: 'ft' }, tokenVision: false, ownership: { default: 2 } });
    await scene.activate(); await q.until(() => canvas.ready && canvas.scene?.id === scene.id, 20000);
    const put = async (a, name, x) => ({ ...(await a.getTokenDocument({ x: x * 100, y: 300, actorLink: false, hidden: false })).toObject(), name });
    await scene.createEmbeddedDocuments('Token', [await put(ogre, 'A', 3), await put(ogre, 'B', 6), await put(ogre, 'C', 9), await put(ogre, 'D', 12), await put(hero, 'H', 15)]);
    await q.until(() => ['A', 'B', 'C', 'D', 'H'].every(n => q.token(n)?.object?.mesh)); await q.wait(500);
    return { was, player: player.id, scene: scene.id, actors: [ogre.id, hero.id], ogre: ogre.id, on };`);
  player = await openBrowser({ port: 9486, gpu: true });
  if (!await enter(player, made.player)) throw new Error('the player never got in');
  await timed(player, LIB);
  await pv(`await q.until(() => canvas.scene?.name === 'AM quick check' && ['A', 'B', 'C', 'D', 'H'].every(n => q.token(n)?.actor)); q.built = 0; return 1;`);
  await ev('q.built = 0; return 1;');

  /* ── how often it is built ── */
  const wounds = async (n) => { const out = []; for (let i = 0; i < 3; i++) { await both('q.built = 0; return 1;'); const now = await ev(`await q.wound('${n}'); await q.wait(150); return q.hp('${n}')[0];`); out.push([now, ...await both(`return q.built;`, `q.hp('${n}')[0] === ${now}`)]); } return out; };
  const first = await wounds('A'), other = await wounds('B');
  check(first[2][0] === 56 && J(first[2].slice(1)) === '[0,0]', 'a wound to a token builds its actor no more, for the GM and the player', first);
  check(J(other) === '[[58,0,0],[57,0,0],[56,0,0]]', 'nor does one to the next token, from the first on', other);
  /* back to its monster: nothing of its own any more */
  const fresh = []; for (const n of ['C', 'D']) { const own = await ev(`await q.wound('${n}'); await q.wait(150); await q.token('${n}').delta.restore(); await q.wait(250); return [q.token('${n}')._source.delta, q.hp('${n}')[0]];`); await pv(`await q.until(() => q.hp('${n}')[0] === 59); return 1;`); fresh.push([own, ...await wounds(n)]); }
  check(fresh.every(f => J(f) === '[[null,59],[58,0,0],[57,0,0],[56,0,0]]'), 'nor one to a token put back to its monster, with nothing of its own', fresh);
  const sure = await both('return q.QuickTokens.report();');
  check(sure.every(r => !r.failed && r.sure.includes('npc.system')), 'both ways were compared first, and were the same', sure);

  /* ── the same as Foundry's, whatever is changed ── */
  const steps = {
    'temporary hit points': `await a.update({ 'system.attributes.hp.temp': 7 });`,
    'several figures at once': `await a.update({ 'system.attributes.hp.value': 41, 'system.attributes.hp.temp': 0, 'system.details.elite': false, 'system.abilities.str.value': 20 });`,
    'flags': `await a.setFlag(q.M, 'probe', { a: 1, list: [1, 2, { b: 3 }], deep: { x: null, y: 'z' } });`,
    'one flag of those': `await a.update({ ['flags.' + q.M + '.probe.deep.y']: 'w', ['flags.' + q.M + '.probe.list']: [] });`,
    'a flag taken away': `await a.unsetFlag(q.M, 'probe');`,
    'a condition': `await a.toggleStatusEffect('stunned', { active: true });`,
    'and a wound with it': `await q.wound('A', 3);`,
    'the condition gone': `await a.toggleStatusEffect('stunned', { active: false });`,
    'an item given': `await a.createEmbeddedDocuments('Item', [{ name: 'AM probe', type: 'feature', system: { uses: { value: 3, max: '3', per: 'day' } } }]);`,
    'the item used': `await a.items.getName('AM probe').update({ 'system.uses.value': 1 });`,
    'and a wound after it': `await q.wound('A', 3);`,
    'the item taken': `await a.items.getName('AM probe').delete();`,
    'a name': `await a.update({ name: 'AM quick other' });`,
    'the token itself': `await q.token('A').update({ delta: { system: { attributes: { hp: { value: 33 } } } } });`,
    'the monster itself': `await game.actors.get('${made.ogre}').update({ 'system.abilities.dex.value': 15, 'system.attributes.hp.temp': 2 });`,
    'and a wound after that': `await q.wound('A', 2);`,
    'a grown creature': `await a.update({ 'system.traits.size': 'huge' });`
  };
  const wrong = [], builds = [];
  for (const [name, code] of Object.entries(steps)) {
    await both('q.built = 0; return 1;');
    const token = await ev(`const a = q.token('A').actor; ${code} await q.wait(180); return JSON.stringify([q.hp('A'), q.token('A').actor.name, q.token('A').actor.items.size, q.token('A').actor.effects.size]);`);
    const [mine, theirs] = await both(`return [q.differs('A'), q.differs('B')].filter(Boolean).join();`, `JSON.stringify([q.hp('A'), q.token('A').actor.name, q.token('A').actor.items.size, q.token('A').actor.effects.size]) === ${J(token)}`);
    if (mine || theirs) wrong.push([name, mine, theirs]);
    builds.push(`${name} ${(await both('return q.built;')).join('/')}`);
  }
  console.log(`  built for the GM/player: ${builds.join(', ')}`);
  const size = await ev(`return q.size('A');`);
  check(!wrong.length && size > 1000, `after each of ${Object.keys(steps).length} changes the actor is to the last value what Foundry makes of it, on both clients, and so are the ${size} values a5e works out of it`, wrong.length ? wrong : size);
  const end = await both(`const a = q.token('A').actor, b = q.token('B').actor; return [q.hp('A')[0], a.system.abilities.str.value, a.system.abilities.dex.value, b.system.abilities.str.value !== 20, b.system.abilities.dex.value, a.system.attributes.hp.temp, b.system.attributes.hp.temp, a.system.traits.size];`, `q.token('A').actor.system.traits.size === 'huge'`);
  check(end.every(e => J(e) === '[31,20,15,true,15,0,2,"huge"]'), 'the wound stays the token\'s, a change to the monster reaches it, its own figures win', end);
  const failed = await both('return q.QuickTokens.report().failed;'); check(J(failed) === '[false,false]', 'and it never had to step aside', failed);

  /* ── what follows from a wound ── */
  const after = await ev(`const a = q.token('C').actor, has = () => ['bloodied', 'dead', 'unconscious'].filter(s => a.statuses.has(s)).join(); const out = [has()];
    await a.update({ 'system.attributes.hp.value': 20 }); await q.until(() => a.statuses.has('bloodied'), 3000); out.push(has()); await a.update({ 'system.attributes.hp.value': 0 }); await q.until(() => a.statuses.has('dead'), 3000); out.push(has());
    await a.update({ 'system.attributes.hp.value': 59 }); await q.until(() => !a.statuses.has('dead') && !a.statuses.has('bloodied'), 3000); out.push(has()); await q.wait(300); return [out, q.differs('C')];`);
  check(after[0][0] === '' && after[0][1] === 'bloodied' && /dead/.test(after[0][2]) && after[0][3] === '' && after[1] === null, 'bloodied and dead come and go by themselves', after);
  const sheets = await ev(`const a = q.token('D').actor, root = (s) => s.element instanceof HTMLElement ? s.element : s.element?.[0], out = {}, Ours = CONFIG.Actor.sheetClasses.npc['a5e.A5eNPCSheet']?.cls;
    const shows = (s, n) => { const r = root(s); return !!r && ([...r.querySelectorAll('input')].some(i => String(i.value) === String(n)) || [...r.querySelectorAll('*')].some(e => !e.children.length && e.textContent.trim() === String(n))); };
    for (const [name, sheet] of [['a5e', a.sheet], ['ours', Ours ? new Ours(a) : null]]) { if (!sheet) { out[name] = 'none'; continue; } await sheet.render(true); await q.until(() => root(sheet)?.isConnected && shows(sheet, a.system.attributes.hp.value), 6000); const to = name === 'a5e' ? 53 : 47; await a.update({ 'system.attributes.hp.value': to }); out[name] = !!await q.until(() => shows(sheet, to), 3000); await sheet.close({ animate: false }); }
    return out;`);
  check(sheets.a5e === true && sheets.ours === true, 'an open sheet of the token shows the new figure, a5e\'s and ours', sheets);

  /* ── how long it stands still ── */
  const still = async () => { const out = []; for (let i = 0; i < 4; i++) { const theirs = pv(`return q.still(() => q.wait(700));`); await gm.sleep(120); out.push([await ev(`return q.still(() => q.wound('B'));`), await theirs]); } const mid = (k) => out.map(o => o[k]).sort((a, b) => a - b)[1]; return [mid(0), mid(1)]; };
  const quick = await still(); await ev(`await game.settings.set(q.M, 'quickTokens', false); await q.wait(300); return 1;`); const slow = await still(), off = await wounds('B');
  check(off.every(o => o[1] === 1 && o[2] === 1), 'the setting off: built for every wound, as Foundry does', off);
  check(quick[0] < slow[0] && quick[1] < slow[1], `a wound holds the page still ${quick[0] || 'under 50'} ms for the GM and ${quick[1] || 'under 50'} for the player; without this ${slow[0]} and ${slow[1]}`, { quick, slow });
  await ev(`await game.settings.set(q.M, 'quickTokens', true); await q.wait(300); return 1;`);

  /* ── what the server keeps of a new token ── */
  const kept = await ev(`const s = q.scene(), a = await Actor.create({ name: 'AM quick Same', type: 'npc', prototypeToken: { name: 'AM quick Same', disposition: -1 }, flags: { a5e: { disableRandomizedHP: true } }, system: { attributes: { hp: { value: 20, baseMax: 20 } } } }); await q.wait(700);
    const stored = async (t) => { const [d] = await CONFIG.DatabaseBackend.get(CONFIG.Scene.documentClass, { query: { _id: s.id }, broadcast: false }), at = d.tokens.get(t.id)?._source.delta, hp = at?.system?.attributes?.hp ?? {}; return [hp.value ?? null, hp.baseMax ?? null, at?.items?.length, at?.effects?.length]; };
    const go = async (more) => { const [t] = await s.createEmbeddedDocuments('Token', [{ ...(await a.getTokenDocument({ x: 1800, y: 800 })).toObject() }]), out = [t.name === a.name]; await t.actor.update({ 'system.attributes.hp': { value: 25, baseMax: 25 } }); await more(t); await q.wait(250); out.push(await stored(t)); await t.delete(); return out; };
    const item = (t) => t.actor.createEmbeddedDocuments('Item', [{ name: 'AM thing', type: 'feature' }]), effect = (t) => t.actor.toggleStatusEffect('poisoned', { active: true });
    const ours = [await go(item), await go(effect), await go(async (t) => { await t.actor.update({ 'system.attributes.hp.value': 5 }); await q.wait(150); })];
    const own = Hooks.events.preCreateToken, set = own.splice(0); let alone; try { alone = await go(item); } finally { own.push(...set); } await a.delete(); return { ours, alone };`);
  check(J(kept.ours) === '[[true,[25,25,1,0]],[true,[25,25,0,1]],[true,[5,25,0,1]]]', 'the server keeps the first change to a new token\'s creature when it gets an item or an effect', kept);
  if (kept.alone[1][0] === 25) console.log('  Foundry keeps it by itself now: A5eFixes.ownDelta is not needed any more');

  /* ── a wrong one is put right ── */
  /* on the player's page, where a change only ever comes from the server */
  const start = await ev(`await q.wound('H'); await q.wait(150); return [q.hp('H')[0], q.token('H').actor.getFlag(q.M, 'probe') ?? null];`);
  await pv(`await q.until(() => q.hp('H')[0] === 29); q.QuickTokens.report(true); const own = q.token('H').actor, updateSource = own.updateSource;
    own.updateSource = function (c, o) { if (c?.flags?.[q.M]?.probe && o?.recursive !== false) c = foundry.utils.mergeObject(foundry.utils.deepClone(c), { flags: { [q.M]: { probe: 'wrong' } } }); return updateSource.call(this, c, o); }; q.back = () => { delete own.updateSource; }; return 1;`);
  await ev(`await q.token('H').actor.setFlag(q.M, 'probe', 'right'); await q.wait(300); return 1;`);
  const put = await pv(`await q.until(() => q.token('H').actor.getFlag(q.M, 'probe')); q.back(); const r = [q.token('H').actor.getFlag(q.M, 'probe'), q.QuickTokens.report().failed]; q.built = 0; return r;`);
  await ev(`await q.wound('H'); await q.wait(200); return 1;`);
  const then = await pv(`await q.until(() => q.hp('H')[0] === 28); const r = [q.hp('H')[0], q.built, q.differs('H')]; q.QuickTokens.report(true); return r;`);
  check(J([start, put, then]) === '[[29,null],["right",true],[28,1,null]]', 'when the quick way comes out wrong it is put right, and Foundry\'s is used from then on', { start, put, then });
} catch (err) { check(false, 'the check ran to its end', String(err?.message ?? err)); }

if (made) {
  try {
    const left = await ev(`const u = game.users.get('${made.player}'); await game.scenes.get('${made.was}')?.activate(); await q.wait(600); await game.scenes.get('${made.scene}')?.delete(); for (const id of ${J(made.actors)}) await game.actors.get(id)?.delete(); await u?.delete(); if (game.settings.get(q.M, 'quickTokens') !== ${made.on}) await game.settings.set(q.M, 'quickTokens', ${made.on}); return [game.actors.filter(a => /^AM quick /.test(a.name)).length, game.scenes.filter(s => s.name === 'AM quick check').length];`);
    if (J(left) !== '[0,0]') console.log('  left behind: ' + J(left));
  } catch (err) { console.log('  not cleaned up: ' + err.message); }
}
for (const [who, b] of [['GM', gm], ['player', player]]) {
  const said = (b?.console ?? []).filter(l => /^\[(error|exception)\]/.test(l) && /a5e-mancer|Quick tokens|_updateCommit|updateSyntheticActor/i.test(l) && !/came out another way/.test(l)).slice(0, 4);
  if (said.length) { check(false, `no errors of ours on the ${who}'s console`, said.map(l => l.slice(0, 300))); }
}
await gm.close(); await player?.close();
console.log(`\n${passes} passed${failures ? `, ${failures} FAILED` : ''}`);
process.exit(failures ? 1 : 0);
