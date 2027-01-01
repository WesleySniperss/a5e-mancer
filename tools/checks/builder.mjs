/* The character builder, clicked through in real Foundry as a player would.
 *
 * "Check the builder: is it logical, is nothing doubled" (the user, 2026-12-24).
 * What was found and put right, and what this keeps so:
 *   - the Next button went dead after a heritage was chosen, steps were green
 *     with their choices open, a click on two cards kept the first one's grants;
 *   - the biography was wiped by a change of background, bought scores by
 *     leaving the step, and closing the window lost every choice;
 *   - a class set was given on top of the whole starting gold;
 *   - a skill, tool or language a feature gives unasked could be picked again,
 *     and one that came from two sides was simply gone (a5e: choose another);
 *   - combat traditions were asked on two steps, and the fighter got both answers;
 *   - Wild Talent was asked twice and brought the 5th level Telekinesis too.
 *
 * Makes a few characters ("AM Build ...") and deletes them. No canvas.
 *
 *   node tools/checks/builder.mjs --url <a copy's url> --user <a GM's user id>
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

const b = await openBrowser({ port: Number(arg('port', 9473)), width: 1500, height: 950 });
const ev = (expr, ms = 120000) => Promise.race([b.evaluate(expr),
  new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer: ' + expr.trim().slice(0, 90))), ms))]);
const run = (body) => ev(`(async () => { const T = window.__am, AM = a5eMancer.AM; ${body} })()`);

try {
  await b.send('Page.navigate', { url: `${BASE}/join` });
  await b.sleep(3000);
  await b.evaluate(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'join', userid: ${Q(USER)}, userId: ${Q(USER)}, password: '' }) }).then(r => r.status)`);
  await b.evaluate("localStorage.setItem('core.noCanvas', 'true')");
  await b.send('Page.navigate', { url: `${BASE}/game` });
  let ready = false;
  for (let i = 0; i < 400 && !ready; i++) { await b.sleep(1000); try { ready = await b.evaluate('!!(window.game && game.ready && globalThis.a5eMancer)'); } catch {} }
  if (!ready) throw new Error('the world never came up');
  await b.sleep(4000);

  await ev(`(async () => {
    window.__err = [];
    const keep = (s) => window.__err.push(String(s).slice(0, 400));
    const ce = console.error; console.error = function (...a) { keep(a.map(x => x?.stack ?? x?.message ?? String(x)).join(' ')); return ce.apply(this, a); };
    window.addEventListener('unhandledrejection', (e) => keep('REJECTED ' + (e.reason?.stack ?? e.reason)));
    const at = '/modules/a5e-mancer/scripts/utils/';
    const { BuilderState } = await import(at + 'builderState.js'), { BuilderEquipment } = await import(at + 'builderEquipment.js'), { SavedOptions } = await import(at + 'savedOptions.js');
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const until = async (f, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await f(); if (v) return v; } catch {} await wait(60); } return false; };
    const q = (s) => document.querySelector('#a5e-mancer-app ' + s), qq = (s) => [...document.querySelectorAll('#a5e-mancer-app ' + s)];
    const T = window.__am = { wait, until, q, qq, BuilderState, BuilderEquipment, SavedOptions,
      idle: async () => { await wait(120); await until(() => !document.querySelector('.am-busy, .am-card-loading')); await wait(120); },
      open: async () => { document.querySelector('.am-actortab-button').click(); await until(() => q('nav .item')); await T.idle(); },
      fresh: async () => { if (a5eMancer.AM.app) await a5eMancer.AM.app.close(); await wait(100); SavedOptions.clear(); await T.open(); },
      go: async (t) => { q('nav [data-tab="' + t + '"]').click(); await wait(300); },
      here: () => q('nav .item.active')?.dataset.tab,
      pick: async (type, name) => {
        await T.go(type);
        if (!q('.am-card-browser .am-card-grid[data-type="' + type + '"]')) { q('[data-action="clearCardSelection"][data-type="' + type + '"]').click(); await wait(400); }
        const card = qq('.am-card-browser .am-card-grid[data-type="' + type + '"] .am-card').find(c => c.dataset.name === name);
        if (!card) throw new Error('no ' + type + ' called ' + name);
        card.click(); await until(() => !document.querySelector('.am-card-loading') && q('[data-tab="' + type + '"] .am-detail-view')); await T.idle();
      },
      set: (sel, v) => { const e = q(sel); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); },
      steps: () => Object.fromEntries(qq('nav .item').map(i => [i.dataset.tab, i.classList.contains('am-step-done') ? 'done' : i.classList.contains('am-step-na') ? 'na' : i.classList.contains('am-step-todo') ? Number(i.querySelector('.am-step-dot').textContent) : ''])),
      pills: (tab, text) => qq('[data-tab="' + tab + '"] .am-filter-pill').filter(e => e.textContent.trim().toLowerCase() === text.toLowerCase()),
      random: async () => { q('[data-action="randomize"]').click(); await wait(300); await until(() => !document.querySelector('.am-busy'), 60000); await wait(200); },
      create: async (name) => {
        await T.go('start'); T.set('#character-name', 'AM Build ' + name); await T.go('finalize');
        const ids = new Set(game.actors.map(a => a.id));
        q('[data-action="createCharacter"]').click(); q('[data-action="createCharacter"]')?.click();   // a double click, as people do
        await wait(700); document.querySelector('.am-builder-confirm button[data-action="yes"]')?.click();
        await until(() => !document.getElementById('a5e-mancer-app'), 60000); await wait(1200);
        for (const w of Object.values(ui.windows ?? {})) w.close?.();
        for (const w of foundry.applications.instances.values()) if (w.document?.name?.startsWith?.('AM Build')) w.close();
        return game.actors.filter(a => !ids.has(a.id));
      } };
    for (const a of game.actors.filter(x => x.name.startsWith('AM Build '))) await a.delete();
    return true;
  })()`);

  console.log('\nthe steps');
  const steps = await run(`await T.fresh(); const out = { first: T.steps() };
    await T.pick('heritage', 'Human'); await T.go('start'); const walk = [];
    for (let i = 0; i < 16 && T.q('.am-nav-next'); i++) { T.q('.am-nav-next').click(); await T.wait(250); walk.push(T.here()); }
    out.walk = walk; out.heritage = T.steps().heritage;
    await T.pick('class', 'Druid'); out.na = T.steps().maneuvers;
    const nav = T.q('nav.tabs'); out.fits = nav.scrollHeight - nav.clientHeight;
    out.order = T.qq('nav .item').map(i => i.dataset.tab); return out;`);
  check(steps.first.start === 1 && steps.first.heritage === '', 'a new builder asks for the name and marks no step not yet seen', steps.first);
  check(steps.walk.at(-1) === 'finalize' && steps.walk.includes('culture') && new Set(steps.walk).size === steps.walk.length, 'the button under the list walks to the review with a heritage chosen', steps.walk);
  check(steps.heritage === 3, "a Human's open choices are counted on the step (size, Fast Learner, gift)", steps.heritage);
  check(steps.na === 'na', 'a step with nothing in it for the class says so', steps.na);
  check(steps.fits <= 0, 'all the steps fit the window', steps.fits);

  console.log('\nwhat is chosen stays chosen');
  const keep = await run(`const out = {}; await T.go('heritage'); T.q('[data-action="clearCardSelection"][data-type="heritage"]').click(); await T.wait(400);
    const card = (n) => T.qq('.am-card-browser .am-card').find(c => c.dataset.name === n); card('Dwarf').click(); card('Orc').click(); await T.wait(2000); await T.idle();
    out.last = [AM.SELECTED.heritage.name, AM.itemGrants.heritage?.uuid === AM.SELECTED.heritage.uuid];
    const names = AM.documents.culture.flatMap(g => g.docs.map(d => d.name)); await T.go('culture'); const shown = T.qq('.am-card-grid[data-type="culture"] .am-card').map(c => c.dataset.name);
    out.sorted = shown.length === names.length && shown.every((n, i) => !i || shown[i - 1].localeCompare(n) <= 0);
    await T.go('biography'); T.set('#backstory', 'my story'); await T.pick('background', 'Sage'); await T.pick('destiny', 'Knowledge'); await T.go('biography'); out.story = T.q('#backstory').value;
    await T.go('start'); T.set('#character-name', 'AM Build Draft'); const before = JSON.stringify(T.steps());
    await AM.app.close(); await T.wait(300); await T.open(); await T.wait(300);
    out.back = [T.q('#character-name').value, AM.SELECTED.background.name, AM.SELECTED.class.name, JSON.stringify(T.steps()) === before];
    document.querySelector('.am-actortab-button').click(); await T.wait(400); out.second = !!T.q('nav') && AM.SELECTED.class.name; return out;`);
  check(keep.last[0] === 'Orc' && keep.last[1], 'of two cards clicked at once the last one counts, with its own grants', keep.last);
  check(keep.sorted, 'the cards stand by name, whichever compendium they are from', keep.sorted);
  check(keep.story === 'my story', 'a change of background keeps the biography', keep.story);
  check(keep.back[0] === 'AM Build Draft' && keep.back[1] === 'Sage' && keep.back[2] === 'Druid' && keep.back[3], 'closed and opened again, the draft is as it was', keep.back);
  check(keep.second === 'Druid', "the sidebar's button brings an open builder forward", keep.second);

  console.log('\nmaking one');
  const ask = await run(`const out = {}; const n = game.actors.size; await T.go('finalize'); out.todo = !!T.q('.am-review-todo');
    T.q('[data-action="createCharacter"]').click(); await T.wait(700); const d = document.querySelector('.am-builder-confirm'); out.asked = d?.querySelectorAll('li').length ?? 0;
    d?.querySelector('button[data-action="no"]')?.click(); await T.wait(400); await T.go('start'); T.set('#character-name', ''); await T.go('finalize');
    T.q('[data-action="createCharacter"]').click(); await T.wait(600); out.nameless = [T.here(), !!T.q('.am-input-missing'), !document.querySelector('.am-builder-confirm')]; out.made = game.actors.size - n; return out;`);
  check(ask.todo && ask.asked > 3 && ask.made === 0, 'open choices are listed before a character is made, and "no" makes none', ask);
  check(ask.nameless.join() === 'start,true,true', 'without a name it goes to the name, and the window stays', ask.nameless);

  console.log('\nnothing twice');
  const lang = await run(`await T.fresh(); await T.pick('background', 'Noble'); await T.pick('class', 'Sorcerer'); await T.go('background'); T.pills('background', 'Terran')[0].click(); await T.wait(500);
    const had = Object.values(AM.itemGrants.background.choices).flat(); await T.go('class'); T.qq('[data-action="selectArchetype"]').find(c => /stoneheart/i.test(c.dataset.name ?? c.textContent)).click();
    /* the archetype is read first: on a busy computer that took more than the 900 ms this used to give it */
    for (let t = 0; t < 100 && Object.values(AM.itemGrants.background.choices).flat().includes('terran'); t++) await T.wait(100); await T.idle();
    const now = Object.values(AM.itemGrants.background.choices).flat(); await T.go('background'); return { had, now, off: T.pills('background', 'Terran').every(e => e.disabled) };`);
  check(lang.had.includes('terran') && !lang.now.includes('terran') && lang.off, "a language the archetype gives is handed back and can't be picked again", lang);

  const twice = await run(`await T.fresh(); await T.pick('culture', 'Blood Pack'); await T.pick('background', 'Folk Hero'); await T.pick('class', 'Druid'); await T.go('background');
    const g = AM.itemGrants.twice?.grants ?? []; const out = { labels: g.map(x => x.label), survival: T.qq('[data-grant-source="twice"][data-key="sur"]')[0]?.disabled };
    await T.pick('heritage', 'Elf'); await T.random(); out.pending = T.BuilderState.pending().map(p => p.text); const picks = Object.values(AM.itemGrants.twice?.choices ?? {}).flat();
    const gold = T.BuilderEquipment.gold, spells = (AM.creationSpells?.cantrips?.length ?? 0) + (AM.creationSpells?.spells?.length ?? 0) + Object.values(AM.creationBonusSpells ?? {}).flat().length;
    const made = await T.create('Druid'); const a = made[0]; const sys = a.system; const seen = {}; for (const i of a.items) { const k = i.type + ' ' + i.name + '@' + (i.system.containerId ?? ''); seen[k] = (seen[k] ?? 0) + 1; }
    const lists = ['languages', 'tools', 'weapons', 'armor', 'traditions'].filter(k => { const l = [...(sys.proficiencies[k] ?? [])]; return new Set(l).size !== l.length; });
    Object.assign(out, { made: made.length, picked: picks.map(k => !!sys.skills[k]?.proficient || [...sys.proficiencies.tools].includes(k)), items: Object.keys(seen).filter(k => seen[k] > 1), lists,
      gold: [gold, sys.currency.gp], hp: [sys.attributes.hp.value, sys.attributes.hp.max], slots: [sys.spellResources.slots[1].current, sys.spellResources.slots[1].max], spells: [spells, a.items.filter(i => i.type === 'spell').length],
      torches: a.items.filter(i => /^torch/i.test(i.name)).map(i => i.system.quantity) }); return out;`);
  check(twice.labels.length === 2 && twice.survival === true, 'Survival and the herbalism kit from two sides: another of each is offered', twice);
  check(twice.pending.length === 0, 'the dice fill every open choice', twice.pending);
  check(twice.made === 1, 'a double click makes one character', twice.made);
  check(twice.picked.length === 2 && twice.picked.every(Boolean), 'and what was picked in their place is on the character', twice.picked);
  check(!twice.items.length && !twice.lists.length, 'no item, spell or proficiency is on the character twice', [twice.items, twice.lists]);
  check(twice.gold[0] === twice.gold[1], 'the gold is what the builder said', twice.gold);
  check(twice.hp[0] === twice.hp[1], 'it starts with full hit points', twice.hp);
  check(twice.slots[1] > 0 && twice.slots[0] === twice.slots[1], 'and with its spell slots there to use', twice.slots);
  check(twice.spells[1] >= twice.spells[0], 'every spell chosen is on the sheet', twice.spells);
  check(twice.torches.every(n => n > 1), "a pack's torches come ten, not one", twice.torches);

  const fighter = await run(`await T.fresh(); await T.pick('class', 'Fighter'); const out = { asks: T.qq('[data-tab="class"] .am-grant-label').map(e => e.textContent.trim()) };
    await T.go('maneuvers'); const pill = (n) => T.qq('[data-action="filterManeuverTradition"]').find(e => e.dataset.name === n); await T.until(() => pill("Mirror's Glint"));
    pill('Adamant Mountain').click(); await T.wait(400); T.q('[data-action="toggleManeuver"]').click(); await T.wait(400); pill("Mirror's Glint").click(); await T.wait(400); T.q('[data-action="takeTradition"]').click(); await T.wait(400);
    out.chosen = AM.creationManeuvers.traditions; await T.pick('heritage', 'Human'); await T.go('heritage'); T.qq('[data-tab="heritage"] .am-card').find(c => c.dataset.name === 'Wild Talent')?.click(); await T.wait(900); await T.idle();
    await T.random(); out.kept = AM.creationManeuvers.traditions; out.gift = Object.values(AM.itemGrants.heritage.choices).flat().length; out.asked = (AM.builderSpellChoices ?? []).filter(c => /Wild Talent/.test(c.source)).length   // by a5e 1.5.6's own grant, or by us before it had one
      + [...AM.itemGrants.heritage.grants, ...AM.itemGrants.heritage.features].filter(g => g.source === 'Wild Talent' && g.options?.length).length;
    const a = (await T.create('Fighter'))[0]; out.got = [...a.system.proficiencies.traditions]; out.exertion = [a.system.attributes.exertion.current, a.system.attributes.exertion.max]; out.tele = a.items.filter(i => i.type === 'spell' && /^(telekinesis|telepathy)/i.test(i.name)).map(i => i.name + ' ' + i.system.level); return out;`);
  check(!fighter.asks.some(n => /tradition/i.test(n)), 'the class step leaves the traditions to the Maneuvers step', fighter.asks);
  check([...fighter.kept].sort().join() === [...fighter.chosen].sort().join() && [...fighter.got].sort().join() === [...fighter.chosen].sort().join() && fighter.got.length === 2, 'two traditions chosen, two on the character, the dice change neither', fighter);
  check(fighter.exertion[1] > 0 && fighter.exertion[0] === fighter.exertion[1], 'its exertion pool is full', fighter.exertion);
  check(fighter.asked === 1 && fighter.tele.length === 1 && fighter.tele[0].endsWith(' 0'), "Wild Talent is asked once and gives one power", fighter);

  console.log('\nthe gold');
  const gold = await run(`await T.fresh(); await T.pick('class', 'Cleric'); await T.go('equipment'); const f = () => Number(T.q('#starting-wealth-amount').value); const out = { full: f() }; T.q('[data-action="pickEquipment"]').click(); await T.wait(400); out.after = f(); out.price = T.q('.am-equip-price')?.textContent;
    await T.go('abilities'); const method = T.q('#roll-method').value; T.set('#roll-method', 'pointBuy'); await T.wait(700); T.q('[data-adjust="1"][data-ability-index="0"]').click(); T.q('[data-adjust="1"][data-ability-index="0"]').click(); await T.wait(100); await T.go('class'); await T.go('abilities'); out.bought = T.q('.current-score').textContent; T.set('#roll-method', method); await T.wait(500);
    await AM.app.close(); T.SavedOptions.clear(); return out;`);
  check(gold.after < gold.full && gold.full - gold.after === parseInt(gold.price, 10), 'a set is paid for out of the starting gold', gold);
  check(gold.bought === '10', 'bought scores stay when the step is left', gold.bought);

  const errors = await ev('window.__err');
  check(!errors.length, 'no error on the console', errors.slice(0, 3));
} catch (err) {
  failures++;
  console.log('  FAIL  the check stopped: ' + (err?.message ?? err));
} finally {
  try { await ev(`(async () => { for (const a of game.actors.filter(x => x.name.startsWith('AM Build '))) await a.delete(); return true; })()`, 30000); } catch { /* the page is gone */ }
  await b.close();
}
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
