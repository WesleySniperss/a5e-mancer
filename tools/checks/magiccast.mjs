/* Magic maneuvers on the card of the spell they fit, and what each of them does
 * (MagicCast, MagicEffects, MagicDamage, MagicField; 2026-12-27).
 *
 * "As for appearing by themselves, do it, but so that a checkbox in the settings
 * can turn it off. New maneuvers: do 2 and 3. Fix Poison and Cleansing" (the
 * user, 2026-12-27). As a table plays it, canvas on: a player who owns the
 * caster on their own client, the GM on another, an encounter under way.
 *   - the player's spell card offers what fits this spell and can be paid for,
 *     once, on the latest spell alone; the GM does not see the player's row;
 *   - a press spends the exertion, says what happened, and the GM's client does
 *     it to creatures the player does not own; with several, the row asks which;
 *   - the marks: Ice, Acid, Force double the right damage once (not over a5e's
 *     own Double), Necrotic heals, Radiant lends advantage or hinders a save and
 *     bursts, Thunder makes a spoken spell ask for a save, Stay hurts a creature
 *     that moves, Forewarning spoils one attack, Soul Link shares damage;
 *   - the new Poison (d4, d6, d8, saved out of at its own turn) and Cleansing
 *     (a round for each healing die); Exchange (60 feet, one save); Fire, Lightning, Pressure, Peak,
 *     Open Hand, Resonance, Recall, Residue; what Foresight whispers and to whom;
 *   - reactions come by themselves to the player: Harvest, Ricochet, Riposte,
 *     Countercast, Steadfast with its end;
 *   - the setting off: no row, no reaction cards, and the sheet does the same;
 *   - the level-up window: a pick the open schools cannot fill waits.
 * Everything it makes it deletes.
 *
 *   node tools/checks/magiccast.mjs --url <a copy's url> --user <a GM's user id>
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
const J = (x) => JSON.stringify(x);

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
const timed = (b, expr, ms = 240000) => Promise.race([b.evaluate(expr),
  new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer: ' + expr.trim().slice(0, 70))), ms))]);

/* On both clients: window.mc. Reads the page the way a person does - the row's own buttons */
const LIB = `(() => {
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 8000) => { const t = Date.now(); let v; while (!(v = await f()) && Date.now() - t < ms) await wait(40); return v; };
  const strip = (h) => String(h ?? '').replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim();
  const M = 'a5e-mancer';
  const mc = window.mc = { wait, until, strip, M };
  mc.scene = game.scenes.getName('AM magic field check');
  mc.token = (n) => mc.scene.tokens.getName(n);
  mc.actor = (n) => mc.token(n).actor;
  mc.hp = (n) => mc.actor(n).system.attributes.hp.value;
  mc.ex = () => mc.actor('Caster').system.attributes.exertion.current;
  mc.aim = async (...names) => { canvas.tokens.setTargets(names.map(n => mc.token(n).id)); await until(() => game.user.targets.size === names.length, 2000); };
  mc.card = (name) => game.messages.contents.findLast(m => m.type === 'item' && (!name || m.system.actorName === name)) ?? null;
  mc.li = (id) => document.querySelector('[data-message-id="' + id + '"]');
  mc.chips = (id) => [...(mc.li(id)?.querySelectorAll('.am-magic-row > :not(.am-magic-pair), .am-magic-pair > *') ?? [])].map(e => strip(e.innerHTML));
  mc.use = async (who, name) => { const item = mc.actor(who).items.find(i => i.name === name), before = mc.card()?.id;
    if (!item) throw new Error(who + ' has no ' + name);
    await item.activate([...item.actions.keys()][0], { skipRollDialog: true });
    const m = await until(() => { const c = mc.card(); return c && c.id !== before && c.system.actorName === name ? c : null; }); if (!m) throw new Error('no card of ' + name); await until(() => mc.li(m.id), 3000); await wait(120); return m.id; };
  mc.button = (id, text) => [...(mc.li(id)?.querySelectorAll('.am-magic-row [data-am-magic]') ?? [])].find(e => strip(e.innerHTML).startsWith(text));
  /* Pressed, and the next note (or the row's next question) waited for */
  mc.press = async (id, text) => { const b = await until(() => mc.button(id, text), 3000); if (!b) return { no: text, chips: mc.chips(id) }; const n = game.messages.contents.at(-1)?.id, was = mc.chips(id).join('|');
    b.click(); await until(() => game.messages.contents.at(-1)?.id !== n || mc.chips(id).join('|') !== was, 6000); await wait(150); return { note: mc.note('magic') }; };
  mc.note = (flag) => { const m = game.messages.contents.findLast(m => m.type !== 'item' && m.flags?.[M]?.[flag]); return m ? { id: m.id, text: strip(m.content), whisper: m.whisper, chips: mc.chips(m.id) } : null; };
  mc.said = (re) => game.messages.contents.slice(-14).filter(m => m.type !== 'item' && re.test(strip(m.content))).map(m => strip(m.content)).at(-1) ?? null;
  mc.waitSaid = (re, ms = 6000) => until(() => mc.said(re), ms);
  mc.ask = async (id, ms = 6000) => { const m = await until(() => game.messages.contents.findLast(m => m.flags?.[M]?.magicAsk?.id === id), ms); if (!m) return null; await wait(200); return { id: m.id, text: strip(m.content), whisper: m.whisper, chips: mc.chips(m.id) }; };
  mc.fx = (n) => mc.actor(n).effects.filter(e => e.flags?.[M]?.magicMark || e.flags?.[M]?.maneuverSave).map(e => e.name + (e.flags[M].magicMark ? '*' : '') + (e.flags[M].maneuverSave ? '~' : ''));
  /* a5e's own damage button on a card: 2 double, 4 half, 5 full */
  mc.hurt = async (id, n, which = 5, i = 0) => { mc.token(n).object.control({ releaseOthers: true }); const was = mc.hp(n), list = mc.li(id)?.querySelectorAll('.damage-buttons')[i]; if (!list) throw new Error('no damage buttons'); list.children[which].click(); await until(() => mc.hp(n) !== was, 3000); await wait(350); return was - mc.hp(n); };
  mc.d20 = async (n, f) => { const was = CONFIG.Dice.randomUniform; CONFIG.Dice.randomUniform = () => 1 - (n - 0.5) / 20; try { return await f(); } finally { CONFIG.Dice.randomUniform = was; } };
  const proto = CONFIG.Actor.documentClass.prototype, roll = proto.rollSavingThrow; proto.rollSavingThrow = function (k, o = {}) { return roll.call(this, k, { ...o, skipRollDialog: true }); };
  mc.save = async (n, ability, d = 10) => { const count = () => game.messages.contents.filter(m => m.system?.rollType === 'savingThrow').length, was = count(); await mc.d20(d, () => mc.actor(n).rollSavingThrow(ability)); await until(() => count() > was, 5000); await wait(450); return game.messages.contents.findLast(m => m.system?.rollType === 'savingThrow').rolls[0].formula; };
  /* What is left on a creature once its save has taken what it takes: the GM's client may need a moment */
  mc.spent = async (n) => { await until(() => !mc.fx(n).some(x => x.endsWith('~')), 5000); return mc.fx(n); };
  mc.to = async (n) => { const c = game.combats.find(c => c.scene?.id === mc.scene.id); for (let i = 0; i < 9 && (i === 0 || c.combatant?.name !== n); i++) { await c.nextTurn(); await wait(260); } await wait(350); return c.round; };
  return true;
})()`;

