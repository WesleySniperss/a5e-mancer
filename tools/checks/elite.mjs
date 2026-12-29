/* The skull that makes any monster an elite, and whom an elite goes for, in
 * real Foundry with a GM and a player (Elite, EliteBlow, EliteTemper, EliteMap,
 * EliteDialog, 2026-12-28).
 *
 * "I want that skull button on every NPC, and pressing it to turn any enemy
 * that is not an elite into one" (the user, 2026-12-28), on top of the temper
 * they had just been shown: one rule, said aloud, for whom it goes for.
 *   - pressed on a5e's sheet and on ours: twice the hit points with the wounds
 *     in proportion, Elite Recovery, a blow made from the main attack, twice
 *     the XP; pressed again the monster is to the letter what it was;
 *   - one with less than half left gets half of its hit points back, a fallen
 *     one rises, and pressed again it has what it had (asked 2026-12-29);
 *   - its token burns: one picture on every client that sees it, a burst as it
 *     turns and nothing of that a moment later, nothing drawn on a still map;
 *   - a token of its own is turned alone; the one in the sidebar takes along
 *     its tokens, those with hit points of their own too, but not one whose
 *     skull was pressed itself; a new token's rolled hit points are doubled;
 *   - an elite of the book is never doubled, off and on again, but goes for
 *     somebody too, with the worst ability it has over an area;
 *   - half as much damage again, or double once bloodied, on a real card;
 *   - in a fight: last, most, alone, moved; hit points typed by hand are the
 *     current turn's, a card's button its own creature's; the zone is there
 *     once it is bloodied, stops at a wall, and lies on those it is said to;
 *   - the GM's button targets them and uses the blow, a shared one is divided;
 *     the legendary answer comes once, at the end of the turn it was hurt in;
 *   - the player sees it, unless the creature is hidden; nothing is drawn while
 *     nothing changes, and nothing is left when the fight is over.
 * Everything it makes it deletes.
 *
 *   node tools/checks/elite.mjs --url <a copy's url> --user <a GM's user id>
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
    await b.sleep(1000);
    try { if (await b.evaluate('!!(window.game && game.ready && globalThis.a5eMancer && canvas?.ready)')) return true; } catch {}
  }
  return false;
}
const timed = (b, expr, ms = 180000) => Promise.race([b.evaluate(expr),
  new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer: ' + expr.trim().slice(0, 70))), ms))]);

const LIB = `(async () => {
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 8000) => { const t = Date.now(); let v; while (!(v = await f()) && Date.now() - t < ms) await wait(40); return v; };
  const base = '/modules/a5e-mancer/scripts/utils/';
  const [{ Elite }, { EliteBlow }, { EliteTemper }, { EliteZone }, { QuietCanvas }] = await Promise.all(['elite.js', 'eliteBlow.js', 'eliteTemper.js', 'eliteZone.js', 'quietCanvas.js'].map(f => import(base + f)));
  const M = 'a5e-mancer', strip = (h) => String(h ?? '').replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim();
  const el = window.el = { wait, until, strip, M, Elite, EliteBlow, EliteTemper, EliteZone, QuietCanvas };
  el.scene = () => game.scenes.getName('AM elite check');
  el.token = (n) => el.scene().tokens.getName(n);
  el.combat = () => game.combats.find(c => c.scene?.id === el.scene().id);
  el.e = () => EliteTemper.read(el.combat().combatants.find(c => c.token?.name === 'Ogre'));
  el.mark = () => { const e = el.e(); return e ? EliteTemper.mark(e)?.name ?? null : null; };
  el.hp = (a) => [a.system.attributes.hp.value, a.system.attributes.hp.max];
  el.under = () => { const e = el.e(), b = e && EliteBlow.ready(e.actor); return b ? EliteZone.under(EliteZone.lay(e.token, EliteTemper.mark(e), b), EliteTemper.heroes(e)).map(t => t.name).sort().join() : null; };
  /* What is drawn of ours: the number of shapes in our one Graphics */
  el.drawn = () => canvas.interface.grid.children.filter(c => c instanceof PIXI.Graphics && c.eventMode === 'none' && !c.name).reduce((n, g) => n + g.geometry.graphicsData.length, 0);
  el.to = async (n) => { const c = el.combat(); for (let i = 0; i < 9 && (i === 0 || c.combatant?.name !== n); i++) { await c.nextTurn(); await wait(220); } await wait(350); return c.round; };
  el.kept = () => el.e()?.kept ?? null;
  el.offers = () => game.messages.contents.slice(-20).filter(m => m.flags?.[M]?.eliteStrike).map(m => strip(m.content));
  el.hand = async (n) => { const a = el.token('Ogre').actor; await a.update({ 'system.attributes.hp.value': a.system.attributes.hp.value - n }); await wait(350); };
  el.choose = async (c) => { await el.token('Ogre').actor.update({ ['flags.' + M + '.elite']: c }); await wait(120); };
  /* a5e's sheet is a <form>: element[0] would be its first field */
  /* Our flame on a token, and the burst: how many of each */
  el.flames = (n) => { const o = el.token(n)?.object; return (o?.children ?? []).filter(c => c.name === 'amEliteGlow' && c.visible && o.visible); };
  el.bursts = () => canvas.interface.children.filter(c => c.name === 'amEliteBurst').length;
  el.root = (s) => s.element instanceof HTMLElement ? s.element : s.element?.[0];
  return true;
})()`;

const gm = await openBrowser({ port: 9483, gpu: true });
let player = null, made = null;
const ev = (code) => timed(gm, `(async () => { const el = window.el; ${code} })()`);
const pv = (code) => timed(player, `(async () => { const el = window.el; ${code} })()`);

try {
  if (!await enter(gm, USER)) throw new Error('the GM never got in');
  console.log(await timed(gm, `'a5e ' + game.system.version + ', a5e-mancer ' + game.modules.get('a5e-mancer').version`));
  await timed(gm, LIB);
  made = await ev(`
    const { until, wait } = el, id = () => foundry.utils.randomID();
    for (const u of game.users.filter(u => u.name === 'AM elite player')) await u.delete();
    for (const s of game.scenes.filter(s => s.name === 'AM elite check')) await s.delete();
    for (const a of game.actors.filter(a => /^AM elite /.test(a.name))) await a.delete();
    const player = await User.create({ name: 'AM elite player', role: CONST.USER_ROLES.PLAYER });
    const pack = game.packs.get('a5e.a5e-monsters'), from = async (name, as) => { const d = game.actors.fromCompendium((await pack.getDocuments({ name }))[0]); d.name = as; d.prototypeToken.name = as.replace('AM elite ', ''); return Actor.create(d); };
    const ogre = await from('Ogre', 'AM elite Ogre'), snow = await from('Abominable Snowman', 'AM elite Snowman');
    const axe = { name: 'Axe', type: 'object', system: { objectType: 'weapon', equippedState: 2, actions: { [id()]: { name: 'Axe', default: true, activation: { type: 'action', cost: 1 },
      rolls: { [id()]: { type: 'attack', attackType: 'meleeWeaponAttack', ability: 'str', bonus: '20', critThreshold: 21, proficient: true, default: true, label: '' }, [id()]: { type: 'damage', formula: '10', damageType: 'slashing', canCrit: true, critBonus: '', default: true, label: '' } }, prompts: {} } } } };
    const heroes = [];
    for (const n of ['Thorn', 'Mira', 'Bran', 'Ysolde']) heroes.push(await Actor.create({ name: 'AM elite ' + n, type: 'character', ownership: { default: 0, [player.id]: 3 }, prototypeToken: { actorLink: true, disposition: 1, name: n },
      system: { attributes: { hp: { value: 100, baseMax: 100 } } }, items: [axe] }));
    const scene = await Scene.create({ name: 'AM elite check', width: 3000, height: 1600, padding: 0, grid: { size: 100, type: 1, distance: 5, units: 'ft' }, tokenVision: false, ownership: { default: 2 } });
    await scene.activate(); await until(() => canvas.ready && canvas.scene?.id === scene.id, 20000);
    if (game.paused) await game.togglePause(false, { broadcast: true });
    return { player: player.id, scene: scene.id, ogre: ogre.id, snow: snow.id, heroes: heroes.map(h => h.id), actors: [ogre.id, snow.id, ...heroes.map(h => h.id)], random: game.settings.get('a5e', 'randomizeNPCHitPoints') };`);

  /* The player comes in while the sheets are looked at */
  const arriving = (async () => {
    player = await openBrowser({ port: 9484, gpu: true });
    if (!await enter(player, made.player)) throw new Error('the player never got in');
    await timed(player, LIB);
  })();
  arriving.catch(() => {});

  /* ── the skull ── */
  const PRESS = `const a = game.actors.get('${made.ogre}');
    const plain = () => { const o = a.toObject(); delete o._stats; delete o.sort; if (o.flags?.['a5e-mancer'] && !o.flags['a5e-mancer'].elite) delete o.flags['a5e-mancer'].elite; if (!Object.keys(o.flags?.['a5e-mancer'] ?? { x: 1 }).length) delete o.flags['a5e-mancer']; delete o.flags?.core;
      o.items = o.items.map(i => { delete i._stats; return i; }).sort((x, y) => x._id < y._id ? -1 : 1); return JSON.stringify(o); };
    const look = () => ({ hp: el.hp(a), items: a.items.filter(i => i.flags?.[el.M]?.eliteItem).map(i => i.name).sort(), blood: a.items.getName('Greatclub Sweep')?.system.requiresBloodied, choice: a.flags[el.M]?.elite, says: el.EliteTemper.rule(a) });
    const window_ = () => foundry.applications.instances.get('a5e-mancer-elite');
    const beside = () => { const w = window_()?.element.getBoundingClientRect(), s = el.root(a.sheet).getBoundingClientRect(); /* no room on either side: at the edge of the screen */
      return w ? w.left >= s.right || w.right <= s.left || (innerWidth - s.right < w.width && s.left < w.width && (w.right >= innerWidth - 12 || w.left <= 12)) : null; };`;
  const theirs = await ev(`${PRESS}
    await a.sheet.render(true); await el.until(() => el.root(a.sheet)?.querySelector('.fa-skull'), 9000); await el.wait(300);
    const was = plain(), press = () => el.root(a.sheet).querySelector('.a5e-actor-details-box__button .fa-skull').closest('button'), xp = () => el.root(a.sheet).querySelector('[id$="-xp"]')?.value, tip = press().dataset.tooltip, xp0 = xp();
    press().click(); await el.until(() => a.items.getName('Greatclub Sweep') && window_()?.rendered); await el.wait(500);
    const on = look(), xp1 = xp(), told = window_()?.element.innerText.replace(/\\s+/g, ' ') ?? null, tip1 = press().dataset.tooltip, near = beside();
    await a.update({ 'system.attributes.hp.value': 80 });
    press().click(); await el.until(() => !a.items.getName('Greatclub Sweep')); await el.wait(500);
    const wound = el.hp(a), closed = !window_()?.rendered; await a.update({ 'system.attributes.hp.value': 59 });
    const same = plain() === was;
    /* A double click: the second press comes while the first is still giving */
    press().click(); await el.until(() => a.system.details.elite, 3000); press().click(); await el.until(() => !a.system.details.elite, 3000); await el.wait(1500);
    const double = [el.hp(a), a.items.filter(i => i.flags?.[el.M]?.eliteItem).length, !!window_()?.rendered, plain() === was];
    /* What is left of 59, and what it has as an elite and as itself again; the last is hurt in between */
    const given = () => a.items.filter(i => i.flags?.[el.M]?.eliteItem).length, low = []; let words = null;
    for (const [left, then] of [[30], [29], [10], [0], [10, 40]]) {
      await a.update({ 'system.attributes.hp.value': left }); press().click(); await el.until(() => given() === 2 && window_()?.rendered, 6000); await el.wait(150);
      const up = el.hp(a).join('/'), bloody = a.statuses.has('bloodied'), dead = a.statuses.has('dead'); if (left === 29) words = window_()?.element.innerText.replace(/\\s+/g, ' ');
      if (then) await a.update({ 'system.attributes.hp.value': then });
      press().click(); await el.until(() => given() === 0 && !a.system.details.elite, 6000); await el.wait(150); low.push([left, up, bloody && !dead, el.hp(a).join('/')].join(' '));
    }
    await a.update({ 'system.attributes.hp.value': 59 }); await el.wait(300); const whole = plain() === was;
    await a.sheet.close(); return { low, words, whole, double, on, xp: [xp0, xp1], tip, tip1, told, near, wound, closed, same };`);
  check(J(theirs.on.hp) === '[118,118]' && J(theirs.on.items) === '["Elite Recovery","Greatclub Sweep"]' && theirs.on.blood === true, 'a5e\'s own skull: twice the hit points, Elite Recovery, a sweep of its greatclub once bloodied', theirs.on);
  check(J(theirs.xp) === '["450","900"]' && /Make it an elite/.test(theirs.tip) && /ordinary again/.test(theirs.tip1), 'twice the XP, and the skull says what it does', [theirs.xp, theirs.tip, theirs.tip1]);
  check(/118 hit points instead of 59/.test(theirs.told ?? '') && /13 \(2d8 \+ 4\) bludgeoning, DC 14 Dexterity/.test(theirs.told) && /goes for whoever hurt it last\. Once it is bloodied, its Greatclub Sweep catches everyone in a 20-foot cone/.test(theirs.told) && theirs.near, 'the choice opens beside it with everything chosen, in words', [theirs.near, theirs.told]);
  check(J(theirs.wound) === '[40,59]' && theirs.closed && theirs.same, 'pressed again: the wounds in proportion, and the monster to the letter what it was', theirs);

  check(J(theirs.double) === '[[59,59],0,false,true]', 'a double click leaves nothing behind', theirs.double);
  check(J(theirs.low) === J(['30 60/118 false 30/59', '29 117/118 false 29/59', '10 79/118 false 10/59', '0 59/118 true 0/59', '10 79/118 false 20/59']) && theirs.whole, 'less than half left: half of its hit points back on top, from nothing too; and pressed again what it had', [theirs.low, theirs.whole]);
  check(/It had less than half left \(29\) and got half of its hit points back: 117 now\./.test(theirs.words ?? ''), 'and the window says so', theirs.words);

  const ours = await ev(`${PRESS}
    await a.setFlag('core', 'sheetClass', 'a5e.A5eNPCSheet'); await el.wait(300);
    await a.sheet.render(true); await el.until(() => el.root(a.sheet)?.querySelector('.am-skull'), 9000); await el.wait(300);
    const was = plain(), press = () => el.root(a.sheet).querySelector('.am-skull'), see = () => [press().classList.contains('am-skull-on'), el.root(a.sheet).querySelector('.level-block .level').dataset.tooltip, el.root(a.sheet).querySelector('.creature-type').textContent.trim(), el.root(a.sheet).querySelector('.am-xp')?.textContent.trim() ?? 'not shown'];
    const before = see(); press().click(); await el.until(() => a.items.getName('Greatclub Sweep') && press().classList.contains('am-skull-on')); await el.wait(700);
    const on = see(), hp = el.hp(a), near = beside();
    /* The choice changes nothing the sheet shows: it is not drawn anew */
    const mine = el.root(a.sheet).querySelector('.am-skull'); await a.update({ ['flags.' + el.M + '.elite.who']: 'most' }); await el.wait(500); const kept = mine.isConnected;
    press().click(); await el.until(() => !a.items.getName('Greatclub Sweep') && !press().classList.contains('am-skull-on')); await el.wait(500);
    const off = see(), same = plain() === was; await a.sheet.close(); await a.unsetFlag('core', 'sheetClass'); return { before, on, off, hp, near, kept, same };`);
  check(J(ours.on.slice(0, 3)) === '[true,"Challenge 2 — 900 XP","Large Giant, elite"]' && ['900 xp', 'not shown'].includes(ours.on[3]) && J(ours.hp) === '[118,118]' && J(ours.before) === J(ours.off) && ours.same && ours.near, 'our own sheet has the skull too, and shows what it does', ours);
  check(ours.kept, 'another temper chosen: the sheet is not drawn anew', ours);

  /* ── tokens ── */
  const tokens = await ev(`${PRESS}
    const G = 100, put = async (name, x, rolls = ${made.random}) => { const [t] = await el.scene().createEmbeddedDocuments('Token', [{ ...(await a.getTokenDocument({ x: x * G, y: 1200, actorLink: false })).toObject(), name }]); await el.until(() => !rolls || typeof t._source.delta?.system?.attributes?.hp?.baseMax === 'number', 3000); await el.wait(250); return t; };
    const out = {};
    await a.update({ 'flags.a5e.disableRandomizedHP': true }); const plainOne = await put('plain', 2, false);
    await a.update({ 'flags.a5e.disableRandomizedHP': false }); const rolled = await put('rolled', 5), own = await put('own', 8);
    out.rolled0 = el.hp(rolled.actor); out.own0 = el.hp(own.actor);
    await own.actor.update({ 'system.details.elite': true }); await el.until(() => own.actor.items.getName('Greatclub Sweep'));
    out.alone = [el.hp(own.actor), el.hp(a), el.hp(rolled.actor), a.system.details.elite];
    await rolled.actor.update({ 'system.attributes.hp.value': 10 }); const fell = await put('fell', 14), fell0 = el.hp(fell.actor)[1]; await fell.actor.update({ 'system.attributes.hp.value': 0 });
    await a.update({ 'system.details.elite': true }); await el.until(() => a.items.getName('Greatclub Sweep') && el.hp(rolled.actor)[0] > 10 && el.hp(fell.actor)[1] === 2 * fell0); await el.wait(300);
    out.all = [el.hp(plainOne.actor), el.hp(rolled.actor), el.hp(own.actor), rolled.actor.items.some(i => i.name === 'Greatclub Sweep'), rolled.actor.system.details.elite];
    out.fell = el.hp(fell.actor); const fresh = await put('fresh', 11); out.fresh = [el.hp(fresh.actor), fresh.actor.flags[el.M]?.elite?.hp];
    await a.update({ 'system.details.elite': false }); /* one token after another, the newest last */ await el.until(() => !a.items.getName('Greatclub Sweep') && el.hp(rolled.actor)[0] === 10 && el.hp(fresh.actor)[1] < out.fresh[0][1]); await el.wait(300);
    out.back = [el.hp(plainOne.actor), el.hp(rolled.actor), el.hp(fresh.actor), el.hp(own.actor), own.actor.system.details.elite, own.actor.items.some(i => i.name === 'Elite Recovery'), el.hp(fell.actor)[0]];
    /* Once more: what the last time left on them is no hindrance */
    await rolled.actor.update({ 'system.attributes.hp.value': rolled.actor.system.attributes.hp.max }); await a.update({ 'system.details.elite': true }); await el.until(() => a.items.getName('Greatclub Sweep') && el.hp(rolled.actor)[1] === 2 * out.rolled0[1] && el.hp(fell.actor)[1] === 2 * fell0); await el.wait(300);
    out.anew = [rolled, plainOne, fell].map(t => !!el.Elite.of(t.actor)?.strike); await a.update({ 'system.details.elite': false }); await el.until(() => !a.items.getName('Greatclub Sweep') && el.hp(rolled.actor)[1] === out.rolled0[1] && el.hp(fell.actor)[1] === fell0 && el.hp(fresh.actor)[1] === (out.fresh[1]?.base ?? 59)); await el.wait(200);
    /* In a hurry: off again while its tokens were still being taken along, and on once more before that was done */
    const copies = () => JSON.stringify([plainOne, rolled, fell, fresh].map(t => [t._source.delta?.system?.attributes?.hp, t._source.delta?.flags?.[el.M]?.elite?.hp])), calm = async () => { let last = '', n = 0; await el.until(async () => { const now = copies() + a.items.size; n = now === last ? n + 1 : 0; last = now; await el.wait(150); return n >= 8; }, 15000); }, before = copies();
    const press = () => a.update({ 'system.details.elite': !a._source.system.details.elite });
    await press(); await press(); await calm(); out.hurry = [copies() === before, a.items.some(i => i.flags?.[el.M]?.eliteItem)];
    await press(); await press(); await press(); await calm(); out.thrice = [el.hp(rolled.actor)[1] === 2 * out.rolled0[1], el.hp(fell.actor)[1] === 2 * fell0, a.items.filter(i => i.flags?.[el.M]?.eliteItem).length]; await press(); await calm(); out.hurry.push(copies() === before);
    await own.actor.update({ 'system.details.elite': false }); await el.until(() => !own.actor.items.some(i => i.flags?.[el.M]?.eliteItem)); await el.wait(150); out.ownBack = [el.hp(own.actor), own.actor.items.filter(i => i.flags?.[el.M]?.eliteItem).length];
    await el.scene().deleteEmbeddedDocuments('Token', [plainOne, rolled, own, fresh, fell].map(t => t.id)); return out;`);
  const twice = (p) => p.map(n => 2 * n);
  check(J(tokens.alone.slice(0, 3)) === J([twice(tokens.own0), [59, 59], tokens.rolled0]) && !tokens.alone[3], 'a token\'s skull turns that one alone', tokens);
  check(J(tokens.all.slice(0, 3)) === J([[118, 118], [20 + tokens.rolled0[1], 2 * tokens.rolled0[1]], twice(tokens.own0)]) && tokens.all[3] && tokens.all[4] && tokens.fell[0] === 0, 'the sidebar\'s takes its tokens along: rolled hit points doubled, a wounded one given half back, a fallen one still down, the one turned by itself left be', tokens);
  check(!made.random || (tokens.fresh[1]?.set === 2 * tokens.fresh[1]?.base && tokens.fresh[0][1] === tokens.fresh[1]?.set && tokens.fresh[0][0] === tokens.fresh[0][1]), 'a new token of an elite: twice what a5e rolls for it', tokens.fresh);
  check(J(tokens.back.slice(0, 3)) === J([[59, 59], [10, tokens.rolled0[1]], [tokens.fresh[1]?.base ?? 59, tokens.fresh[1]?.base ?? 59]]) && tokens.back[4] && tokens.back[6] === 0 && J(tokens.anew) === '[true,true,true]' && J(tokens.ownBack) === J([tokens.own0, 0]), 'and back again, each to its own, as often as one likes', tokens);
  check(J(tokens.hurry) === '[true,false,true]' && J(tokens.thrice) === '[true,true,2]', 'pressed twice and three times in a hurry: no token doubled or halved once too often', { hurry: tokens.hurry, thrice: tokens.thrice });

  /* ── the book's elites, and the damage ── */
  const book = await ev(`const s = game.actors.get('${made.snow}'), was = el.hp(s), n = s.items.size, own = el.EliteBlow.own(s).map(b => b.item.name);
    await s.update({ 'system.details.elite': false }); await el.wait(500); const off = el.hp(s); await s.update({ 'system.details.elite': true }); await el.wait(700); const on = el.hp(s);
    const breath = s.items.getName('Cold Breath'), kept = s.flags[el.M]?.elite, text = el.EliteTemper.rule(s), chose = kept?.strike === breath.id && kept.who === 'last';
    /* What the GM chose stays theirs: off and on once more */
    await s.update({ ['flags.' + el.M + '.elite']: { ...kept, who: 'alone' } }); await s.update({ 'system.details.elite': false }); await el.wait(400); await s.update({ 'system.details.elite': true }); await el.wait(400); const again = s.flags[el.M]?.elite?.who;
    await foundry.applications.instances.get('a5e-mancer-elite')?.close();
    const f = (await new CONFIG.Dice.DamageRoll('10', s.getRollData(breath)).evaluate()).total;
    return { was, off, on, items: s.items.size === n, own, text, f, chose, again };`);
  check(J(book.was) === J(book.off) && J(book.was) === J(book.on) && book.items && book.f === 10, 'an elite of the book: off and on again, nothing doubled or given', book);
  check(book.chose && book.again === 'alone' && book.own.includes('Cold Breath') && !book.own.includes('Blizzard') && /its Cold Breath catches everyone in a 30-foot cone/i.test(book.text), 'and it goes for somebody too, with what it has: Cold Breath, not a storm over the whole field; the GM\'s own choice stays', book);

  const damage = await ev(`const a = game.actors.get('${made.ogre}'), club = a.items.getName('Greatclub'), D = CONFIG.Dice.DamageRoll, set = (strike) => a.update({ ['flags.' + el.M + '.elite.strike']: strike });
    await a.update({ 'system.details.elite': true }); await el.until(() => a.items.getName('Greatclub Sweep')); await el.wait(300);
    const roll = async () => { const r = await new D('9', a.getRollData(club)).evaluate(); return [r.total, r.formula, Roll.fromData(JSON.parse(JSON.stringify(r))).total]; };
    const blow = await roll(); await set('half'); const half = await roll(); await set('double'); const whole = await roll(); await a.update({ 'system.attributes.hp.value': 59 }); const bloodied = await roll();
    await set('half'); const n = game.messages.size; await club.activate([...club.actions.keys()][0], { skipRollDialog: true }); await el.until(() => game.messages.size > n); const m = game.messages.contents.at(-1); const i = m.system.rollData.findIndex(r => r.type === 'damage'), r = m.rolls[i], base = r.terms.slice(0, -2).reduce((t, x) => t + (x.total ?? 0) * 1, 0) || null;
    const dice = r.dice[0].total + 4; await m.delete();
    const given = () => a.items.filter(i => i.flags?.[el.M]?.eliteItem).length, turn = async (on, items = 0) => { await a.update({ 'system.details.elite': on }); await el.until(() => given() === items, 6000); await el.wait(350); return [el.hp(a), given()]; };
    await game.settings.set(el.M, 'eliteRule', false); const off = await roll(), back = await turn(false), bare = await turn(true);
    /* Marked while the mark did nothing: it is ordinary in the book, so once the rule is on it can still be turned */
    await game.settings.set(el.M, 'eliteRule', true); await turn(false); const later = await turn(true, 2), end = await turn(false);
    await foundry.applications.instances.get('a5e-mancer-elite')?.close(); await a.update({ 'system.attributes.hp.value': 59 });
    return { blow, half, whole, bloodied, card: [r.total, dice, r.formula], off, back, bare, later, end };`);
  check(damage.blow[0] === 9 && J(damage.half) === '[13,"9 + 4[elite]",13]' && damage.whole[0] === 9 && damage.bloodied[0] === 18, 'damage: as printed with a blow, half again, or double once bloodied', damage);
  check(damage.card[0] === Math.floor(damage.card[1] * 1.5) && /\[elite\]/.test(damage.card[2]), 'and on a real card of its greatclub', damage.card);
  check(damage.off[0] === 9 && J(damage.back) === '[[30,59],0]' && J(damage.bare) === '[[30,59],0]', 'the setting off: only a5e\'s own mark, and what was given can still be taken back', damage);
  check(J(damage.later) === '[[60,118],2]' && J(damage.end) === '[[30,59],0]', 'an ordinary monster marked before the mark did anything is turned by the next press', damage);

  /* ── the fight ── */
  await arriving;
  await pv(`await el.until(() => canvas.ready && canvas.scene?.id === el.scene()?.id, 20000); return 1;`);
  /* The player watches for the burst while the GM presses */
  const watching = pv(`const saw = await el.until(() => el.bursts() && el.flames('Ogre').length, 60000); const at = performance.now(); await el.until(() => !el.bursts(), 6000); const took = performance.now() - at; await el.wait(100); return { saw, took, flames: el.flames('Ogre').map(c => c.alpha), others: el.flames('Thorn').length };`);
  watching.catch(() => {});
  const start = await ev(`const G = 100, s = el.scene(), put = async (a, name, x, y, more = {}) => ({ ...(await a.getTokenDocument({ x: x * G, y: y * G, ...more })).toObject(), name });
    const h = ${J(made.heroes)}.map(i => game.actors.get(i)), ogre = game.actors.get('${made.ogre}'); await ogre.update({ 'flags.a5e.disableRandomizedHP': true });
    await s.createEmbeddedDocuments('Token', [await put(h[0], 'Thorn', 8, 6), await put(h[1], 'Mira', 9, 8), await put(h[2], 'Bran', 8, 9), await put(h[3], 'Ysolde', 14, 6), await put(ogre, 'Ogre', 5, 6, { actorLink: false, disposition: -1 })]);
    await el.until(() => canvas.tokens.placeables.length === 5); await el.wait(500);
    const c = await Combat.create({ scene: s.id, active: true }); const T = ['Thorn', 'Mira', 'Bran', 'Ysolde', 'Ogre'];
    for (const [i, n] of T.entries()) await c.createEmbeddedDocuments('Combatant', [{ tokenId: el.token(n).id, sceneId: s.id, actorId: el.token(n).actorId, initiative: 30 - i }]);
    await c.startCombat(); await el.wait(300); const plainly = el.drawn(), cold = el.flames('Ogre').length;
    await el.token('Ogre').actor.update({ 'system.details.elite': true }); const burst = await el.until(() => el.bursts(), 3000); await el.until(() => el.token('Ogre').actor.items.getName('Greatclub Sweep')); await foundry.applications.instances.get('a5e-mancer-elite')?.close(); await el.wait(500);
    await el.until(() => !el.bursts(), 5000); const flames = el.flames('Ogre');
    return { cold, burst, after: el.bursts(), flames: flames.map(c => [c.alpha, c.tint, Math.round(c.width)]), order: c.turns.map(t => t.name).join(), plainly, drawn: el.drawn(), mark: el.mark(), under: el.under() };`);
  check(start.order === 'Thorn,Mira,Bran,Ysolde,Ogre' && start.plainly === 0 && start.drawn > 0 && start.mark === 'Thorn' && start.under === null, 'nothing of ours on the map before; an elite goes for the nearest at first, and no zone yet', start);
  const watched = await watching;
  check(start.cold === 0 && start.burst === 1 && start.after === 0 && J(start.flames) === J([[1, 0xF44336, 341]]), 'its token bursts into flame as it turns, and the flame alone is left', start);
  check(watched.saw && watched.took < 3000 && J(watched.flames) === '[1]' && watched.others === 0, 'the player sees both, on the ogre and nobody else', watched);
  const look = await ev(`const o = el.token('Ogre'), n = () => el.flames('Ogre').length, art = () => el.flames('Ogre')[0]?.texture.baseTexture.uid; const pic = art();
    await o.object.draw(); await el.wait(300); const redrawn = [n(), el.bursts(), art() === pic]; await el.choose({ look: false }); await el.wait(200); const off = n(); await el.choose({ look: true }); await el.wait(200); const on = n(); await el.until(() => !el.bursts(), 5000);
    await o.actor.update({ 'system.attributes.hp.value': 0 }); await el.wait(500); const down = [n(), o.actor.statuses.has('dead')]; const c = el.combat().combatants.find(c => c.token?.name === 'Ogre'); await c.update({ defeated: true });
    await o.actor.update({ 'system.details.elite': false }); await el.until(() => !o.actor.items.getName('Greatclub Sweep')); await o.actor.update({ 'system.details.elite': true }); await el.until(() => !c.defeated && !o.actor.statuses.has('dead') && o.actor.items.getName('Greatclub Sweep'), 9000);
    await foundry.applications.instances.get('a5e-mancer-elite')?.close(); await el.until(() => !el.bursts(), 5000); await el.wait(300); const up = [n(), el.hp(o.actor), c.defeated, o.actor.statuses.has('dead')];
    await o.actor.update({ 'system.attributes.hp.value': 118 }); await el.wait(300); return { redrawn, off, on, down, up };`);
  check(J(look.redrawn) === '[1,0,true]' && look.off === 0 && look.on === 1, 'the token drawn anew has one and the same flame; one in disguise has none', look);
  check(J(look.down) === '[0,true]' && J(look.up) === '[1,[59,118],false,false]', 'down, its flame is out; the skull raises it with half, on its feet for the encounter too', look);

  const last = await ev(`await el.hand(10); const a = el.mark(); await el.to('Mira'); await el.hand(10); const b = el.mark();
    /* Thorn's axe in Mira's turn: the card knows whose it is */
    const thorn = el.token('Thorn').actor, axe = thorn.items.getName('Axe'), n = game.messages.size; canvas.tokens.setTargets([el.token('Ogre').id]); await axe.activate([...axe.actions.keys()][0], { skipRollDialog: true });
    await el.until(() => game.messages.size > n); const m = game.messages.contents.at(-1); await el.until(() => document.querySelector('[data-message-id="' + m.id + '"] .damage-buttons')); el.token('Ogre').object.control({ releaseOthers: true });
    const hp = el.token('Ogre').actor.system.attributes.hp.value; document.querySelector('[data-message-id="' + m.id + '"] .damage-buttons').children[5].click(); await el.until(() => el.token('Ogre').actor.system.attributes.hp.value !== hp); await el.wait(500);
    return { a, b, c: el.mark(), took: hp - el.token('Ogre').actor.system.attributes.hp.value, kept: el.kept(), names: el.combat().turns.map(t => [t.tokenId, t.name]) };`);
  const named = (list, names) => (list ?? []).map(([id, n]) => names.find(x => x[0] === id)?.[1] + ' ' + n).join();
  check(last.a === 'Thorn' && last.b === 'Mira' && last.c === 'Thorn' && last.took === 10, 'last: by hand it is the current turn\'s, from a card its own creature\'s', last);
  check(named(last.kept.hurt, last.names) === 'Thorn 20,Mira 10', 'and it remembers who did how much', last);

  const zone = await ev(`await el.choose({ who: 'most' }); const most = el.mark(); await el.choose({ who: 'alone' }); const alone = el.mark(); await el.choose({ who: 'last' });
    await el.to('Bran'); await el.hand(40); await el.until(() => el.mark() === 'Bran' && el.under()?.includes('Mira'), 5000); const at = [el.token('Ogre').actor.system.attributes.hp.value, el.mark(), el.under()], drawn = el.drawn();
    const w = await el.scene().createEmbeddedDocuments('Wall', [{ c: [700, 850, 1000, 850] }]); await el.wait(500); const walled = el.under(); await el.scene().deleteEmbeddedDocuments('Wall', w.map(x => x.id)); await el.wait(300);
    await el.token('Bran').update({ x: 1000, y: 700 }, { animate: false }); await el.wait(400); const moved = el.under(); await el.token('Bran').update({ x: 800, y: 900 }, { animate: false }); await el.wait(400);
    return { most, alone, at, drawn, walled, moved, again: el.under() };`);
  check(zone.most === 'Thorn' && zone.alone === 'Ysolde', 'most and alone, chosen in the middle of the fight', zone);
  check(zone.at[1] === 'Bran' && zone.at[2] === 'Bran,Mira' && zone.drawn > start.drawn, 'bloodied: the cone is there, on Bran and on Mira beside him', zone);
  check(zone.walled !== zone.at[2] && !/Bran/.test(zone.walled ?? '') && zone.moved !== zone.at[2] && zone.again === zone.at[2], 'behind a wall he is safe from it, and it turns after him as he walks', zone);

  const seen = await pv(`await el.until(() => canvas.ready && canvas.scene?.id === el.scene()?.id && canvas.tokens.placeables.length === 5, 20000); await el.wait(700); return { mark: el.mark(), under: el.under(), drawn: el.drawn(), gm: game.user.isGM };`);
  check(!seen.gm && seen.mark === 'Bran' && seen.under === 'Bran,Mira' && seen.drawn > 0, 'the player sees the same', seen);
  await ev(`await el.token('Ogre').update({ hidden: true }); await el.wait(500); return 1;`);
  const hid = [await pv(`await el.wait(400); return el.drawn();`), await ev(`const n = el.drawn(); await el.token('Ogre').update({ hidden: false }); await el.wait(300); return n;`)];
  check(hid[0] === 0 && hid[1] > 0, 'but not of a creature the GM keeps hidden', hid);

  /* A busy computer needs longer until the last of it has come to rest: up to four looks of two seconds, the first still one counts */
  const quiet = await ev(`canvas.tokens.releaseAll(); await el.wait(900); let r; for (let i = 0; i < 4; i++) { el.QuietCanvas.reset(); await el.wait(2000); r = el.QuietCanvas.report(); if (r.changed <= 2) break; } return r;`);
  check(quiet && quiet.changed <= 2, 'with nothing moving nothing of it is drawn again', quiet);

  /* ── its turn, the blow, the answer ── */
  const turn = await ev(`await el.to('Ogre'); await el.until(() => el.offers().length); const card = el.offers(), whisper = game.messages.contents.findLast(m => m.flags?.[el.M]?.eliteStrike)?.whisper.length;
    const n = game.messages.contents.at(-1).id; document.querySelector('[data-message-id="' + game.messages.contents.findLast(m => m.flags?.[el.M]?.eliteStrike).id + '"] .am-elite-strike').click();
    await el.until(() => !el.offers().length && game.messages.contents.at(-1).system?.itemId); await el.wait(200); const m = game.messages.contents.at(-1);
    return { card, whisper, targets: [...game.user.targets].map(t => t.name).sort().join(), item: fromUuidSync(m.system.itemId)?.name, dc: m.system.prompts?.[0]?.dc, formula: m.rolls[0]?.formula };`);
  check(turn.card.length === 1 && /^Ogre goes for Bran ?\. Under the blow: (Bran, Mira|Mira, Bran)\./.test(turn.card[0]) && turn.whisper > 0, 'in its turn the GM is told whom and whom besides', turn);
  check(turn.targets === 'Bran,Mira' && turn.item === 'Greatclub Sweep' && turn.dc === 14 && /^2d8/.test(turn.formula ?? ''), 'one press targets them and uses the blow', turn);

  const answer = await ev(`const o = el.token('Ogre').actor; await el.choose({ answer: true, who: 'last' }); await el.to('Thorn'); const reset = el.kept(); await el.hand(1); const ring = el.EliteTemper.answers(el.e())?.name;
    await el.to('Mira'); await el.until(() => el.offers().length); const first = el.offers(); await el.hand(1); await el.to('Bran'); const second = el.offers(); return { reset, ring, first, second };`);
  check(!answer.reset.hurt?.length && !answer.reset.first && !!answer.reset.last, 'its turn over, it starts counting anew, and still knows who was last', answer.reset);
  check(answer.ring === 'Thorn' && answer.first.length === 1 && /^Ogre strikes back at Thorn/.test(answer.first[0]) && !answer.second.length, 'legendary: it answers the first to hurt it as that turn ends, once', answer);

  const shared = await ev(`const o = el.token('Ogre').actor, a = await el.EliteBlow.give(o, 'share', { from: 'start' }); await el.choose({ strike: 'share', from: 'start', answer: false, who: 'last' });
    await el.hand(1); const under = el.under(), blow = el.EliteBlow.of(o), roll = async () => { const r = await new CONFIG.Dice.DamageRoll('30', o.getRollData(blow.item)).evaluate(); return [r.total, r.formula]; };
    const two = await roll(); await el.token('Mira').update({ x: 2000, y: 1300 }, { animate: false }); await el.wait(300); const alone = [el.under(), await roll()]; await el.token('Mira').update({ x: 900, y: 800 }, { animate: false });
    return { made: o.items.filter(i => i.flags?.[el.M]?.eliteItem).map(i => i.name).sort(), under, two, alone, formula: Object.values(blow.action.rolls)[0].formula, text: el.EliteTemper.rule(o) };`);
  check(J(shared.made) === '["Elite Recovery","Overwhelming Blow"]' && shared.under === 'Bran,Mira' && J(shared.two) === '[15,"30 - 15[shared by 2]"]' && J(shared.alone) === '["Bran",[30,"30"]]', 'a shared blow: half each for two, all of it for one alone', shared);

  const ran = await ev(`await el.choose({ who: 'moved', strike: 'half' }); await el.token('Ysolde').update({ x: 1700, y: 600 }, { animate: false }); await el.token('Thorn').update({ x: 900, y: 600 }, { animate: false }); await el.until(() => (el.kept().ran ?? []).length === 2, 4000); return { mark: el.mark(), ran: el.kept().ran?.map(r => r[1]) };`);
  check(ran.mark === 'Ysolde' && J(ran.ran) === '[15,5]', 'moved: whoever ran the farthest', ran);

  const over = await ev(`await el.combat().delete(); await el.wait(500); const still = el.flames('Ogre').length; const out = { drawn: el.drawn(), offers: el.offers().length, still };
    await el.token('Ogre').actor.update({ 'system.details.elite': false }); await el.wait(500); return { ...out, flames: el.flames('Ogre').length };`);
  const gone = await pv(`await el.wait(300); return [el.drawn(), el.flames('Ogre').length];`);
  check(over.drawn === 0 && over.offers === 0 && over.still === 1 && gone[0] === 0, 'the fight over, nothing of it is left but the flame', [over, gone]);
  check(over.flames === 0 && gone[1] === 0, 'and an ordinary monster has none', [over, gone]);
} catch (err) {
  failures++;
  console.log('  FAIL  the check stopped: ' + err.message.slice(0, 600));
} finally {
  if (made) try {
    await timed(gm, `(async () => { const m = ${J(made)}; const wait = (ms) => new Promise(r => setTimeout(r, ms));
      if (game.settings.get('a5e-mancer', 'eliteRule') !== true) await game.settings.set('a5e-mancer', 'eliteRule', true);
      for (const c of game.combats.filter(c => c.scene?.id === m.scene)) await c.delete();
      const other = game.scenes.find(s => s.id !== m.scene); if (other) await other.activate(); await wait(1500);
      await game.scenes.get(m.scene)?.delete(); for (const a of m.actors) await game.actors.get(a)?.delete(); await game.users.get(m.player)?.delete();
      const old = game.messages.contents.slice(-60).filter(x => /AM elite|Ogre|Greatclub/.test((x.content ?? '') + (x.system?.actorName ?? '') + (x.speaker?.alias ?? ''))).map(x => x.id); if (old.length) await ChatMessage.deleteDocuments(old); return true; })()`, 40000);
  } catch (err) { console.log('  the clearing up: ' + err.message.slice(0, 200)); }
  const bad = [...new Set([...gm.console, ...(player?.console ?? [])].filter(l => /a5e-mancer|elite/i.test(l) && /error|warn/i.test(l)))];
  if (bad.length) console.log('console:\n' + bad.slice(0, 12).map(l => '  ' + l.slice(0, 300)).join('\n'));
  await gm.close();
  await player?.close();
}
console.log(`\n${passes} passed${failures ? `, ${failures} FAILED` : ''}`);
process.exit(failures ? 1 : 0);
