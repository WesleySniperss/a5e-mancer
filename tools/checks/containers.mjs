/* Objects dragged on our sheet: into a container, out of it, and from one actor to another.
 *
 * Found 2026-12-24, going over a5e 1.5.6: an own item dropped on a backpack did
 * nothing, and one dragged out of it did nothing. The sheet called
 * Item#updateContainer, which a5e never had, behind a `?.`. And an item dragged
 * from one character's sheet to another's was copied, where a5e has moved it
 * since 1.5.5. See scripts/utils/itemMove.js.
 *
 * Everything here is done by a real drop event on the sheet. It has to pass on
 * a5e 1.5.4 (containers keep a list) and on 1.5.6 (they do not). Makes three
 * actors and a player and deletes them.
 *
 *   node tools/checks/containers.mjs --url <a copy's url> --user <a GM's user id> 
 */
import { openBrowser } from './lib/cdp.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg('url', 'http://localhost:30011');
const USER = arg('user', null);
const Q = JSON.stringify;

let failures = 0, passes = 0;
const check = (ok, label, detail) => {
  ok ? passes++ : failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${ok ? '' : ': ' + JSON.stringify(detail)}`);
};

const b = await openBrowser({ port: Number(arg('port', 9471)), width: 1500, height: 950 });
const ev = (expr, ms = 180000) => Promise.race([b.evaluate(expr),
  new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer: ' + expr.trim().slice(0, 70))), ms))]);

const enter = async (user) => {
  await b.send('Page.navigate', { url: `${BASE}/join` });
  await b.sleep(3000);
  await b.evaluate(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'join', userid: ${Q(user)}, userId: ${Q(user)}, password: '' }) }).then(r => r.status)`);
  await b.evaluate("localStorage.setItem('core.noCanvas', 'true')");
  await b.send('Page.navigate', { url: `${BASE}/game` });
  let ready = false;
  for (let i = 0; i < 400 && !ready; i++) { await b.sleep(1000); try { ready = await b.evaluate('!!(window.game && game.ready && globalThis.a5eMancer)'); } catch {} }
  if (!ready) throw new Error('the world never came up');
  await b.sleep(3000);
  /* The tools every step uses, kept on the page. */
  await b.evaluate(`(() => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const until = async (f, ms = 20000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await f(); if (v) return v; await wait(150); } return v; };
    const dialog = (title) => [...document.querySelectorAll('dialog, .application.dialog')].find(e => e.querySelector('[data-action="move"]') && e.textContent.includes(title));
    const T = window.__am = {
      wait, until, actor: (n) => game.actors.getName('AM box ' + n), sheets: {},
      sheet: async (n) => {
        const a = T.actor(n);
        const cls = Object.values(CONFIG.Actor.sheetClasses[a.type]).find(s => /A5e(Character|NPC)Sheet/.test(s.cls.name)).cls;
        const s = T.sheets[n] = new cls(a, {}); await s._render(true); await wait(600); return s;
      },
      row: (n, item) => T.sheets[n].element[0].querySelector('[data-document-uuid$="Item.' + item.id + '"]'),
      drop: async (n, target, doc) => {
        const dt = new DataTransfer(); dt.setData('text/plain', JSON.stringify(doc.toDragData()));
        target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      },
      free: (n) => T.sheets[n].element[0].querySelector('.tab[data-tab="inventory"]') ?? T.sheets[n].element[0],
      answer: async (title, action, quantity) => {
        const el = await until(() => dialog(title), 10000); if (!el) return null;
        const field = el.querySelector('[name="quantity"]'); const said = { quantity: field?.value ?? null, text: el.querySelector('p')?.textContent ?? '', buttons: [...el.querySelectorAll('footer button, .form-footer button')].map(x => x.dataset.action), first: el.querySelector('button[autofocus], button.default')?.dataset.action ?? null };
        if (quantity && field) field.value = quantity;
        el.querySelector('[data-action="' + action + '"]').click(); return said;
      },
      have: (n) => Object.fromEntries(T.actor(n).items.filter(i => i.type === 'object').map(i => [i.name, (i.system.containerId ? (T.actor(n).items.find(c => c.uuid === i.system.containerId)?.name ?? 'LOST') + '/' : '') + i.system.quantity])),
      count: (n, name) => T.actor(n).items.filter(i => i.name === name).length,
      sees: (n, name) => [...(T.actor(n).items.getName(name)?.containerItems?.items ?? T.actor(n).items.getName(name)?.containerItems?.values?.() ?? [])].map(i => i?.name).sort()
    };
  })()`);
};