const gm = await openBrowser({ port: 9481, gpu: true });
let player = null;
const ev = (code) => timed(gm, `(async () => { const mc = window.mc; ${code} })()`);
const pv = (code) => timed(player, `(async () => { const mc = window.mc; ${code} })()`);
/* The player casts at these creatures and presses this; what the note says */
const cast = (spell, at, press = null) => pv(`await mc.aim(${at.map(J).join()}); const id = await mc.use('Caster', ${J(spell)}); const chips = mc.chips(id); ${press ? `const p = await mc.press(id, ${J(press)}); return { id, chips, after: mc.chips(id), ...p };` : 'return { id, chips };'}`);
const reset = () => ev(`for (const n of ['A', 'B', 'C', 'D']) { const a = mc.actor(n); const on = a.effects.filter(e => e.flags?.[mc.M]).map(e => e.id); if (on.length) await a.deleteEmbeddedDocuments('ActiveEffect', on, { amMagic: true }); if (a.statuses.has('dead')) await a.toggleStatusEffect('dead', { active: false }); await a.update({ 'system.attributes.hp.value': 200 }); }
  await mc.actor('Caster').update({ 'system.attributes.exertion.current': 30, 'system.attributes.hp.value': 30, 'system.attributes.hp.temp': 0 });
  const asks = game.messages.contents.filter(m => m.flags?.[mc.M]?.magicAsk); if (asks.length) await ChatMessage.deleteDocuments(asks.map(m => m.id)); return true;`);

