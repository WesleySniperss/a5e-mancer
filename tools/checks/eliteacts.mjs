/* An elite's three maneuvers and its second turn, in real Foundry with a GM and
 * a player (EliteTurns, EliteActs, EliteDeeds, EliteDoing, EliteCard, EliteTies,
 * EliteMap, 2026-12-30; EliteItems, 2026-12-31).
 *
 * "At least three unique ones for each kind, and all three from the start; let
 * it act twice a round, on its own initiative and in the middle" (the user).
 *   - all forty-five are done here, one after another, from the button on their
 *     card: whom each catches, and what becomes of them;
 *   - what they leave behind goes on by itself: fire and slime to walk into, a
 *     chain, a swallowed hero, a debt, a living shield; an action ends what an
 *     action ends, its next second turn the rest, and the end of the fight all;
 *   - the second turn stands after half of the heroes, in the order of turns
 *     with the ability's name; a5e does not count it as a new round;
 *   - the table is told a round ahead, the GM alone how it is answered, and may
 *     put another in its place; three rounds bring three different ones;
 *   - they are used from its sheet as every attack is, and what the GM has changed
 *     there is what is played: a name, a save, the damage, the words, one deleted or
 *     dragged over from another; outside of a fight a5e makes its own card of them;
 *   - a legendary creature uses them out of turn, told beforehand as well;
 *   - the player saves and answers on the card, and sees the zone on the map.
 * The dice are held to their lowest or highest here, so a hit of the ogre's club
 * (2d8 + 4) is 6 or 20 and everybody fails or saves.
 * Everything it makes it deletes.
 *
 *   node tools/checks/eliteacts.mjs --url <a copy's url> --user <a GM's user id> [--only deeds|turns] [--deed <id>,<id>...]
 */
