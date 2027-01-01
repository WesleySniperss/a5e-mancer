/* The skull that makes any monster an elite, and whom an elite goes for, in
 * real Foundry with a GM and a player (Elite, EliteTemper, EliteTurns, EliteMap,
 * EliteLook, EliteDialog, EliteItems, 2026-12-28). What its elite maneuvers do
 * on its second turn is in eliteacts.mjs.
 *
 * "I want that skull button on every NPC, and pressing it to turn any enemy
 * that is not an elite into one" (the user, 2026-12-28), on top of the temper
 * they had just been shown: one rule, said aloud, for whom it goes for.
 *   - pressed on a5e's sheet and on ours: twice the hit points with the wounds
 *     in proportion, twice the XP, two turns; pressed again the monster is to the
 *     letter what it was;
 *   - what it has been given stands on its sheet and in no window ("these abilities
 *     have to be on the character sheet", 2026-12-31): the three elite maneuvers of
 *     its kind, whom it goes for and Elite Recovery, in a red group with a heading
 *     of its own; the settings only for whoever asks for them;
 *   - an elite of 2.99.16 to 2.99.18 gets them too, once: what the GM has deleted
 *     since does not come back;
 *   - one with less than half left gets half of its hit points back, a fallen
 *     one rises, and pressed again it has what it had (asked 2026-12-29);
 *   - its token burns: one picture on every client that sees it, a burst as it
 *     turns and nothing of that a moment later, nothing drawn on a still map;
 *   - a token of its own is turned alone; the one in the sidebar takes along
 *     its tokens, those with hit points of their own too, but not one whose
 *     skull was pressed itself; a new token's rolled hit points are doubled;
 *   - an elite of the book is never doubled, off and on again, and fights as it is
 *     printed until the GM chooses otherwise, but has its maneuvers too; a legendary
 *     creature has them as legendary actions;
 *   - half as much damage again, or double once bloodied, on a real card;
 *   - in a fight: last, most, alone, moved, the nearest; hit points typed by hand
 *     are the current turn's, a card's button its own creature's;
 *   - a blow made for it up to 2.99.17 is taken away when its fight starts;
 *   - the legendary answer comes once, at the end of the turn it was hurt in, its
 *     main attack one press away;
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
    try { if (await b.evaluate('!!(window.game && game.ready && globalThis.a5eMancer && (canvas?.ready || !game.scenes.active))')) return true; } catch {}
  }
  return false;
}
const timed = (b, expr, ms = 180000) => Promise.race([b.evaluate(expr),
  new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer: ' + expr.trim().slice(0, 70))), ms))]);

const LIB = `(async () => {
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 8000) => { const t = Date.now(); let v; while (!(v = await f()) && Date.now() - t < ms) await wait(40); return v; };
  const base = '/modules/a5e-mancer/scripts/utils/';
  const [{ Elite }, { EliteTemper }, { EliteTurns }, { QuietCanvas }, { EliteItems }] = await Promise.all(['elite.js', 'eliteTemper.js', 'eliteTurns.js', 'quietCanvas.js', 'eliteItems.js'].map(f => import(base + f)));
  const M = 'a5e-mancer', strip = (h) => String(h ?? '').replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim();
  const el = window.el = { wait, until, strip, M, Elite, EliteTemper, EliteTurns, QuietCanvas, EliteItems };
  /* What this module has given it, and how many */
  el.own = (a) => a.items.filter(i => i.flags?.[M]?.eliteItem);
  el.given = (a) => el.own(a).map(i => i.name).sort().join();
  el.says = (a) => strip(a.items.find(i => i.flags?.[M]?.eliteItem === 'temper')?.system.description);
  el.settings = () => foundry.applications.instances.get('a5e-mancer-elite');
  el.scene = () => game.scenes.getName('AM elite check');
  el.token = (n) => el.scene().tokens.getName(n);
  el.combat = () => game.combats.find(c => c.scene?.id === el.scene().id);
  el.e = () => EliteTemper.read(el.combat().combatants.find(c => c.token?.name === 'Ogre'));
  el.mark = () => { const e = el.e(); return e ? EliteTemper.mark(e)?.name ?? null : null; };
  el.hp = (a) => [a.system.attributes.hp.value, a.system.attributes.hp.max];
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
  const GIVEN = 'Bury,Elite Recovery,Goes for Whoever Hurt It Last,Hurl a Body,Quake', ALL = GIVEN.split(',').length;
  const PRESS = `const a = game.actors.get('${made.ogre}');
    const plain = () => { const o = a.toObject(); delete o._stats; delete o.sort; if (o.flags?.['a5e-mancer'] && !o.flags['a5e-mancer'].elite) delete o.flags['a5e-mancer'].elite; if (!Object.keys(o.flags?.['a5e-mancer'] ?? { x: 1 }).length) delete o.flags['a5e-mancer']; delete o.flags?.core;
      o.items = o.items.map(i => { delete i._stats; return i; }).sort((x, y) => x._id < y._id ? -1 : 1); return JSON.stringify(o); };
    const look = () => ({ hp: el.hp(a), items: el.given(a), choice: a.flags[el.M]?.elite, says: el.says(a) });
    /* The settings are behind the right button on the skull */
    const settings = async (skull) => { skull.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })); await el.until(() => el.settings()?.rendered && el.settings().actor === a, 4000); await el.wait(200); return el.settings()?.element.innerText.replace(/\\s+/g, ' ') ?? null; };
    const beside = () => { const w = el.settings()?.element.getBoundingClientRect(), s = el.root(a.sheet).getBoundingClientRect(); /* no room on either side: at the edge of the screen */
      return w ? w.left >= s.right || w.right <= s.left || (innerWidth - s.right < w.width && s.left < w.width && (w.right >= innerWidth - 12 || w.left <= 12)) : null; };`;
  const theirs = await ev(`${PRESS}
    await a.sheet.render(true); await el.until(() => el.root(a.sheet)?.querySelector('.fa-skull'), 9000); await el.wait(300);
    const was = plain(), press = () => el.root(a.sheet).querySelector('.a5e-actor-details-box__button .fa-skull').closest('button'), xp = () => el.root(a.sheet).querySelector('[id$="-xp"]')?.value, tip = press().dataset.tooltip, xp0 = xp();
    press().click(); await el.until(() => el.given(a)); await el.wait(700);
    const on = look(), xp1 = xp(), tip1 = press().dataset.tooltip, alone = !el.settings()?.rendered;
    /* Its front page, then the page of maneuvers */
    const rows = () => [...el.root(a.sheet).querySelectorAll('.a5e-item:has(> .a5e-item__roll-button > .a5e-item__image[src*="?elite"])')], drawn = (e, what, side) => getComputedStyle(e, side)[what];
    const group = () => ({ names: rows().map(li => li.textContent.replace(/\\s+/g, ' ').trim()), heads: rows().map(li => drawn(li, 'content', '::before')).filter(c => !['none', 'normal'].includes(c)), red: rows().every(li => /inset/.test(drawn(li, 'boxShadow'))), ground: rows()[0] && drawn(rows()[0], 'backgroundColor', '::before') });
    const front = group(); [...el.root(a.sheet).querySelectorAll('.a5e-nav-item')].find(b => /^maneuvers$/i.test(b.dataset.tooltip ?? ''))?.click(); await el.until(() => rows().length === 3, 4000); await el.wait(150);
    const head = rows()[0]?.closest('.category-container')?.querySelector(':scope > .a5e-section-header'), page = { ...group(), title: head?.textContent.replace(/\\s+/g, ' ').trim(), ground: head && drawn(head, 'backgroundColor'), others: [...el.root(a.sheet).querySelectorAll('.a5e-section-header')].filter(h => h !== head).map(h => drawn(h, 'backgroundColor')).filter(c => c === drawn(head, 'backgroundColor')).length };
    const deed = (n) => { const i = a.items.getName(n), x = Object.values(i.system.actions ?? {}).concat([...(i.actions?.values?.() ?? [])])[0]; return [i.type, i.system.degree, i.system.tradition, i.system.exertionCost, i.system.favorite, x?.activation?.type].join(); };
    const items = { hurl: deed('Hurl a Body'), listed: Object.keys(CONFIG.A5E.maneuverDegrees).join(), six: CONFIG.A5E.maneuverDegrees[6] };
    const told = await settings(press()), near = beside();
    await a.update({ 'system.attributes.hp.value': 80 });
    press().click(); await el.until(() => !el.given(a)); await el.wait(500);
    const wound = el.hp(a), closed = !el.settings()?.rendered; await a.update({ 'system.attributes.hp.value': 59 });
    const same = plain() === was;
    /* A double click: the second press comes while the first is still giving */
    press().click(); await el.until(() => a.system.details.elite, 3000); press().click(); await el.until(() => !a.system.details.elite, 3000); await el.wait(1500);
    const double = [el.hp(a), el.own(a).length, !!el.settings()?.rendered, plain() === was];
    /* What is left of 59, and what it has as an elite and as itself again; the last is hurt in between */
    const given = () => el.own(a).length, low = []; let words = null;
    for (const [left, then] of [[30], [29], [10], [0], [10, 40]]) {
      await a.update({ 'system.attributes.hp.value': left }); press().click(); await el.until(() => given() === ${ALL}, 6000); await el.wait(150);
      const up = el.hp(a).join('/'), bloody = a.statuses.has('bloodied'), dead = a.statuses.has('dead'); if (left === 29) words = await settings(press());
      if (then) await a.update({ 'system.attributes.hp.value': then });
      press().click(); await el.until(() => given() === 0 && !a.system.details.elite, 6000); await el.wait(150); low.push([left, up, bloody && !dead, el.hp(a).join('/')].join(' '));
    }
    await a.update({ 'system.attributes.hp.value': 59 }); await el.wait(300); const whole = plain() === was;
    await a.sheet.close(); return { low, words, whole, double, on, alone, front, page, items, xp: [xp0, xp1], tip, tip1, told, near, wound, closed, same };`);
  check(J(theirs.on.hp) === '[118,118]' && theirs.on.items === GIVEN && J([theirs.on.choice?.kind, theirs.on.choice?.who, theirs.on.choice?.strike]) === '["giant","last","acts"]' && theirs.alone, 'a5e\'s own skull: twice the hit points, a giant with two turns that goes for whoever hurt it last, and no window of ours', [theirs.on, theirs.alone]);
  check(J(theirs.xp) === '["450","900"]' && /Make it an elite/.test(theirs.tip) && /ordinary again/.test(theirs.tip1), 'twice the XP, and the skull says what it does', [theirs.xp, theirs.tip, theirs.tip1]);
  const ROWS = ['Hurl a Body', 'Quake', 'Bury', 'Goes for Whoever Hurt It Last', 'Elite Recovery'];
  const stand = (list, names) => list.length === names.length && names.every((n, i) => list[i].includes(n));
  check(stand(theirs.front.names, ROWS) && theirs.front.heads.length === 1 && /Elite Maneuvers/.test(theirs.front.heads[0]) && theirs.front.red, 'all of it on the front page of the sheet, together, under one heading and in red', theirs.front);
  check(stand(theirs.page.names, ROWS.slice(0, 3)) && !theirs.page.heads.length && /^Elite Maneuvers/.test(theirs.page.title ?? '') && theirs.page.ground === theirs.front.ground && !theirs.page.others, 'and the three among its maneuvers, under a heading of a5e\'s own', theirs.page);
  check(theirs.items.hurl === 'maneuver,6,Giant,0,true,action' && theirs.items.listed === '0,1,2,3,4,5' && theirs.items.six === 'Elite', 'they are maneuvers of a degree that no list offers, and cost no exertion', theirs.items);
  check(/118 hit points instead of 59/.test(theirs.told ?? '') && /Goes for/.test(theirs.told) && theirs.near, 'the right button on the skull opens the settings beside the sheet', [theirs.near, theirs.told]);
  check(theirs.on.says === 'It goes for whoever hurt it last. It takes two turns a round. On the second it uses one of its elite maneuvers, and you hear which one a round ahead.', 'and its trait has what to tell the players', theirs.on.says);
  check(J(theirs.wound) === '[40,59]' && theirs.closed && theirs.same, 'pressed again: the wounds in proportion, and the monster to the letter what it was', theirs);

  check(J(theirs.double) === '[[59,59],0,false,true]', 'a double click leaves nothing behind', theirs.double);
  check(J(theirs.low) === J(['30 60/118 false 30/59', '29 117/118 false 29/59', '10 79/118 false 10/59', '0 59/118 true 0/59', '10 79/118 false 20/59']) && theirs.whole, 'less than half left: half of its hit points back on top, from nothing too; and pressed again what it had', [theirs.low, theirs.whole]);
  check(/It had less than half left \(29\) and got half of its hit points back: 117 now\./.test(theirs.words ?? ''), 'and its settings say so', theirs.words);

  const ours = await ev(`${PRESS}
    await a.setFlag('core', 'sheetClass', 'a5e.A5eNPCSheet'); await el.wait(300);
    await a.sheet.render(true); await el.until(() => el.root(a.sheet)?.querySelector('.am-skull'), 9000); await el.wait(300);
    const was = plain(), press = () => el.root(a.sheet).querySelector('.am-skull'), see = () => [press().classList.contains('am-skull-on'), el.root(a.sheet).querySelector('.level-block .level').dataset.tooltip, el.root(a.sheet).querySelector('.creature-type').textContent.trim(), el.root(a.sheet).querySelector('.am-xp')?.textContent.trim() ?? 'not shown'];
    const before = see(); press().click(); await el.until(() => el.given(a) && press().classList.contains('am-skull-on')); await el.wait(700);
    const on = see(), hp = el.hp(a), table = el.root(a.sheet).querySelector('[data-tidy-section-key="elite"]');
    const group = table && { head: table.querySelector('.header-label-cell h3')?.textContent.replace(/\\s+/g, ' ').trim(), ground: getComputedStyle(table.querySelector('.tidy-table-header-row')).backgroundColor, rows: [...table.querySelectorAll('.tidy-table-row:not(.activity)')].map(r => r.innerText.replace(/\\s+/g, ' ').trim()) };
    const twice = [...el.root(a.sheet).querySelectorAll('.tab.favorites .item-image[src*="?elite"]')].filter(i => !i.closest('[data-tidy-section-key="elite"]')).length;
    const page = [...el.root(a.sheet).querySelectorAll('.tab.martial .tidy-table:not(.inline-activities-table)')].filter(t => t.querySelector('.item-image[src*="?elite"]')).map(t => [t.querySelector('.header-label-cell h3')?.textContent.replace(/\\s+/g, ' ').trim(), t.querySelectorAll('.tidy-table-row:not(.activity)').length]);
    await settings(press()); const near = beside(); await el.settings()?.close();
    /* The choice changes nothing the sheet shows: it is not drawn anew */
    const mine = el.root(a.sheet).querySelector('.am-skull'); await a.update({ ['flags.' + el.M + '.elite.who']: 'most' }); await el.wait(500); const kept = mine.isConnected;
    press().click(); await el.until(() => !el.given(a) && !press().classList.contains('am-skull-on')); await el.wait(500);
    const off = see(), same = plain() === was; await a.sheet.close(); await a.unsetFlag('core', 'sheetClass'); return { before, on, off, hp, near, kept, same, group, twice, page };`);
  check(J(ours.on.slice(0, 3)) === '[true,"Challenge 2 — 900 XP","Large Giant, elite"]' && ['900 xp', 'not shown'].includes(ours.on[3]) && J(ours.hp) === '[118,118]' && J(ours.before) === J(ours.off) && ours.same && ours.near, 'our own sheet has the skull too, and shows what it does', ours);
  check(/^Elite Maneuvers/.test(ours.group?.head ?? '') && ours.group.ground === 'rgb(140, 29, 24)' && ours.group.rows.length === ALL && ROWS.every((n, i) => ours.group.rows[i]?.includes(n)) && /DEX 14.*2d8\+4/.test(ours.group.rows[0]) && !ours.twice, 'with a red table of the same five on its front page, the saves and the damage beside them', [ours.group, ours.twice]);
  check(J(ours.page.map(p => p[1])) === '[3]' && /^Elite Maneuvers/.test(ours.page[0][0]), 'and the three on its page of maneuvers', ours.page);
  check(ours.kept, 'another temper chosen: the sheet is not drawn anew', ours);

  /* ── tokens ── */
  const tokens = await ev(`${PRESS}
    const G = 100, put = async (name, x, rolls = ${made.random}) => { const [t] = await el.scene().createEmbeddedDocuments('Token', [{ ...(await a.getTokenDocument({ x: x * G, y: 1200, actorLink: false })).toObject(), name }]); await el.until(() => !rolls || typeof t._source.delta?.system?.attributes?.hp?.baseMax === 'number', 3000); await el.wait(250); return t; };
    const out = {};
    await a.update({ 'flags.a5e.disableRandomizedHP': true }); const plainOne = await put('plain', 2, false);
    await a.update({ 'flags.a5e.disableRandomizedHP': false }); const rolled = await put('rolled', 5), own = await put('own', 8);
    out.rolled0 = el.hp(rolled.actor); out.own0 = el.hp(own.actor);
    await own.actor.update({ 'system.details.elite': true }); await el.until(() => el.given(own.actor));
    out.alone = [el.hp(own.actor), el.hp(a), el.hp(rolled.actor), a.system.details.elite];
    await rolled.actor.update({ 'system.attributes.hp.value': 10 }); const fell = await put('fell', 14), fell0 = el.hp(fell.actor)[1]; await fell.actor.update({ 'system.attributes.hp.value': 0 });
    await a.update({ 'system.details.elite': true }); await el.until(() => el.given(a) && el.hp(rolled.actor)[0] > 10 && el.hp(fell.actor)[1] === 2 * fell0); await el.wait(300);
    out.all = [el.hp(plainOne.actor), el.hp(rolled.actor), el.hp(own.actor), el.given(rolled.actor) === '${GIVEN}', rolled.actor.system.details.elite, el.given(own.actor) === '${GIVEN}'];
    out.fell = el.hp(fell.actor); const fresh = await put('fresh', 11); out.fresh = [el.hp(fresh.actor), fresh.actor.flags[el.M]?.elite?.hp];
    await a.update({ 'system.details.elite': false }); /* one token after another, the newest last */ await el.until(() => !el.given(a) && el.hp(rolled.actor)[0] === 10 && el.hp(fresh.actor)[1] < out.fresh[0][1]); await el.wait(300);
    out.back = [el.hp(plainOne.actor), el.hp(rolled.actor), el.hp(fresh.actor), el.hp(own.actor), own.actor.system.details.elite, el.given(own.actor) === '${GIVEN}', el.hp(fell.actor)[0]];
    /* Once more: what the last time left on them is no hindrance */
    await rolled.actor.update({ 'system.attributes.hp.value': rolled.actor.system.attributes.hp.max }); await a.update({ 'system.details.elite': true }); await el.until(() => el.given(a) && el.hp(rolled.actor)[1] === 2 * out.rolled0[1] && el.hp(fell.actor)[1] === 2 * fell0); await el.wait(300);
    out.anew = [rolled, plainOne, fell].map(t => !!el.Elite.of(t.actor)?.strike); await a.update({ 'system.details.elite': false }); await el.until(() => !el.given(a) && el.hp(rolled.actor)[1] === out.rolled0[1] && el.hp(fell.actor)[1] === fell0 && el.hp(fresh.actor)[1] === (out.fresh[1]?.base ?? 59)); await el.wait(200);
    /* In a hurry: off again while its tokens were still being taken along, and on once more before that was done */
    const copies = () => JSON.stringify([plainOne, rolled, fell, fresh].map(t => [t._source.delta?.system?.attributes?.hp, t._source.delta?.flags?.[el.M]?.elite?.hp])), calm = async () => { let last = '', n = 0; await el.until(async () => { const now = copies() + a.items.size; n = now === last ? n + 1 : 0; last = now; await el.wait(150); return n >= 8; }, 15000); }, before = copies();
    const press = () => a.update({ 'system.details.elite': !a._source.system.details.elite });
    await press(); await press(); await calm(); out.hurry = [copies() === before, el.own(a).length > 0];
    await press(); await press(); await press(); await calm(); out.thrice = [el.hp(rolled.actor)[1] === 2 * out.rolled0[1], el.hp(fell.actor)[1] === 2 * fell0, el.own(a).length]; await press(); await calm(); out.hurry.push(copies() === before);
    await own.actor.update({ 'system.details.elite': false }); await el.until(() => !el.own(own.actor).length); await el.wait(150); out.ownBack = [el.hp(own.actor), el.own(own.actor).length];
    await el.scene().deleteEmbeddedDocuments('Token', [plainOne, rolled, own, fresh, fell].map(t => t.id)); return out;`);
  const twice = (p) => p.map(n => 2 * n);
  check(J(tokens.alone.slice(0, 3)) === J([twice(tokens.own0), [59, 59], tokens.rolled0]) && !tokens.alone[3], 'a token\'s skull turns that one alone', tokens);
  check(J(tokens.all.slice(0, 3)) === J([[118, 118], [20 + tokens.rolled0[1], 2 * tokens.rolled0[1]], twice(tokens.own0)]) && tokens.all[3] && tokens.all[4] && tokens.all[5] && tokens.fell[0] === 0, 'the sidebar\'s takes its tokens along: rolled hit points doubled, a wounded one given half back, a fallen one still down, the one turned by itself left be', tokens);
  check(!made.random || (tokens.fresh[1]?.set === 2 * tokens.fresh[1]?.base && tokens.fresh[0][1] === tokens.fresh[1]?.set && tokens.fresh[0][0] === tokens.fresh[0][1]), 'a new token of an elite: twice what a5e rolls for it', tokens.fresh);
  check(J(tokens.back.slice(0, 3)) === J([[59, 59], [10, tokens.rolled0[1]], [tokens.fresh[1]?.base ?? 59, tokens.fresh[1]?.base ?? 59]]) && tokens.back[4] && tokens.back[5] && tokens.back[6] === 0 && J(tokens.anew) === '[true,true,true]' && J(tokens.ownBack) === J([tokens.own0, 0]), 'and back again, each to its own, as often as one likes', tokens);
  check(J(tokens.hurry) === '[true,false,true]' && J(tokens.thrice) === J([true, true, ALL]), 'pressed twice and three times in a hurry: no token doubled or halved once too often', { hurry: tokens.hurry, thrice: tokens.thrice });

  /* ── the book's elites, and the damage ── */
  const book = await ev(`const s = game.actors.get('${made.snow}'), was = el.hp(s), n = s.items.size;
    await s.update({ 'system.details.elite': false }); await el.wait(500); const off = el.hp(s); await s.update({ 'system.details.elite': true }); await el.wait(700); const on = el.hp(s);
    const kept = s.flags[el.M]?.elite, text = el.says(s), way = el.EliteTurns.way(s), chose = [kept?.book, kept?.kind, kept?.who, kept?.strike];
    /* What the GM chose stays theirs: off and on once more */
    await s.update({ ['flags.' + el.M + '.elite']: { ...kept, who: 'alone', strike: 'acts' } }); await s.update({ 'system.details.elite': false }); await el.wait(400); await s.update({ 'system.details.elite': true }); await el.wait(400); const again = [s.flags[el.M]?.elite?.who, el.EliteTurns.way(s), el.hp(s)], given = [el.given(s), el.says(s)];
    const f = (await new CONFIG.Dice.DamageRoll('10', s.getRollData(s.items.getName('Cold Breath'))).evaluate()).total;
    return { was, off, on, items: s.items.size - n, way, text, f, chose, again, given };`);
  check(J(book.was) === J(book.off) && J(book.was) === J(book.on) && book.f === 10, 'an elite of the book: off and on again, nothing doubled', book);
  check(book.items === 4 && !/Recovery/.test(book.given[0]) && /Goes for Whoever Stands Alone/.test(book.given[0]) && /two turns a round/.test(book.given[1]), 'but it has three elite maneuvers and whom it goes for on its sheet, in step with what the GM chose', book);
  check(book.chose[0] === true && book.chose[3] === '' && book.way === '' && /goes for whoever/.test(book.text) && !/two turns/.test(book.text) && J(book.again.slice(0, 2)) === '["alone","acts"]' && J(book.again[2]) === J(book.was), 'it goes for somebody too, and fights as printed until the GM chooses otherwise, which stays', book);

  const crowned = await ev(`const id = foundry.utils.randomID(), s = await Actor.create({ name: 'AM elite Crowned', type: 'npc', flags: { a5e: { disableRandomizedHP: true } }, system: { attributes: { hp: { value: 50, baseMax: 50 } }, details: { cr: 5, creatureTypes: ['dragon'] } },
      items: [{ name: 'Tail', type: 'feature', system: { actions: { [id]: { name: 'Tail', activation: { type: 'legendaryAction', cost: 1 }, rolls: {}, prompts: {} } } } }] });
    const win = () => el.settings(), costs = () => el.own(s).filter(i => i.flags[el.M].deed).map(i => Object.values(i._source.system.actions)[0].activation).map(x => x.type + ' ' + x.cost).join();
    await s.update({ 'system.details.elite': true }); await el.until(() => el.own(s).length); await el.wait(200); const first = { way: el.EliteTurns.way(s), costs: costs(), says: el.says(s), window: !!win()?.rendered }, hp = el.hp(s);
    const { EliteDialog } = await import('/modules/a5e-mancer/scripts/app/EliteDialog.js'); await EliteDialog.show(s); await el.wait(200); const field = (k) => win().element.querySelector('[data-elite="' + k + '"]'), ways = [...field('strike').options].map(o => o.value).join();
    const choose = async (k, v, done) => { const f = field(k); if (f.type === 'checkbox') f.checked = v; else f.value = v; f.dispatchEvent(new Event('change', { bubbles: true })); await el.until(done, 5000); await el.wait(200); };
    await choose('strike', 'acts', () => /^action/.test(costs())); const then = { way: el.EliteTurns.way(s), costs: costs(), says: el.says(s) };
    /* Another kind: its three in place of these. Nobody in particular, and no turns to speak of: no trait at all */
    await choose('kind', 'ooze', () => /Divide/.test(el.given(s)) && !/Wall/.test(el.given(s))); const kind = el.given(s);
    await choose('who', 'most', () => /Hurt It the Most/.test(el.given(s))); const who = el.given(s); await choose('strike', 'half', () => el.says(s) === 'It goes for whoever hurt it the most since its last turn.'); await choose('who', '', () => !el.says(s)); const none = el.given(s); await choose('answer', true, () => el.says(s)); const answer = [el.given(s), el.says(s)];
    await win().close(); await s.delete(); return { hp, first, then, ways, kind, who, none, answer };`);
  check(J(crowned.hp) === '[100,100]' && crowned.first.way === 'legendary' && crowned.first.costs === 'legendaryAction 2,legendaryAction 2,legendaryAction 2' && /as legendary actions/.test(crowned.first.says) && !crowned.first.window && crowned.ways === 'legendary,acts,twice,half,double', 'one with legendary actions has its maneuvers as three more of those', crowned);
  check(crowned.then.way === 'acts' && crowned.then.costs === 'action 1,action 1,action 1' && /takes two turns/.test(crowned.then.says), 'until the GM gives it a second turn: what stands on the sheet follows', crowned.then);
  check(crowned.kind.split(',').length === 5 && /Divide/.test(crowned.kind) && /Hurt It the Most/.test(crowned.who) && crowned.none.split(',').length === 4 && /strikes back/.test(crowned.answer[1]) && /Elite(,|$)/.test(crowned.answer[0]), 'another kind, another temper, none, the legendary answer: each on the sheet at once', crowned);

  const damage = await ev(`const a = game.actors.get('${made.ogre}'), club = a.items.getName('Greatclub'), D = CONFIG.Dice.DamageRoll, set = (strike) => a.update({ ['flags.' + el.M + '.elite.strike']: strike });
    await a.update({ 'system.details.elite': true }); await el.until(() => el.given(a)); await el.wait(300);
    const roll = async () => { const r = await new D('9', a.getRollData(club)).evaluate(); return [r.total, r.formula, Roll.fromData(JSON.parse(JSON.stringify(r))).total]; };
    const acts = await roll(); await set('twice'); const twice = await roll(); await set('half'); const half = await roll(); await set('double'); const whole = await roll(); await a.update({ 'system.attributes.hp.value': 59 }); const bloodied = await roll();
    await set('half'); const n = game.messages.size; await club.activate([...club.actions.keys()][0], { skipRollDialog: true }); await el.until(() => game.messages.size > n); const m = game.messages.contents.at(-1); const i = m.system.rollData.findIndex(r => r.type === 'damage'), r = m.rolls[i], base = r.terms.slice(0, -2).reduce((t, x) => t + (x.total ?? 0) * 1, 0) || null;
    const dice = r.dice[0].total + 4; await m.delete();
    const given = () => el.own(a).length, turn = async (on, items = 0) => { await a.update({ 'system.details.elite': on }); await el.until(() => given() === items, 6000); await el.wait(350); return [el.hp(a), given()]; };
    await game.settings.set(el.M, 'eliteRule', false); const off = await roll(), back = await turn(false), bare = await turn(true);
    /* Marked while the mark did nothing: it is ordinary in the book, so once the rule is on it can still be turned */
    await game.settings.set(el.M, 'eliteRule', true); await turn(false); const later = await turn(true, ${ALL}), end = await turn(false);
    await a.update({ 'system.attributes.hp.value': 59 });
    /* One hit, so many times: a die, a horde's with sums in it, a half, and one that no such sum can say */
    const scale = (f, n) => el.EliteItems.scale(f, n, { str: { mod: 3 } }), scaled = [scale('2d8 + @str.mod', 2), scale('5d6 + 5*@str.mod', 0.5), scale('1d8 + 2', 0.5), scale('2d6 - 1', 3), scale('1d6x + 2', 0.5), scale('4', 0.5)];
    return { scaled, acts, twice, half, whole, bloodied, card: [r.total, dice, r.formula], off, back, bare, later, end };`);
  check(damage.acts[0] === 9 && damage.twice[0] === 9 && J(damage.half) === '[13,"9 + 4[elite]",13]' && damage.whole[0] === 9 && damage.bloodied[0] === 18, 'damage: as printed with two turns, half again with one, or double once bloodied', damage);
  check(damage.card[0] === Math.floor(damage.card[1] * 1.5) && /\[elite\]/.test(damage.card[2]), 'and on a real card of its greatclub', damage.card);
  check(damage.off[0] === 9 && J(damage.back) === '[[30,59],0]' && J(damage.bare) === '[[30,59],0]', 'the setting off: only a5e\'s own mark, and what was given can still be taken back', damage);
  check(J(damage.later) === J([[60, 118], ALL]) && J(damage.end) === '[[30,59],0]', 'an ordinary monster marked before the mark did anything is turned by the next press', damage);

  check(J(damage.scaled) === J(['4d8 + 6', '2d6 + 9', '1d4 + 1', '6d6 - 3', 'floor((1d6x + 2) * 0.5)', '2']), 'the damage of a maneuver: one hit so many times, in dice one can throw', damage.scaled);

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
    await el.token('Ogre').actor.update({ 'system.details.elite': true }); const burst = await el.until(() => el.bursts(), 3000); await el.until(() => el.EliteTurns.secondOf(c.combatants.find(x => x.token?.name === 'Ogre'))); await el.wait(500);
    await el.until(() => !el.bursts(), 5000); const flames = el.flames('Ogre');
    return { cold, burst, after: el.bursts(), flames: flames.map(c => [c.alpha, c.tint, Math.round(c.width)]), order: c.turns.map(t => t.name).join(), plainly, drawn: el.drawn(), mark: el.mark(), given: el.given(el.token('Ogre').actor) };`);
  check(/^Thorn,Mira,Ogre: [^,]+,Bran,Ysolde,Ogre$/.test(start.order) && start.plainly === 0 && start.drawn > 0 && start.mark === 'Thorn', 'nothing of ours on the map before; an elite goes for the nearest at first, and has a second turn after half of the heroes', start);
  check(start.given === GIVEN, 'and all it is to have in the middle of a fight too', start.given);
  const watched = await watching;
  check(start.cold === 0 && start.burst === 1 && start.after === 0 && J(start.flames) === J([[1, 0xF44336, 341]]), 'its token bursts into flame as it turns, and the flame alone is left', start);
  check(watched.saw && watched.took < 3000 && J(watched.flames) === '[1]' && watched.others === 0, 'the player sees both, on the ogre and nobody else', watched);
  const look = await ev(`const o = el.token('Ogre'), n = () => el.flames('Ogre').length, art = () => el.flames('Ogre')[0]?.texture.baseTexture.uid; const pic = art();
    await o.object.draw(); await el.wait(300); const redrawn = [n(), el.bursts(), art() === pic]; await el.choose({ look: false }); await el.wait(200); const off = n(); await el.choose({ look: true }); await el.wait(200); const on = n(); await el.until(() => !el.bursts(), 5000);
    await o.actor.update({ 'system.attributes.hp.value': 0 }); await el.wait(500); const down = [n(), o.actor.statuses.has('dead')]; const c = el.combat().combatants.find(c => c.token?.name === 'Ogre'); await c.update({ defeated: true });
    await o.actor.update({ 'system.details.elite': false }); await el.until(() => !el.given(o.actor)); await o.actor.update({ 'system.details.elite': true }); await el.until(() => !c.defeated && !o.actor.statuses.has('dead') && el.given(o.actor), 9000);
    await el.until(() => !el.bursts(), 5000); await el.wait(300); const up = [n(), el.hp(o.actor), c.defeated, o.actor.statuses.has('dead')];
    await o.actor.update({ 'system.attributes.hp.value': 118 }); await el.wait(300); return { redrawn, off, on, down, up };`);
  check(J(look.redrawn) === '[1,0,true]' && look.off === 0 && look.on === 1, 'the token drawn anew has one and the same flame; one in disguise has none', look);
  check(J(look.down) === '[0,true]' && J(look.up) === '[1,[59,118],false,false]', 'down, its flame is out; the skull raises it with half, on its feet for the encounter too', look);

  /* What 2.99.16 and 2.99.17 left: the mark, the figures, a blow made for it, Elite Recovery, and no word of what is on its sheet */
  const older = await ev(`const s = el.scene(), a = game.actors.get('${made.ogre}'), id = () => foundry.utils.randomID();
    const [t] = await s.createEmbeddedDocuments('Token', [{ ...(await a.getTokenDocument({ x: 2000, y: 1200, actorLink: false })).toObject(), name: 'Older', delta: { _id: id(), system: { details: { elite: true }, attributes: { hp: { baseMax: 118, value: 90 } } }, flags: { [el.M]: { elite: { hp: { base: 59, set: 118 }, kind: 'giant', who: 'most', strike: 'sweep', answer: false } } },
      items: [{ _id: id(), name: 'Greatclub Sweep', type: 'feature', flags: { [el.M]: { eliteItem: 'sweep' } } }, { _id: id(), name: 'Elite Recovery', type: 'feature', flags: { [el.M]: { eliteItem: 'recovery' } } }] } }]); await el.wait(700);
    const before = [el.hp(t.actor), el.given(t.actor)]; await t.actor.sheet.render(true); await el.until(() => /Quake/.test(el.given(t.actor)), 6000); await el.wait(400); const opened = [el.hp(t.actor), el.given(t.actor)]; await t.actor.sheet.close();
    await t.actor.items.getName('Quake').delete(); await el.combat().createEmbeddedDocuments('Combatant', [{ tokenId: t.id, sceneId: s.id, actorId: t.actorId, initiative: 3 }]); await el.wait(900); await t.actor.sheet.render(true); await el.wait(900); await t.actor.sheet.close();
    const then = el.given(t.actor); await s.deleteEmbeddedDocuments('Token', [t.id]); await el.until(() => el.combat().combatants.size === 6, 4000); await el.wait(300); return { before, opened, then, left: el.combat().combatants.size };`);
  check(J(older.opened) === J([[90, 118], GIVEN.replace('Last', 'the Most')]), 'an elite of an older version is given the maneuvers when its sheet is opened, its blow is gone, and nothing is doubled again', older);
  check(older.then === GIVEN.replace('Last', 'the Most').replace(',Quake', '') && older.left === 6, 'once: what the GM has deleted since stays away, in a fight too', older);

  const last = await ev(`await el.hand(10); const a = el.mark(); await el.to('Mira'); await el.hand(10); const b = el.mark();
    /* Thorn's axe in Mira's turn: the card knows whose it is */
    const thorn = el.token('Thorn').actor, axe = thorn.items.getName('Axe'), n = game.messages.size; canvas.tokens.setTargets([el.token('Ogre').id]); await axe.activate([...axe.actions.keys()][0], { skipRollDialog: true });
    await el.until(() => game.messages.size > n); const m = game.messages.contents.at(-1); await el.until(() => document.querySelector('[data-message-id="' + m.id + '"] .damage-buttons')); el.token('Ogre').object.control({ releaseOthers: true });
    const hp = el.token('Ogre').actor.system.attributes.hp.value; document.querySelector('[data-message-id="' + m.id + '"] .damage-buttons').children[5].click(); await el.until(() => el.token('Ogre').actor.system.attributes.hp.value !== hp); await el.wait(500);
    return { a, b, c: el.mark(), took: hp - el.token('Ogre').actor.system.attributes.hp.value, kept: el.kept(), names: el.combat().turns.map(t => [t.tokenId, t.name]) };`);
  const named = (list, names) => (list ?? []).map(([id, n]) => names.find(x => x[0] === id)?.[1] + ' ' + n).join();
  check(last.a === 'Thorn' && last.b === 'Mira' && last.c === 'Thorn' && last.took === 10, 'last: by hand it is the current turn\'s, from a card its own creature\'s', last);
  check(named(last.kept.hurt, last.names) === 'Thorn 20,Mira 10', 'and it remembers who did how much', last);

  const zone = await ev(`await el.choose({ who: 'most' }); const most = el.mark(); await el.choose({ who: 'alone' }); const alone = el.mark(); await el.choose({ who: '' }); const near = el.mark(); await el.choose({ who: 'last' }); return { most, alone, near };`);
  check(zone.most === 'Thorn' && zone.alone === 'Ysolde' && zone.near === 'Thorn', 'most, alone or simply the nearest, chosen in the middle of the fight', zone);

  const seen = await pv(`await el.until(() => canvas.ready && canvas.scene?.id === el.scene()?.id && canvas.tokens.placeables.length === 5, 20000); await el.wait(700); return { mark: el.mark(), drawn: el.drawn(), gm: game.user.isGM };`);
  check(!seen.gm && seen.mark === 'Thorn' && seen.drawn > 0, 'the player sees the same', seen);
  await ev(`await el.token('Ogre').update({ hidden: true }); await el.wait(500); return 1;`);
  const hid = [await pv(`await el.wait(400); return el.drawn();`), await ev(`const n = el.drawn(); await el.token('Ogre').update({ hidden: false }); await el.wait(300); return n;`)];
  check(hid[0] === 0 && hid[1] > 0, 'but not of a creature the GM keeps hidden', hid);

  /* A busy computer needs longer until the last of it has come to rest: up to four looks of two seconds, the first still one counts */
  /* a target's marks pulse by themselves, which is Foundry's own */
  const quiet = await ev(`canvas.tokens.releaseAll(); canvas.tokens.setTargets([]); await el.wait(900); let r; for (let i = 0; i < 4; i++) { el.QuietCanvas.reset(); await el.wait(2000); r = el.QuietCanvas.report(); if (r.changed <= 2) break; } return r;`);
  check(quiet && quiet.changed <= 2, 'with nothing moving nothing of it is drawn again', quiet);

  /* ── the answer ── */
  const answer = await ev(`const o = el.token('Ogre').actor; await el.choose({ answer: true, who: 'last' }); await el.to('Ogre'); await el.to('Thorn'); const reset = el.kept(); await el.hand(1); const ring = el.EliteTemper.answers(el.e())?.name;
    await el.to('Mira'); await el.until(() => el.offers().length); const first = el.offers(), whisper = game.messages.contents.findLast(m => m.flags?.[el.M]?.eliteStrike)?.whisper.length;
    const n = game.messages.size; document.querySelector('#chat [data-message-id="' + game.messages.contents.findLast(m => m.flags?.[el.M]?.eliteStrike).id + '"] .am-elite-strike').click();
    const win = await el.until(() => [...document.querySelectorAll('.a5e-sheet--action-activation button[type="submit"]')].at(-1), 4000); win?.click(); const m = await el.until(() => game.messages.contents.slice(n).find(m => m.system?.itemId), 6000);
    const struck = [m ? fromUuidSync(m.system.itemId)?.name : null, [...game.user.targets].map(t => t.name).join()]; await m?.delete(); canvas.tokens.setTargets([]);
    await el.hand(1); await el.to('Bran'); const second = el.offers(); return { reset, ring, first, whisper, struck, second };`);
  check(!answer.reset.hurt?.length && !answer.reset.first && !!answer.reset.last, 'its turn over, it starts counting anew, and still knows who was last', answer.reset);
  check(answer.ring === 'Thorn' && answer.first.length === 1 && /^It strikes back Ogre strikes back at Thorn/.test(answer.first[0]) && answer.whisper > 0 && !answer.second.length, 'legendary: it answers the first to hurt it as that turn ends, once', answer);
  check(J(answer.struck) === '["Greatclub","Thorn"]', 'with its main attack, one press away and the target chosen', answer);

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
