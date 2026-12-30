/* A dead creature's token lies under every other (DeadBelow), in real Foundry
 * with a GM and a player, both with the canvas:
 *   - a hero who steps onto a living monster put on the scene later comes out
 *     under it, as Foundry has it; the monster dies, and the hero is on top, in
 *     the picture and for a click, on both clients;
 *   - so it stays when the body is dragged, when the scene is drawn anew, and
 *     for a token that comes later; two bodies keep their order;
 *   - raised again it is back where it was, and nothing was written to the world;
 *   - "send to back" writes what it would without us, and the dead are lower still;
 *   - with the setting off it is all Foundry's;
 *   - the dead have a red cross from corner to corner (DeadMark), those too who
 *     died with the skull written into their effect, and no other icon changes;
 *   - a token of another scene is not asked, so its actor is not put together;
 *   - a page that comes in with the dead already lying there has them right, and
 *     each of their actors is put together once.
 * Everything it makes it deletes.
 *
 *   node tools/checks/deadbelow.mjs --url <a copy's url> --user <a GM's user id> [--shot <file.png>]
 */
import { writeFileSync } from 'fs';
import { openBrowser } from './lib/cdp.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg('url', 'http://localhost:30011'), USER = arg('user', null), SHOT = arg('shot', null);

let failures = 0, passes = 0;
const J = (x) => JSON.stringify(x);
const check = (ok, label, detail = '') => {
  ok ? passes++ : failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${detail && !ok ? ': ' + (typeof detail === 'string' ? detail : J(detail)) : ''}`);
};

async function enter(b, user) {
  await b.send('Page.navigate', { url: `${BASE}/join` });
  await b.sleep(2500);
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
const timed = (b, expr, ms = 90000) => Promise.race([b.evaluate(expr),
  new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer: ' + expr.trim().slice(0, 70))), ms))]);

const LIB = `(async () => {
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 8000) => { const t = Date.now(); let v; while (!(v = await f()) && Date.now() - t < ms) await wait(30); return v; };
  const d = window.d = { wait, until, M: 'a5e-mancer' };
  d.scene = () => game.scenes.getName('AM dead check');
  d.t = (n) => d.scene().tokens.getName(n)?.object;
  /* The tokens at one token's middle, from the lowest picture to the highest */
  d.pile = (n) => { const c = d.t(n).center; canvas.primary.sortChildren(); return canvas.primary.children.filter(m => m.object instanceof foundry.canvas.placeables.Token && !m.object.isPreview && m.object.bounds.contains(c.x, c.y)).map(m => m.object.name).join('<'); };
  /* Whom a click there finds */
  d.hit = (n) => { const c = d.t(n).center, p = canvas.stage.worldTransform.apply(c); canvas.tokens.objects.sortChildren(); let o = canvas.app.renderer.events.rootBoundary.hitTest(p.x, p.y); while (o && !(o instanceof foundry.canvas.placeables.Token)) o = o.parent; return o?.name ?? null; };
  /* Nobody is walking: a step is told at once and walked after that (smooth-move writes the walk into the token) */
  d.still = async () => { const calm = () => d.scene().tokens.contents.every(t => t.x === t._source.x && t.y === t._source.y && !t.object?._smActive && !t.object?.animationContexts?.size); for (let k = 0; k < 4; k++) { await until(calm, 8000); await wait(80); if (!calm()) k = -1; } };
  /* What it comes to within a few seconds, and that it stays so */
  d.look = async (n, want) => { const now = () => d.pile(n) + ' ' + d.hit(n); await d.still(); await until(() => now() === want, 5000); await wait(250); return now(); };
  /* Where everybody is on this page, for when it comes out otherwise */
  d.where = () => d.scene().tokens.map(t => { const o = t.object, m = o?.mesh; return t.name + ' at ' + [t.x, t.y] + (t.x === t._source.x && t.y === t._source.y ? '' : ' (world: ' + [t._source.x, t._source.y] + ')') + ' sort ' + t.sort + (o ? '' : ' NOT DRAWN') + (m && m.parent === canvas.primary ? ' picture at ' + [Math.round(m.x), Math.round(m.y)] : ' NO PICTURE') + (o?.animationContexts?.size ? ' moving' : ''); }).join('; ') + ' | scene ' + canvas.scene?.name + ' ready ' + canvas.ready;
  d.hp = (n, v) => d.t(n).actor.update({ 'system.attributes.hp.value': v });
  /* The big icon on a token: which picture, how much of the token it covers, how strong. Of the documents: what is written there */
  d.mark = (n) => { const o = d.t(n)?.effects?.overlay; if (!o) return 'none'; const { width, height } = d.t(n).document.getSize(); const src = ['modules/a5e-mancer/assets/icons/dead.svg', 'icons/svg/skull.svg', 'icons/svg/sleep.svg'].find(p => foundry.canvas.getTexture(p)?.baseTexture === o.texture.baseTexture) ?? '?'; return [src.split('/').at(-1), Math.round(100 * o.width / Math.min(width, height)) / 100, o.alpha].join(' '); };
  d.marked = async (n, want) => { await until(() => d.mark(n) === want, 5000); return d.mark(n); };
  d.dead = (n, is) => until(() => d.t(n)?.actor.statuses.has('dead') === is);
  d.to = async (n, x, y) => { const doc = d.t(n).document; await doc.update({ x: x * 100, y: y * 100 }, { animate: false }); await d.still(); };
  return true;
})()`;

const gm = await openBrowser({ port: 9487, gpu: true });
let player = null, made = null;
const ev = (code) => timed(gm, `(async () => { const d = window.d; ${code} })()`);
const pv = (code) => timed(player, `(async () => { const d = window.d; ${code} })()`);
/** What lies on what at the hero's middle, and whom a click finds, on both clients */
const looks = (want) => Promise.all([gm, player].map(b => timed(b, `window.d.look('Hero', ${J(want)})`)));
const lies = async (want, label, more = {}) => { const got = await looks(want); const ok = got.every(x => x === want); check(ok, label, { got, want, ...more }); if (!ok) console.log('        GM: ' + await timed(gm, 'window.d.where()') + '\n        player: ' + await timed(player, 'window.d.where()')); };

try {
  if (!await enter(gm, USER)) throw new Error('the GM never got in');
  console.log(await timed(gm, `'a5e ' + game.system.version + ', a5e-mancer ' + game.modules.get('a5e-mancer').version + ', Foundry ' + game.version`));
  await timed(gm, LIB);
  made = await ev(`
    for (const u of game.users.filter(u => u.name === 'AM dead player')) await u.delete();
    for (const s of game.scenes.filter(s => /^AM dead /.test(s.name))) await s.delete();
    for (const a of game.actors.filter(a => /^AM dead /.test(a.name))) await a.delete();
    const was = (game.scenes.active ?? game.scenes.find(s => s.navigation) ?? game.scenes.contents[0])?.id ?? null, on = game.settings.get(d.M, 'deadBelow'); if (!on) await game.settings.set(d.M, 'deadBelow', true);
    const player = await User.create({ name: 'AM dead player', role: CONST.USER_ROLES.PLAYER });
    const pack = game.packs.get('a5e.a5e-monsters'), data = game.actors.fromCompendium((await pack.getDocuments({ name: 'Ogre' }))[0]);
    const ogre = await Actor.create({ ...data, name: 'AM dead Ogre', flags: foundry.utils.mergeObject(data.flags ?? {}, { a5e: { disableRandomizedHP: true } }) });
    const hero = await Actor.create({ name: 'AM dead Hero', type: 'character', img: 'icons/svg/mystery-man.svg', ownership: { default: 0, [player.id]: 3 }, system: { attributes: { hp: { value: 30, baseMax: 30 } } }, prototypeToken: { actorLink: true, disposition: 1, texture: { src: 'icons/svg/mystery-man.svg' } } });
    const make = (name) => Scene.create({ name, width: 2400, height: 1200, padding: 0, grid: { size: 100, type: 1, distance: 5, units: 'ft' }, tokenVision: false, ownership: { default: 2 } });
    const scene = await make('AM dead check'), other = await make('AM dead other');
    const put = async (s, a, name, x, more = {}) => (await s.createEmbeddedDocuments('Token', [{ ...(await a.getTokenDocument({ x: x * 100, y: 300 })).toObject(), name, hidden: false, ...more }]))[0];
    await put(other, ogre, 'Far', 3, { actorLink: false });
    await scene.activate(); await d.until(() => canvas.ready && canvas.scene?.id === scene.id, 20000);
    /* Foundry gives whoever is dropped on the scene later a higher place */
    await put(scene, hero, 'Hero', 1); await put(scene, ogre, 'Ogre', 4, { actorLink: false, sort: 1 }); await put(scene, ogre, 'Second', 8, { actorLink: false, sort: 2 });
    await d.until(() => ['Hero', 'Ogre', 'Second'].every(n => d.t(n)?.mesh)); await canvas.animatePan({ x: 700, y: 400, scale: 0.8, duration: 10 });
    return { was, on, player: player.id, scenes: [scene.id, other.id], actors: [ogre.id, hero.id], sorts: scene.tokens.map(t => t.sort).join() };`);
  player = await openBrowser({ port: 9488, gpu: true });
  if (!await enter(player, made.player)) throw new Error('the player never got in');
  await timed(player, LIB);
  await pv(`await d.until(() => canvas.scene?.name === 'AM dead check' && ['Hero', 'Ogre', 'Second'].every(n => d.t(n)?.mesh)); await canvas.animatePan({ x: 700, y: 400, scale: 0.8, duration: 10 }); return 1;`);
  const lazy = await both(`return game.scenes.getName('AM dead other').tokens.contents[0].isLazyDelta;`);
  check(lazy[1] === true, 'a token of another scene is left alone: its actor is not put together for this', lazy);

  await ev(`await d.to('Hero', 4, 3); return 1;`);
  await lies('Hero<Ogre Ogre', 'on a living monster that came later the hero is under it, as Foundry has it', { sorts: made.sorts });
  await ev(`await d.hp('Ogre', 0); await d.dead('Ogre', true); return 1;`);
  await lies('Ogre<Hero Hero', 'the monster dies: the hero is on top and is whom a click finds, for the GM and the player');
  const cross = 'dead.svg 1 0.85', marked = (n, want) => Promise.all([gm, player].map(b => timed(b, `window.d.marked(${J(n)}, ${J(want)})`)));
  let got = await marked('Ogre', cross);
  check(got.every(x => x === cross), 'a red cross on it from corner to corner, for the GM and the player', got);
  got = await ev(`return [CONFIG.statusEffects.find(s => s.id === 'dead').img, d.t('Second').effects.overlay ? 'marked' : 'none'];`);
  check(/dead\.svg$/.test(got[0]) && got[1] === 'none', 'the cross is in the token\'s menu too, and the living have none', got);
  if (SHOT) {
    /* Nothing but the map in the picture */
    await ev(`for (const w of foundry.applications.instances.values()) if (w.hasFrame) await w.close({ animate: false }); for (const w of Object.values(ui.windows)) await w.close(); ui.notifications.clear(); document.head.insertAdjacentHTML('beforeend', '<style id="am-shot">#interface, .application { visibility: hidden !important; }</style>'); canvas.tokens.releaseAll(); await canvas.animatePan({ x: 500, y: 400, scale: 1.6, duration: 10 }); return 1;`);
    await gm.sleep(700); const { data } = await gm.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(SHOT, Buffer.from(data, 'base64'));
    await ev(`document.getElementById('am-shot')?.remove(); await canvas.animatePan({ x: 700, y: 400, scale: 0.8, duration: 10 }); return 1;`);
  }

  const back = await ev(`const hero = d.t('Hero'); await hero.document.update({ sort: 5 }); hero.control({ releaseOthers: true }); canvas.tokens._sendToBackOrBringToFront(false); await d.until(() => hero.document._source.sort !== 5, 3000); hero.release(); return 'sort ' + hero.document._source.sort;`);
  check(back === 'sort 0', '"send to back" writes for the hero what Foundry writes without us', back);
  await lies('Ogre<Hero Hero', '…and the dead one is lower still');

  await ev(`await d.to('Ogre', 6, 3); await d.to('Hero', 6, 3); return 1;`);
  await lies('Ogre<Hero Hero', 'the body dragged elsewhere and stepped onto again: the same');
  await ev(`const h = d.scene().tokens.getName('Hero').toObject(); delete h._id; await d.scene().createEmbeddedDocuments('Token', [{ ...h, name: 'Late', x: 600, y: 300, sort: 3 }]); await d.until(() => d.t('Late')?.mesh); await d.to('Second', 6, 3); await d.hp('Second', 0); await d.dead('Second', true); return 1;`);
  await lies('Ogre<Second<Hero<Late Late', 'two bodies in a heap keep their order, the living stand on both');
  await ev(`await d.t('Second').actor.effects.find(e => e.statuses.has('dead')).update({ img: 'icons/svg/skull.svg' }); return 1;`);
  got = [...await marked('Second', cross), await ev(`return d.t('Second').actor.effects.find(e => e.statuses.has('dead'))._source.img;`)];
  check(got[0] === cross && got[1] === cross && got[2] === 'icons/svg/skull.svg', 'one that died before with the skull has the cross on the map, and its effect stays as written', got);
  await ev(`await d.t('Late').actor.createEmbeddedDocuments('ActiveEffect', [{ name: 'AM asleep', img: 'icons/svg/sleep.svg', showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON.ALWAYS, flags: { core: { overlay: true } } }]); return 1;`);
  got = await marked('Late', 'sleep.svg 0.6 0.8');
  check(got.every(x => x === 'sleep.svg 0.6 0.8'), 'any other big icon is drawn as Foundry draws it', got);
  await ev(`await d.t('Late').actor.effects.find(e => e.name === 'AM asleep').delete(); return 1;`);
  await ev(`await canvas.draw(); await d.until(() => canvas.ready && d.t('Late')?.mesh); await canvas.animatePan({ x: 700, y: 400, scale: 0.8, duration: 10 }); return 1;`);
  await lies('Ogre<Second<Hero<Late Late', 'the scene drawn anew: the same');
  /* The token's actor not built yet, as on a page just loaded: whoever asks then may set it going without end */
  const once = await ev(`const doc = d.t('Second').document, times = []; let n = 0;
    const proto = CONFIG.ActorDelta.documentClass.prototype, make = proto._createSyntheticActor; proto._createSyntheticActor = function (...a) { if (this.parent === doc) n++; return make.apply(this, a); };
    try { for (const how of [() => doc.prepareData(), () => d.t('Second').draw(), () => doc.actor]) {
      delete doc.delta; Object.defineProperty(doc, 'delta', { get: doc.schema.fields.delta.initialize(doc._source.delta, doc, {}), configurable: true });
      n = 0; const lazy = doc.isLazyDelta; await how(); doc.actor; times.push(lazy ? n : 'not lazy');
    } } finally { proto._createSyntheticActor = make; } return times.join();`);
  check(once === '1,1,1', 'a dead token whose actor is not built yet: built once, whoever asks first', once);
  if (!await enter(player, made.player)) throw new Error('the player never got in again');
  await timed(player, LIB);
  await pv(`await d.until(() => canvas.scene?.name === 'AM dead check' && ['Hero', 'Ogre', 'Second', 'Late'].every(n => d.t(n)?.mesh)); await canvas.animatePan({ x: 700, y: 400, scale: 0.8, duration: 10 }); return 1;`);
  await lies('Ogre<Second<Hero<Late Late', 'a player who comes in with the dead lying there: the same');

  await ev(`await game.settings.set(d.M, 'deadBelow', false); return 1;`);
  await lies('Hero<Ogre<Second<Late Late', 'the setting off: Foundry\'s own order at once');
  await ev(`await game.settings.set(d.M, 'deadBelow', true); return 1;`);
  await lies('Ogre<Second<Hero<Late Late', 'and on again');
  await ev(`await d.hp('Ogre', 30); await d.dead('Ogre', false); return 1;`);
  await lies('Second<Hero<Ogre<Late Late', 'raised again it is back in its place, above the hero');
  got = await marked('Ogre', 'none');
  check(got.every(x => x === 'none'), 'and has no cross any more', got);
  const kept = await ev(`return d.scene().tokens.map(t => t._source.sort).join();`);
  check(made.sorts === '0,1,2' && kept === '0,1,2,3', 'nothing of it was written to the world', { before: made.sorts, after: kept });
} catch (err) { check(false, 'the check ran to its end', String(err?.message ?? err)); }

async function both(code) { return [await ev(code), await pv(code)]; }

if (made) {
  try {
    const left = await ev(`await game.scenes.get('${made.was}')?.activate(); await d.wait(600); for (const id of ${J(made.scenes)}) await game.scenes.get(id)?.delete(); for (const id of ${J(made.actors)}) await game.actors.get(id)?.delete(); await game.users.get('${made.player}')?.delete(); if (game.settings.get(d.M, 'deadBelow') !== ${made.on}) await game.settings.set(d.M, 'deadBelow', ${made.on}); return [game.actors.filter(a => /^AM dead /.test(a.name)).length, game.scenes.filter(s => /^AM dead /.test(s.name)).length];`);
    if (J(left) !== '[0,0]') console.log('  left behind: ' + J(left));
  } catch (err) { console.log('  not cleaned up: ' + err.message); }
}
for (const [who, b] of [['GM', gm], ['player', player]]) {
  const said = (b?.console ?? []).filter(l => /^\[(error|exception)\]/.test(l) && /a5e-mancer|dead below/i.test(l)).slice(0, 4);
  if (said.length) check(false, `no errors of ours on the ${who}'s console`, said.map(l => l.slice(0, 300)));
}
await gm.close(); await player?.close();
console.log(`\n${passes} passed${failures ? `, ${failures} FAILED` : ''}`);
process.exit(failures ? 1 : 0);
