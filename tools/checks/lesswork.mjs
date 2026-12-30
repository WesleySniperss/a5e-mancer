/* A small change makes little work (scripts/utils/lessWork.js), in real Foundry
 * with a GM and a player. Everything is done with the setting on and off, and
 * the outcome has to be the same:
 *   - every actor of the world: its data, and the numbers the system works out;
 *   - every scene, and the actors of its tokens;
 *   - data that is broken, or as an old version wrote it: refused, repaired or
 *     set aside in the same way, and a wrong change is refused with the same words;
 *   - a new monster and three of its tokens at once: each item's effects know whose
 *     they are, the tokens have everything, with a sixth of the rebuilding;
 *   - a change sent by the GM reaches the player's page, where it is spared too;
 *   - and it is quicker, or there is no reason for it.
 * It writes one hit point to one actor and puts it back, makes a player, ogres and
 * two scenes and deletes them, and leaves the setting as it was.
 *
 *   node tools/checks/lesswork.mjs --url <a copy's url> --user <a GM's user id>
 */
import { openBrowser } from './lib/cdp.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('url', 'http://localhost:30011'), USER = arg('user', null);

let failures = 0, passes = 0;
const J = (x) => JSON.stringify(x);
const check = (ok, label, detail = '') => {
  ok ? passes++ : failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${detail && !ok ? ': ' + (typeof detail === 'string' ? detail : J(detail)).slice(0, 700) : ''}`);
};

async function enter(b, user) {
  await b.send('Page.navigate', { url: `${BASE}/join` });
  await b.sleep(2000);
  await b.evaluate(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'join', userid: ${J(user)}, userId: ${J(user)}, password: '' }) }).then(r => r.status)`);
  await b.evaluate("localStorage.setItem('core.noCanvas', 'true')");
  await b.send('Page.navigate', { url: `${BASE}/game` });
  for (let i = 0; i < 120; i++) {
    await b.sleep(400);
    try { if (await b.evaluate('!!(window.game && game.ready && globalThis.a5eMancer)')) return true; } catch {}
  }
  return false;
}
const timed = (b, expr, ms = 100000) => Promise.race([b.evaluate(expr),
  new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer: ' + expr.trim().slice(0, 70))), ms))]);

const LIB = `(async () => {
  const { LessWork } = await import('/modules/a5e-mancer/scripts/utils/lessWork.js'), Doc = foundry.abstract.Document;
  const wait = (ms) => new Promise(r => setTimeout(r, ms)), l = window.l = { wait, report: () => LessWork.report() };
  l.set = async (on) => { if (game.settings.get('a5e-mancer', 'lessWork') !== on) await game.settings.set('a5e-mancer', 'lessWork', on); for (let i = 0; i < 100 && LessWork.report().on !== on; i++) await wait(20); };
  /* The words Foundry makes the world's documents with at loading */
  l.loading = { strict: true, dropInvalidEmbedded: true, clean: { expand: false } };
  l.mid = (t) => t.sort((a, b) => a - b)[Math.floor(t.length / 2)];
  /* All that is worked out for a document, as text */
  const plain = (v, seen, d) => {
    if (v === null || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
    if (v instanceof Doc && d > 0) return v.uuid; if (seen.has(v) || d > 9) return '…'; seen.add(v);
    if (v instanceof Set || Array.isArray(v)) return [...v].map(x => plain(x, seen, d + 1)); if (v instanceof Map) return [...v].map(([k, x]) => [k, plain(x, seen, d + 1)]);
    const o = {}; for (const k of Object.keys(v)) { try { const x = plain(v[k], seen, d + 1); if (x !== undefined) o[k] = x; } catch { o[k] = 'throws'; } } return o;
  };
  l.worked = (a) => { const seen = new WeakSet(), p = (v) => plain(v, seen, 1); return JSON.stringify([p(a.system), [...a.statuses].sort(), a.items.map(i => [i.id, p(i.system), i.effects.map(e => [e.id, e.disabled, e.duration?.label])]), a.effects.map(e => [e.id, e.disabled, e.duration?.label, e.duration?.remaining])]); };
  /* The system gives a new spell book a random id each time: ids the data did not have are numbered as they come */
  l.tame = (text, ...given) => { const known = new Set(given.map(g => typeof g === 'string' ? g : JSON.stringify(g)).join().match(/[A-Za-z0-9]{16}/g) ?? []), met = new Map(); return text.replace(/(?<![A-Za-z0-9])[A-Za-z0-9]{16}(?![A-Za-z0-9])/g, (id) => known.has(id) ? id : (met.has(id) || met.set(id, '#' + met.size), met.get(id))).replace(/"(modifiedTime|createdTime)":\\d+/g, '"$1":0'); };
  l.where = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i + ': ' + a.slice(Math.max(0, i - 80), i + 80) + ' | ' + b.slice(Math.max(0, i - 80), i + 80); };
  /* What becomes of data given to a document's class: the document as text, or the words it is refused with */
  l.fate = (cls, data, context) => { try { const d = new cls(foundry.utils.deepClone(data), context), set = (x) => [...(x?.invalidDocumentIds ?? [])];
    return JSON.stringify([d._source, d.invalid, set(d.items), set(d.effects), d.items?.map(i => [i.id, i.invalid, set(i.effects), i.effects.size]), Object.values(d.validationFailures ?? {}).map(f => f ? String(f.asError?.().message ?? f) : null)]); } catch (e) { return 'refused: ' + e.message; } };
  /* A monster new in the world, and three of its tokens before a5e has written its basic actions into it */
  l.born = async (on) => {
    await l.set(on); const D = CONFIG.ActorDelta.documentClass.prototype, own = D.updateSyntheticActor; let rebuilt = 0; D.updateSyntheticActor = function (...a) { rebuilt++; return own.apply(this, a); };
    try {
      const src = game.actors.fromCompendium((await game.packs.get('a5e.a5e-monsters').getDocuments({ name: 'Ogre' }))[0]), t0 = performance.now();
      const ogre = await Actor.create({ ...src, name: 'AM born ' + on }), s = await Scene.create({ name: 'AM born ' + on, width: 1000, height: 1000 }), one = (await ogre.getTokenDocument({})).toObject();
      await s.createEmbeddedDocuments('Token', [1, 2, 3].map(i => ({ ...one, actorLink: false, name: 'b' + i, x: 100 * i, y: 100 })));
      for (let quiet = 0; quiet < 6 && performance.now() - t0 < 25000;) { const n = rebuilt; await wait(100); quiet = rebuilt === n && ogre.items.size > 50 ? quiet + 1 : 0; }
      const text = (a) => JSON.stringify(a.items.map(i => { const o = i.toObject(); delete o._id; delete o._stats; delete o.sort; for (const e of o.effects) { delete e._id; delete e._stats; e.origin = e.origin === ogre.items.get(i.id)?.uuid; } return JSON.stringify(o); }).sort());
      return { ms: Math.round(performance.now() - t0 - 600), rebuilt, items: ogre.items.size, effects: ogre.items.contents.flatMap(i => i.effects.contents).length, lost: ogre.items.contents.flatMap(i => i.effects.contents.filter(e => e.origin !== i.uuid)).length, base: text(ogre), tokens: s.tokens.map(t => text(t.actor)), id: ogre.id };
    } finally { D.updateSyntheticActor = own; }
  };
  l.unborn = async () => { for (const s of game.scenes.filter(s => /^AM born /.test(s.name))) await s.delete(); for (const a of game.actors.filter(a => /^AM born /.test(a.name))) await a.delete(); };
  return true;
})()`;

let made = null;
const gm = await openBrowser(9491, { width: 1300, height: 800 }), player = await openBrowser(9492, { width: 1300, height: 800 });
try {
  check(await enter(gm, USER), 'the GM is in');
  await gm.evaluate(LIB);
  const was = await gm.evaluate(`game.settings.get('a5e-mancer', 'lessWork')`);
  console.log('  ' + await gm.evaluate(`'a5e ' + game.system.version + ', Foundry ' + game.version + ', ' + game.actors.size + ' actors, ' + game.scenes.size + ' scenes'`));
  check(await gm.evaluate(`l.report().validated > 0 && l.report().cleaned > 0`), 'the world was loaded with less work', await gm.evaluate('l.report()'));

  const actors = await timed(gm, `(async () => { const texts = {}, differ = [], broken = []; let size = 0; const list = game.actors.contents;
    for (const on of [false, true]) { await l.set(on); for (const a of list) { const made = CONFIG.Actor.documentClass.fromSource(a.toObject(), l.loading); const t = JSON.stringify(made._source) + '|' + JSON.stringify([...a.items.invalidDocumentIds]) + '|' + (a.reset(), l.worked(a)); if (!on) { texts[a.id] = t; size += t.length; } else if (texts[a.id] !== t) { const at = [...t].findIndex((c, i) => c !== texts[a.id][i]); differ.push(a.name + ' at ' + at + ': ' + texts[a.id].slice(at - 60, at + 60) + ' | ' + t.slice(at - 60, at + 60)); } } await l.wait(20); }
    return { n: list.length, mb: Math.round(size / 1e6), differ }; })()`);
  check(actors.differ.length === 0, `every actor comes out the same (${actors.n}, ${actors.mb} MB compared)`, actors.differ.slice(0, 2));

  const scenes = await timed(gm, `(async () => { const texts = {}, differ = []; let tokens = 0;
    for (const on of [false, true]) { await l.set(on); for (const s of game.scenes) { const made = CONFIG.Scene.documentClass.fromSource(s.toObject(), l.loading); const own = made.tokens.filter(t => !t.actorLink && t.baseActor).slice(0, 12); if (on) tokens += own.length;
      const t = JSON.stringify(made._source) + own.map(t => JSON.stringify([t.delta?._source, t.actor?._source, [...(t.delta?.items?.invalidDocumentIds ?? [])]]) + (t.actor ? l.worked(t.actor) : '')).join('|'); const now = l.tame(t, s.toObject(), ...own.map(t => t.baseActor.toObject())); if (!on) texts[s.id] = now; else if (texts[s.id] !== now) differ.push(s.name + ' ' + l.where(texts[s.id], now)); } }
    return { n: game.scenes.size, tokens, differ }; })()`);
  check(scenes.differ.length === 0, `every scene too, with the actors of its tokens (${scenes.n} scenes, ${scenes.tokens} tokens)`, scenes.differ);

  const bad = await timed(gm, `(async () => {
    const id = () => foundry.utils.randomID(), A = CONFIG.Actor.documentClass, I = CONFIG.Item.documentClass, hero = game.actors.contents.filter(a => a.type === 'character').sort((a, b) => a.items.size - b.items.size).find(a => a.items.size > 4)?.toObject() ?? { name: 'x', type: 'character' };
    const item = { _id: 'aaaaaaaaaaaaaaaa', name: 'Sword', type: 'object' }, eff = { _id: 'bbbbbbbbbbbbbbbb', name: 'Glow' }, char = (extra) => ({ name: 'Broken', type: 'character', ...extra });
    const cases = {
      'words for numbers': [A, char({ system: { attributes: { hp: { value: 'abc', baseMax: {} }, death: 7 }, abilities: { str: { value: 'zz' }, dex: null } } })],
      'an item of no known type': [A, char({ items: [{ ...item, type: 'nonsense' }, { ...item, _id: 'cccccccccccccccc' }] })],
      'an item without a name': [A, char({ items: [{ ...item, name: '' }, { ...item, _id: 'cccccccccccccccc' }] })],
      'an item with a short id': [A, char({ items: [{ ...item, _id: 'short' }] })],
      'the same item twice': [A, char({ items: [item, { ...item, name: 'Shield' }] })],
      'an item with wrong data': [A, char({ items: [{ ...item, system: { quantity: 'many', weight: [], equippedState: 'x', actions: { 'a b c': { name: 5 }, dddddddddddddddd: { name: 'Hit', rolls: { x: { type: 'nope', bonus: 9 } }, prompts: 4, activation: 'zz' } } } }] })],
      'a wrong effect in an item': [A, char({ items: [{ ...item, effects: [{ ...eff, changes: [{ key: 5, mode: 'zz', value: {} }], duration: { value: 'x', units: 'eons' } }, { ...eff, _id: 'x' }, { ...eff, _id: 'eeeeeeeeeeeeeeee', name: '' }] }] })],
      'a wrong effect on the actor': [A, char({ effects: [{ ...eff, changes: 'none' }, { name: 'No id' }, { ...eff, _id: 'ffffffffffffffff', type: 'what' }] })],
      'an old version\\'s fields': [A, char({ permission: { default: 2 }, data: { attributes: { hp: { value: 3 } } }, token: { name: 'Old', img: 'icons/svg/mystery-man.svg', actorData: {} }, effects: [{ ...eff, icon: 'icons/svg/aura.svg', label: 'Old glow' }], items: [{ ...item, data: { quantity: 3 } }] })],
      'an actor of no known type': [A, { name: 'x', type: 'nonsense' }], 'no name': [A, { type: 'npc' }], 'not data at all': [A, 'text'],
      'a real hero, one item spoilt': [A, { ...hero, items: hero.items?.map((i, n) => n === 2 ? { ...i, name: '' } : n === 3 ? { ...i, system: { ...i.system, actions: 'none' } } : i) }],
      'an item of the world': [I, { ...item, system: { actions: { dddddddddddddddd: { name: null, consumers: { q: { type: 'odd' } } } } }, effects: [{ ...eff, changes: 3 }] }],
    };
    const out = { n: 0, differ: [], refused: 0, aside: 0 }, quiet = [console.warn, console.error, ui.notifications.error]; console.warn = console.error = () => {}; ui.notifications.error = () => {};
    try { for (const [name, [cls, data]] of Object.entries(cases)) for (const [how, context] of [['', { strict: true }], [' (let through)', { strict: false }], [' (at loading)', l.loading]]) { const f = {}; for (const on of [false, true]) { await l.set(on); f[on] = l.tame(l.fate(cls, data, { ...context }), data); } out.n++; if (f.true.startsWith('refused')) out.refused++; else if (/\\],\\["[a-zA-Z]+"\\]|true,\\[/.test(f.true)) out.aside++; if (f.true !== f.false) out.differ.push(name + how + ' ' + l.where(f.false, f.true)); }
    } finally { [console.warn, console.error, ui.notifications.error] = quiet; } return out; })()`);
  check(bad.differ.length === 0 && bad.refused > 3, `broken and old data: the same fate (${bad.n} ways, ${bad.refused} refused)`, bad);

  const wrong = await timed(gm, `(async () => { const a = game.actors.contents.find(a => a.items.size > 3), i = a.items.contents[0], tries = { 'a type that is not': [a, { type: 'nonsense' }], 'an empty name': [i, { name: '' }], 'an effect without a name': [a, { effects: [{ _id: foundry.utils.randomID(), name: '' }] }], 'a picture that is none': [i, { img: 'evil.exe' }], 'words for a number': [a, { 'system.attributes.hp.value': 'abc' }], 'actions that are none': [i, { 'system.actions': 5 }] }, differ = [], said = [];
    const quiet = [console.warn, console.error]; console.warn = console.error = () => {}; try { for (const [name, [d, change]] of Object.entries(tries)) { const f = {}; for (const on of [false, true]) { await l.set(on); try { f[on] = JSON.stringify(d.updateSource(foundry.utils.deepClone(change), { dryRun: true })); } catch (e) { f[on] = 'refused: ' + e.message; } } said.push(f.true); if (f.true !== f.false) differ.push([name, f]); } } finally { [console.warn, console.error] = quiet; }
    return { differ, refused: said.filter(s => s.startsWith('refused')).length }; })()`);
  check(wrong.differ.length === 0 && wrong.refused >= 2, `a wrong change is refused in the same words (${wrong.refused} of 6)`, wrong);

  const pace = await timed(gm, `(async () => { const heavy = game.actors.contents.sort((a, b) => b.items.size - a.items.size).slice(0, 12), t = { r: { true: [], false: [] }, m: { true: [], false: [] } }, src = heavy.map(a => a.toObject());
    for (let i = 0; i < 9; i++) for (const on of [false, true]) { await l.set(on); let t0 = performance.now(); for (let k = 0; k < 3; k++) heavy[0].reset(); t.r[on].push((performance.now() - t0) / 3); const data = foundry.utils.deepClone(src[i % 12]); t0 = performance.now(); CONFIG.Actor.documentClass.fromSource(data, l.loading); t.m[on].push(performance.now() - t0); await l.wait(10); }
    return { items: heavy[0].items.size, r: [l.mid(t.r.false), l.mid(t.r.true)], m: [l.mid(t.m.false), l.mid(t.m.true)] }; })()`);
  const f = (x) => x.map(v => v.toFixed(1)).join(' -> ');
  console.log(`  a change to an actor of ${pace.items} items: ${f(pace.r)} ms; an actor made: ${f(pace.m)} ms`);
  check(pace.r[1] < pace.r[0] * .8 && pace.m[1] < pace.m[0] * .9, 'and it is quicker', pace);

  const off = await gm.evaluate(`(async () => { await l.set(false); const n = l.report(); game.actors.contents[0].reset(); new CONFIG.Actor.documentClass(game.actors.contents[0].toObject(), { strict: false }); const m = l.report(); return n.validated === m.validated && n.cleaned === m.cleaned; })()`);
  check(off, 'switched off it spares nothing');
  await gm.evaluate('l.set(true)');

  const born = await timed(gm, `(async () => { await l.unborn(); const a = await l.born(false), b = await l.born(true); const one = game.actors.get(b.id), tok = game.scenes.getName('AM born true').tokens.contents[0];
    /* One item alone, and one given to a token only */
    const sword = { name: 'AM blade', type: 'object', effects: [{ name: 'Glow', img: 'icons/svg/aura.svg' }] }, [i] = await one.createEmbeddedDocuments('Item', [sword]), many = await tok.actor.createEmbeddedDocuments('Item', [sword, { ...sword, name: 'AM shield' }]); await l.wait(700);
    return { was: a.ms, now: b.ms, rebuilt: [a.rebuilt, b.rebuilt], items: [a.items, b.items], effects: b.effects, lost: [a.lost, b.lost], base: a.base === b.base, tokens: [...a.tokens, ...b.tokens].every(t => t === a.base), alone: i.effects.contents[0]?.origin === i.uuid, own: many.map(m => { const it = tok.actor.items.get(m.id); return it?.effects.contents[0]?.origin === it?.uuid; }), wrote: l.report().written }; })()`);
  console.log(`  a new monster and three tokens: ${born.was} -> ${born.now} ms, tokens rebuilt ${born.rebuilt.join(' -> ')} times`);
  check(born.base && born.tokens && born.items[1] > 50 && born.effects > 10, `a new monster comes out the same, and its tokens (${born.items[1]} items)`, born);
  check(born.lost[1] === 0 && born.wrote > 5, 'each of its effects knows whose it is, written in one go', born);
  check(born.alone && born.own.every(Boolean), 'so does an item made alone, and those given to one token', born);
  check(born.rebuilt[1] <= born.rebuilt[0] / 4, 'and its tokens are rebuilt a few times, not at every item', born);

  const who = made = await gm.evaluate(`User.create({ name: 'AM less player', role: CONST.USER_ROLES.PLAYER }).then(u => u.id)`);
  check(await enter(player, who), 'a player is in');
  await player.evaluate(LIB);
  const both = await gm.evaluate(`(() => { const a = game.actors.contents.filter(a => a.type === 'character' && a.testUserPermission(game.users.get(${J(who)}), 'OBSERVER') && a.system.attributes.hp.value > 1).sort((a, b) => b.items.size - a.items.size)[0] ?? game.actors.contents.find(a => a.system.attributes?.hp?.value > 1); return { id: a.id, hp: a.system.attributes.hp.value }; })()`);
  const before = await player.evaluate('l.report().validated');
  await gm.evaluate(`game.actors.get(${J(both.id)}).update({ 'system.attributes.hp.value': ${both.hp - 1} }).then(() => true)`); await player.sleep(600);
  const seen = await player.evaluate(`({ hp: game.actors.get(${J(both.id)}).system.attributes.hp.value, more: l.report().validated > ${before}, on: l.report().on })`);
  await gm.evaluate(`game.actors.get(${J(both.id)}).update({ 'system.attributes.hp.value': ${both.hp} }).then(() => true)`);
  check(seen.hp === both.hp - 1 && seen.more && seen.on, 'a hit point less reaches the player, whose page is spared too', seen);
  const same = await timed(player, `(async () => { const { LessWork } = await import('/modules/a5e-mancer/scripts/utils/lessWork.js'); return game.actors.get(${J(both.id)}).system.attributes.hp.value === ${both.hp} && LessWork.report().on; })()`);
  check(same, 'and back again');
  const heard = await timed(gm, `(async () => { const a = game.actors.getName('AM born true'); return { id: a.id, text: JSON.stringify(a.toObject().items) }; })()`);
  check(await timed(player, `JSON.stringify(game.actors.get(${J(heard.id)})?.toObject().items) === ${J(heard.text)}`), 'and the player has the new monster the same as the GM');
  if (was !== true) await gm.evaluate(`l.set(${J(was)})`);
} catch (err) { failures++; console.log('  FAIL  ' + err.message); }
finally {
  await gm.evaluate('l.unborn().then(() => true)').catch(() => {});
  if (made) await gm.evaluate(`game.users.get(${J(made)})?.delete().then(() => true)`).catch(() => {});
  await Promise.allSettled([gm.close?.(), player.close?.()]);
}
console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
