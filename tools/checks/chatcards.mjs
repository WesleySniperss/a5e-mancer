/* A chat card that is gone is let go of, and one that is there stays whole (A5eFixes.chatCards).
 *
 * a5e mounts a component on every drawing of a card and takes down one in all,
 * so each notification, each update and each closed chat window left a whole
 * card in memory: 1400 nodes and 631 KB for a card posted and updated twice
 * (2026-12-27). Ours takes a drawing down once its element has left the page.
 * The danger in that is a card gone blank, so both sides are looked at, in
 * real Foundry, as a GM, no canvas:
 *   - drawings thrown away - notifications, updates, the popped out chat once
 *     closed, one drawn and never used, the cards the world opened with, the
 *     cards of deleted messages - are emptied;
 *   - drawings somebody has - the log, a message in a window of its own, one a
 *     module holds in an element outside the page - keep all their text, and
 *     a click in the log still answers.
 * While that waits, the cards that came up blank: one offering an effect since
 * deleted, one that keeps its effect as a bare id (as a5e did until autumn
 * 2026), and one whose item is gone, drawn twice at once.
 * Everything it makes it deletes. About a minute and a half: the card waits a
 * quarter of a minute on purpose.
 *
 *   node tools/checks/chatcards.mjs --url <a copy's url> --user <a GM's user id>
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

const b = await openBrowser({ port: Number(arg('port', 9465)), width: 1500, height: 900 });
const ev = (expr, ms = 120000) => Promise.race([b.evaluate(expr),
  new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer: ' + expr.trim().slice(0, 70))), ms))]);

try {
  await b.send('Page.navigate', { url: `${BASE}/join` });
  await b.sleep(2000);
  await b.evaluate(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'join', userid: ${JSON.stringify(USER)}, userId: ${JSON.stringify(USER)}, password: '' }) }).then(r => r.status)`);
  await b.evaluate("localStorage.setItem('core.noCanvas', 'true')");
  await b.send('Page.navigate', { url: `${BASE}/game` });
  let ready = false;
  for (let i = 0; i < 300 && !ready; i++) { await b.sleep(500); try { ready = await b.evaluate('!!(window.game?.ready && globalThis.a5eMancer)'); } catch {} }
  if (!ready) throw new Error('the world never came up');
  await b.sleep(2500);
  console.log(await ev("`a5e ${game.system.version}, a5e-mancer ${game.modules.get('a5e-mancer').version}`"));

  const made = await ev(`(async () => {
    const wait = window.__wait = (ms) => new Promise(r => setTimeout(r, ms));
    const words = window.__words = (el) => { const c = el.cloneNode(true); c.querySelectorAll('.message-timestamp, time').forEach(e => e.remove()); return c.textContent.replace(/\\s+/g, ' ').trim(); };
    if (game.paused) game.togglePause(false, { broadcast: false });
    ui.sidebar.collapse?.();
    const drawn = window.__drawn = [];
    Hooks.on('renderChatMessageHTML', (m, html) => { const el = html instanceof HTMLElement ? html : html?.[0]; if (m._svelteComponent && el) drawn.push({ id: m.id, el, text: words(el), use: 'log' }); });
    /* the cards the world opened with, drawn before anything of ours */
    const first = [...document.querySelectorAll('.chat-log .chat-message[data-message-id]')].map(el => ({ el, m: game.messages.get(el.dataset.messageId) })).filter(o => o.m?._svelteComponent).slice(-2);
    for (const { el, m } of first) { drawn.push({ id: m.id, el, text: words(el), use: 'first' }); await m.update({ 'flags.world.amCards': 1 }); }
    const actor = game.actors.filter(a => a.type === 'character').sort((x, y) => y.items.size - x.items.size)[0];
    const it = actor.items.find(i => i.type === 'object' && Object.values(i.system.actions ?? {}).some(a => Object.values(a.rolls ?? {}).some(r => r.type === 'attack')))
      ?? actor.items.find(i => Object.keys(i.system.actions ?? {}).length);
    window.__made = [];
    for (let i = 0; i < 4; i++) {
      const last = game.messages.contents.at(-1)?.id;
      await it.activate(Object.keys(it.system.actions)[0], { skipRollDialog: true });
      let m; for (let t = 0; t < 100 && !m; t++) { const l = game.messages.contents.at(-1); if (l && l.id !== last) m = l; else await wait(40); }
      __made.push(m.id);
      await m.update({ 'flags.world.amCards': 1 }); await wait(80); await m.update({ 'flags.world.amCards': 2 }); await wait(80);
    }
    const msg = (i) => game.messages.get(__made[i]);
    /* the chat in a window of its own, opened and closed */
    let before = drawn.length;
    const pop = ui.chat.renderPopout ? await ui.chat.renderPopout() : null;
    const popped = pop ?? ui.chat.popout;
    for (let t = 0; t < 100 && !(popped?.element?.querySelectorAll('.chat-message').length >= 4); t++) await wait(60);
    await wait(900);
    const inPop = drawn.slice(before); inPop.forEach(d => d.use = 'chat window');
    await popped?.close(); await wait(300);
    /* one message in a window, left open */
    before = drawn.length;
    const Pop = foundry.applications.sidebar?.apps?.ChatPopout;
    window.__single = Pop ? new Pop({ message: msg(0) }) : null; await __single?.render({ force: true }); await wait(400);
    drawn.slice(before).forEach(d => d.use = 'own window');
    /* one a module holds outside the page, and one drawn and never used */
    before = drawn.length; window.__holder = document.createElement('div'); __holder.append(await msg(1).renderHTML()); drawn.slice(before).forEach(d => d.use = 'held');
    before = drawn.length; await msg(2).renderHTML(); drawn.slice(before).forEach(d => d.use = 'unused');
    await msg(2).update({ 'flags.world.amCards': 3 }); await wait(200);
    /* one message deleted by this client */
    const gone = __made.pop(); await game.messages.get(gone).delete(); await wait(400);
    return { item: it.name, first: first.length, drawings: drawn.length, inPop: inPop.length, single: !!__single, text: words(drawn.at(-1).el).slice(0, 90) };
  })()`);
  console.log(`  ${made.item}: ${made.drawings} drawings, ${made.inPop} of them in the popped out chat`);
  check(made.inPop >= 4 && made.single && made.text.length > 10, 'the cards were posted, updated, popped out', `"${made.text}"`);

  const waited = Date.now();
  const blank = await ev(`(async () => {
    const actor = window.__blankActor = await Actor.create({ name: 'AM chat cards', type: 'character', img: 'icons/svg/mystery-man.svg' });
    const [it] = await actor.createEmbeddedDocuments('Item', [{ name: 'AM card item', type: 'feature', img: 'icons/svg/book.svg', effects: [{ name: 'AM kept effect', img: 'icons/svg/aura.svg' }],
      system: { description: '<p>Words of the card.</p>', actions: { amAction: { name: 'AM card item', activation: { cost: 1, type: 'action' } } } } }]);
    const last = game.messages.contents.at(-1)?.id; it.activate(Object.keys(it.system.actions)[0], { skipRollDialog: true });
    let m; for (let t = 0; t < 100 && !m; t++) { const l = game.messages.contents.at(-1); if (l && l.id !== last && l.system?.itemId === it.uuid) m = l; else await __wait(40); }
    if (!m) return { none: true };
    __made.push(m.id);
    const errs = [], h = Hooks.on('error', (w, e) => errs.push(e.message.split('\\n')[0])), effect = it.effects.contents[0];
    const see = async (refs) => { m.system.effects = refs; const el = await m.renderHTML(); return { words: /Words of the card/.test(el.textContent), button: /AM kept effect/.test(el.textContent) }; };
    const out = { gone: await see([it.uuid + '.ActiveEffect.amGoneAmGoneAmGo']), bare: await see([effect.id]), whole: await see([effect.uuid]), stored: JSON.stringify(m._source.system.effects) };
    /* a5e adds its basic actions to a new character for some seconds yet: deleted before, it complains */
    for (let t = 0, n = -1; t < 40 && n !== actor.items.size; t++) { n = actor.items.size; await __wait(500); }
    await actor.delete(); await __wait(200);
    out.item = String(m.item ?? null); out.twice = [];
    for (const steps of [0, 1, 2, 3, 5]) { const first = m.renderHTML(); for (let i = 0; i < steps; i++) await null; const both = await Promise.all([first, m.renderHTML()]); out.twice.push(both.every(el => /Words of the card/.test(el.textContent))); }
    Hooks.off('error', h); out.errs = [...new Set(errs)];
    await m.delete(); __made.splice(__made.indexOf(m.id), 1);   // drawn for this step and never on the page: with the message gone, all of them go
    return out;
  })()`);
  const j = JSON.stringify(blank);
  check(!blank.none && blank.gone.words && !blank.gone.button, 'a card with an effect since deleted is drawn, without that one button', j);
  check(!blank.none && blank.bare.words && blank.bare.button && blank.whole.button, 'an effect kept as a bare id is found on the item', j);
  check(!blank.none && blank.item === 'null' && blank.twice.every(Boolean) && !blank.errs.length, 'a card whose item is gone, drawn twice at once, is whole both times', j);
  await b.sleep(Math.max(0, 38000 - (Date.now() - waited)));
  const end = await ev(`(() => {
    const live = __drawn.filter(d => d.el.isConnected), gone = __drawn.filter(d => !d.el.isConnected && d.use !== 'held');
    const full = (d) => __words(d.el) === d.text && d.text.length > 10, by = (l) => Object.entries(l.reduce((o, d) => (o[d.use] = (o[d.use] ?? 0) + 1, o), {})).map(([k, v]) => k + ' ' + v).join(', ');
    return { live: live.length, liveBad: live.filter(d => !full(d)).map(d => d.use + ': "' + __words(d.el).slice(0, 60) + '" was "' + d.text.slice(0, 60) + '"'),
      gone: gone.length, uses: by(gone), kept: by(gone.filter(d => __words(d.el).length > 0)),
      held: __drawn.filter(d => d.use === 'held').every(full), single: __drawn.filter(d => d.use === 'own window' && d.el.isConnected).length,
      log: [...document.querySelectorAll('.chat-log .chat-message[data-message-id]')].filter(e => !e.textContent.trim()).length };
  })()`);
  check(end.live >= 4 && !end.liveBad.length && !end.log, `every card on the page is whole (${end.live} drawn here)`, end.liveBad.join(' | '));
  check(end.single >= 1, 'a message in a window of its own among them');
  check(end.held, 'one held outside the page is left alone');
  check(end.gone >= 12 && !end.kept, `every drawing thrown away is taken down (${end.uses})`, end.kept ? 'still whole: ' + end.kept : '');

  const click = await ev(`(async () => {
    ui.sidebar.expand?.(); ui.sidebar.changeTab?.('chat', 'primary'); await __wait(700);
    const m = game.messages.get(__made[2]), card = () => document.querySelector('.chat-log .chat-message[data-message-id="' + m.id + '"]');
    const btn = [...card().querySelectorAll('button')].find(x => /crit/.test(x.className)); if (!btn) return { none: [...card().querySelectorAll('button')].map(x => x.className).join(' | ') };
    const was = card().querySelector('[class*="crit-toggle"]').className, text = __words(card()); btn.click();
    for (let t = 0; t < 60; t++) { await __wait(50); if (card()?.querySelector('[class*="crit-toggle"]')?.className !== was || __words(card()) !== text) return { ok: true }; }
    return { ok: false };
  })()`);
  check(click.ok, 'a click on a card in the log still answers', click.none ?? '');

  /* "get expanded": without a canvas the world is ready before the sidebar is, and three modules ask it at ready */
  const boot = await ev("String(globalThis.YourFlavor?.getBootError?.() ?? '')");   // Your Flavor says so in words of its own
  const err = b.console.filter(l => /^\[(error|exception)\]/.test(l) && !(/Your Flavor could not start/.test(l) && /expanded/.test(boot)) && !/get expanded|Failed to load resource|SocketError: The Actor \w+ does not exist/.test(l));   // a5e asks the server for the actor deleted above
  check(!err.length, 'nothing in the console', [...err.slice(0, 2).map(l => l.slice(0, 200)), boot.slice(0, 300)].join(' | '));
} catch (err) {
  check(false, err.message);
} finally {
  try { await b.evaluate(`(async () => { await window.__single?.close(); for (const a of game.actors.filter(x => x.name === 'AM chat cards')) await a.delete(); await ChatMessage.deleteDocuments((window.__made ?? []).filter(id => game.messages.has(id))); })()`); } catch {}
  await b.close();
}
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