import { openBrowser } from './lib/cdp.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('url', 'http://localhost:30011'), USER = arg('user', null), DEEDS = arg('deed', '').split(',').filter(Boolean), ONLY = DEEDS.length ? 'deeds' : arg('only', null);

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
    await b.sleep(700);
    try { if (await b.evaluate('!!(window.game && game.ready && globalThis.a5eMancer && (canvas?.ready || !game.scenes.active))')) return true; } catch {}
  }
  return false;
}
const timed = (b, expr, ms = 120000) => Promise.race([b.evaluate(expr),
  new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer: ' + expr.trim().slice(0, 90))), ms))]);

const LIB = `(async () => {
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 6000) => { const t = Date.now(); let v; while (!(v = await f()) && Date.now() - t < ms) await wait(40); return v; };
  const base = '/modules/a5e-mancer/scripts/', M = 'a5e-mancer', S = 100;
  const [{ EliteCard }, { EliteTemper }, { EliteTies }, { EliteTurns }, { EliteBlow }, { DEEDS }, { KINDS }, { EliteItems }] = await Promise.all(['utils/eliteCard.js', 'utils/eliteTemper.js', 'utils/eliteTies.js', 'utils/eliteTurns.js', 'utils/eliteBlow.js', 'utils/eliteDeeds.js', 'data/eliteKinds.js', 'utils/eliteItems.js'].map(f => import(base + f)));
  const strip = (h) => String(h ?? '').replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim();
  const am = window.am = { wait, until, M, S, strip, EliteCard, EliteTemper, EliteTies, EliteTurns, EliteBlow, DEEDS, KINDS, EliteItems };
  am.scene = () => game.scenes.getName('AM acts check');
  am.t = (n) => am.scene().tokens.getName(n);
  am.combat = () => game.combats.find(c => c.scene?.id === am.scene()?.id);
  am.first = () => am.combat()?.combatants.find(c => c.token?.name === 'Ogre' && !EliteTurns.isSecond(c));
  am.second = () => EliteTurns.secondOf(am.first());
  am.at = (n) => { const t = am.t(n); return [t._source.x / S, t._source.y / S].join(); };
  am.hp = (n) => am.t(n).actor.system.attributes.hp.value;
  am.has = (n, s) => am.t(n).actor.statuses.has(s);
  am.ties = (n) => EliteTies.on(am.t(n).actor).map(e => e.flags[M].tie.what).sort().join();
  am.grounds = (what) => EliteTies.grounds(what).filter(g => g.first.sceneId === am.scene().id);
  am.x = (n) => am.t(n)._source.x;
  const box = (t) => { const d = t._source, w = Math.round(d.width * S), h = Math.round(d.height * S); return { x0: d.x, y0: d.y, x1: d.x + w, y1: d.y + h }; };
  am.apart = (a, b) => { const p = box(a), q = box(b), gap = (l, r) => Math.max(0, l, r); return (Math.max(gap(q.x0 - p.x1, p.x0 - q.x1), gap(q.y0 - p.y1, p.y0 - q.y1)) / S + 1) * 5; };
  am.feet = (a, b) => am.apart(am.t(a), am.t(b));
  am.dice = (how) => { CONFIG.Dice.randomUniform = how === 'fail' ? () => 0.999 : how === 'save' ? () => 0.0001 : am.random; };
  am.random ??= CONFIG.Dice.randomUniform;
  am.moves = (list, action = 'displace') => am.scene().updateEmbeddedDocuments('Token', list.map(([n]) => ({ _id: am.t(n).id })), { animate: false, ...(action === 'displace' ? { a5eMancer: { forced: true } } : {}), movement: Object.fromEntries(list.map(([n, x, y, e = 0]) => [am.t(n).id, { waypoints: [{ x: x * S, y: y * S, elevation: e, action }], constrainOptions: { ignoreWalls: true, ignoreCost: true } }])) });
  am.walk = async (n, x, y) => { await am.moves([[n, x, y]], 'walk'); await wait(250); };
  am.said = (re, since = 0) => game.messages.contents.slice(since).map(m => strip(m.content)).filter(t => re.test(t));
  am.elite = (more) => am.t('Ogre').actor.update({ ['flags.' + M + '.elite']: more });
  /* As the GM chooses it in the settings: what stands on the sheet goes with it */
  am.choose = async (key, value) => { const a = am.t('Ogre').actor; if (a.flags[M].elite[key] === value) return; await am.elite({ [key]: value }); await EliteItems.sync(a, key); await until(() => !am.combat() || !EliteTurns.tells(a) || EliteTurns.called(am.first()), 4000); };
  am.item = (id) => EliteItems.item(am.t('Ogre').actor, id);
  am.use = (id) => { const i = am.item(id); return i.activate([...i.actions.keys()][0], { skipRollDialog: true }); };
  am.fresh = async () => {
    const s = am.scene(), own = ['Ogre', 'Ann', 'Bob', 'Cat', 'Goblin'];
    for (const n of own) { const a = am.t(n).actor; for (const id of a.effects.map(e => e.id)) if (a.effects.has(id)) await a.effects.get(id).delete().catch(() => {}); }
    for (const [n, v] of [['Ann', 200], ['Bob', 200], ['Cat', 200], ['Ogre', 120], ['Goblin', 20]]) if (am.hp(n) !== v) await am.t(n).actor.update({ 'system.attributes.hp.value': v });
    await am.moves([['Ogre', 10, 8], ['Ann', 14, 8], ['Bob', 14, 11], ['Cat', 18, 9], ['Goblin', 9, 12]]);
    const extra = s.tokens.filter(t => !own.includes(t.name) || am.t(t.name) !== t).map(t => t.id); if (extra.length) await s.deleteEmbeddedDocuments('Token', extra);
    const c = am.first(); if (c) await c.update({ ['flags.' + M + '.grounds']: [], ['flags.' + M + '.lights']: [], ['flags.' + M + '.temper']: { last: am.t('Ann').id, hurt: [[am.t('Ann').id, 30], [am.t('Bob').id, 12]], ran: [], went: [], own: [], first: null } });
  };
  am.card = (m, sel) => document.querySelector('#chat [data-message-id="' + m.id + '"]')?.querySelector(sel ?? '.am-deed') ?? null;
  am.state = (m) => game.messages.get(m.id)?.flags[M].deed;
  /* One ability from its place on the field to the last word on its card */
  am.run = async (kind, id, { dice = 'fail', before = null, kept = null, answer = null } = {}) => {
    am.dice(dice); await am.fresh(); await am.choose('kind', kind); await am.elite({ who: 'last' });
    if (kept) await am.first().update({ ['flags.' + M + '.temper']: kept() });
    await before?.();
    await am.first().update({ ['flags.' + M + '.act']: { id, used: [], spot: DEEDS[id].marks ? { x: 1450, y: 850 } : null, done: false } });
    const m = await EliteCard.play(am.first(), id); if (!m) { am.dice(); return null; }
    await until(() => am.card(m), 3000);
    if (answer) await answer(m);
    if (!am.state(m).done) { am.card(m, '[data-am-deed="deal"]').click(); await until(() => am.state(m).done, 9000); }
    await wait(60); am.dice(); const s = am.state(m);
    return { m, rows: s.rows.map(r => r.name).join(), got: s.rows.map(r => strip(r.got)), said: strip(s.said), after: strip(s.after), parts: s.parts, text: strip(am.card(m)?.innerHTML) };
  };
  return true;
})()`;

const gm = await openBrowser({ port: 9485, gpu: true });
let player = null, made = null;
const ev = (code) => timed(gm, `(async () => { const am = window.am; ${code} })()`);
const pv = (code) => timed(player, `(async () => { const am = window.am; ${code} })()`);

try {
  if (!await enter(gm, USER)) throw new Error('the GM never got in');
  console.log(await timed(gm, `'a5e ' + game.system.version + ', a5e-mancer ' + game.modules.get('a5e-mancer').version`));
  await timed(gm, LIB);
  made = await ev(`
    const id = () => foundry.utils.randomID(), S = am.S;
    for (const u of game.users.filter(u => u.name === 'AM acts player')) await u.delete();
    for (const s of game.scenes.filter(s => s.name === 'AM acts check')) await s.delete();
    for (const a of game.actors.filter(a => /^AM acts /.test(a.name))) await a.delete();
    const player = await User.create({ name: 'AM acts player', role: CONST.USER_ROLES.PLAYER });
    const act = (name, rolls) => ({ [id()]: { name, default: true, activation: { type: 'action', cost: 1 }, rolls: Object.fromEntries(rolls.map(r => [id(), { default: true, label: '', ...r }])), prompts: {} } });
    const six = (n) => Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'cha'].map(k => [k, { value: k === 'str' ? n : 10 }]));
    const sword = { name: 'Sword', type: 'object', system: { objectType: 'weapon', equippedState: 2, actions: act('Hit', [{ type: 'attack', attackType: 'meleeWeaponAttack', ability: 'str', proficient: true }, { type: 'damage', formula: '1d8', damageType: 'slashing' }]) } };
    const plate = { name: 'Plate', type: 'object', system: { objectType: 'armor', armorCategory: 'heavy', equippedState: 2 } };
    const spell = { name: 'AM Word', type: 'spell', system: { level: 1, components: { vocalized: true }, actions: act('Cast', [{ type: 'damage', formula: '2d6', damageType: 'fire' }]) } };
    const hero = (n, items, own) => Actor.create({ name: 'AM acts ' + n, type: 'character', ownership: { default: 0, ...(own ? { [player.id]: 3 } : {}) }, prototypeToken: { actorLink: true, disposition: 1, name: n }, system: { attributes: { hp: { value: 200, baseMax: 200 } } }, items });
    /* Nobody small here: at the first wound a5e makes such a token 0.8 of a square */
    const foe = (n, cr, str, size, wide, hp, item) => Actor.create({ name: 'AM acts ' + n, type: 'npc', prototypeToken: { name: n, disposition: -1, width: wide, height: wide }, flags: { a5e: { disableRandomizedHP: true } }, system: { attributes: { hp: { value: hp, baseMax: hp } }, abilities: six(str), details: { cr, creatureTypes: ['giant'] }, traits: { size } }, items: [item] });
    const a = [await hero('Ann', [sword, plate], true), await hero('Bob', [sword], true), await hero('Cat', [spell], false),
      await foe('Ogre', 2, 19, 'lg', 2, 60, { name: 'Club', type: 'feature', system: { actions: act('Club', [{ type: 'attack', attackType: 'meleeWeaponAttack', ability: 'str' }, { type: 'damage', formula: '2d8 + @str.mod', damageType: 'bludgeoning' }]) } }),
      await foe('Goblin', 0.25, 8, 'med', 1, 20, { name: 'Knife', type: 'feature', system: { actions: act('Knife', [{ type: 'attack', attackType: 'meleeWeaponAttack', ability: 'dex' }, { type: 'damage', formula: '1d4 + 2', damageType: 'piercing' }]) } })];
    const scene = await Scene.create({ name: 'AM acts check', width: 3000, height: 2000, padding: 0, grid: { size: S, type: 1, distance: 5, units: 'ft' }, tokenVision: false, ownership: { default: 2 } });
    await scene.activate(); await am.until(() => canvas.ready && canvas.scene?.id === scene.id, 20000);
    if (game.paused) await game.togglePause(false, { broadcast: true });
    for (const [i, [x, y]] of [[14, 8], [14, 11], [18, 9], [10, 8], [9, 12]].entries()) await scene.createEmbeddedDocuments('Token', [{ ...(await a[i].getTokenDocument({ x: x * S, y: y * S, ...(i > 2 ? { actorLink: false } : {}) })).toObject() }]);
    return { player: player.id, scene: scene.id, actors: a.map(x => x.id) };`);
  const arriving = (async () => {
    player = await openBrowser({ port: 9486, gpu: true });
    if (!await enter(player, made.player)) throw new Error('the player never got in');
    await timed(player, LIB);
  })();
  arriving.catch(() => {});

  /* ── the fight begins ── */
  const start = await ev(`const s = am.scene(), c = await Combat.create({ scene: s.id, active: true });
    await c.createEmbeddedDocuments('Combatant', [['Ann', 20], ['Ogre', 15], ['Bob', 10], ['Cat', 5], ['Goblin', 14]].map(([n, i]) => ({ tokenId: am.t(n).id, sceneId: s.id, actorId: am.t(n).actorId, initiative: i })));
    await c.startCombat(); await am.wait(300); const plain = c.combatants.size, n = game.messages.size;
    await am.t('Ogre').actor.update({ 'system.details.elite': true }); await am.until(() => am.second()); await am.until(() => am.first().flags[am.M]?.act);
    const a = am.t('Ogre').actor, deeds = a.items.filter(i => i.flags[am.M]?.deed).sort((x, y) => x.sort - y.sort), kept = a.flags[am.M].elite, act = am.first().flags[am.M].act;
    return { plain, all: c.combatants.size, turns: c.turns.map(x => x.name + ' ' + x.initiative).join(), kept, act, list: deeds.map(i => i.type + ' ' + i.name).join(), text: am.strip(deeds[0].system.description), secret: am.strip(deeds[0].system.secretDescription), window: !!foundry.applications.instances.get('a5e-mancer-elite'), hp: am.hp('Ogre'), told: am.said(/Getting ready for its second turn/, n), title: am.EliteTies.say(act.id + '.name') };`);
  check(start.kept.kind === 'giant' && start.kept.who === 'last' && start.kept.strike === 'acts' && start.hp === 120, 'the skull: a giant, goes for whoever hurt it last, twice the hit points', start);
  check(start.list === 'maneuver Hurl a Body,maneuver Quake,maneuver Bury' && /its target/.test(start.text) && /DC .*saving throw/.test(start.text) && /^The party can answer: .*Step out from under its hand/.test(start.secret) && !start.window, 'three elite maneuvers on its sheet, with the figures, and for the GM how they are answered', start);
  check(start.turns === `Ann 20,Ogre 15,Goblin 14,Bob 10,Cat 5,Ogre: ${start.title} 4`, 'its second turn stands after half of the heroes, by its ability\'s name', start);
  check(start.told.length === 1 && start.told[0].startsWith(`${start.title} Getting ready for its second turn`), 'and the table is told what is coming', start);

  /* ── all forty-five ── */
  if (ONLY !== 'turns') {
    const deeds = [
      ['giant', 'hurl', `before: () => am.moves([['Bob', 12, 8]])`, `r.rows === 'Ann,Bob' && am.hp('Ann') === 194 && am.hp('Bob') === 194 && am.has('Bob', 'prone') && !am.has('Ann', 'prone') && am.feet('Ann', 'Bob') === 5`, 'throws the one beside it at its target'],
      ['giant', 'hurl', `dice: 'save'`, `r.rows === 'Ann' && /rock/.test(r.said) && am.hp('Ann') === 190`, 'with nobody near a rock; a save halves it'],
      ['giant', 'quake', `before: () => am.moves([['Ann', 14, 8, 10]])`, `r.rows === 'Bob' && am.hp('Bob') === 197 && am.has('Bob', 'prone') && am.hp('Ann') === 200`, 'half a hit and prone, not for one above the ground'],
      ['giant', 'quake', `before: async () => { am.wall = (await am.scene().createEmbeddedDocuments('Wall', [{ c: [1250, 950, 1250, 1400] }]))[0].id; await am.wait(200); }`, `r.rows === 'Ann' && am.hp('Ann') === 197 && am.hp('Bob') === 200`, 'and does not go through a wall', `await am.scene().deleteEmbeddedDocuments('Wall', [am.wall]);`],
      ['giant', 'bury', `before: () => am.moves([['Bob', 15, 9]])`, `r.rows === 'Ann,Bob' && am.ties('Ann') === 'buried' && am.has('Bob', 'restrained') && !am.ties('Cat') && /Dug out/.test(r.text)`, 'buries all within 10 feet of the target, and the card has the way out'],
      ['beast', 'scent', `before: () => am.t('Cat').actor.update({ 'system.attributes.hp.value': 40 })`, `r.rows === 'Cat' && am.feet('Ogre', 'Cat') === 5 && am.has('Cat', 'grappled') && am.hp('Cat') === 34`, 'leaps at whoever has the fewest hit points'],
      ['beast', 'run', `before: () => am.moves([['Bob', 13, 8]])`, `r.rows.split(',').sort().join() === 'Ann,Bob' && am.has('Ann', 'prone') && am.x('Ogre') > 1500`, 'straight through them all, to the far side'],
      ['beast', 'drag', ``, `r.rows === 'Ann' && am.feet('Ogre', 'Ann') === 5 && am.feet('Ann', 'Bob') > 25`, 'drags the target away from the others'],
      ['beast', 'drag', `dice: 'save', before: () => am.moves([['Bob', 14, 9]])`, `/with advantage/.test(game.messages.get(r.m.id).flags[am.M].deed.rows[0].mode === 1 ? 'with advantage' : '') && am.at('Ann') === '14,8'`, 'a friend right beside gives advantage'],
      ['monstrosity', 'gaze', `answer: async (m) => { [...am.card(m).querySelectorAll('[data-am-deed="away"]')][0].click(); await am.until(() => am.state(m).rows[0].answer); }`, `r.rows === 'Ann,Bob,Cat' && am.ties('Ann') === 'away' && am.ties('Bob') === 'frozen' && am.t('Bob').actor.system.attributes.movement.walk.distance === 0`, 'whoever looks cannot move, whoever looks away can'],
      ['monstrosity', 'bellow', `before: () => am.moves([['Bob', 14, 9]])`, `r.rows === 'Ann,Bob,Cat' && am.has('Cat', 'frightened') && am.hp('Cat') === 200 && game.messages.get(r.m.id).flags[am.M].deed.rows.map(x => x.mode).join() === '1,1,0'`, 'frightens; in pairs the save has advantage'],
      ['monstrosity', 'swallow', `before: () => am.moves([['Ann', 13, 8]])`, `r.rows === 'Ann' && am.ties('Ann') === 'swallow' && am.has('Ann', 'blinded') && am.at('Ann') === '10.5,8.5' && /12 or more/.test(r.got[0])`, 'swallows one within 10 feet, and says what gets them out'],
      ['dragon', 'wall', ``, `r.rows === 'Ann' && r.parts[0].type === 'fire' && am.grounds('fire')[0]?.until === 'second' && am.grounds('fire')[0].n === 3`, 'a burning line for a round'],
      ['dragon', 'gale', `before: async () => { am.wall = (await am.scene().createEmbeddedDocuments('Wall', [{ c: [1400, 500, 1400, 1100] }]))[0].id; await am.moves([['Ann', 12, 8], ['Bob', 9, 8]]); }`, `r.rows.split(',').sort().join() === 'Ann,Bob' && am.has('Ann', 'prone') && am.hp('Ann') === 194 && am.x('Ann') === 1300 && am.hp('Bob') === 200 && am.x('Bob') === 500`, 'thrown back 20 feet; hurt only against a wall', `await am.scene().deleteEmbeddedDocuments('Wall', [am.wall]);`],
      ['dragon', 'breath', `before: () => am.moves([['Bob', 15, 8]])`, `r.rows === 'Ann,Bob' && am.hp('Ann') === 191 && am.hp('Bob') === 191 && /shared equally by 2/.test(r.text)`, 'three hits, shared by those who stand together'],
      ['aberration', 'face', `before: () => am.moves([['Bob', 14, 9]])`, `r.rows === 'Ann' && /strike Bob/.test(r.got[0]) && /Strike Bob/.test(r.text)`, 'the target has to strike the nearest, with a button for it'],
      ['aberration', 'eye', `before: async () => { await am.moves([['Cat', 17, 8]]); await am.t('Cat').actor.toggleStatusEffect('concentration', { active: true }); }`, `r.rows.split(',').sort().join() === 'Ann,Cat' && !am.has('Cat', 'concentration') && am.EliteTies.grounds('null').length === 1`, 'a cone without magic; concentration in it ends'],
      ['aberration', 'mind', `before: () => am.moves([['Bob', 14, 10]])`, `r.rows === 'Ann,Bob' && am.hp('Ann') === 194 && am.hp('Cat') === 200`, 'hurts those closer than 15 feet to a friend'],
      ['demon', 'torment', `before: async () => { for (const s of ['poisoned', 'restrained']) await am.t('Ogre').actor.toggleStatusEffect(s, { active: true }); }`, `am.has('Ann', 'poisoned') && am.has('Ann', 'restrained') && !am.has('Ogre', 'poisoned') && !am.has('Ogre', 'restrained') && am.hp('Ann') === 194`, 'what was put on it jumps to the target'],
      ['demon', 'slaughter', `before: () => am.moves([['Ann', 12, 8], ['Goblin', 9, 10]])`, `r.rows.split(',').sort().join() === 'Ann,Goblin' && am.hp('Goblin') === 14`, 'everyone within 10 feet, its own too'],
      ['demon', 'maw', `before: () => am.moves([['Bob', 17, 8]])`, `r.rows === 'Ann,Bob,Cat' && am.feet('Ann', 'Bob') === 5 && am.feet('Ann', 'Cat') === 10 && am.hp('Bob') === 194`, 'drags them to the target'],
      ['devil', 'pays', ``, `r.rows === 'Ann,Bob' && am.hp('Ann') === 188 && am.hp('Bob') === 188`, 'no answer, and two pay'],
      ['devil', 'pays', `answer: async (m) => { [...am.card(m).querySelectorAll('[data-am-deed^="pay:"]')].find(b => /Cat/.test(b.textContent)).click(); await am.until(() => am.state(m).rows[0].answer); }`, `r.rows === 'Cat' && am.hp('Cat') === 188 && am.hp('Ann') === 200`, 'the one named pays alone'],
      ['devil', 'chain', ``, `r.rows === 'Ann,Bob' && am.ties('Ann') === 'chain' && am.ties('Bob') === 'chain' && am.hp('Ann') === 200`, 'chains the target to the nearest friend'],
      ['devil', 'reckoning', ``, `r.rows === 'Ann,Bob' && r.parts[0].type === 'fire' && am.hp('Bob') === 194 && am.hp('Cat') === 200`, 'everyone who has hurt it pays'],
      ['celestial', 'judgement', ``, `r.rows === 'Ann' && am.hp('Ann') === 170 && /30 radiant/.test(r.text)`, 'just as much as the one who hurt it the most'],
      ['celestial', 'arms', ``, `r.rows === 'Ann,Bob' && am.has('Ann', 'disarmed') && am.hp('Cat') === 200`, 'whoever holds a weapon drops it'],
      ['celestial', 'dawn', `before: () => am.moves([['Ann', 12, 8]])`, `r.rows === 'Bob,Cat' && am.hp('Ann') === 200 && am.hp('Cat') === 194`, 'burns all but those right beside it'],
      ['construct', 'motion', `kept: () => ({ last: am.t('Ann').id, went: [[am.t('Bob').id, 15]] })`, `r.rows === 'Bob'`, 'strikes whoever has moved'],
      ['construct', 'through', `before: () => am.moves([['Bob', 12, 8], ['Ann', 17, 8]])`, `r.rows === 'Bob' && am.x('Bob') === 1500 && am.hp('Ann') === 200`, 'the first in its way takes it and flies 15 feet'],
      ['construct', 'magnet', `before: () => am.moves([['Bob', 12, 9]])`, `r.rows.split(',').sort().join() === 'Ann,Bob' && am.feet('Ogre', 'Ann') === 5 && am.hp('Ann') === 194 && am.hp('Bob') === 194`, 'pulls steel in and crushes what is beside it'],
      ['elemental', 'eruption', ``, `r.rows === 'Ann' && am.grounds('fire')[0]?.until === 'fight'`, 'the marked place bursts and burns on'],
      ['elemental', 'arc', `before: () => am.moves([['Bob', 14, 10], ['Cat', 16, 10]])`, `r.rows.split(',').sort().join() === 'Ann,Bob,Cat' && r.rows.startsWith('Ann')`, 'jumps from one to the next'],
      ['elemental', 'torrent', `before: () => am.moves([['Bob', 16, 8]])`, `r.rows.split(',').sort().join() === 'Ann,Bob' && am.x('Ogre') > 2000 && am.feet('Ogre', 'Ann') === 5 && am.feet('Ogre', 'Bob') === 5`, 'carries them along to its end'],
      ['fey', 'trade', ``, `r.rows === 'Ann' && am.x('Ann') < 1200 && am.x('Ogre') >= 1300`, 'changes places with the target'],
      ['fey', 'dance', `before: () => am.moves([['Bob', 14, 9]])`, `r.rows === 'Ann,Bob' && am.has('Ann', 'incapacitated') && am.ties('Bob') === 'dance'`, 'the target dances, and those beside them'],
      ['fey', 'voice', ``, `am.ties('Ann') === 'voice'`, 'takes the voice'],
      ['humanoid', 'get', ``, `r.rows === 'Ann' && am.feet('Goblin', 'Ann') === 5 && /Goblin/.test(r.said) && am.hp('Ann') === 197 && r.parts[0].type === 'piercing'`, 'its people run up and strike'],
      ['humanoid', 'shield', ``, `am.ties('Ann') === 'shield' && am.has('Ann', 'grappled') && am.feet('Ogre', 'Ann') === 5`, 'takes the target as a shield'],
      ['humanoid', 'rest', `before: () => am.t('Ogre').actor.update({ 'system.attributes.hp.value': 50 })`, `r.rows === '' && am.hp('Ogre') === 80 && !/Damage/.test(r.text)`, 'nobody beside it: a quarter of its hit points back'],
      ['humanoid', 'rest', `before: async () => { await am.t('Ogre').actor.update({ 'system.attributes.hp.value': 50 }); await am.moves([['Ann', 12, 8]]); }`, `r.rows === 'Ann' && am.hp('Ogre') === 50 && am.hp('Ann') === 194`, 'somebody beside it: strikes them instead'],
      ['ooze', 'divide', ``, `am.hp('Ogre') === 60 && (() => { const t = am.scene().tokens.contents.at(-1), c = am.combat().combatants.find(x => x.token === t); return t !== am.t('Ogre') && t.actor.system.attributes.hp.value === 60 && t.actor.system.attributes.hp.max === 60 && !t.actor.system.details.elite && c && !am.EliteTurns.secondOf(c) && am.apart(t, am.t('Ann')) === 5; })()`, 'a second, ordinary one beside the target, with half'],
      ['ooze', 'acid', ``, `am.ties('Ann') === 'acid' && am.t('Ann').actor.system.attributes.ac.value === am.t('Cat').actor.system.attributes.ac.value - 2`, 'AC 2 lower'],
      ['ooze', 'slick', ``, `am.EliteTies.grounds('slick').length === 1`, 'slime round it'],
      ['plant', 'roots', `kept: () => ({ last: am.t('Ann').id, own: [[am.t('Ann').id, 5], [am.t('Bob').id, 20]] })`, `r.rows === 'Ann' && am.ties('Ann') === 'rooted' && am.has('Ann', 'restrained')`, 'holds whoever stood still'],
      ['plant', 'spores', ``, `am.ties('Ann') === 'spores'`, 'a cloud on the target'],
      ['plant', 'drink', `before: async () => { await am.t('Ogre').actor.update({ 'system.attributes.hp.value': 50 }); await am.t('Bob').actor.toggleStatusEffect('restrained', { active: true }); }`, `r.rows === 'Bob' && am.hp('Bob') === 194 && am.hp('Ogre') === 56`, 'feeds on whoever is held'],
      ['undead', 'rise', `before: () => am.t('Goblin').actor.update({ 'system.attributes.hp.value': 0 })`, `am.hp('Goblin') === 10 && /Goblin/.test(r.said) && !am.has('Goblin', 'dead')`, 'its fallen stands up'],
      ['undead', 'due', ``, `am.ties('Ann') === 'due'`, 'a debt on the target'],
      ['undead', 'lights', `before: async () => { am.lamp = (await am.scene().createEmbeddedDocuments('AmbientLight', [{ x: 1500, y: 1500, config: { dim: 20, bright: 10 } }]))[0].id; await am.t('Bob').update({ light: { dim: 20, bright: 10 } }); }`, `r.rows.split(',').sort().join() === 'Ann,Cat' && am.scene().lights.get(am.lamp).hidden && am.has('Ann', 'frightened') && am.hp('Bob') === 200`, 'lamps out; whoever holds a light is safe', `await am.t('Bob').update({ light: { dim: 0, bright: 0 } }); await am.scene().deleteEmbeddedDocuments('AmbientLight', [am.lamp]);`]
    ];
    /* What is expected, taken apart at its outer &&: a failure says which of it was not so */
    const apart = (s) => { const out = ['']; let deep = 0; for (let i = 0; i < s.length; i++) { if ('([{'.includes(s[i])) deep++; else if (')]}'.includes(s[i])) deep--; if (!deep && s.startsWith(' && ', i)) { out.push(''); i += 3; } else out[out.length - 1] += s[i]; } return out; };
    for (const [kind, id, options, expected, label, after = ''] of deeds) {
      if (DEEDS.length && !DEEDS.includes(id)) continue;
      const out = await ev(`try { const r = await am.run('${kind}', '${id}', { ${options} }); const not = r ? [${apart(expected).map(p => `[() => (${p}), ${J(p)}]`).join()}].filter(([f]) => !f()).map(([, p]) => p) : ['no card']; const ok = !not.length; const seen = r ? { not, rows: r.rows, got: r.got, said: r.said, after: r.after, parts: r.parts, text: r.text, at: ['Ogre', 'Ann', 'Bob', 'Cat', 'Goblin'].map(n => n + ' ' + am.at(n) + ' ' + am.hp(n)).join('; ') } : null; ${after} return { ok, seen }; } catch (err) { am.dice(); return { ok: false, seen: String(err.stack).slice(0, 500) }; }`);
      check(out.ok, `${kind}, ${id}: ${label}`, out.seen);
    }
    const all = await ev(`const list = Object.values(am.KINDS).flatMap(k => k.deeds); return { n: list.length, once: new Set(list).size, known: list.every(d => am.DEEDS[d]), words: list.every(d => ['name', 'rule', 'answer'].every(k => game.i18n.has('am.deed.' + d + '.' + k))) };`);
    if (!DEEDS.length) check(all.n === 45 && all.once === 45 && all.known && all.words && new Set(deeds.map(d => d[1])).size === 45, 'forty-five of them, none twice, each with its words, and all were done here', all);
  }

  /* ── what they leave behind ── */
  if (ONLY !== 'deeds') {
    await arriving;
    const to = (name) => `await (async () => { const c = am.combat(); for (let i = 0; i < 9 && (i === 0 || c.combatant?.name.replace(/:.*| \\(.*/, '') + (am.EliteTurns.isSecond(c.combatant) ? '2' : '') !== '${name}'); i++) { await c.nextTurn(); await am.wait(260); } await am.wait(420); })();`;
    const inside = await ev(`await am.run('monstrosity', 'swallow', { before: () => am.moves([['Ann', 13, 8]]) }); const a = am.hp('Ann'); ${to('Ann')} const acid = a - am.hp('Ann');
      const hit = async (n) => { await am.t('Ogre').actor.update({ 'system.attributes.hp.value': am.hp('Ogre') - n }); await am.wait(500); return am.ties('Ann'); };
      const soft = await hit(5); await am.wait(2600); const hard = await hit(12); return { acid, soft, hard, at: am.at('Ann'), beside: am.feet('Ogre', 'Ann'), blind: am.has('Ann', 'blinded') };`);
    check(inside.acid === 3 && inside.soft === 'swallow' && inside.hard === '' && inside.beside === 5 && !inside.blind && inside.at !== '10.5,8.5', 'swallowed: acid at the start of the turn, out beside it after one hard hit', inside);
    const chain = await ev(`await am.run('devil', 'chain'); await am.moves([['Bob', 14, 9]]); await am.wait(200); await am.walk('Ann', 15, 8); const near = [am.ties('Ann'), am.hp('Ann')]; await am.walk('Ann', 19, 6); await am.until(() => !am.ties('Bob')); await am.wait(300); return { near, after: [am.ties('Ann'), am.ties('Bob'), am.hp('Ann'), am.hp('Bob')] };`);
    check(J(chain.near) === '["chain",200]' && J(chain.after) === '["","",194,194]', 'chained: together nothing happens, apart it burns both and is gone', chain);
    const debt = await ev(`await am.run('undead', 'due'); await am.t('Ann').actor.update({ 'system.attributes.hp.value': 150 }); await am.t('Ogre').actor.update({ 'system.attributes.hp.value': 80 }); await am.wait(200);
      await am.t('Ann').actor.applyHealing(10, 'healing'); await am.until(() => !am.ties('Ann')); await am.wait(200); const paid = [am.hp('Ann'), am.hp('Ogre')]; await am.t('Ann').actor.applyHealing(10, 'healing'); await am.wait(200); return { paid, then: am.hp('Ann') };`);
    check(J(debt.paid) === '[150,90]' && debt.then === 160, 'the debt: one healing goes to it, the next to its owner', debt);
    const shield = await ev(`await am.run('humanoid', 'shield'); const hp = am.hp('Ann'); await am.t('Ogre').actor.applyDamage(20, 'slashing'); await am.until(() => am.hp('Ann') < hp); await am.wait(200); const half = [120 - am.hp('Ogre'), hp - am.hp('Ann')]; await am.moves([['Ann', 18, 4]]); await am.until(() => !am.ties('Ann')); return { half, after: am.ties('Ann'), grappled: am.has('Ann', 'grappled') };`);
    check(J(shield.half) === '[10,10]' && shield.after === '' && !shield.grappled, 'the living shield takes half, until torn away', shield);
    const slime = await ev(`await am.run('ooze', 'slick'); await am.moves([['Ann', 13, 8]]); await am.wait(150); await am.walk('Ann', 13, 6); const slow = am.has('Ann', 'prone'); await am.walk('Ann', 11, 5); await am.until(() => am.has('Ann', 'prone'), 2500); const fast = am.has('Ann', 'prone'); await am.moves([['Goblin', 9, 6]]); await am.walk('Goblin', 14, 6); return { slow, fast, own: am.has('Goblin', 'prone') };`);
    check(!slime.slow && slime.fast && !slime.own, 'slime: 10 feet are safe, 20 are not, and its own side knows it', slime);
    const fire = await ev(`await am.run('dragon', 'wall'); const its = am.hp('Ogre'); ${to('Bob')} const a = am.hp('Bob'); await am.walk('Bob', 14, 6); await am.until(() => am.hp('Bob') < a, 2500); const walked = a - am.hp('Bob'); await am.moves([['Cat', 13, 8]]); await am.wait(200); const c = am.hp('Cat'); ${to('Cat')} const began = c - am.hp('Cat');
      ${to('Ogre2')} return { walked, began, left: am.grounds('fire').length, own: its - am.hp('Ogre') };`);
    check(fire.walked === 3 && fire.began === 3 && fire.left === 0 && fire.own === 0, 'fire on the ground: walked through or begun in, half a hit, but not for the one whose fire it is; out by its next second turn', fire);
    const hush = await ev(`await am.run('fey', 'voice'); const n = game.messages.size, spell = am.t('Cat').actor.items.getName('AM Word'); await am.EliteTies.put(am.t('Cat').actor, am.t('Ogre'), 'voice'); await spell.activate([...spell.actions.keys()][0], { skipRollDialog: true }); await am.until(() => am.said(/no voice/, n).length, 3000);
      const mute = am.said(/no voice/, n).length; await am.run('aberration', 'eye', { before: () => am.moves([['Cat', 17, 8]]) }); const k = game.messages.size; await spell.activate([...spell.actions.keys()][0], { skipRollDialog: true }); await am.until(() => am.said(/No magic works/, k).length, 3000); return { mute, dead: am.said(/No magic works/, k).length };`);
    check(hush.mute === 1 && hush.dead === 1, 'a spell without a voice, or where no magic works: said at once', hush);
    const cloud = await ev(`await am.run('plant', 'spores', { before: () => am.moves([['Bob', 14, 9]]) }); ${to('Bob')} await am.until(() => am.has('Bob', 'poisoned'), 2500); return [am.has('Bob', 'poisoned'), am.has('Cat', 'poisoned')];`);
    check(J(cloud) === '[true,false]', 'spores: whoever starts a turn beside the carrier is poisoned', cloud);
    const away = await ev(`await am.fresh(); await am.EliteTies.put(am.t('Ann').actor, am.t('Ogre'), 'away', { lasts: 'next' }); const o = am.t('Ann').actor.system.rolls.attack.meleeWeaponAttack.outgoing, look = (n) => { canvas.tokens.setTargets(n ? [am.t(n).id] : []); return o.rollMode; }; return [look('Ogre'), look('Goblin'), look(null)];`);
    check(J(away) === '[-1,0,0]', 'looking away: disadvantage against it and nobody else', away);
    const dug = await ev(`await am.run('giant', 'bury'); const n = game.messages.size; ${to('Ann')} const note = game.messages.contents.findLast(m => m.flags?.[am.M]?.tieNote); return { note: note ? am.strip(note.content) : null, id: note?.id, still: am.ties('Ann') };`);
    const freed = await pv(`await am.until(() => document.querySelector('#chat [data-message-id="${dug.id}"] [data-am-tie]'), 4000); document.querySelector('#chat [data-message-id="${dug.id}"] [data-am-tie]').click(); await am.until(() => !am.ties('Ann'), 4000); return [am.ties('Ann'), am.has('Ann', 'restrained'), am.said(/is dug out/).length];`);
    check(/buried: restrained until somebody digs/.test(dug.note ?? '') && J(freed) === '["",false,1]', 'buried: said at the start of the turn, and the player presses the way out', [dug, freed]);

    /* ── turns ── */
    const told = await ev(`await am.fresh(); await am.elite({ kind: 'giant', who: 'last' }); await am.first().update({ ['flags.' + am.M + '.act']: { id: 'quake', used: [], spot: null, done: false } }); ${to('Ogre')} ${to('Ogre2')} const n = game.messages.size; const w = game.messages.contents.findLast(m => m.flags?.[am.M]?.eliteTurn);
      return { id: w?.id, name: am.second().name, whisper: w?.whisper.length, text: am.strip(w?.content), chips: [...document.querySelectorAll('#chat [data-message-id="' + w?.id + '"] [data-am-act]')].map(b => b.dataset.amAct), ready: am.EliteTemper.ready(am.first()), act: am.first().flags[am.M].act };`);
    check(told.whisper > 0 && /^Second turn It goes for Ann/.test(told.text) && told.chips.length === 3, 'on its second turn the GM has its three abilities to press', told);
    await ev(`am.dice('fail'); await am.moves([['Bob', 12, 8]]); return 1;`);
    const pressed = await ev(`const b = document.querySelector('#chat [data-message-id="${told.id}"] [data-am-act="hurl"]'); const seen = new Set(game.messages.keys()); b.click(); const m = await am.until(() => game.messages.contents.findLast(m => m.flags?.[am.M]?.deed && !m.flags[am.M].deed.done && !seen.has(m.id))); await am.wait(300); return { id: m?.id, public: m?.whisper.length === 0, swept: !game.messages.contents.some(x => x.flags?.[am.M]?.eliteTurn), act: am.first().flags[am.M].act, rows: m?.flags[am.M].deed.rows.map(r => r.name).join() };`);
    check(pressed.public && pressed.swept && pressed.act.done && pressed.act.used.includes('hurl') && pressed.rows === 'Ann,Bob', 'pressed: the card is there for everyone, and that ability is used', pressed);
    const saved = await pv(`am.dice('save'); const card = await am.until(() => document.querySelector('#chat [data-message-id="${pressed.id}"] .am-deed')); const buttons = [...card.querySelectorAll('button[data-am-deed]')].map(b => b.dataset.amDeed).join(); card.querySelector('li[data-am-deed="save"]').click();
      const win = await am.until(() => [...document.querySelectorAll('dialog, .application, .app')].find(w => /saving throw/i.test(w.innerText) && [...w.querySelectorAll('button.a5e-button')].some(b => /saving throw/i.test(b.innerText)) && !w.closest('#chat')), 5000); const go = win && [...win.querySelectorAll('button.a5e-button')].find(b => /saving throw/i.test(b.innerText)); go?.click();
      await am.until(() => game.messages.get('${pressed.id}').flags[am.M].deed.rows[0].save, 6000); am.dice(); return { buttons, dialog: !!win, row: game.messages.get('${pressed.id}').flags[am.M].deed.rows[0] };`);
    check(saved.buttons === 'save,save' && saved.dialog && saved.row.save?.passed === true, 'the player has a button for each of their own and none of the GM\'s; the whole row can be pressed, and the save goes onto the card', saved);
    const dealt = await ev(`am.dice('fail'); const m = game.messages.get('${pressed.id}'), h = [am.hp('Ann'), am.hp('Bob')]; am.card(m, '[data-am-deed="deal"]').click(); await am.until(() => am.state(m).done, 9000); am.dice(); return { took: [h[0] - am.hp('Ann'), h[1] - am.hp('Bob')], rows: am.state(m).rows.map(r => r.save) };`);
    check(dealt.rows[0].passed && !dealt.rows[1].passed && dealt.took[0] === Math.floor(dealt.took[1] / 2), 'the GM deals it: the saved one takes half, the other is rolled for', dealt);
    const next = await ev(`const used = ['hurl'], names = []; for (let i = 0; i < 2; i++) { ${to('Ann')} const a = am.first().flags[am.M].act; used.push(a.id); names.push(am.second().name === 'Ogre: ' + am.EliteTies.say(a.id + '.name') && am.said(new RegExp('^' + am.EliteTies.say(a.id + '.name') + ' Getting ready')).length > 0); ${to('Ogre2')} am.dice('fail'); const seen = new Set(game.messages.keys()); document.querySelector('#chat [data-message-id="' + game.messages.contents.findLast(m => m.flags?.[am.M]?.eliteTurn).id + '"] [data-am-act="' + a.id + '"]').click(); const m = await am.until(() => game.messages.contents.findLast(m => m.flags?.[am.M]?.deed && !m.flags[am.M].deed.done && !seen.has(m.id)), 4000); if (m) { am.card(m, '[data-am-deed="deal"]').click(); await am.until(() => am.state(m).done, 9000); } am.dice(); }
      ${to('Ann')} return { seen: used, names, then: am.first().flags[am.M].act };`);
    check(new Set(next.seen).size === 3 && next.names.every(Boolean) && next.then.used.length === 0 && next.then.id !== next.seen[2], 'three rounds, three different abilities, each told and in the order of turns; then from the beginning', next);

    const swap = await ev(`const m = game.messages.contents.findLast(m => m.flags?.[am.M]?.eliteReady), at = document.querySelector('#chat [data-message-id="' + m.id + '"]'), was = m.flags[am.M].eliteReady.id, gm = am.strip(at.querySelector('.am-elite-gm')?.innerHTML), b = at.querySelector('.am-elite-gm [data-am-act]'), id = b.dataset.amAct; b.click();
      await am.until(() => am.EliteTemper.ready(am.first()) === id && !game.messages.has(m.id)); await am.wait(300); return { was, id, gm, name: am.second().name, title: am.EliteTies.say(id + '.name'), said: am.said(/Getting ready/).at(-1), boxes: document.querySelectorAll('#chat .am-elite-gm').length };`);
    const hears = await pv(`const m = game.messages.contents.findLast(m => m.flags?.[am.M]?.eliteReady); return { text: am.strip(m.content), gm: !!document.querySelector('#chat .am-elite-gm'), turn: am.second().name };`);
    check(swap.id !== swap.was && /Only you see this/.test(swap.gm) && swap.name === `Ogre: ${swap.title}` && swap.said.includes(swap.title) && swap.boxes === 1, 'the GM puts another in its place: told anew, the old word taken back, and nothing to press on what is past', swap);
    check(hears.text.includes(swap.title) && !hears.gm && hears.turn === swap.name, 'the player hears what it does, and not how it is answered', hears);

    /* ── from its sheet ── */
    const sheet = await ev(`await am.fresh(); await am.moves([['Bob', 12, 8]]); ${to('Ogre2')} am.dice('fail'); const seen = new Set(game.messages.keys()); await am.use('quake'); await am.wait(400);
      const made = game.messages.contents.filter(m => !seen.has(m.id)), m = made.find(m => m.flags?.[am.M]?.deed); am.dice(); return { made: made.map(m => m.type + ' ' + Object.keys(m.flags?.[am.M] ?? {})), title: am.strip(m?.content).slice(0, 5), used: am.first().flags[am.M].act.used, done: am.first().flags[am.M].act.done, rows: m?.flags[am.M].deed.rows.map(r => r.name).sort().join() };`);
    check(J(sheet.made) === '["base deed"]' && sheet.title === 'Quake' && sheet.done && sheet.rows === 'Ann,Bob', 'used from its sheet on its second turn: the same card, and none of a5e\'s beside it', sheet);
    const early = await ev(`${to('Ogre')} await am.wait(300); const ready = am.EliteTemper.ready(am.first()), other = am.EliteTemper.deeds(am.t('Ogre').actor).find(d => d !== ready); am.dice('fail'); const m = await am.use(other); am.dice(); await am.wait(300); return { ready, other, card: !!m, still: am.EliteTemper.ready(am.first()), used: am.first().flags[am.M].act.used };`);
    check(early.card && early.still === early.ready && early.used.includes(early.other), 'used on its first turn, another than the table was told of: that one is still to come', early);
    const edited = await ev(`const a = am.t('Ogre').actor, q = am.item('quake'), [id, x] = Object.entries(q._source.system.actions)[0], at = 'system.actions.' + id, p = at + '.prompts.' + Object.keys(x.prompts)[0], r = at + '.rolls.' + Object.keys(x.rolls)[0], was = q.toObject();
      await q.update({ name: 'Stomp', 'system.description': '<p>It stomps on <strong>its target</strong> & all about.</p>', [p + '.saveDC.bonus']: '17', [p + '.ability']: 'con', [r + '.formula']: '10', [r + '.damageType']: 'fire' });
      const out = await am.run('giant', 'quake'), state = am.state(out.m), name = am.EliteItems.name(a, 'quake'); await q.delete(); await a.createEmbeddedDocuments('Item', [was]); return { name, text: out.text, content: am.strip(out.m.content), dc: state.dc, save: state.save, parts: state.parts, ann: am.hp('Ann') };`);
    check(edited.name === 'Stomp' && /^Stomp It stomps on Ann (&amp;|&) all about\.$/.test(edited.content) && edited.dc === 17 && edited.save === 'con' && J(edited.parts) === '[{"type":"fire","n":10}]' && edited.ann === 190, 'renamed, with another save, damage and words on the sheet: so it is played', edited);
    const fewer = await ev(`const a = am.t('Ogre').actor, bury = am.item('bury').toObject(), n = game.messages.size; await am.first().update({ ['flags.' + am.M + '.act']: { id: 'bury', used: [], spot: null, done: false } }); await am.wait(300); await am.item('bury').delete(); await am.until(() => { const id = am.first().flags[am.M].act.id; return id !== 'bury' && am.second()?.name === 'Ogre: ' + am.EliteTies.say(id + '.name'); });
      const two = am.EliteTemper.deeds(a), id = am.first().flags[am.M].act.id, said = am.said(/Getting ready/, n).at(-1); await am.item('quake').update({ name: 'Stomp' }); await am.first().update({ ['flags.' + am.M + '.act']: { id: 'quake', used: [], spot: null, done: false } }); await am.until(() => am.second()?.name === 'Ogre: Stomp', 3000); const renamed = am.second().name; await am.item('quake').update({ name: 'Quake' });
      await a.createEmbeddedDocuments('Item', [bury, { name: 'Gaze', type: 'maneuver', flags: { [am.M]: { eliteItem: 'deed', deed: 'gaze' } } }]); await am.wait(300); const four = am.EliteTemper.deeds(a); await am.item('gaze').delete(); return { two, id, said, renamed, four };`);
    check(J(fewer.two) === '["hurl","quake"]' && ['hurl', 'quake'].includes(fewer.id) && fewer.said?.startsWith(fewer.id === 'hurl' ? 'Hurl' : 'Quake') && fewer.renamed === 'Ogre: Stomp' && fewer.four.length === 4 && fewer.four.includes('gaze'), 'deleted: another is got ready in its place; renamed: the order of turns says so; a fourth dragged over counts', fewer);

    /* ── a legendary one ── */
    const crown = await ev(`await am.fresh(); await am.choose('kind', 'dragon'); await am.first().update({ ['flags.' + am.M + '.act']: { id: 'gale', used: ['gale'], spot: null, done: true } }); await am.choose('strike', 'legendary'); await am.until(() => !am.second()); const n = game.messages.size; ${to('Ogre')} await am.until(() => am.said(/legendary action/, n).length, 3000);
      const cost = Object.values(am.item('wall')._source.system.actions)[0].activation, said = am.said(/Getting ready for a legendary action/, n).length, whisper = game.messages.contents.filter(m => m.flags?.[am.M]?.eliteTurn).length;
      return { second: !!am.second(), cost: cost.type + ' ' + cost.cost, said, whisper, name: am.first().name, elsewhere: am.combat().turns.map(t => t.name).join() };`);
    check(!crown.second && crown.cost === 'legendaryAction 2' && crown.said === 1 && !crown.whisper && crown.elsewhere === 'Ann,Ogre,Goblin,Bob,Cat', 'legendary: no second turn, and on its own turn the table is told what it does as a legendary action', crown);
    const now = await ev(`${to('Bob')} const m0 = game.messages.contents.findLast(m => m.flags?.[am.M]?.eliteReady), was = m0.flags[am.M].eliteReady.id;
      /* The GM would rather have the wall: put in its place, then used */
      if (was !== 'wall') { document.querySelector('#chat [data-message-id="' + m0.id + '"] .am-elite-gm [data-am-act="wall"]').click(); await am.until(() => am.EliteTemper.ready(am.first()) === 'wall' && !game.messages.has(m0.id), 4000); await am.wait(300); }
      const m1 = game.messages.contents.findLast(m => m.flags?.[am.M]?.eliteReady), press = document.querySelector('#chat [data-message-id="' + m1.id + '"] [data-am-now]'), label = am.strip(press?.innerHTML); am.dice('fail'); const seen = new Set(game.messages.keys()); press?.click();
      const m = await am.until(() => game.messages.contents.find(m => m.flags?.[am.M]?.deed && !seen.has(m.id)), 4000); if (m) { await am.until(() => am.card(m)); am.card(m, '[data-am-deed="deal"]')?.click(); await am.until(() => am.state(m).done, 6000); } am.dice(); const burns = am.grounds('fire').length, again = document.querySelectorAll('#chat [data-am-now]').length;
      ${to('Cat')} ${to('Ann')} ${to('Ogre')} const later = am.grounds('fire').length, next = am.EliteTemper.ready(am.first()); ${to('Goblin')} const last = am.grounds('fire').length; ${to('Bob')} await am.until(() => !am.grounds('fire').length, 2500); return { label, card: !!m, burns, again, later, last, over: am.grounds('fire').length, next };`);
    check(now.label === 'Use it now' && now.card && now.burns === 1 && now.again === 0, 'one press in another\'s turn and it is done', now);
    check(now.later === 1 && now.last === 1 && now.over === 0 && ['gale', 'breath'].includes(now.next), 'what it leaves lasts a round, until the turn it was used in comes again; the next is got ready on its own turn', now);
    await ev(`await am.choose('strike', 'acts'); await am.choose('kind', 'giant'); await am.until(() => am.second()); return 1;`);

    const count = await ev(`const a = am.t('Ogre').actor; await am.fresh(); ${to('Ogre')} const r = am.combat().combatant.flags.a5e?.roundOfLastTurn ?? null; await a.toggleStatusEffect('poisoned', { active: true }); const e = a.effects.find(x => x.statuses.has('poisoned')); await e.update({ duration: { value: 1, units: 'rounds', expiry: 'turnStart' }, start: { ...e.start, combatant: am.first().id, round: am.combat().round, turn: am.combat().turn } }); ${to('Ogre2')} const during = am.has('Ogre', 'poisoned'); const hurt = am.first().flags[am.M].temper; ${to('Ogre')} await am.until(() => !am.has('Ogre', 'poisoned'), 2500); return { during, after: am.has('Ogre', 'poisoned') };`);
    check(count.during && !count.after, 'a round is a round to its conditions: they end on its first turn, not on the second', count);

    const places = await ev(`const c = am.combat(); await am.second().update({ initiative: 17 }); ${to('Ann')} await am.wait(300); const hand = am.second().initiative; await am.second().update({ initiative: null }); await am.until(() => am.second().initiative !== null); const back = am.second().initiative;
      const bob = c.combatants.find(x => x.name === 'Bob'); await bob.update({ initiative: 1 }); const same = am.second().initiative; ${to('Ann')} await am.wait(300); const anew = am.second().initiative; await bob.update({ initiative: 10 }); ${to('Ann')} await am.wait(200); return { hand, back, same, anew, end: am.second().initiative };`);
    check(places.hand === 17 && places.back === 4 && places.same === 4 && places.anew === 0 && places.end === 4, 'its place: by hand it stays, otherwise it is found anew at the start of a round', places);

    const ways = await ev(`const s = () => am.second()?.name ?? null, out = []; for (const w of ['twice', 'half', 'acts']) { await am.elite({ strike: w }); await am.wait(500); out.push(s()); } return out;`);
    check(ways[0] === 'Ogre (second turn)' && ways[1] === null && /^Ogre: /.test(ways[2]), 'two ordinary turns, one with more damage, or the abilities: changed in the middle of the fight', ways);

    const taken = await ev(`await am.run('undead', 'lights', { before: async () => { am.lamp = (await am.scene().createEmbeddedDocuments('AmbientLight', [{ x: 1500, y: 1500, config: { dim: 20, bright: 10 } }]))[0].id; } }); await am.EliteTies.put(am.t('Bob').actor, am.t('Ogre'), 'dance', { statuses: ['incapacitated'] });
      const dark = am.scene().lights.get(am.lamp).hidden, held = am.ties('Bob'), c = am.combat(); await am.first().delete(); await am.until(() => !am.scene().lights.get(am.lamp).hidden && !am.ties('Bob')); const after = [am.scene().lights.get(am.lamp).hidden, am.ties('Bob'), c.combatants.filter(x => x.token?.name === 'Ogre').length];
      await c.createEmbeddedDocuments('Combatant', [{ tokenId: am.t('Ogre').id, sceneId: am.scene().id, actorId: am.t('Ogre').actorId, initiative: 15 }]); await am.until(() => am.second()); await am.scene().deleteEmbeddedDocuments('AmbientLight', [am.lamp]); return { dark, held, after, again: am.second()?.initiative ?? null };`);
    check(taken.dark && taken.held === 'dance' && J(taken.after) === '[false,"",0]' && taken.again === 4, 'taken out of the encounter: the lamps burn, whom it held is free, its second turn is gone; put back, it has one', taken);

    /* ── the map ── */
    const drawn = `canvas.interface.grid.children.filter(c => c instanceof PIXI.Graphics && c.eventMode === 'none' && !c.name).reduce((n, g) => n + g.geometry.graphicsData.length, 0)`;
    const map = await ev(`await am.fresh(); await am.elite({ kind: 'giant', who: '' }); await am.first().update({ ['flags.' + am.M + '.act']: { id: 'quake', used: [], spot: null, done: false } }); await am.wait(500); const zone = ${drawn}; await am.first().update({ ['flags.' + am.M + '.act.done']: true }); await am.wait(400); const none = ${drawn}; await am.first().update({ ['flags.' + am.M + '.act.done']: false }); await am.elite({ who: 'last' }); await am.wait(400); return { zone, none };`);
    const theirs = await pv(`await am.until(() => canvas.ready && canvas.scene?.id === am.scene()?.id, 15000); await am.wait(500); return ${drawn};`);
    const hidden = [await ev(`await am.t('Ogre').update({ hidden: true }); await am.wait(500); return 1;`), await pv(`await am.wait(400); return ${drawn};`), await ev(`await am.t('Ogre').update({ hidden: false }); await am.wait(400); return am.second() ? 1 : 0;`)];
    check(map.zone > 0 && map.none === 0 && theirs > 0 && hidden[1] === 0, 'the zone of what is coming is on the map for all, and not of a creature kept hidden', [map, theirs, hidden]);

    /* ── the end ── */
    const fell = await ev(`await am.run('giant', 'bury'); await am.EliteTies.put(am.t('Bob').actor, am.t('Ogre'), 'dance', { statuses: ['incapacitated'] }); await am.EliteTies.put(am.t('Cat').actor, am.t('Ogre'), 'spores', { until: 'second' });
      await am.t('Ogre').actor.update({ 'system.attributes.hp.value': 0 }); await am.until(() => !am.second()); await am.until(() => !am.ties('Bob')); await am.wait(300); return { second: !!am.second(), ties: ['Ann', 'Bob', 'Cat'].map(am.ties) };`);
    check(!fell.second && J(fell.ties) === '["buried","",""]', 'it falls: no second turn, what it held lets go, the buried are still buried', fell);
    const over = await ev(`await am.t('Ogre').actor.update({ 'system.attributes.hp.value': 120 }); await am.until(() => am.second(), 3000); const up = !!am.second(); await am.run('undead', 'lights', { before: async () => { am.lamp = (await am.scene().createEmbeddedDocuments('AmbientLight', [{ x: 1500, y: 1500, config: { dim: 20, bright: 10 } }]))[0].id; } }); const out = am.scene().lights.get(am.lamp).hidden; await am.EliteTies.put(am.t('Ann').actor, am.t('Ogre'), 'buried', { statuses: ['restrained'] });
      await am.combat().delete(); await am.until(() => !am.scene().lights.get(am.lamp).hidden); await am.wait(500); return { up, out, lit: !am.scene().lights.get(am.lamp).hidden, ties: ['Ann', 'Bob', 'Cat'].map(am.ties), notes: game.messages.contents.filter(m => m.flags?.[am.M]?.eliteTurn || m.flags?.[am.M]?.tieNote).length, drawn: ${drawn} };`);
    const plainly = await ev(`const a = am.t('Ogre').actor, seen = new Set(game.messages.keys()); await am.choose('kind', 'giant'); await am.use('quake'); const m = await am.until(() => game.messages.contents.find(m => !seen.has(m.id)), 5000); await am.wait(400); const r = { type: m?.type, item: m?.system?.itemId === am.item('quake').uuid, deed: !!m?.flags?.[am.M]?.deed, rolls: (m?.system?.rollData ?? []).map(r => r.type).join(), prompts: (m?.system?.prompts ?? []).length }; await m?.delete(); return r;`);
    check(plainly.type === 'item' && plainly.item && !plainly.deed && plainly.rolls === 'damage' && plainly.prompts === 1, 'with no fight on: a5e\'s own card of it, with its damage and its save', plainly);
    check(over.up && over.out && over.lit && J(over.ties) === '["","",""]' && over.notes === 0 && over.drawn === 0, 'the fight over: nothing is left on anybody or on the map, and the lamps burn', over);
  }
} catch (err) {
  failures++;
  console.log('  FAIL  the check stopped: ' + err.message.slice(0, 600));
} finally {
  if (made) try {
    await timed(gm, `(async () => { const m = ${J(made)}, wait = (ms) => new Promise(r => setTimeout(r, ms)); window.am?.dice();
      for (const c of game.combats.filter(c => c.scene?.id === m.scene)) await c.delete();
      await foundry.applications.instances.get('a5e-mancer-elite')?.close();
      const other = game.scenes.find(s => s.id !== m.scene); if (other) await other.activate(); await wait(1200);
      await game.scenes.get(m.scene)?.delete(); for (const a of m.actors) await game.actors.get(a)?.delete(); await game.users.get(m.player)?.delete();
      const old = game.messages.contents.slice(-400).filter(x => /\\b(Ogre|Goblin|Ann|Bob|Cat)\\b/.test((x.speaker?.alias ?? '') + ' ' + (x.system?.actorName ?? ''))).map(x => x.id); if (old.length) await ChatMessage.deleteDocuments(old); return true; })()`, 60000);
  } catch (err) { console.log('  the clearing up: ' + err.message.slice(0, 200)); }
  const bad = [...new Set([...gm.console, ...(player?.console ?? [])].filter(l => /a5e-mancer|elite/i.test(l) && /error|warn/i.test(l)))];
  if (bad.length) console.log('console:\n' + bad.slice(0, 12).map(l => '  ' + l.slice(0, 400)).join('\n'));
  await gm.close();
  await player?.close();
}
console.log(`\n${passes} passed${failures ? `, ${failures} FAILED` : ''}`);
process.exit(failures ? 1 : 0);