try {
  await enter(USER);
  console.log(await ev(`'a5e-mancer ' + game.modules.get('a5e-mancer').version + ', a5e ' + game.system.version`));

  /* A player of our own for the player's side of it. */
  const PLAYER = await ev(`(async () => { for (const u of game.users.filter(u => u.name === 'AM box player')) await u.delete(); return (await User.create({ name: 'AM box player', role: 1 })).id; })()`);

  const made = await ev(`(async () => { const T = __am;
    for (const a of game.actors.filter(x => /^AM box /.test(x.name))) await a.delete();
    const own = { default: 0 }; const p = ${Q(PLAYER)}; if (p) own[p] = 3;
    const box = (name) => ({ name, type: 'object', system: { objectType: 'container', quantity: 1, weight: 1, capacity: { type: 'weight', value: 500 } } });
    const thing = (name, quantity = 1, system = {}) => ({ name, type: 'object', system: { objectType: 'miscellaneous', quantity, weight: 1, ...system } });
    await Actor.create([{ name: 'AM box A', type: 'character', ownership: own }, { name: 'AM box B', type: 'character', ownership: own }, { name: 'AM box N', type: 'npc' }]);
    /* by name: a batch does not come back in the order it was asked for */
    const [A, B, N] = ['A', 'B', 'N'].map(T.actor);
    await A.createEmbeddedDocuments('Item', [box('Sack'), box('Pouch'), thing('Rope', 5), thing('Gem', 1), thing('Chalk', 3)]);
    await B.createEmbeddedDocuments('Item', [box('Chest'), thing('Old mail', 1, { objectType: 'armor', equippedState: 2 })]);
    await N.createEmbeddedDocuments('Item', [thing('Spear', 2, { equippedState: 2 })]);
    await T.wait(2500); await T.sheet('A'); await T.sheet('B');
    return { A: T.have('A'), B: T.have('B'), N: T.have('N'), rows: ['Sack', 'Pouch', 'Rope'].map(n => !!T.row('A', A.items.getName(n))) };
  })()`);
  check(made.rows.every(Boolean) && made.N.Spear === '2', 'the sheet shows the boxes and the rope', made);

  const into = await ev(`(async () => { const T = __am, A = T.actor('A'); const it = (n) => A.items.getName(n);
    await T.drop('A', T.row('A', it('Sack')), it('Rope')); await T.until(() => it('Rope').system.containerId); await T.wait(500);
    return { have: T.have('A'), sees: T.sees('A', 'Sack'), copies: T.count('A', 'Rope') };
  })()`);
  check(into.have.Rope === 'Sack/5' && into.copies === 1, 'an own item dropped on a container goes into it', into);

  const nest = await ev(`(async () => { const T = __am, A = T.actor('A'); const it = (n) => A.items.getName(n);
    await T.drop('A', T.row('A', it('Pouch')), it('Gem')); await T.until(() => it('Gem').system.containerId);await T.wait(400);
    await T.drop('A', T.row('A', it('Sack')), it('Pouch')); await T.until(() => it('Pouch').system.containerId); await T.wait(400);
    /* the sack into the pouch it holds */
    const pouch = document.createElement('div'); pouch.dataset.documentUuid = it('Pouch').uuid; T.free('A').append(pouch);
    await T.drop('A', pouch, it('Sack')); await T.wait(1200); pouch.remove();
    return { have: T.have('A'), warned: [...document.querySelectorAll('.notification')].some(e => /cannot go into/.test(e.textContent)) };
  })()`);
  check(nest.have.Gem === 'Pouch/1' && nest.have.Pouch === 'Sack/1' && nest.have.Sack === '1', 'a box in a box works; a box into what it holds is refused', nest);

  const out = await ev(`(async () => { const T = __am, A = T.actor('A'); const it = (n) => A.items.getName(n);
    await T.drop('A', T.free('A'), it('Rope')); await T.until(() => !it('Rope').system.containerId); await T.wait(500);
    const have = T.have('A'); await T.drop('A', T.row('A', it('Sack')), it('Rope')); await T.until(() => it('Rope').system.containerId); await T.wait(400);
    return { have, back: T.have('A') };
  })()`);
  check(out.have.Rope === '5' && out.back.Rope === 'Sack/5', 'dragged out of the container it is out, and can go back', out);

  const part = await ev(`(async () => { const T = __am, A = T.actor('A'), B = T.actor('B');
    await T.drop('B', T.free('B'), A.items.getName('Chalk')); const said = await T.answer('Chalk', 'move', 2);
    await T.until(() => T.count('B', 'Chalk') && A.items.getName('Chalk')?.system.quantity === 1); await T.wait(300);
    const first = { A: T.have('A').Chalk, B: T.have('B').Chalk };
    await T.drop('B', T.free('B'), A.items.getName('Chalk')); await T.answer('Chalk', 'move'); await T.until(() => !T.count('A', 'Chalk')); await T.wait(500);
    return { said, first, A: T.have('A').Chalk ?? null, B: T.actor('B').items.filter(i => i.name === 'Chalk').map(i => i.system.quantity) };
  })()`);
  check(part.said?.quantity === '3' && part.first.A === '1' && part.first.B === '2', 'to another character: asked how many, two of three move', part);
  check(part.A === null && part.B.reduce((s, n) => s + n, 0) === 3, 'the last one moves too: none lost, none made', part);
  console.log(`        the second lot ${part.B.length === 1 ? 'joined the first stack' : 'is a stack of its own'}`);

  const npc = await ev(`(async () => { const T = __am, N = T.actor('N'); const spear = N.items.getName('Spear');
    await T.drop('B', T.free('B'), spear); const said = await T.answer('Spear', 'copy'); await T.until(() => T.count('B', 'Spear')); await T.wait(500);
    return { said, N: T.have('N').Spear, B: T.have('B').Spear };
  })()`);
  check(npc.N === '2' && npc.B === '2' && npc.said.buttons.includes('copy'), 'out of an NPC kept as a template a GM can copy, and it keeps its own', npc);

  const whole = await ev(`(async () => { const T = __am, A = T.actor('A'), B = T.actor('B');
    await T.drop('B', T.row('B', B.items.getName('Chest')), A.items.getName('Sack')); const said = await T.answer('Sack', 'move');
    await T.until(() => !T.count('A', 'Sack') && T.count('B', 'Sack')); await T.wait(2500);
    return { said, A: T.have('A'), B: T.have('B'), dup: ['Sack', 'Pouch', 'Rope', 'Gem'].map(n => T.count('B', n)), sees: { Chest: T.sees('B', 'Chest'), Sack: T.sees('B', 'Sack'), Pouch: T.sees('B', 'Pouch') } };
  })()`);
  check(whole.dup.every((n) => n === 1) && whole.B.Sack === 'Chest/1' && whole.B.Pouch === 'Sack/1' && whole.B.Rope === 'Sack/5' && whole.B.Gem === 'Pouch/1',
    'a full sack moves with everything in it, into the chest it was dropped on', whole);
  check(!['Sack', 'Pouch', 'Rope', 'Gem'].some((n) => n in whole.A), 'and nothing of it stays behind', whole.A);

  const pack = await ev(`(async () => { const T = __am, B = T.actor('B');
    const p = game.packs.find(p => p.metadata.packageName === 'a5e' && p.documentName === 'Item' && p.index.some(e => e.name === 'Backpack'));
    const doc = async (n) => p.getDocument(p.index.find(e => e.name === n)._id);
    const names = p.index.map(e => e.name); const mail = names.find(n => /^chain mail$/i.test(n)) ?? names.find(n => /mail|plate/i.test(n));
    const suit = (await doc(mail)).toObject(); suit.system.equippedState = 2; const [w] = [await Item.create({ ...suit, name: 'AM box suit' })];
    await T.drop('B', T.free('B'), w); await T.until(() => T.count('B', 'AM box suit')); await T.wait(400); const worn = B.items.getName('AM box suit').system.equippedState; await w.delete();
    const candle = await doc(names.find(n => /^candle/i.test(n)) ?? names.find(n => /^torch/i.test(n)));
    const sum = () => B.items.filter(i => i.name === candle.name).reduce((s, i) => s + i.system.quantity, 0);
    await T.drop('B', T.row('B', B.items.getName('Chest')), candle); await T.until(() => T.count('B', candle.name)); await T.wait(700);
    const one = { in: T.have('B')[candle.name], sum: sum() }; await T.drop('B', T.row('B', B.items.getName('Chest')), candle); await T.until(() => sum() > one.sum); await T.wait(500);
    return { worn, one, two: { sum: sum(), rows: T.count('B', candle.name) }, each: candle.system.quantity };
  })()`);
  check(/^Chest\//.test(pack.one.in ?? '') && pack.two.sum === 2 * pack.each, 'from the compendium onto a container: inside it, and a second one adds up', pack);
  check(pack.worn === 1, 'a second suit of armour arrives carried, not worn', pack);
  console.log(`        two of them are ${pack.two.rows} row(s)`);

  if (PLAYER) {
    await ev(`(async () => { const T = __am; for (const s of Object.values(T.sheets)) await s.close(); await T.actor('B').createEmbeddedDocuments('Item', [{ name: 'Ring', type: 'object', system: { objectType: 'jewelry', quantity: 1 } }]); await T.actor('N').update({ 'ownership.default': 2 }); return 1; })()`);
    await enter(PLAYER);
    const pl = await ev(`(async () => { const T = __am; await T.sheet('A'); const A = T.actor('A'), B = T.actor('B');
      await T.drop('A', T.free('A'), B.items.getName('Ring')); await T.until(() => T.count('A', 'Ring')); await T.wait(1200);
      const asked = !!document.querySelector('dialog [data-action="move"]');
      const before = A.items.size; await T.drop('A', T.free('A'), T.actor('N').items.getName('Spear')); await T.wait(2500);
      return { gm: game.user.isGM, asked, A: T.count('A', 'Ring'), B: T.count('B', 'Ring'), N: T.have('N').Spear, got: A.items.size - before, said: [...document.querySelectorAll('.notification')].map(e => e.textContent.trim().slice(0, 80)) };
    })()`);
    check(!pl.gm && !pl.asked && pl.A === 1 && pl.B === 0, 'a player moves a single thing between their two characters, unasked', pl);
    check(pl.N === '2', "a player cannot take from an NPC that is not theirs", pl);
    console.log(`        from an NPC only seen, a player gets ${pl.got ? 'a copy' : 'nothing'}`);
    await enter(USER);
  }

  await ev(`(async () => { for (const s of Object.values(__am.sheets)) await s.close(); for (const a of game.actors.filter(x => /^AM box /.test(x.name))) await a.delete(); for (const u of game.users.filter(u => u.name === 'AM box player')) await u.delete(); return 1; })()`);
  const bad = b.console.filter((l) => /^\[(error|exception)\]/.test(l) && /a5e-mancer|itemMove|containerId|does not exist/i.test(l));
  check(!bad.length, 'no errors in the console', bad.slice(0, 4).map((l) => l.slice(0, 1600)));
} catch (err) {
  failures++;
  console.log('  FAIL  ' + err.message);
}
await b.close();
console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