let made = null;
try {
  if (!await enter(gm, USER)) throw new Error('the GM never got in');
  console.log(await timed(gm, `'a5e ' + game.system.version + ', a5e-mancer ' + game.modules.get('a5e-mancer').version`));
  made = await timed(gm, `(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const until = async (f, ms = 15000) => { const t = Date.now(); let v; while (!(v = await f()) && Date.now() - t < ms) await wait(50); return v; };
    const M = 'a5e-mancer', id = () => foundry.utils.randomID();
    for (const u of game.users.filter(u => u.name === 'AM magic player')) await u.delete();
    for (const s of game.scenes.filter(s => s.name === 'AM magic field check')) await s.delete();
    for (const a of game.actors.filter(a => /^AM (Caster|Ally|Foe|student) check$/.test(a.name))) await a.delete();
    if (game.settings.get(M, 'magicOffers') !== true) await game.settings.set(M, 'magicOffers', true);
    /* A GM's first visit after a change of the catalogue rebuilds the compendium, which takes some seconds */
    const { MagicManeuverPack } = await import('/modules/a5e-mancer/scripts/utils/magicManeuverPack.js');
    for (let t = 0; t < 80 && !(game.settings.get(M, 'magicManeuverPackVersion') === MagicManeuverPack.VERSION && MagicManeuverPack.pack?.index.size >= 35); t++) await new Promise(r => setTimeout(r, 500));
    const pack = game.packs.get('world.a5e-mancer-magic-maneuvers');
    if (!pack || pack.index.size < 35) throw new Error('the magic maneuver compendium is not ready: ' + pack?.index.size);
    const known = (await pack.getDocuments()).filter(d => d.type === 'maneuver').map(d => d.toObject());
    const act = (name, rolls, prompts = {}, more = {}) => { const a = id(); return { [a]: { id: a, name, default: true, activation: { type: 'action', cost: 1 }, rolls, prompts, ...more } }; };
    const atk = (attackType, bonus = '20') => ({ [id()]: { type: 'attack', attackType, ability: 'str', bonus, critThreshold: 21, proficient: true, default: true, label: '' } });
    const dmg = (formula, damageType) => ({ [id()]: { type: 'damage', formula, damageType, canCrit: true, critBonus: '', default: true, label: '' } });
    const heal = (formula) => ({ [id()]: { type: 'healing', formula, healingType: 'healing', default: true, label: '' } });
    const ask = (ability, half) => ({ [id()]: { type: 'savingThrow', ability, onSave: half ? 'Half damage' : 'No effect', default: true, saveDC: { type: 'custom', bonus: '14' }, label: '' } });
    const weapon = (name, attackType, n, type) => ({ name, type: 'object', system: { objectType: 'weapon', equippedState: 2, actions: act(name, { ...atk(attackType), ...dmg(n, type) }) } });
    const own = { hp: (n) => ({ attributes: { hp: { baseMax: n, value: n } } }) };
    const player = await User.create({ name: 'AM magic player', role: CONST.USER_ROLES.PLAYER });
    const caster = await Actor.create({ name: 'AM Caster check', type: 'character', ownership: { default: 0, [player.id]: 3 }, prototypeToken: { actorLink: true, disposition: 1, name: 'Caster' },
      system: { attributes: { hp: { baseMax: 60, value: 30 } } } });
    /* Abilities one at a time: given a part of them at birth, a5e makes no others and cannot prepare the actor */
    await caster.update({ 'system.abilities.int.value': 18, 'system.attributes.spellcasting': 'int', 'system.attributes.movement.walk': { distance: 30, unit: 'feet' } });
    const wizard = (await game.packs.get('a5e.a5e-classes')?.getDocuments() ?? []).find(d => d.name === 'Wizard')?.toObject();
    if (wizard) { wizard.system.classLevels = 12; wizard.system.grants = {}; await caster.createEmbeddedDocuments('Item', [wizard], { noGrant: true }); }
    await caster.spellBooks.add({}); await until(() => Object.keys(caster.system.spellBooks ?? {}).length);
    const book = Object.keys(caster.system.spellBooks)[0];
    const spell = (name, level, school, actions, vocalized = true) => ({ name, type: 'spell', system: { spellBook: book, level, schools: { primary: school, secondary: [] }, components: { vocalized, seen: true, material: false }, actions } });
    const ray = (name, type, n = '8', level = 1) => spell(name, level, 'evocation', act(name, { ...atk('rangedSpellAttack'), ...dmg(n, type) }));
    const burst = (name, type, ability, half, n = '8', level = 1, school = 'evocation') => spell(name, level, school, act(name, dmg(n, type), ask(ability, half)));
    await caster.createEmbeddedDocuments('Item', [...known, ray('Frost', 'cold', '8', 0), ray('Dart', 'force'), ray('Rot', 'necrotic'), ray('Beam', 'radiant', '10'), burst('Glare', 'radiant', 'dex', false, '10'), burst('Boom', 'thunder', 'con', true), burst('Venom', 'poison', 'con', false),
      ray('Flame', 'fire', '12', 0), burst('Bolt', 'lightning', 'dex', true, '20', 3), burst('Blast', 'cold', 'dex', true, '4d6', 3, 'conjuration'), ray('Splash', 'acid', '6', 0), spell('Mend', 1, 'evocation', act('Mend', heal('3d4'))), spell('Charm', 1, 'enchantment', act('Charm', {}, ask('wis', false))),
      spell('Booming Blade', 0, 'evocation', act('Booming Blade', dmg('8', 'thunder'))), weapon('Staff', 'meleeWeaponAttack', '5', 'bludgeoning')], { noGrant: true });
    await until(() => caster.items.filter(i => i.flags?.[M]?.maneuverId).length >= 34);
    await caster.update({ 'system.attributes.hp.bonus': 60, 'system.attributes.exertion.current': 30, 'system.spellResources.slots.1.override': 4, 'system.spellResources.slots.1.current': 3, 'system.spellResources.slots.3.override': 3, 'system.spellResources.slots.3.current': 2 });
    const ally = await Actor.create({ name: 'AM Ally check', type: 'npc', prototypeToken: { actorLink: true, disposition: 1, name: 'Ally' }, system: own.hp(60), items: [weapon('Hammer', 'meleeWeaponAttack', '11', 'bludgeoning'), weapon('Axe', 'meleeWeaponAttack', '10', 'slashing'), weapon('Bow', 'rangedWeaponAttack', '9', 'piercing')] });
    const foe = await Actor.create({ name: 'AM Foe check', type: 'npc', prototypeToken: { actorLink: false, disposition: -1, name: 'Foe' }, system: { ...own.hp(200), traits: { damageResistances: ['fire'], damageImmunities: ['poison'] } },
      items: [weapon('Club', 'meleeWeaponAttack', '6', 'bludgeoning')] });
    await foe.update({ 'system.abilities.wis.value': 6 });
    await foe.spellBooks.add({}); await until(() => Object.keys(foe.system.spellBooks ?? {}).length);
    const fb = Object.keys(foe.system.spellBooks)[0];
    await foe.createEmbeddedDocuments('Item', [{ ...spell('Charm', 1, 'enchantment', act('Charm', {}, ask('wis', false))), system: { ...spell('Charm', 1, 'enchantment', act('Charm', {}, ask('wis', false))).system, spellBook: fb } }]);
    const scene = await Scene.create({ name: 'AM magic field check', width: 3000, height: 1500, padding: 0, grid: { size: 100, type: 1, distance: 5, units: 'ft' }, tokenVision: false, ownership: { default: 2 } });
    const at = async (a, name, x) => ({ ...(await a.getTokenDocument({ x: x * 100, y: 500 })).toObject(), name });
    /* 25 feet between the caster and A; B beside A; C 15 feet from A; D 45 */
    await scene.createEmbeddedDocuments('Token', [await at(caster, 'Caster', 2), await at(ally, 'Ally', 6), await at(foe, 'A', 7), await at(foe, 'B', 8), await at(foe, 'C', 10), await at(foe, 'D', 16)]);
    await scene.activate(); await until(() => canvas.ready && canvas.scene?.id === scene.id && canvas.tokens.placeables.length === 6);
    const combat = await Combat.create({ scene: scene.id, active: true });
    await combat.createEmbeddedDocuments('Combatant', ['Caster', 'Ally', 'A', 'B', 'C', 'D'].map((n, i) => ({ tokenId: scene.tokens.getName(n).id, sceneId: scene.id, actorId: scene.tokens.getName(n).actorId, initiative: 30 - i })));
    await combat.startCombat();
    return { player: player.id, scene: scene.id, combat: combat.id, actors: [caster.id, ally.id, foe.id], known: caster.items.filter(i => i.flags?.[M]?.maneuverId).length, wizard: !!wizard };
  })()`);
  await timed(gm, LIB);
  player = await openBrowser({ port: 9482, gpu: true });
  if (!await enter(player, made.player)) throw new Error('the player never got in');
  await player.sleep(2500);
  await timed(player, LIB);
  if (!await pv(`return !!(await mc.until(() => canvas.ready && canvas.scene?.id === mc.scene.id && canvas.tokens.placeables.length === 6, 20000));`)) throw new Error('the player is not on the scene');

  /* ── the row ── */
  const frost = await cast('Frost', ['A', 'B']);
  const names = frost.chips.slice(1).map(c => c.replace(/ \d+$/, ''));
  check(['Ice', 'Bypass', 'Pressure', 'Stay', 'Exchange', 'Peak', 'Insight'].every(n => names.includes(n)) && /30 exertion left/.test(frost.chips[0] ?? ''), 'the player\'s card offers what fits a cold spell attack', J(frost.chips));
  check(!['Acid', 'Fire', 'Cleansing', 'Open Hand', 'Residue', 'Recall', 'Seeking', 'Harvest', 'Ricochet', 'Riposte', 'Countercast', 'Steadfast', 'Resonance'].some(n => names.includes(n)), 'and nothing that does not fit, no reaction among them', J(names));
  check((await ev(`await mc.until(() => mc.li(${J(frost.id)}), 4000); return mc.chips(${J(frost.id)}).length;`)) === 0, 'the GM does not see the player\'s row');
  const ice = await pv(`const p = await mc.press(${J(frost.id)}, 'Ice'); const which = mc.chips(${J(frost.id)}); const q = await mc.press(${J(frost.id)}, 'A'); return { which, note: q.note, after: mc.chips(${J(frost.id)}), ex: mc.ex() };`);
  check(ice.which.join('|') === 'Ice, on whom?|A|B|Back', 'two were struck: the row asks which', J(ice.which));
  const iced = await ev(`await mc.until(() => mc.fx('A').length, 5000); return [mc.fx('A'), mc.fx('B')];`);
  check(J(iced) === '[["Ice*~"],[]]' && ice.ex === 29 && !ice.after.length && /double bludgeoning/.test(ice.note?.text ?? ''), 'it is on that one alone, paid for, said, and the row is gone', J([iced, ice]));

  /* ── the marks an attack takes ── */
  const hammer = await ev(`await mc.aim('A'); const h = await mc.use('Ally', 'Hammer'); await mc.wait(300); const n = await mc.hurt(h, 'A'); return { n, said: await mc.waitSaid(/becomes 22/), fx: mc.fx('A'), save: await mc.save('A', 'con'), left: await mc.spent('A') };`);
  check(hammer.n === 22 && !!hammer.said, 'a hammer for 11 takes 22', J(hammer));
  check(J(hammer.fx) === '["Ice~"]' && /dis/.test(hammer.save) && !hammer.left.length, 'the other half, its next save, is spent on its own', J(hammer));
  await cast('Splash', ['A'], 'Acid');
  const twice = await ev(`await mc.until(() => mc.fx('A').length); await mc.aim('A'); const x = await mc.use('Ally', 'Axe'); const n = await mc.hurt(x, 'A', 2); return n;`);
  check(twice === 20, 'the GM\'s own Double on top of it is still double, not four times', J(twice));
  await cast('Splash', ['A'], 'Acid');
  const wrong = await ev(`await mc.until(() => mc.fx('A').length); await mc.aim('A'); const x = await mc.use('Ally', 'Bow'); const n = await mc.hurt(x, 'A'); return [n, mc.fx('A')];`);
  check(J(wrong) === '[9,[]]', 'another type of damage is not doubled, and the mark went with that attack', J(wrong));
  await cast('Dart', ['A'], 'Force');
  const bow = await ev(`await mc.until(() => mc.fx('A').length); await mc.aim('A'); const x = await mc.use('Ally', 'Bow'); return mc.hurt(x, 'A');`);
  check(bow === 18, 'Force and an arrow: double', J(bow));

  await reset();
  const rot = await cast('Rot', ['A'], 'Necrotic');
  const drain = await ev(`await mc.until(() => mc.fx('A').length); const own = await mc.hurt(${J(rot.id)}, 'A'); const kept = mc.fx('A').length; await mc.aim('A'); const x = await mc.use('Ally', 'Axe'); const was = mc.hp('Caster'); await mc.hurt(x, 'A'); await mc.until(() => mc.hp('Caster') !== was, 4000); return { kept, got: mc.hp('Caster') - was, left: mc.fx('A') };`);
  check(drain.kept === 1 && drain.got === 5 && !drain.left.length, 'Necrotic: not spent by its own spell; the next attack for 10 heals 5', J(drain));

  await cast('Glare', ['A'], 'Radiant');
  await ev(`await mc.until(() => mc.fx('A').length); return 1;`);
  const glare = await cast('Glare', ['A']);
  const light = await ev(`await mc.until(() => mc.fx('A').join() === 'Radiant~', 5000); const fx = mc.fx('A'); await mc.hurt(${J(glare.id)}, 'A'); await mc.waitSaid(/light bursts/); return { fx, burst: mc.note('magic')?.chips, save: await mc.save('A', 'dex'), left: await mc.spent('A') };`);
  check(J(light.fx) === '["Radiant~"]' && /dis/.test(light.save) && !light.left.length && J(light.burst) === '["B: 5 radiant","½"]', 'Radiant before a save: disadvantage once, and half the light on the one beside', J(light));
  await cast('Beam', ['A'], 'Radiant');
  const beams = await pv(`await mc.until(() => mc.fx('A').length, 5000); await mc.aim('A'); const a = game.messages.get(await mc.use('Caster', 'Beam')).rolls[0].formula; await mc.until(() => !mc.fx('A').length, 5000); const b = game.messages.get(await mc.use('Caster', 'Beam')).rolls[0].formula; return [a, b];`);
  check(/^2d20adv/.test(beams[0]) && /^1d20/.test(beams[1]), 'before a spell attack: advantage on that one, not the next', J(beams));

  await reset();
  const boom = await cast('Boom', ['A'], 'Thunder');
  const deaf = await ev(`await mc.until(() => mc.fx('A').length); const on = mc.actor('A').statuses.has('deafened'); await mc.aim('Caster'); await mc.use('A', 'Charm'); await mc.waitSaid(/deafened by Thunder/); const n = game.messages.contents.findLast(m => m.flags?.[mc.M]?.magic?.saves); const b = mc.button(n.id, 'A:'); if (!b) return { on, none: mc.chips(n.id) }; await mc.d20(1, async () => { b.click(); await mc.waitSaid(/stumbles|gets the words/); }); return { on, said: mc.said(/stumbles/) };`);
  check(deaf.on && !!deaf.said, 'Thunder: deafened, and its spell asks for a save it can fail', J(deaf));
  check(!boom.chips.some(c => c.startsWith('Pressure')), 'Pressure is not offered where a success takes half anyway', J(boom.chips));

  /* ── damage on the notes ── */
  await reset();
  await ev(`await mc.to('Caster'); return 1;`);
  const f1 = await cast('Flame', ['A']); await ev(`return mc.hurt(${J(f1.id)}, 'A');`);
  const f2 = await cast('Flame', ['A']); await ev(`return mc.hurt(${J(f2.id)}, 'A');`);
  const f2b = await pv(`return (await mc.press(${J(f2.id)}, 'Fire')).note;`);
  const again = await ev(`await mc.until(() => mc.note('magic')?.chips.length, 5000); const n = mc.note('magic'), was = mc.hp('A'); mc.button(n.id, 'A:')?.click(); await mc.until(() => mc.hp('A') !== was, 4000); await mc.wait(400); return { chips: n.chips, took: was - mc.hp('A'), done: mc.chips(n.id) };`);
  check(!f1.chips.some(c => c.startsWith('Fire')) && J(again.chips) === '["A: 12 fire","½"]' && again.took === 12 && J(again.done) === '["A takes 12 fire"]', 'Fire: only once it has burned before; the GM presses the damage, once', J([f1.chips[1], again]));
  const theirs = await pv(`await mc.until(() => mc.chips(${J(f2b?.id)}).length, 4000); return [mc.chips(${J(f2b?.id)}), mc.li(${J(f2b?.id)})?.querySelectorAll('[data-am-magic]').length];`);
  check(J(theirs) === '[["A takes 12 fire"],0]', 'the player sees what was dealt, and has no button for a creature that is not theirs', J(theirs));
  const bolt = await cast('Bolt', ['A'], 'Lightning');
  const spread = await ev(`await mc.until(() => mc.note('magic')?.text.startsWith('Lightning') && mc.note('magic').chips.length, 5000); const n = mc.note('magic'); const was = mc.hp('C'); mc.li(n.id).querySelectorAll('[data-am-magic=half]')[1]?.click(); await mc.until(() => mc.hp('C') !== was, 4000); return { chips: n.chips, c: was - mc.hp('C') };`);
  check(J(spread.chips) === '["B: 20 lightning","½","C: 20 lightning","½"]' && spread.c === 10, 'Lightning runs to the enemies within 15 feet, and ½ deals half', J(spread));
  const flame = await cast('Flame', ['B'], 'Pressure');
  check(/^Pressure/.test(flame.note?.text ?? '') && J(await ev(`await mc.until(() => mc.note('magic')?.text.startsWith('Pressure') && mc.note('magic').chips.length, 5000); return mc.note('magic').chips;`)) === '["B: 6 fire","½"]', 'Pressure: half of a spell that missed', J(flame.note));
  const peak = await pv(`await mc.aim('A'); const id = await mc.use('Caster', 'Blast'); await mc.press(id, 'Peak'); await mc.until(() => game.messages.get(id).rolls.at(-1).total === 24, 5000); return [game.messages.get(id).rolls.at(-1).total, mc.li(id).innerText.includes('24')];`);
  check(J(peak) === '[24,true]', 'Peak: 4d6 is 24, on the card too', J(peak));

  /* A cantrip rolled with a weapon has the weapon's card (WeaponSpells) */
  const blade = await pv(`await mc.aim('A'); const { WeaponSpells } = await import('/modules/a5e-mancer/scripts/utils/weaponSpells.js'); const c = mc.actor('Caster'); await WeaponSpells.cast(c, c.items.getName('Booming Blade'), null, { skipRollDialog: true }); await mc.wait(400); const id = mc.card().id;
    const chips = mc.chips(id); const p = await mc.press(id, 'Pressure'); return { card: mc.card().system.actorName, id, chips, note: p.note?.text ?? p };`);
  const edge = await ev(`await mc.until(() => mc.note('magic')?.text.startsWith('Pressure') && mc.note('magic').chips.length, 5000); return mc.note('magic').chips;`);
  const offered = blade.chips.map(c => c.replace(/ \d+$/, ''));
  check(blade.card === 'Staff' && offered.includes('Thunder') && !offered.includes('Bypass') && J(edge) === '["A: 4 thunder","½"]', 'a cantrip rolled with a weapon: offered on the weapon\'s card, for the cantrip\'s own damage alone', J([blade, edge]));

  /* ── healing ── */
  const open = await pv(`await mc.aim('Ally'); const id = await mc.use('Caster', 'Mend'); const chips = mc.chips(id); await mc.press(id, 'Open Hand'); await mc.until(() => game.messages.get(id).rolls[0].total === 12, 5000); return [chips, game.messages.get(id).rolls[0].total];`);
  check(open[1] === 12 && !open[0].some(c => c.startsWith('Cleansing')), 'Open Hand: 3d4 heals 12; Cleansing is not offered with nothing to cleanse', J(open));
  await ev(`const { ConditionAutomation } = await import('/modules/a5e-mancer/scripts/utils/conditionAutomation.js'); mc.CA = ConditionAutomation; await mc.actor('Ally').toggleStatusEffect('poisoned', { active: true }); await ConditionAutomation.setRounds(mc.actor('Ally'), 'poisoned', 5); return 1;`);
  const one = await cast('Mend', ['Ally'], 'Cleansing');
  check((await ev(`await mc.until(() => mc.CA.roundsOf(mc.actor('Ally'), 'poisoned')?.n === 2, 5000); return mc.CA.roundsOf(mc.actor('Ally'), 'poisoned')?.n;`)) === 2, 'Cleansing: three healing dice, three rounds off five', J(one.note));
  await ev(`const { SpellConditions } = await import('/modules/a5e-mancer/scripts/utils/spellConditions.js'); await SpellConditions.give(mc.actor('Ally'), mc.actor('A').items.find(i => i.name === 'Charm'), 'frightened', '1m'); return 1;`);
  const two = await pv(`await mc.until(() => mc.actor('Ally').statuses.has('frightened'), 4000); await mc.aim('Ally'); const id = await mc.use('Caster', 'Mend'); await mc.press(id, 'Cleansing'); const asks = mc.chips(id); await mc.press(id, 'Poisoned'); return asks;`);
  check(two.length === 4 && /rounds left: 2/.test(two[1]) && /rounds left: 10/.test(two[2]) && await ev(`return !!(await mc.until(() => !mc.actor('Ally').statuses.has('poisoned'), 5000));`), 'two of them: it asks which, and one with no rounds left is over', J(two));
  await ev(`await mc.actor('Ally').toggleStatusEffect('frightened', { active: false }); return 1;`);

  /* ── the new ones ── */
  await reset();
  const venom = await cast('Venom', ['A'], 'Poison');
  const sick = await ev(`await mc.until(() => mc.fx('A').length); const out = { save: await mc.save('A', 'wis'), check: mc.actor('A').getDefaultAbilityCheckData('str', {}).rollFormula, rolls: [] };
    out.attack = mc.actor('A').BonusesManager.prepareAttackBonuses(mc.actor('A').items.getName('Club'), 'meleeWeaponAttack').map(([, b]) => b.formula + ' ' + b.default).join();
    out.struck = game.messages.get(await mc.use('A', 'Club'))?.rolls[0].formula;
    for (const d of [1, 1, 20]) { if (d === 20) for (const e of mc.actor('A').effects.filter(e => e.name === 'Poison')) await e.update({ 'system.changes': [] }); await mc.to('A'); const n = await mc.until(() => { const x = mc.note('magic'); return x && /venom works/.test(x.text) && !out.rolls.some(r => r.id === x.id) ? x : null; }, 6000); if (!n) { out.rolls.push('no ask'); break; } await mc.wait(200);
      const said = mc.said(/venom holds|throws off/); await mc.d20(d, async () => { mc.button(n.id, 'A:').click(); await mc.until(() => mc.said(/venom holds|throws off/) !== said, 6000); }); await mc.wait(300);
      out.rolls.push({ id: n.id, die: mc.actor('A').effects.find(e => e.name === 'Poison')?.flags[mc.M].magicMark.die ?? 'gone' }); }
    return out;`);
  check(/1d4/.test(sick.save) && /1d4/.test(sick.check) && sick.attack === '-1d4 true' && /1d4/.test(sick.struck), 'Poison: -1d4 at once, on saves, checks and attacks', J(sick));
  check(sick.rolls.map(r => r.die).join() === '1,2,gone', 'its own turn asks for the save: a failure is d6, a second d8, a success ends it', J(sick.rolls));

  await reset();
  const dart = await cast('Dart', ['A']); await ev(`return mc.hurt(${J(dart.id)}, 'A');`);
  await pv(`return mc.press(${J(dart.id)}, 'Stay');`);
  const stay = await ev(`await mc.until(() => mc.fx('A').length); const n0 = mc.note('magic').id; await mc.scene.updateEmbeddedDocuments('Token', [{ _id: mc.token('A').id }], { movement: { [mc.token('A').id]: { waypoints: [{ x: 700, y: 700, action: 'displace' }] } } }); await mc.wait(900); const kept = mc.fx('A').length; await mc.token('A').update({ x: 700, y: 500 }); await mc.waitSaid(/A moved/); const n = mc.note('magic'); return { kept, chips: n.chips, left: mc.fx('A') };`);
  check(stay.kept === 1 && J(stay.chips) === '["A: 4 force","½"]' && !stay.left.length, 'Stay: moved by another it holds; on its first own move, half of the 8 again', J(stay));
  /* A save, and no farther than 60 feet: "the exchange sounds overpowered too, it needs a nerf, a save at least", and of 30 feet: "farther is fine, make it 60" (2027-01-02) */
  const near = await cast('Dart', ['C']);
  check(near.chips.some(c => /^Exchange 2$/.test(c)), 'Exchange: offered for a creature 40 feet away', J(near.chips));
  const far = await cast('Dart', ['D']);
  check(!far.chips.some(c => /^Exchange/.test(c)) && far.chips.some(c => /^Stay/.test(c)), 'Exchange: not offered for a creature 70 feet away', J(far.chips));
  const trade = async (who, d) => { await reset(); const id = (await cast('Dart', [who], 'Exchange')).id, mine = await pv(`await mc.wait(300); return mc.chips(mc.note('magic').id);`);
    return { mine, ...await ev(`const end = /swap places \\(|stays where it is/, was = mc.said(end), n = await mc.until(() => { const x = mc.note('magic'); return x?.chips.length && /^Exchange/.test(x.text) ? x : null; }, 6000); if (!n) return { none: mc.note('magic') };
      const at = () => ['Caster', '${who}'].map(k => mc.token(k)._source.x / 100), out = { text: n.text, chips: n.chips, left: mc.ex(), before: at() };
      await mc.d20(${d}, async () => { mc.button(n.id, '${who}:').click(); await mc.until(() => mc.said(end) !== was, 8000); }); await mc.wait(500);
      return { ...out, after: at(), again: !!mc.button(n.id, '${who}:'), done: mc.chips(n.id), said: mc.said(end) };`) }; };
  const held = await trade('A', 20);
  check(J(held.chips) === '["A: Constitution save, DC 14"]' && held.left === 28 && J(held.before) === '[2,7]' && !held.mine.length, 'Exchange: 2 exertion, and the creature has a Constitution save, which is the GM\'s to roll', J(held));
  check(J(held.after) === '[2,7]' && /A stays where it is/.test(held.said) && !held.again && /against DC 14/.test(held.done[0] ?? ''), 'a success: nobody moves, and there is no second save', J(held));
  const swap = await trade('A', 1);
  check(J(swap.after) === '[7,2]' && /swap places/.test(swap.said) && !swap.again, 'a failure: a player and a creature of the GM\'s in each other\'s place', J(swap));
  await ev(`await mc.scene.updateEmbeddedDocuments('Token', [{ _id: mc.token('Caster').id, x: 200 }, { _id: mc.token('A').id, x: 700 }], { animate: false }); await mc.wait(500); return 1;`);

  /* The elites (2.99.18) move tokens themselves: one that runs has moved, and what Stay then deals is the caster's doing */
  await reset();
  await ev(`const { EliteItems } = await import('/modules/a5e-mancer/scripts/utils/eliteItems.js'); mc.EliteItems = EliteItems; const a = mc.actor('A'); mc.stood = { x: mc.token('A')._source.x, y: mc.token('A')._source.y };
    mc.first = () => game.combats.find(c => c.scene?.id === mc.scene.id).combatants.find(c => c.tokenId === mc.token('A').id && !c.flags?.[mc.M]?.second);
    await a.update({ 'system.details.elite': true }); await mc.until(() => EliteItems.deeds(mc.actor('A')).length === 3, 9000);
    await mc.actor('A').update({ ['flags.' + mc.M + '.elite']: { kind: 'beast', who: 'most' } }); await EliteItems.sync(mc.actor('A'), 'kind'); await mc.until(() => EliteItems.item(mc.actor('A'), 'run'), 6000); await mc.to('Caster'); return true;`);
  const jab = await cast('Dart', ['A']); await ev(`return mc.hurt(${J(jab.id)}, 'A');`);
  await pv(`return mc.press(${J(jab.id)}, 'Stay');`);
  const ran = await ev(`await mc.until(() => mc.fx('A').length); await mc.to('A'); const sum = () => Object.fromEntries(mc.first().flags[mc.M]?.temper?.hurt ?? [])[mc.token('Caster').id] ?? 0, was = sum(), x = mc.token('A')._source.x, n0 = mc.note('magic')?.id, hp = mc.hp('A');
    const run = mc.EliteItems.item(mc.actor('A'), 'run'); await run.activate([...run.actions.keys()][0], { skipRollDialog: true }); await mc.until(() => mc.note('magic')?.id !== n0, 6000); await mc.wait(300); const note = mc.note('magic');
    if (note?.id !== n0) { mc.button(note.id, 'A: 4 force')?.click(); await mc.until(() => mc.hp('A') !== hp, 4000); await mc.wait(500); }
    const out = { went: Math.abs(mc.token('A')._source.x - x) > 0, chips: note?.chips, text: note?.text, took: hp - mc.hp('A'), his: sum() - was, left: mc.fx('A') };
    await mc.actor('A').update({ 'system.details.elite': false }); await mc.until(() => !mc.EliteItems.deeds(mc.actor('A')).length, 6000); await mc.scene.updateEmbeddedDocuments('Token', [{ _id: mc.token('A').id, ...mc.stood }], { animate: false }); await mc.to('Caster'); return out;`);
  check(ran.went && ran.took === 4 && !ran.left.length && /A moved/.test(ran.text ?? ''), 'Stay on an elite: the run of its own maneuver opens the wound', J(ran));
  check(ran.his === 4, 'and the elite puts that damage down to the caster, in its own turn too', J(ran));
  await reset();

  const link = await cast('Blast', ['A', 'B', 'C'], 'Soul Link');
  const shared = await ev(`await mc.until(() => mc.fx('C').length); const was = ['A', 'B', 'C', 'D'].map(mc.hp); await mc.aim('A'); const x = await mc.use('Ally', 'Axe'); await mc.hurt(x, 'A'); await mc.until(() => mc.hp('C') !== was[2], 4000); await mc.wait(300); return ['A', 'B', 'C', 'D'].map((n, i) => was[i] - mc.hp(n));`);
  check(J(shared) === '[10,5,5,0]', 'Soul Link: 10 to one is 5 to each other, once', J([shared, link.note]));
  await reset();
  await cast('Dart', ['A'], 'Forewarning');
  const spoiled = await ev(`await mc.until(() => mc.fx('A').length); await mc.aim('Ally'); const a = game.messages.get(await mc.use('A', 'Club')).rolls[0].formula; await mc.until(() => !mc.fx('A').length, 4000); const b = game.messages.get(await mc.use('A', 'Club')).rolls[0].formula; return [a, b];`);
  check(/dis/.test(spoiled[0]) && !/dis/.test(spoiled[1]), 'Forewarning: its first attack, not the second', J(spoiled));

  /* ── what is learned, and by whom ── */
  await cast('Dart', ['A'], 'Insight');
  const seen = await pv(`return mc.waitSaid(/resists: fire/);`);
  await cast('Dart', ['A'], 'Premonition');
  const weak = await pv(`return mc.waitSaid(/weakest saving throw/);`);
  check(/Immune to: poison/.test(seen ?? '') && /Wisdom/.test(weak ?? '') && !/Strength/.test(weak ?? ''), 'Insight and Premonition tell the player', J([seen, weak]));
  await cast('Dart', ['A'], 'Farsight');
  const asked = await ev(`const q = await mc.ask('farsight'); if (!q) return null; mc.button(q.id, 'Club')?.click(); await mc.wait(700); return q;`);
  check(asked?.chips.includes('Club') && !asked.whisper.includes(made.player) && /will use Club/.test(await pv(`return mc.waitSaid(/will use/);`) ?? ''), 'Farsight: the GM is asked, the player is told', J(asked));

  /* ── the round, the Ready action, the leftover charge ── */
  await reset(); await ev(`await mc.to('Caster'); return 1;`);
  const first = await cast('Blast', ['A']);
  const echo = await cast('Blast', ['A', 'B'], 'Resonance');
  const rung = await ev(`await mc.until(() => mc.fx('A').length, 5000); await mc.wait(300); return [mc.fx('A'), mc.fx('B'), await mc.save('A', 'dex')];`);
  check(!first.chips.some(c => c.startsWith('Resonance')) && J(rung.slice(0, 2)) === '[["Resonance~"],[]]' && /dis/.test(rung[2]), 'Resonance: only at the one its school struck this round', J([rung, echo.chips]));
  const noReady = !echo.chips.some(c => c.startsWith('Recall'));
  const recall = await pv(`const slots = () => mc.actor('Caster').system.spellResources.slots[3].current; const id = await mc.use('Caster', 'Blast'); const before = mc.chips(id).some(c => c.startsWith('Recall')); await mc.use('Caster', 'Ready').catch(() => null); await mc.wait(400); const chip = mc.chips(id).some(c => c.startsWith('Recall')); await mc.actor('Caster').update({ 'system.spellResources.slots.3.current': 1 }); const p = chip ? await mc.press(id, 'Recall') : null; await mc.wait(300); return [before, chip, slots(), p?.note?.text ?? p, mc.actor('Caster').system.spellResources.slots[3], game.messages.get(id).system.castingLevel];`);
  check(noReady && J(recall.slice(0, 3)) === '[false,true,2]', 'Recall: once Ready is used in that turn, and the slot is back', J([noReady, recall]));
  const left = await pv(`const id = await mc.use('Caster', 'Blast'); const e = mc.ex(), old = mc.card('Residue')?.id; const b = mc.button(id, 'Residue'); b?.click(); const app = await mc.until(() => [...foundry.applications.instances.values()].find(a => /Residue/.test(a.title ?? '')), 8000); await mc.wait(600); [...(app?.element.querySelectorAll('button') ?? [])].find(x => x.innerText.trim() === 'Roll')?.click(); await mc.until(() => mc.card('Residue') && mc.card('Residue').id !== old, 8000); await mc.until(() => mc.ex() !== e && !mc.chips(id).length, 4000); const r = mc.card('Residue'); return [r?.rolls.map(x => x.formula.replace(/\\[[^\\]]*\\]/g, '')), r?.system.rollData.map(x => x.damageType ?? x.attackType), e - mc.ex(), mc.chips(id).length];`);
  check(/^1d20/.test(left[0]?.[0] ?? '') && left[0]?.[1] === '3d8' && left[1]?.join() === 'rangedSpellAttack,cold' && left[2] === 3 && left[3] === 0, 'Residue: its attack and 3d8 cold after a 3rd-level cold spell, for 3 exertion', J(left));

  /* ── reactions ── */
  await reset();
  await ev(`await mc.actor('A').update({ 'system.attributes.hp.value': 3 }); return 1;`);
  const kill = await cast('Dart', ['A']); await ev(`return mc.hurt(${J(kill.id)}, 'A');`);
  const harvest = await pv(`const q = await mc.ask('harvest'); if (!q) return null; await mc.press(q.id, 'B'); await mc.until(() => !game.messages.get(q.id), 5000); return { q, gone: !game.messages.get(q.id), ex: mc.ex() };`);
  check(/5 force damage to spare/.test(harvest?.q.text ?? '') && harvest.q.whisper.includes(made.player) && harvest.gone && harvest.ex === 29 && J(await ev(`await mc.until(() => mc.note('magic')?.chips.length, 4000); return mc.note('magic').chips;`)) === '["B: 5 force","½"]', 'Harvest: the player is asked, and the rest goes on to another', J(harvest));
  await reset();
  await cast('Charm', ['A']);
  await ev(`const id = mc.card('Charm').id; mc.token('A').object.control({ releaseOthers: true }); const p = await mc.until(() => mc.li(id)?.querySelector('.save-prompt'), 4000); await mc.d20(20, async () => { (p.querySelector('button') ?? p).click(); await mc.wait(1500); }); return 1;`);
  const ricochet = await pv(`const q = await mc.ask('ricochet'); if (!q) return null; await mc.press(q.id, 'B'); return { chips: q.chips, text: mc.note('magic')?.text };`);
  check(J(ricochet?.chips) === '["Use it on:","B 1"]' && J(await ev(`await mc.until(() => mc.note('magic')?.chips.length, 4000); return mc.note('magic').chips;`)) === '["B: Wisdom save, DC 14"]', 'Ricochet: resisted, the spell passes to the nearest for the same save', J(ricochet));
  await ev(`await mc.actor('Caster').update({ 'system.attributes.hp.temp': 10 }); await mc.aim('Caster'); const c = await mc.use('A', 'Club'); mc.token('Caster').object.control({ releaseOthers: true }); mc.li(c).querySelector('.damage-buttons').children[5].click(); return 1;`);
  const riposte = await pv(`const q = await mc.ask('riposte'); if (!q) return null; await mc.press(q.id, 'A'); return q;`);
  check(/absorbs 6 damage/.test(riposte?.text ?? '') && J(await ev(`await mc.until(() => mc.note('magic')?.text.startsWith('Riposte') && mc.note('magic').chips.length, 4000); return mc.note('magic').chips;`)) === '["A: 3 bludgeoning","½"]', 'Riposte: a ward that took a melee blow gives half of it back', J(riposte));
  await ev(`await mc.aim('Caster'); await mc.use('A', 'Charm'); return 1;`);
  const counter = await pv(`const q = await mc.ask('countercast'); if (!q) return null; const s = mc.actor('Caster').system.spellResources.slots[1].current; await mc.press(q.id, 'Countercast'); await mc.waitSaid(/against A \\d+/); return { text: q.text, slot: s - mc.actor('Caster').system.spellResources.slots[1].current, said: mc.said(/against A \\d+/) };`);
  check(/A casts Charm/.test(counter?.text ?? '') && counter.slot === 1 && !!counter.said, 'Countercast: an enemy near casts what the player has too; a slot, and both checks rolled', J(counter));

  await reset(); await ev(`await mc.to('A'); await mc.actor('Caster').toggleStatusEffect('concentration', { active: true }); const { ConditionAutomation } = await import('/modules/a5e-mancer/scripts/utils/conditionAutomation.js'); ConditionAutomation.expectSave(mc.actor('Caster'), 'con', { kind: 'concentration', dc: 25 }); await mc.d20(1, () => mc.actor('Caster').rollSavingThrow('con', { saveType: 'concentration' })); return 1;`);
  const hold = await pv(`const q = await mc.ask('steadfast'); if (!q) return null; await mc.press(q.id, 'Hold on'); await mc.until(() => mc.actor('Caster').effects.some(e => e.flags?.[mc.M]?.magicMark?.id === 'steadfast'), 5000); await mc.wait(200); return { chips: q.chips, after: mc.chips(q.id), on: mc.actor('Caster').statuses.has('concentration'), walk: mc.actor('Caster').system.attributes.movement.walk.distance, ex: mc.ex() };`);
  check(J(hold?.chips) === '["Hold on 3","Let the spell go"]' && !hold.after.length && hold.on && hold.walk === 15 && hold.ex === 27, 'Steadfast: held for 3 exertion at half speed, its buttons answered', J(hold));
  const ends = await ev(`await mc.to('Caster'); const during = mc.actor('Caster').statuses.has('concentration') && mc.fx('Caster').length; await mc.to('Ally'); const q = await mc.until(() => mc.said(/time is up/), 5000); return [!!during, !!q, mc.actor('Caster').statuses.has('concentration')];`);
  const go = await pv(`const q = await mc.ask('steadfast'); await mc.press(q.id, 'Let the spell go'); await mc.until(() => !mc.actor('Caster').statuses.has('concentration'), 5000); return mc.actor('Caster').statuses.has('concentration');`);
  check(J(ends) === '[true,true,true]' && go === false, 'at the end of the next turn it asks again; let go, concentration ends', J([ends, go]));

  /* ── what can be paid for ── */
  await ev(`await mc.actor('Caster').update({ 'system.attributes.exertion.current': 1 }); return 1;`);
  const poor = await cast('Frost', ['A']);
  check(poor.chips.length > 2 && poor.chips.slice(1).every(c => / 1$/.test(c)), 'with 1 exertion left, only what costs 1', J(poor.chips));
  await reset();
  const older = await pv(`await mc.aim('A'); const a = await mc.use('Caster', 'Frost'); const had = mc.chips(a).length > 0; const b = await mc.use('Caster', 'Dart'); await mc.wait(300); return [had, mc.chips(a).length, mc.chips(b).length > 0];`);
  check(J(older) === '[true,0,true]', 'only the latest spell has a row', J(older));

  /* ── the checkbox ── */
  await ev(`await game.settings.set(mc.M, 'magicOffers', false); await mc.actor('A').update({ 'system.attributes.hp.value': 3 }); return 1;`);
  const off = await cast('Dart', ['A']);
  const quiet = await ev(`await mc.hurt(${J(off.id)}, 'A'); await mc.wait(900); return !game.messages.contents.slice(-4).some(m => m.flags?.[mc.M]?.magicAsk);`);
  check(!off.chips.length && quiet, 'switched off: no row and no reaction card', J([off.chips, quiet]));
  await ev(`await mc.actor('A').update({ 'system.attributes.hp.value': 200 }); return 1;`);
  const sheet = await pv(`await mc.aim('A', 'B'); await mc.use('Caster', 'Splash'); const e = mc.ex(); const id = await mc.use('Caster', 'Acid'); const chips = mc.chips(id); await mc.press(id, 'B'); await mc.wait(300); return { chips, paid: e - mc.ex(), after: mc.chips(id) };`);
  check(sheet.chips.join('|') === 'Acid, on whom?|A|B' && sheet.paid === 1 && !sheet.after.length && J(await ev(`await mc.until(() => mc.fx('B').length, 5000); return mc.fx('B');`)) === '["Acid*"]', 'used from the sheet it does the same, and is paid for once', J(sheet));
  await ev(`await game.settings.set(mc.M, 'magicOffers', true); return 1;`);
  check((await pv(`return !!(await mc.until(() => mc.chips(mc.card('Splash').id).length === 0, 1500)) && (await cast2());
    async function cast2() { const id = await mc.use('Caster', 'Frost'); return mc.chips(id).length > 0; }`)) === true, 'switched on again without a reload');

  /* ── the level-up window ── */
  if (made.wizard) {
    const levels = await ev(`const M = mc.M; const src = mc.actor('Caster').toObject(); const st = await Actor.create({ name: 'AM student check', type: 'character', items: src.items.filter(i => i.type === 'class' || ['suggestion', 'recall', 'stay'].includes(i.flags?.[M]?.maneuverId)) }, { noGrant: true });
      const cls = st.items.find(i => i.type === 'class'), out = [];
      for (const n of [3, 5]) { cls.updateSource({ 'system.classLevels': n }); st.prepareData(); await a5eMancer.AM.openLevelUp(st); const d = a5eMancer.AM.levelUpDialog; await mc.until(() => d.element?.querySelector('.am-magic-later, .am-maneuver-kind'), 30000); await mc.wait(300);
        out.push([mc.strip(d.element?.querySelector('.am-magic-later')?.innerText), mc.strip(d.element?.querySelector('.am-maneuver-kind .am-counter-badge')?.innerText)]); await d.close(); }
      await st.delete(); return out;`);
    check(/: 1\.$/.test(levels[0][0]) && !levels[0][1] && !levels[1][0] && levels[1][1] === '0/2', 'Dominion and Hold at 4th have nothing left: the pick waits, and 6th offers two', J(levels));
  }
} catch (err) {
  failures++;
  console.log(`  FAIL  the check could not go on: ${err.message}`);
}
try { await player?.close(); } catch {}
try {
  await timed(gm, `(async () => {
    if (game.settings.get('a5e-mancer', 'magicOffers') !== true) await game.settings.set('a5e-mancer', 'magicOffers', true);
    const actors = game.actors.filter(a => /^AM (Caster|Ally|Foe|student) check$/.test(a.name)), scene = game.scenes.getName('AM magic field check');
    const mine = game.messages.filter(m => actors.some(a => String(m.system?.actorId ?? '').includes(a.id) || m.speaker?.actor === a.id) || (scene && m.speaker?.scene === scene.id));
    if (mine.length) await ChatMessage.deleteDocuments(mine.map(m => m.id));
    for (const c of game.combats.filter(c => c.scene?.id === scene?.id)) await c.delete();
    const back = game.scenes.find(s => s.id !== scene?.id && s.navigation); if (back) await back.activate();
    await scene?.delete(); for (const a of actors) await a.delete();
    for (const u of game.users.filter(u => u.name === 'AM magic player')) await u.delete();
    return true;
  })()`, 60000);
} catch (err) { console.log('        not cleaned up: ' + err.message); }
for (const [who, b] of [['GM', gm], ['player', player]]) {
  const bad = (b?.console ?? []).filter(l => /^\[(error|exception)\]/.test(l) && /a5e-mancer/i.test(l));
  check(!bad.length, `no errors naming a5e-mancer on the ${who}'s console`, bad.slice(0, 4).map(l => l.slice(0, 300)).join(' | '));
}
await gm.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
