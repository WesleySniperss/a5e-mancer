/* Press the Attack and Fall Back as one pair, in real Foundry
 * (TableRules, PressAttack, FallBack, HouseRules, 2026-12-24).
 *
 * "But the two are connected, so they have to be reworked together"; "one
 * attack; replace it all in the compendiums" (the user, 2026-12-24). As a GM
 * with the canvas on:
 *   - the four masters (Press the Attack, Fall Back, Pressing Bravado,
 *     Reaction Time) are in House Rules with the table's words; a Fall Back
 *     master still as 2.99.9 wrote it is rewritten, one edited by hand is not;
 *   - a5e's compendiums show the masters' words, their stored text untouched;
 *     an entry brought onto an actor or into the world's items has them;
 *   - pressing a targeted creature: Pressing and Exposed on the attacker,
 *     until the start of its next turn; a5e's own empty effect is not made;
 *   - its melee attack on that creature has the expertise die; on another
 *     creature, at disadvantage, or made by an ally, it has none;
 *   - an attack against the one pressing has advantage and spends Exposed;
 *   - Fall Back ends the press, die and Exposed both; Followed exposes;
 *   - a creature already pressed can't be pressed by another; no target, no
 *     press; a token with its own actor (unlinked) is pressed the same.
 * Everything it makes it deletes.
 *
 *   node tools/checks/pressattack.mjs --url <a copy's url> --user <a GM's user id>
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

const b = await openBrowser({ port: 9477, width: 1500, height: 900 });
const ev = (expr, ms = 300000) => Promise.race([b.evaluate(expr),
  new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer: ' + expr.trim().slice(0, 70))), ms))]);

try {
  await b.send('Page.navigate', { url: `${BASE}/join` });
  await b.sleep(3000);
  await b.evaluate(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'join', userid: ${JSON.stringify(USER)}, userId: ${JSON.stringify(USER)}, password: '' }) }).then(r => r.status)`);
  await b.evaluate("localStorage.setItem('core.noCanvas', 'false')");
  await b.send('Page.navigate', { url: `${BASE}/game` });
  let ready = false;
  for (let i = 0; i < 400 && !ready; i++) { await b.sleep(1000); try { ready = await b.evaluate('!!(window.game?.ready && globalThis.a5eMancer && canvas?.ready)'); } catch {} }
  if (!ready) throw new Error('the world never came up');
  console.log(await ev(`'a5e ' + game.system.version + ', a5e-mancer ' + game.modules.get('a5e-mancer').version`));

  const r = await ev(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const until = async (ok, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (ok()) return true; } catch {} await wait(100); } return false; };
    const base = '/modules/a5e-mancer/scripts/utils/';
    const { FallBack } = await import(base + 'fallBack.js');
    const { PressAttack } = await import(base + 'pressAttack.js');
    const { HouseRules } = await import(base + 'houseRules.js');
    const { TableRules } = await import(base + 'tableRules.js');
    const out = {};
    const text = (h) => { const d = document.createElement('div'); d.innerHTML = h ?? ''; return d.textContent.replace(/\\s+/g, ' ').trim(); };
    for (const c of game.combats.filter(c => c.getFlag('a5e-mancer', 'test') === 'AM press')) await c.delete();
    for (const a of game.actors.filter(x => /^AM press /.test(x.name))) await a.delete();

    /* The masters */
    const NEW = {
      'Fall Back|interaction': /If the creature was using .*that ends.*Follow\\..*Stay\\..*Exposed\\./,
      'Press the Attack|interaction': /and you are exposed\\..*Exposed\\. The next attack roll/,
      'Pressing Bravado|feature': /if Press the Attack leaves you exposed, the next attack against you gains an expertise die instead of advantage/,
      'Reaction Time|feature': /but are still exposed/ };
    await until(() => game.settings.get('a5e-mancer', 'fallBackSeeded') === 2, 30000);
    out.seeded = game.settings.get('a5e-mancer', 'fallBackSeeded');
    out.masters = Object.fromEntries(Object.entries(NEW).map(([k, re]) => { const [n, t] = k.split('|'); return [n, re.test(text(HouseRules.masterOf(n, t)?.item.system.description))]; }));
    out.pressEffects = Object.values(HouseRules.masterOf('Press the Attack', 'interaction')?.item._source.system.actions ?? { none: { effects: ['no master'] } }).flatMap(a => a.effects ?? []).length;

    /* What the compendiums show, and what they store (by id: a hidden book's entries are not in the index) */
    out.packs = {};
    const IDS = { 'Fall Back': 'KiXaYpeI9bAk1BDP', 'Press the Attack': 'uvXydteIZ242VIX4', 'Pressing Bravado': '2FWyDL0ggxg2Pfvj', 'Reaction Time': 'XOJcE92SZhbnmkMW' };
    for (const [k, re] of Object.entries(NEW)) {
      const [n] = k.split('|');
      const pack = game.packs.get(/interaction$/.test(k) ? 'a5e.a5e-interactions' : 'a5e.a5e-class-features');
      const doc = await pack.getDocument(IDS[n]);
      if (n === 'Fall Back') { const t0 = Date.now(), says = () => /If the creature was using/.test(text(doc.sheet.element?.innerHTML ?? doc.sheet.element?.[0]?.innerHTML)); await doc.sheet.render(true); const shown = await until(says, 8000); out.sheet = { open: !!doc.sheet.rendered, text: shown, ms: Date.now() - t0 }; await doc.sheet.close(); }
      out.packs[n] = { shows: re.test(text(doc.system.description)), stored: !re.test(text(doc._source.system.description)),
        trigger: n === 'Fall Back' ? [...doc.actions.values()][0]?.activation?.reactionTrigger : undefined };
    }

    if (!canvas.scene) { const sc = game.scenes.active ?? game.scenes.contents[0]; await sc.view(); await until(() => canvas.ready && canvas.scene?.id === sc.id, 60000); }
    const dagger = await (async () => { const p = [...game.packs].find(p => p.metadata.packageName === 'a5e' && p.documentName === 'Item' && p.index.some(e => e.name === 'Dagger')); return (await p.getDocument(p.index.find(e => e.name === 'Dagger')._id)).toObject(); })();
    const mk = async (name, type, linked = true) => Actor.create({ name: 'AM press ' + name, type, prototypeToken: { actorLink: linked }, system: { attributes: { hp: { value: 300, baseMax: 300 } } } });
    const [attacker, defender, ally, other, loose] = await Promise.all([mk('attacker', 'npc'), mk('defender', 'character'), mk('ally', 'character'), mk('other', 'npc'), mk('loose', 'npc', false)]);
    const all = [attacker, defender, ally, other, loose];
    const has = (a, f) => a.items.some(i => f(i));
    await until(() => all.every(a => has(a, i => PressAttack.isPress(i)) && has(a, i => FallBack.isFallBack(i))), 40000);
    await wait(500);
    const arm = async (a) => (await a.createEmbeddedDocuments('Item', [dagger]))[0];
    const [wAtt, wAlly] = [await arm(attacker), await arm(ally)];
    let made = [], sidebar = null;
    try {
      /* From a compendium onto an actor, and into the world's items */
      const packI = game.packs.get('a5e.a5e-interactions');
      const src = (await packI.getDocument(IDS['Press the Attack'])).toObject();
      const [dropped] = await other.createEmbeddedDocuments('Item', [src]);
      sidebar = await Item.create({ ...src, name: 'Press the Attack', folder: null });
      out.brought = { actor: NEW['Press the Attack|interaction'].test(text(dropped._source.system.description)), world: NEW['Press the Attack|interaction'].test(text(sidebar._source.system.description)),
        own: NEW['Press the Attack|interaction'].test(text(attacker.items.find(i => PressAttack.isPress(i))._source.system.description)) };
      await dropped.delete();

      made = await canvas.scene.createEmbeddedDocuments('Token', await Promise.all(all.map(async (a, i) => (await a.getTokenDocument({ x: 300 + i * 100, y: 300 })).toObject())));
      const tok = (a) => made.find(t => t.actorId === a.id);
      const combat = await Combat.create({ scene: canvas.scene.id, active: true, flags: { 'a5e-mancer': { test: 'AM press' } } });
      await combat.createEmbeddedDocuments('Combatant', [attacker, defender, ally, other].map((a, i) => ({ actorId: a.id, tokenId: tok(a).id, sceneId: canvas.scene.id, initiative: 20 - i })));
      await combat.startCombat(); await wait(500);
      const flag = (e, f) => e.flags?.['a5e-mancer']?.[f];
      const pressing = (a) => a.effects.find(e => flag(e, 'pressing'));
      const exposed = (a) => a.effects.find(e => flag(e, 'fallBackExposed'));
      const target = async (...as) => { canvas.tokens.setTargets(as.map(a => tok(a).id)); await until(() => game.user.targets.size === as.length, 3000); };
      const use = async (item) => {
        const seen = new Set(game.messages.map(m => m.id));
        await item.activate([...item.actions.keys()][0], { skipRollDialog: true });
        let card = null;
        await until(() => !!(card = game.messages.contents.findLast(m => !seen.has(m.id) && m.system?.itemId === item.uuid)), 10000);
        return card;
      };
      const formula = async (item, ...at) => { await target(...at); const c = await use(item); return c?.rolls?.[0]?.formula ?? null; };
      const press = (a) => use(a.items.find(i => PressAttack.isPress(i)));
      const fall = (a) => use(a.items.find(i => FallBack.isFallBack(i)));

      /* No target: nothing put on */
      await target(); await press(attacker); await wait(700);
      out.noTarget = !pressing(attacker) && !exposed(attacker);

      out.plain = await formula(wAtt, defender);
      await target(defender); await press(attacker);
      await until(() => pressing(attacker) && exposed(attacker), 6000); await wait(300);
      out.pressed = { pressing: pressing(attacker)?.name ?? null, exposed: !!exposed(attacker), count: attacker.effects.size,
        dur: [pressing(attacker), exposed(attacker)].map(e => [e?.duration?.value, e?.duration?.units, e?.duration?.expiry].join(' ')) };
      out.die = { pressed: await formula(wAtt, defender), another: await formula(wAtt, other), byAlly: await formula(wAlly, defender) };
      await target(defender);
      const roll = attacker.system.rolls.attack;
      out.figures = { melee: roll.meleeWeaponAttack.outgoing.expertiseDice, ranged: roll.rangedWeaponAttack.outgoing.expertiseDice, source: roll.meleeWeaponAttack.outgoing.expertiseDieSources.sources.join() };
      const [low] = await attacker.createEmbeddedDocuments('ActiveEffect', [{ name: 'AM low', img: 'icons/svg/aura.svg', system: { changes: [{ key: 'system.rolls.attack.meleeWeaponAttack.outgoing.rollMode', type: 'add', value: -1, phase: 'initial' }] } }]);
      await wait(300); out.disadvantage = await formula(wAtt, defender); await low.delete();

      /* Another creature can't press the same one */
      await target(defender); await press(other); await wait(900);
      out.taken = !pressing(other) && !exposed(other);

      /* The one pressing is attacked: advantage, once */
      out.against = await formula(wAlly, attacker);
      out.spent = await until(() => !exposed(attacker), 5000) && !!pressing(attacker);
      out.againstAgain = await formula(wAlly, attacker);

      /* Pressed again; the defender falls back */
      await target(defender); await press(attacker); await until(() => exposed(attacker), 6000); await wait(300);
      const card = await fall(defender);
      out.ended = await until(() => !pressing(attacker) && !exposed(attacker), 6000);
      out.afterFall = await formula(wAtt, defender);
      const btn = () => document.querySelector('[data-message-id="' + card?.id + '"] .am-fallback-followed');
      await until(btn, 5000); btn()?.click();
      out.followed = await until(() => exposed(attacker), 6000) && !flag(exposed(attacker), 'fallBackExposed').press && !pressing(attacker);

      /* Followed clicked at once, while the press is still being taken off: Exposed was once not put on */
      out.atOnce = [];
      for (let i = 0; i < 4; i++) {
        await target(defender); await press(attacker); await until(() => pressing(attacker) && exposed(attacker), 6000);
        const ending = PressAttack.end(defender), putting = FallBack.inTurn(attacker, () => FallBack.expose(attacker, defender));
        await Promise.all([ending, putting]).catch(err => out.atOnce.push(err.message));
        const c = await fall(defender); let q; await until(() => (q = document.querySelector('[data-message-id="' + c?.id + '"] .am-fallback-followed')), 5000); const was = exposed(attacker)?.id; q?.click();
        // As long as it takes on this computer, then a moment more: what is there must also stay
        const t0 = Date.now(); await until(() => exposed(attacker) && exposed(attacker).id !== was && !pressing(attacker) && attacker.effects.size === 1, 8000); (out.atOnceMs ??= []).push(Date.now() - t0); await wait(400);
        out.atOnce.push(exposed(attacker) && !pressing(attacker) && attacker.effects.size === 1 ? 'ok' : 'E' + !!exposed(attacker) + 'P' + !!pressing(attacker) + attacker.effects.size);
        await attacker.deleteEmbeddedDocuments('ActiveEffect', attacker.effects.map(e => e.id));
      }
      /* Two clients: the same effect taken off twice at once */
      await FallBack.expose(attacker, defender); const same = FallBack.exposedOf(attacker).map(e => e.id);
      out.twice = await Promise.all([FallBack.takeOff(attacker, same), FallBack.takeOff(attacker, same)]).then(() => !exposed(attacker), err => err.message);
      await FallBack.expose(attacker, defender);

      /* Exposed from following, then a press ended: that Exposed stays */
      await target(defender); await press(attacker); await until(() => pressing(attacker), 6000); await wait(400);
      await PressAttack.end(defender); await wait(300);
      out.keptExposed = !pressing(attacker) && !!exposed(attacker);

      /* An unlinked token pressed; then the attacker's next turn */
      await target(loose); await press(attacker); await until(() => pressing(attacker), 6000); await wait(300);
      out.loose = await formula(wAtt, loose);
      const turns = [];
      for (let i = 0; i < 4; i++) { await combat.nextTurn(); await until(() => (i < 3 ? pressing(attacker) : !pressing(attacker) && !exposed(attacker)), 4000); turns.push((pressing(attacker) ? 'P' : '-') + (exposed(attacker) ? 'E' : '-')); }
      out.turns = turns.join();
      await combat.delete();

      /* Fill In on a sheet with neither: both, in the table's words, once; with a renamed or present one, not a second */
      await ally.deleteEmbeddedDocuments('Item', ally.items.filter(i => PressAttack.isPress(i) || FallBack.isFallBack(i)).map(i => i.id));
      const pair = () => ally.items.filter(i => PressAttack.isPress(i) || FallBack.isFallBack(i));
      const none = pair().length === 0;
      const given = await TableRules.giveMissing(ally), again2 = await TableRules.giveMissing(ally);
      out.fillIn = { none, given: given.slice().sort().join(), again: again2.length, have: pair().length, words: pair().every(i => NEW[i.name + '|interaction'].test(text(i._source.system.description))), folder: pair().some(i => i._source.folder) };

      /* An older master is brought to the new words; one edited by hand is not. Put back before any copy follows */
      const m = HouseRules.masterOf('Fall Back', 'interaction').item, now = m.system.description;
      const V1 = '<p>Whenever a creature makes a melee attack against you, or takes the Press the Attack bonus action against you, you can use your reaction to fall back before the attack is rolled. You move backwards 5 feet, and your attacker can move 5 feet towards you as part of its action. Neither of you provokes opportunity attacks from this movement. Against Press the Attack, your attacker also does not gain an expertise die from it.</p><p>If your attacker follows you, it is exposed: the next attack roll made against it, by anyone, before the start of its next turn, has advantage.</p><p>A creature using the @UUID[Compendium.a5e.a5e-class-features.Item.htgvror5v9twusgs]{Rage} class feature can&rsquo;t choose to Fall Back.</p>';
      const doc = game.packs.get('a5e.a5e-interactions').contents.find(i => i.name === 'Fall Back');
      await m.update({ 'system.description': V1 });
      out.packFollows = /move backwards 5 feet/.test(doc.system.description);
      const told = () => ui.notifications.active?.length ?? 0, before = told();
      await TableRules.seed({ again: true });
      out.upgraded = m.system.description === now && told() === before;
      await m.update({ 'system.description': V1 + '<p>Ours: 10 feet.</p>' });
      await TableRules.seed({ again: true });
      out.editedKept = /Ours: 10 feet/.test(m.system.description);
      await m.update({ 'system.description': now });
      const gone = HouseRules.masterOf('Pressing Bravado', 'feature').item;
      out.hidden = !game.packs.get('a5e.a5e-class-features').index.get(IDS['Pressing Bravado']);
      await gone.delete();
      const bravado = await game.packs.get('a5e.a5e-class-features').getDocument(IDS['Pressing Bravado']);
      out.a5eAgain = /only gain an expertise die/.test(bravado.system.description);
      await TableRules.seed({ again: true });
      out.remade = NEW['Pressing Bravado|feature'].test(text(HouseRules.masterOf('Pressing Bravado', 'feature')?.item.system.description)) && NEW['Pressing Bravado|feature'].test(text(bravado.system.description));
      ui.notifications.clear?.();
    } finally {
      canvas.tokens.setTargets([]);
      for (const c of game.combats.filter(c => c.getFlag('a5e-mancer', 'test') === 'AM press')) { try { await c.delete(); } catch {} }
      try { await canvas.scene.deleteEmbeddedDocuments('Token', made.map(t => t.id)); } catch {}
      try { await sidebar?.delete(); } catch {}
      for (const a of all) { try { await a.delete(); } catch {} }
      const ids = game.messages.filter(m => /AM press/.test((m.speaker?.alias ?? '') + (m.content ?? ''))).map(m => m.id);
      if (ids.length) await ChatMessage.deleteDocuments(ids);
    }
    return out;
  })()`, 600000);

  const J = JSON.stringify, d4 = (f) => /d4/.test(f ?? ''), adv = (f) => /kh|adv/.test(f ?? '');
  console.log('        ' + J({ plain: r.plain, die: r.die, disadvantage: r.disadvantage, against: r.against, againstAgain: r.againstAgain, afterFall: r.afterFall, loose: r.loose }));
  check(r.seeded === 2 && Object.values(r.masters).every(Boolean) && r.pressEffects === 0, 'four masters with the table\'s words', J([r.seeded, r.masters, r.pressEffects]));
  check(Object.values(r.packs).every(p => p.shows && p.stored), 'a5e\'s compendiums show them, their stored text untouched', J(r.packs));
  check(/melee attack/.test(r.packs['Fall Back'].trigger ?? '') && r.sheet.open && r.sheet.text, 'and Fall Back\'s trigger; its window in the compendium opens with the text', J([r.packs['Fall Back'], r.sheet]));
  check(r.brought.actor && r.brought.world && r.brought.own, 'brought from a compendium to an actor, to the world\'s items, and given by a5e: the table\'s', J(r.brought));
  check(r.noTarget, 'no target: no press');
  check(/defender/.test(r.pressed.pressing ?? '') && r.pressed.exposed && r.pressed.count === 2 && r.pressed.dur.every(d => /turnStart$/.test(d)), 'pressing: Pressing and Exposed, until the start of its next turn, and nothing else', J(r.pressed));
  check(!d4(r.plain) && d4(r.die.pressed), 'its melee attack on the pressed creature: the die', J([r.plain, r.die]));
  check(!d4(r.die.another) && !d4(r.die.byAlly), 'on another creature, or by an ally: none', J(r.die));
  check(r.figures.melee === 1 && r.figures.ranged === 0 && /Press the Attack/.test(r.figures.source), 'a melee figure only, and it says from where', J(r.figures));
  check(!d4(r.disadvantage) && !!r.disadvantage, 'at disadvantage: none', r.disadvantage);
  check(r.taken, 'already pressed: another can\'t press it');
  check(adv(r.against) && r.spent && !adv(r.againstAgain), 'the one pressing attacked: advantage on one attack, the press goes on', J([r.against, r.spent, r.againstAgain]));
  check(r.ended && !d4(r.afterFall), 'Fall Back ends the press: no die, not Exposed', J([r.ended, r.afterFall]));
  check(r.followed, 'Followed: Exposed');
  console.log(`        ms: the compendium window ${r.sheet.ms}, Followed ${(r.atOnceMs ?? []).join(' ')}`);
  check(r.atOnce.join() === 'ok,ok,ok,ok' && r.twice === true, 'Followed clicked at once, the press still coming off: Exposed all the same', J([r.atOnce, r.twice]));
  check(r.keptExposed, 'Exposed from following outlives a press that ended');
  check(d4(r.loose), 'an unlinked token pressed: the die', r.loose);
  check(r.turns === 'PE,PE,PE,--', 'both gone at the start of its next turn', r.turns);
  check(r.fillIn.none && r.fillIn.given === 'Fall Back,Press the Attack' && r.fillIn.again === 0 && r.fillIn.have === 2 && r.fillIn.words && !r.fillIn.folder, 'Fill In on a sheet with neither: both given, once', J(r.fillIn));
  check(r.packFollows && r.upgraded && r.editedKept, 'an older master rewritten, a hand-edited one kept, the compendium follows a master', J([r.packFollows, r.upgraded, r.editedKept]));
  check(r.a5eAgain && r.remade, 'a master deleted: the compendium shows a5e\'s own; asked for again: made' + (r.hidden ? ', from a book this world hides' : ''), J([r.hidden, r.a5eAgain, r.remade]));
} catch (err) {
  failures++;
  console.log(`  FAIL  the check could not go on: ${err.message}`);
}
const bad = b.console.filter(l => /^\[(error|exception)\]/.test(l) && /a5e-mancer/i.test(l));
check(!bad.length, 'no errors naming a5e-mancer on the console', bad.slice(0, 4).map(l => l.slice(0, 300)).join(' | '));
for (const l of b.console.filter(l => /Press the Attack:|House Rules/.test(l)).slice(0, 8)) console.log('        console: ' + l.slice(0, 260).replace(/\n/g, ' | '));
await b.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
