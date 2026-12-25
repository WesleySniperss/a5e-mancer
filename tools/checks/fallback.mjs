/* The table's Fall Back and the House Rules folder, in real Foundry
 * (FallBack, HouseRules, 2026-12-02; the rule itself: pressattack.mjs).
 *
 * "Make it so you can roll away from any attack ... advantage, but only on one
 * attack ... anyone's"; "rewrite the ability itself, and the actors' copies
 * follow" (the user, 2026-12-02). As a GM with the canvas on:
 *   - the world has a House Rules folder with a Fall Back master carrying the
 *     table's text and trigger;
 *   - every actor's Fall Back follows it: one the world had (the pass after
 *     ready), and a new one;
 *   - the master edited: every copy changes, and how long that takes; then
 *     put back the same way. A pass with nothing to do, timed;
 *   - the defender uses Fall Back; its card's "Followed" puts Exposed on the
 *     creature whose turn it is (the attacker), until the start of its next
 *     turn;
 *   - a third creature attacks it: a5e rolls with advantage, and the attack
 *     spends Exposed;
 *   - put on again and not attacked, Exposed is gone at the start of the
 *     attacker's next turn.
 * Everything it makes it deletes.
 *
 *   node tools/checks/fallback.mjs --url <a copy's url> --user <a GM's user id>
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
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? ': ' + detail : ''}`);
};

const b = await openBrowser({ port: 9475, width: 1500, height: 900 });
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
  await b.sleep(8000);
  console.log(await ev(`'a5e ' + game.system.version + ', a5e-mancer ' + game.modules.get('a5e-mancer').version`));

  const r = await ev(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const out = {};
    const { FallBack } = await import('/modules/a5e-mancer/scripts/utils/fallBack.js');
    const { HouseRules } = await import('/modules/a5e-mancer/scripts/utils/houseRules.js');
    for (const c of game.combats.filter(c => c.getFlag('a5e-mancer', 'test') === 'AM fallback')) await c.delete();
    for (const a of game.actors.filter(x => /^AM fallback /.test(x.name))) await a.delete();
    {
      const scene = canvas.scene ?? game.scenes.active ?? game.scenes.contents[0];
      if (!scene.active) await scene.activate();
      if (canvas.scene?.id !== scene.id) await scene.view();
      for (let i = 0; i < 480 && !(canvas.ready && canvas.scene?.id === scene.id); i++) await wait(250);
      if (canvas.scene?.id !== scene.id) throw new Error('the scene never drew: ' + scene.name);
    }

    /* The House Rules folder and its Fall Back master */
    const folder = HouseRules.folder();
    const master = () => HouseRules.masterOf('Fall Back', 'interaction');
    const m0 = master();
    out.master = m0 ? { folder: folder?.name ?? null, rule: /is exposed/.test(m0.item.system.description), trigger: Object.values(m0.item.system.actions ?? {})[0]?.activation?.reactionTrigger ?? null } : { folder: folder?.name ?? null };

    /* Every Fall Back of an actor in play follows it, once the pass after ready is done */
    const placed = () => new Set(game.scenes.contents.flatMap(s => s.tokens.contents.map(t => t._source.actorId)));
    const inPlay = () => { const p = placed(); return game.actors.contents.filter(a => a.type === 'character' || a.hasPlayerOwner || p.has(a.id)); };
    const copies = () => inPlay().flatMap(a => a.items.filter(i => FallBack.isFallBack(i)));
    const stale = () => { const m = master(); return m ? copies().filter(i => i.flags?.['a5e-mancer']?.houseRule !== m.hash).length : -1; };
    const until = async (ok, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (ok()) return Date.now() - t0; await wait(250); } return null; };
    out.ready = { copies: copies().length, staleAt: stale(), settled: await until(() => stale() === 0, 240000) };
    const same = (i) => { const m = master(); return !!m && i.system.description === m.item.system.description && JSON.stringify(i.system.actions) === JSON.stringify(m.item.system.actions); };
    const old = inPlay().find(a => a.items.some(i => FallBack.isFallBack(i)) && !/^AM /.test(a.name));
    const oldFb = old?.items.find(i => FallBack.isFallBack(i));
    out.oldActor = oldFb ? { actor: old.name, same: same(oldFb), rule: /is exposed/.test(oldFb.system.description), trigger: Object.values(oldFb.system.actions ?? {})[0]?.activation?.reactionTrigger ?? null } : null;

    /* A pass with nothing to do */
    let t = performance.now(); await HouseRules.sweep(); out.idlePassMs = Math.round(performance.now() - t);

    /* The master edited: every copy follows; put back, they follow again */
    if (m0) {
      const text = m0.item.system.description;
      const n = copies().length;
      await m0.item.update({ 'system.description': text + '<p>AM house rules check.</p>' });
      const took = await until(() => stale() === 0 && copies().every(i => /AM house rules check/.test(i.system.description)), 600000);
      /* An actor only in the sidebar: left as it was, until a token of it is put on the scene */
      const p = placed();
      const idle = game.actors.find(a => a.type === 'npc' && !a.hasPlayerOwner && !p.has(a.id) && a.items.some(i => FallBack.isFallBack(i)));
      const idleFb = () => idle?.items.find(i => FallBack.isFallBack(i));
      out.sidebar = idle ? { actor: idle.name, leftAlone: !/AM house rules check/.test(idleFb()?.system.description ?? '') } : null;
      if (idle) {
        const [tk] = await canvas.scene.createEmbeddedDocuments('Token', [(await idle.getTokenDocument({ x: 600, y: 600 })).toObject()]);
        out.sidebar.onScene = await until(() => /AM house rules check/.test(idleFb()?.system.description ?? ''), 30000);
        await canvas.scene.deleteEmbeddedDocuments('Token', [tk.id]);
      }
      await m0.item.update({ 'system.description': text });
      const back = await until(() => stale() === 0 && copies().every(i => !/AM house rules check/.test(i.system.description)), 600000);
      out.edit = { copies: n, actors: inPlay().length, ofAll: game.actors.size, followedMs: took, backMs: back };
      if (idle) await HouseRules.apply(idle);
    }

    const pack = [...game.packs].find(p => p.metadata.packageName === 'a5e' && p.documentName === 'Item' && p.index.some(e => e.name === 'Dagger'));
    const dagger = (await pack.getDocument(pack.index.find(e => e.name === 'Dagger')._id)).toObject();
    const mk = async (name, type) => {
      const a = await Actor.create({ name, type, prototypeToken: { actorLink: true }, system: { attributes: { hp: { value: 300, baseMax: 300 } } } });
      await wait(800);
      return a;
    };
    const attacker = await mk('AM fallback attacker', 'npc');
    const defender = await mk('AM fallback defender', 'character');
    const ally = await mk('AM fallback ally', 'character');
    const [weapon] = await ally.createEmbeddedDocuments('Item', [dagger]);
    await wait(1200);
    /* a5e adds the basic actions after the actor is made, from its compendium: slow on a busy machine */
    await until(() => defender.items.some(i => FallBack.isFallBack(i)), 30000);
    const fb = defender.items.find(i => FallBack.isFallBack(i));
    if (!fb) throw new Error('a5e gave the new actor no Fall Back (items: ' + defender.items.map(i => i.name).join(', ') + ')');
    out.newActor = fb ? { same: same(fb), rule: /is exposed/.test(fb.system.description), trigger: Object.values(fb.system.actions ?? {})[0]?.activation?.reactionTrigger ?? null } : null;

    const made = await canvas.scene.createEmbeddedDocuments('Token', [
      (await attacker.getTokenDocument({ x: 300, y: 300 })).toObject(),
      (await defender.getTokenDocument({ x: 400, y: 300 })).toObject(),
      (await ally.getTokenDocument({ x: 200, y: 300 })).toObject()]);
    const tok = (a) => made.find(t => t.actorId === a.id);
    const combat = await Combat.create({ scene: canvas.scene.id, active: true, flags: { 'a5e-mancer': { test: 'AM fallback' } } });
    await combat.createEmbeddedDocuments('Combatant', [
      { actorId: attacker.id, tokenId: tok(attacker).id, sceneId: canvas.scene.id, initiative: 20 },
      { actorId: defender.id, tokenId: tok(defender).id, sceneId: canvas.scene.id, initiative: 15 },
      { actorId: ally.id, tokenId: tok(ally).id, sceneId: canvas.scene.id, initiative: 10 }]);
    await combat.startCombat(); await wait(1000);
    const fx = () => attacker.effects.find(e => e.flags?.['a5e-mancer']?.fallBackExposed);

    try {
      /* The defender falls back; its card's Followed */
      const before = game.messages.contents.at(-1)?.id;
      await fb.activate([...fb.actions.keys()][0], { skipRollDialog: true });
      let card = null;
      for (let i = 0; i < 60; i++) { await wait(100); card = game.messages.contents.findLast(m => m.system?.itemId === fb.uuid); if (card && card.id !== before) break; }
      await wait(800);
      const el = document.querySelector('#chat [data-message-id="' + card?.id + '"]') ?? document.querySelector('[data-message-id="' + card?.id + '"]');
      const button = el?.querySelector('.am-fallback-followed');
      out.button = !!button;
      button?.click();
      for (let i = 0; i < 40 && !fx(); i++) await wait(100);
      const e = fx();
      out.exposed = e ? { name: e.name, dur: [e.duration?.value, e.duration?.units, e.duration?.expiry].join(' '), startCombatant: e.start?.combatant === combat.combatants.find(c => c.actorId === attacker.id)?.id, grants: (e.system?.changes ?? []).map(c => c.key).join() } : null;
      out.incoming = attacker.system.rolls?.attack?.meleeWeaponAttack?.incoming?.rollMode ?? null;

      /* The ally attacks it: advantage, and Exposed is spent */
      canvas.tokens.setTargets([tok(attacker).id]); await wait(400);
      const b2 = game.messages.contents.at(-1)?.id;
      await weapon.activate([...weapon.actions.keys()][0], { skipRollDialog: true });
      let atk = null;
      for (let i = 0; i < 60; i++) { await wait(100); atk = game.messages.contents.findLast(m => m.system?.itemId === weapon.uuid); if (atk && atk.id !== b2) break; }
      for (let i = 0; i < 40 && fx(); i++) await wait(100);
      out.attack = { formula: atk?.rolls?.[0]?.formula ?? null, noted: atk?.flags?.['a5e-mancer']?.attacked?.length ?? 0, spent: !fx() };

      /* Again, not attacked: gone at the start of the attacker's next turn */
      await FallBack.expose(attacker, defender); await wait(500);
      const turns = [];
      for (let i = 0; i < 3; i++) { await combat.nextTurn(); await wait(1500); for (let t = 0; t < 30 && (i < 2 ? !fx() : !!fx()); t++) await wait(100); turns.push((combat.combatant?.name ?? '?').replace('AM fallback ', '') + ':' + (fx() ? 'on' : 'off')); }
      out.turns = turns;
    } finally {
      canvas.tokens.setTargets([]);
      try { await combat.delete(); } catch {}
      try { await canvas.scene.deleteEmbeddedDocuments('Token', made.map(t => t.id)); } catch {}
      for (const a of [attacker, defender, ally]) { try { await a.delete(); } catch {} }
      const ids = game.messages.filter(m => /AM fallback/.test((m.speaker?.alias ?? '') + (m.content ?? ''))).map(m => m.id);
      if (ids.length) await ChatMessage.deleteDocuments(ids);
    }
    return out;
  })()`, 1800000);

  check(!!r.master?.folder && r.master.rule && /melee attack/.test(r.master.trigger ?? ''), 'House Rules: a Fall Back master with the table\'s text and trigger', JSON.stringify(r.master));
  check(r.ready?.settled !== null && r.ready?.copies > 0, 'after the load every actor\'s Fall Back follows it', JSON.stringify(r.ready));
  check(r.oldActor?.same && r.oldActor.rule && /melee attack/.test(r.oldActor.trigger ?? ''), 'an actor the world had: the master\'s text and actions', JSON.stringify(r.oldActor));
  check(r.newActor?.same && r.newActor.rule && /melee attack/.test(r.newActor.trigger ?? ''), 'a new actor: the master\'s text and actions', JSON.stringify(r.newActor));
  check(r.edit?.followedMs != null && r.edit?.backMs != null, 'the master edited: every copy in play follows, and back again', JSON.stringify(r.edit));
  check(r.sidebar === null || (r.sidebar.leftAlone && r.sidebar.onScene != null), 'an actor only in the sidebar: left alone, follows once put on the scene', JSON.stringify(r.sidebar));
  console.log(`        a pass with nothing to do: ${r.idlePassMs} ms`);
  check(r.button && !!r.exposed && r.exposed.startCombatant && / turnStart$/.test(r.exposed.dur) && /meleeWeaponAttack\.incoming\.rollMode/.test(r.exposed.grants) && r.incoming === 1,
    'the Fall Back card\'s Followed: Exposed on the attacker (attacks against it: advantage), until the start of its next turn', JSON.stringify({ button: r.button, exposed: r.exposed, incoming: r.incoming }));
  check(/^[12]d20/.test(r.attack?.formula ?? '') && /kh|adv/.test(r.attack?.formula ?? '') && r.attack.spent,
    'the next attack against it, by an ally: advantage, and Exposed is spent', JSON.stringify(r.attack));
  check(r.turns?.join() === 'defender:on,ally:on,attacker:off', 'not attacked: gone at the start of the attacker\'s next turn', r.turns?.join(', '));
} catch (err) {
  failures++;
  console.log(`  FAIL  the check could not go on: ${err.message}`);
}
for (const l of b.console.filter(l => /Error while adding|House Rules/i.test(l)).slice(0, 6)) console.log('        console: ' + l.slice(0, 300).replace(/\n/g, ' | '));
const bad = b.console.filter(l => /^\[(error|exception)\]/.test(l) && /a5e-mancer/i.test(l));
if (bad.length) failures++;
console.log(`  ${bad.length ? 'FAIL' : 'ok  '}  the console: ${bad.length} errors naming a5e-mancer`);
for (const l of bad.slice(0, 6)) console.log('        ' + l.slice(0, 300).replace(/\n/g, ' | '));
await b.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
