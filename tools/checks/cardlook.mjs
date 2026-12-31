/* Our own messages drawn as a5e draws its cards, in real Foundry (cardLook.js,
 * 2026-12-30: "the interface, please, make it match the general interface").
 *
 *   - a note of ours has a5e's line of who and when: the portrait, the name, the
 *     time that Foundry keeps counting, the bin that deletes it;
 *   - a whisper says whom it is for, over the name, and is drawn as a whisper;
 *   - what was over a message (its flavour) is not lost;
 *   - a creature's name with markup in it stays a name;
 *   - a save that may end something keeps its button, and it works;
 *   - a chat line, somebody else's card and a5e's own are let be;
 *   - it looks the same after a reload, out of what the message keeps.
 *
 * How it looks beside a5e's cards, look by look, is in design.mjs. Everything it
 * makes it deletes. Half a minute.
 *
 *   node tools/checks/cardlook.mjs --url <a copy's url> --user <a GM's user id>
 */
import { openBrowser } from './lib/cdp.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg('url', 'http://localhost:30011'), USER = arg('user', null), J = JSON.stringify;
let failures = 0, passes = 0;
const check = (ok, label, detail) => {
  ok ? passes++ : failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${!ok && detail !== undefined ? ': ' + J(detail).slice(0, 700) : ''}`);
};

const b = await openBrowser({ port: 9481, width: 1500, height: 900 });
const enter = async () => {
  await b.send('Page.navigate', { url: `${BASE}/game` });
  for (let i = 0; i < 300; i++) { await b.sleep(400); try { if (await b.evaluate('!!(window.game?.ready && globalThis.a5eMancer)')) break; } catch { /* loading */ } if (i === 299) throw new Error('the world never came up'); }
  await b.evaluate(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms)), until = async (f, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms;) { const v = f(); if (v) return v; await wait(50); } return null; };
    const at = (m) => document.querySelector('#chat [data-message-id="' + (m?.id ?? m) + '"]');
    const look = (el) => el && { card: el.classList.contains('a5e-chat-card'), whisper: el.classList.contains('a5e-chat-card--background-whisper'), foundry: !!el.querySelector('.message-header, .message-content'),
      img: el.querySelector('.a5e-chat-card__header--item > img')?.getAttribute('src') ?? null, name: el.querySelector('.a5e-chat-card__header__title')?.textContent ?? null, to: el.querySelector('.a5e-chat-card__header__title')?.dataset.tooltipText ?? null,
      time: !!el.querySelector('time.message-timestamp.a5e-chat-card__header__time')?.textContent.trim(), bin: el.querySelector('.a5e-chat-card__header__buttons > .message-delete')?.dataset.action ?? null,
      body: [...el.querySelectorAll('.a5e-chat-card__body')].length, text: el.querySelector('.a5e-chat-card__body')?.innerText.replace(/\\s+/g, ' ').trim() ?? null };
    const load = async (p) => import('/modules/a5e-mancer/scripts/utils/' + p + '.js');
    window.cl = { wait, until, at, look, M: 'a5e-mancer', ...await load('fallBack'), ...await load('conditionAutomation'), ...await load('cardLook') };
    ui.sidebar?.expand?.(); ui.sidebar?.changeTab?.('chat', 'primary'); await wait(400); return 1;
  })()`);
};
const ev = (body) => b.evaluate(`(async () => { const cl = window.cl; ${body} })()`);
let made = [];
try {
  await b.send('Page.navigate', { url: `${BASE}/join` });
  await b.sleep(1200);
  await b.evaluate(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'join', userid: ${J(USER)}, userId: ${J(USER)}, password: '' }) }).then(r => r.status)`);
  await b.evaluate("localStorage.setItem('core.noCanvas', 'true')"); // the chat needs no map
  await enter();
  console.log(await b.evaluate("'a5e ' + game.system.version + ', a5e-mancer ' + game.modules.get('a5e-mancer').version"));

  const r = await ev(`const actor = await Actor.create({ name: 'AM card <i>Thorn</i>', type: 'character', img: 'icons/svg/sword.svg', system: { attributes: { hp: { value: 20, baseMax: 20 } } } }), other = await Actor.create({ name: 'AM card Bran', type: 'character', img: 'icons/svg/shield.svg' });
    const speaker = ChatMessage.getSpeaker({ actor }), make = async (data) => { const m = await ChatMessage.create({ speaker, style: CONST.CHAT_MESSAGE_STYLES.OTHER, ...data }); await cl.until(() => cl.at(m)); return m; };
    const n = game.messages.size; await cl.FallBack.note(actor, 'A <strong>note</strong>.'); await cl.until(() => game.messages.size > n); const note = game.messages.contents.at(-1); await cl.until(() => cl.at(note));
    const whisper = await make({ content: '<p class="am-condition-note">Between us.</p>', whisper: [game.user.id] });
    const flavor = await make({ content: '<p class="am-condition-note">Below.</p>', flavor: 'Said over it' });
    const line = await make({ content: '<p>Just talking.</p>' }), theirs = await make({ content: '<div class="other-module"><p class="inside">Their card</p></div>', flags: { 'other-module': { a: 1 } } });
    const card = await make({ content: cl.CardLook.body({ img: 'icons/svg/skull.svg', title: 'A <b>title</b>', sub: 'and a line', text: 'Words, <strong>strong</strong>.', more: '<div class="prompts">' + cl.CardLook.press({ img: 'icons/svg/sword.svg', label: '<b>One</b>', sub: 'two', tip: 'three' }) + '</div>' }) });
    await cl.wait(500); const q = (m, s) => cl.at(m)?.querySelector(s);
    return { ids: [note, whisper, flavor, line, theirs, card].map(m => m.id), actors: [actor.id, other.id], alias: note.alias, me: game.user.name,
      note: cl.look(cl.at(note)), whisper: cl.look(cl.at(whisper)), flavor: cl.look(cl.at(flavor)), line: cl.look(cl.at(line)), theirs: cl.look(cl.at(theirs)),
      card: { ...cl.look(cl.at(card)), title: q(card, '.a5e-chat-card__body__header__title')?.textContent, sub: q(card, '.a5e-chat-card__body__header__subtitle')?.textContent, press: q(card, '.am-chat-press .title')?.textContent, tip: q(card, '.am-chat-press')?.dataset.tooltip, strong: !!q(card, '.description-block strong') } };`);
  made = r.ids;
  const n = r.note;
  check(n.card && !n.foundry && n.img === 'icons/svg/sword.svg' && n.body === 1 && n.text === 'A note.' && n.time && n.bin === 'deleteMessage', 'a note of ours: the portrait, the name, the time and the bin, as on a5e\'s cards', n);
  check(n.name === 'AM card <i>Thorn</i>' && n.name === r.alias, 'a name with markup in it stays a name', [n.name, r.alias]);
  check(r.whisper.whisper && r.whisper.to?.includes(r.me) && !n.whisper && !n.to, 'a whisper is drawn as one, and says whom it is for', r.whisper);
  check(/Said over it/.test(r.flavor.text) && /Below\./.test(r.flavor.text), 'what stood over a message is not lost', r.flavor);
  check([r.line, r.theirs].every(x => !x.card && x.foundry && !x.img), 'a chat line and somebody else\'s card are let be', [r.line, r.theirs]);
  check(r.card.title === 'A <b>title</b>' && r.card.sub === 'and a line' && r.card.press === '<b>One</b>' && r.card.tip === 'three' && r.card.strong, 'a card: its name, a line under it, its words, a row to press', r.card);

  /* a save that may end something: offered, pressed */
  const ends = await ev(`const actor = game.actors.get(${J(r.actors[0])}), [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [{ name: 'AM card held', img: 'icons/svg/net.svg' }]);
    const m = await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: '<div class="am-save-ends"><p>It can try.</p><button type="button" data-am-save-ends="' + effect.uuid + '" data-ability="str" data-dc="5">Strength save</button></div>' }); await cl.until(() => cl.at(m)); await cl.wait(300);
    const el = cl.at(m), b = el.querySelector('button[data-am-save-ends]'), r = b.getBoundingClientRect(); b.scrollIntoView({ block: 'center' }); await cl.wait(100); b.click();
    const win = await cl.until(() => [...document.querySelectorAll('dialog, .application, .app')].find(w => /saving throw/i.test(w.innerText) && !w.closest('#chat')), 5000); for (const a of [...foundry.applications.instances.values()]) if (a.hasFrame && a.element?.contains(win)) await a.close({ animate: false }).catch(() => {}); win?.remove?.();
    return { id: m.id, look: cl.look(el), wide: r.width > 180, height: r.height, dialog: !!win };`);
  made.push(ends.id);
  check(ends.look.card && ends.wide && ends.height >= 32 && ends.dialog, 'a save that ends something: its button is a card\'s button, and asks for the save', ends);

  /* the bin, and a5e's own card untouched by us */
  const bin = await ev(`const id = ${J(made[0])}; cl.at(id).querySelector('.message-delete').click(); const gone = !!await cl.until(() => !game.messages.has(id) && !cl.at(id), 5000);
    const own = game.messages.contents.findLast(m => m.type === 'item' && cl.at(m)); const e = own && cl.at(own); return { gone, own: e ? { ours: !!e.querySelector('.am-chat-card'), heads: e.querySelectorAll('.a5e-chat-card__header').length } : 'none here' };`);
  check(bin.gone, 'its bin deletes it', bin);
  check(bin.own === 'none here' || (!bin.own.ours && bin.own.heads === 1), 'a5e\'s own card is let be', bin.own);

  await enter();
  const again = await ev(`await cl.until(() => cl.at(${J(made[5])})); return { whisper: cl.look(cl.at(${J(made[1])})), card: cl.look(cl.at(${J(made[5])})), line: cl.look(cl.at(${J(made[3])})) };`);
  check(again.whisper?.card && again.whisper.whisper && again.card?.card && again.card.img === 'icons/svg/sword.svg' && !again.line?.card, 'after a reload the same', again);
  const errs = [...new Set(b.console.filter(l => /^\[(error|exception)\]/.test(l) && /modules\/a5e-mancer/.test(l)).map(l => l.slice(0, 220)))];
  check(!errs.length, 'no errors naming a5e-mancer on the console', errs);
} catch (err) {
  failures++;
  console.log('  FAIL  the check could not go on: ' + err.message);
} finally {
  try { await b.evaluate(`(async () => { const old = game.messages.contents.filter(m => ${J(made)}.includes(m.id) || /^AM card /.test(m.alias)).map(m => m.id); if (old.length) await ChatMessage.deleteDocuments(old); for (const a of game.actors.filter(a => /^AM card /.test(a.name))) await a.delete(); return 1; })()`); } catch (err) { console.log('  NOT cleaned: ' + err.message); }
  await b.close();
}
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
