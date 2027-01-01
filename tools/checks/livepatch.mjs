/* The patched sheet against a full redraw of the same actor, in real Foundry.
 *
 * _render skips Foundry's redraw when everything that changed is something
 * livePatch can draw in place. The only thing that makes that safe is this:
 * after the patch, the sheet's markup has to be what a full redraw of the same
 * actor would have produced, character by character. Both sides are serialized
 * by the same browser out of the same template, so any difference is a real
 * one — a number left stale, a class not toggled, a tooltip still reading the
 * old figure.
 *
 * It also checks the other half: a change nobody claims — a name, an item —
 * must still cost a redraw. A patch that swallowed those would leave the sheet
 * showing yesterday.
 *
 * Needs a Foundry serving a copy of the world (see tools/checks/README.md,
 * "live checks"), and Edge. Nothing here writes to a world you play in: every
 * value it sets it puts back, and it is pointed at a copy.
 *
 *   node tools/checks/livepatch.mjs [--url http://localhost:30011] [--user <id>] [--only <case text>] [--type npc|character]
 */
import { openBrowser } from './lib/cdp.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg('url', 'http://localhost:30011');
const USER = arg('user', null);
/* --only <text>: just the cases whose name contains it. */
const ONLY = arg('only', null)?.split('|') ?? null;   // --only "nothing|stunned"
/* --type npc: only the monster, a third of the time, for what concerns monsters alone. */
const TYPE = arg('type', null);

const results = [];
const check = (name, ok, detail = '') => results.push([name, ok, detail]);

/* Progress goes to stderr as it happens: a live world can stall on a dialog or
   a migration, and a check that only speaks at the end then says nothing. */
const step = (s) => process.stderr.write(`  · ${s}\n`);

const b = await openBrowser({ port: 9351 });
/* No question to the page may wait forever. */
const ev = (expr, ms = 90000) => Promise.race([b.evaluate(expr),
  new Promise((_, rej) => setTimeout(() => rej(new Error(`the page did not answer in ${ms / 1000}s: ${expr.trim().slice(0, 90)}`)), ms))]);
try {
  await b.send('Page.navigate', { url: BASE + '/join' });
  await b.sleep(2500);
  const user = USER ?? await b.evaluate(`(() => {
    const el = document.querySelector('select[name="userid"] option[value]:not([value=""])');
    return el?.value ?? null;
  })()`);
  if (!user) throw new Error('no user to join as — pass --user <id>');
  await b.evaluate(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'join', userId: ${JSON.stringify(user)}, password: '' }) }).then(r => r.status)`);
  /* No canvas: nothing here draws on it, and a headless browser renders it in
     software - measured as 89% of the main thread for over a minute after
     the world loads, every await below waiting behind it. This is the test
     browser's own profile, not anyone's settings. */
  await b.evaluate("localStorage.setItem('core.noCanvas', 'true')");
  await b.send('Page.navigate', { url: BASE + '/game' });
  let ready = false;
  for (let i = 0; i < 150 && !ready; i++) { await b.sleep(1000); try { ready = await b.evaluate('!!(window.game && game.ready)'); } catch {} }
  if (!ready) throw new Error('the world never came up');
  /* A hidden tab has its timers throttled to as much as a minute; every wait
     below would be measured in those. */
  if (await ev('document.hidden')) throw new Error('the Foundry tab is hidden — its timers are throttled; see lib/cdp.mjs');
  step('the world is up');
  /* The sheet's partials are registered in the module's ready hook, which
     sets globalThis.a5eMancer when it is done. Right after a world loads the
     server is still sending every pack index and the templates queue behind
     them: measured 18s once. A sheet opened before then throws on a partial. */
  for (let i = 0; i < 180; i++) { if (await ev("!!globalThis.a5eMancer")) break; await b.sleep(1000); }
  await b.sleep(4000);

  /* ── The sheet under test, and the plumbing the cases share ───────────── */
  /* One set of this for each sheet: they are tested at the same time, each on
     an actor of its own, since nearly all of a case is waiting. */
  const setup = `
    window.__am = {};
    window.__amNew = () => {
      const st = { redraws: 0 };
      const open = async (actor) => {
        const key = Object.keys(CONFIG.Actor.sheetClasses[actor.type]).find((k) => k.startsWith('a5e.A5e'));
        const sheet = new (CONFIG.Actor.sheetClasses[actor.type][key].cls)(actor);
        const inner = sheet.getData.bind(sheet);
        sheet.getData = async (...a) => { st.redraws++; return inner(...a); };
        sheet.render(true);
        for (let i = 0; i < 400 && !sheet.rendered; i++) await new Promise((r) => setTimeout(r, 150));
        await new Promise((r) => setTimeout(r, 1500));
        st.sheet = sheet; st.actor = actor;
        return sheet;
      };
      /* The markup as it is SHOWN. A field's figure is its value property,
         which innerHTML does not serialize — it prints the attribute the
         template wrote — so each field's live value is written onto a copy.
         And a style set from script serializes as "--x: 5%;" where the
         template wrote "--x: 5%", so every style is put through the same
         parser on both sides. A tooltip Foundry is animating is not ours. */
      const markup = () => {
        const live = st.sheet.element[0];
        const copy = live.cloneNode(true);
        const fields = [...live.querySelectorAll('input, select, textarea')];
        const copies = [...copy.querySelectorAll('input, select, textarea')];
        fields.forEach((f, i) => copies[i]?.setAttribute('data-shown', f.type === 'checkbox' ? String(f.checked) : f.value));
        copy.querySelectorAll('input').forEach((f) => f.removeAttribute('value'));
        copy.querySelectorAll('[style]').forEach((n) => n.setAttribute('style', n.style.cssText));
        return copy.innerHTML
          .replace(/\\s*data-tooltip-id="[^"]*"/g, '')
          .replace(/ aria-describedby="[^"]*"/g, '');
      };
      /* Wait until nothing has redrawn the sheet for a while. */
      const quiet = async (ms = 2500) => {
        let seen = st.redraws, still = 0;
        for (let t = 0; t < 12000 && still < ms; t += 100) {
          await new Promise((r) => setTimeout(r, 100));
          if (st.redraws !== seen) { seen = st.redraws; still = 0; } else still += 100;
        }
      };
      /* Set the actor to a state and draw it the slow way: the ground truth.
         render: false keeps this write from drawing, but not the effects a5e
         writes after it, so those are waited out before the redraw. */
      /* A write to the actor, or to one of its items: { __item: id, data };
         the armour class correction at an amount, 0 for none: { __acFix: n };
         a change of turn, which writes nothing and has core ask every
         combatant's sheet to redraw: { __turn: 1 };
         a condition put on or taken off: { __status: id, on };
         or several of those in turn: [ ... ]. */
      const acFix = (n, options) => {
        const fx = st.actor.effects.find((e) => e.flags?.['a5e-mancer']?.acCorrection);
        const changes = [{ key: 'system.attributes.ac.changes.bonuses.value', type: 'add', value: String(n) }];
        if (!n) return fx ? fx.delete(options) : null;
        return fx ? fx.update({ 'system.changes': changes }, options)
          : st.actor.createEmbeddedDocuments('ActiveEffect', [{ name: 'AC correction', img: 'icons/svg/shield.svg',
              flags: { 'a5e-mancer': { acCorrection: true } }, system: { changes } }], options);
      };
      const write = async (data, options) => {
        if (Array.isArray(data)) { for (const d of data) await write(d, options); return; }
        if (data && data.__item) return st.actor.items.get(data.__item).update(data.data, options);
        if (data && '__acFix' in data) return acFix(data.__acFix, options);
        if (data && '__status' in data) return st.actor.toggleStatusEffect(data.__status, { active: data.on });
        if (data && '__turn' in data) return options?.render === false ? null : st.actor.render(false, { renderContext: 'updateCombat' });
        return st.actor.update(data, options);
      };
      const full = async (data) => {
        await write(data, { render: false });
        await quiet();
        await st.sheet.render(true);
        await new Promise((r) => setTimeout(r, 900));
        return markup();
      };
      /* Set it the way play does, and let _render decide. Then wait for the
         sheet to go quiet: a5e can follow a write with effects of its own —
         Bloodied, Unconscious — and the sheet gathers those into one redraw
         that lands REDRAW_QUIET after the last of them. */
      const live = async (data) => {
        const before = st.redraws;
        await write(data);
        await quiet();
        return { html: markup(), redraws: st.redraws - before };
      };
      return { st, open, markup, quiet, full, live };
    }; 'ok'`;
  await b.evaluate(setup);
  /* A v1 window closes behind a slide animation, and a headless page may not
     run one to the end: wait for it, but not for ever. */
  await ev(`Promise.all(Object.values(ui.windows).map((w) => Promise.race([w.close?.(), new Promise((r) => setTimeout(r, 1500))]))).then(() => null)`);

  /* ── Cases ────────────────────────────────────────────────────────────── */
  /* redraws: how many full redraws the change may cost. 0 is a patch. */
  const CASES = [
    /* From full, one point: above half, so no condition comes or goes. */
    { name: 'a point of damage', redraws: 0,
      from: (a) => ({ 'system.attributes.hp.value': a.hpMax }),
      to:   (a) => ({ 'system.attributes.hp.value': a.hpMax - 1 }) },
    /* To 0 a5e adds Unconscious and Incapacitated, one write each, and the
       death-save panel opens; back up it takes them off and clears the tally.
       The conditions are tiles and the panel is drawn always, so none of it is
       a redraw now - one or two were, gathered from four. */
    { name: 'down to nothing', redraws: 0,
      from: (a) => ({ 'system.attributes.hp.value': a.hpMax, 'system.attributes.death': { success: 0, failure: 0 } }),
      to:   () => ({ 'system.attributes.hp.value': 0 }) },
    { name: 'back up from nothing', redraws: 0,
      from: () => ({ 'system.attributes.hp.value': 0, 'system.attributes.death': { success: 1, failure: 2 } }),
      to:   (a) => ({ 'system.attributes.hp.value': a.hpMax }) },
    /* A pip on the death-save panel, and the dead state at three. */
    { name: 'a death save failure marked', redraws: 0, skipUnless: 'character',
      from: () => ({ 'system.attributes.hp.value': 0, 'system.attributes.death': { success: 0, failure: 0 } }),
      to:   () => ({ 'system.attributes.death.failure': 1 }) },
    { name: 'a third failure: dead', redraws: 0, skipUnless: 'character',
      from: () => ({ 'system.attributes.hp.value': 0, 'system.attributes.death': { success: 1, failure: 2 } }),
      to:   () => ({ 'system.attributes.death.failure': 3 }) },
    /* An item's state: the row's buttons and classes, the armour class it
       moves, the carried weight and the prepared count. */
    { name: 'armour taken off', redraws: 0, skipUnless: 'armor',
      from: (a) => ({ __item: a.armorId, data: { 'system.equippedState': 2 } }),
      to:   (a) => ({ __item: a.armorId, data: { 'system.equippedState': 0 } }) },
    { name: 'a weapon equipped', redraws: 0, skipUnless: 'weapon',
      from: (a) => ({ __item: a.weaponId, data: { 'system.equippedState': 1 } }),
      to:   (a) => ({ __item: a.weaponId, data: { 'system.equippedState': 2 } }) },
    { name: 'an item damaged', redraws: 0, skipUnless: 'weapon',
      from: (a) => ({ __item: a.weaponId, data: { 'system.damagedState': 0 } }),
      to:   (a) => ({ __item: a.weaponId, data: { 'system.damagedState': 1 } }) },
    { name: 'a spell prepared', redraws: 0, skipUnless: 'spell',
      from: (a) => ({ __item: a.spellId, data: { 'system.prepared': 0 } }),
      to:   (a) => ({ __item: a.spellId, data: { 'system.prepared': 1 } }) },
    { name: 'temporary hit points appearing', redraws: 1,
      from: () => ({ 'system.attributes.hp.temp': 0 }),
      to:   () => ({ 'system.attributes.hp.temp': 6 }) },
    { name: 'temporary hit points spent down', redraws: 0,
      from: () => ({ 'system.attributes.hp.temp': 6 }),
      to:   () => ({ 'system.attributes.hp.temp': 2 }) },
    { name: 'a point of exertion', redraws: 0, skipUnless: 'exertion',
      from: (a) => ({ 'system.attributes.exertion.current': Math.max(1, a.exertion) }),
      to:   (a) => ({ 'system.attributes.exertion.current': Math.max(0, a.exertion - 1) }) },
    /* A monster keeps exertion on this module's flag: a5e's NPC model has no
       field for it. */
    { name: 'a point of exertion', redraws: 0, skipUnless: 'npcExertion',
      from: () => ({ 'flags.a5e-mancer.exertion': { current: 3, max: 5 } }),
      to:   () => ({ 'flags.a5e-mancer.exertion.current': 2 }) },
    /* The skull (utils/elite.js): the line under the name and the XP go with it.
       As an elite of the book, so nothing is doubled. Its maneuvers go with the
       mark, all in one operation: one redraw, as for any item. Whom it goes for is
       in one of them, and the flag alone draws nothing. */
    { name: 'the skull pressed', redraws: 1, skipUnless: 'npc',
      from: () => [{ 'flags.a5e-mancer.elite': { book: true, who: 'last' } }, { 'system.details.elite': true }],
      to:   () => ({ 'system.details.elite': false }) },
    { name: 'an elite of another temper', redraws: 0, skipUnless: 'npc',
      from: () => [{ 'flags.a5e-mancer.elite': { book: true, who: 'last' } }, { 'system.details.elite': true }],
      to:   () => ({ 'flags.a5e-mancer.elite.who': 'most' }) },
    /* A book with showSpellSlots off (a5e's "Innate Spellcasting") draws no
       stars. Open on one, with nothing on screen to set, the rule leaves it
       to a redraw — the safe answer, and the one expected. The Archfey
       Enchanter opened on its innate book until homeSpellBook; it now opens
       on "Spellcasting", and its slot is patched like any other. */
    { name: 'a spell slot spent', redraws: (a) => (a.slotDrawn ? 0 : 1), skipUnless: 'slot',
      from: (a) => ({ [`system.spellResources.slots.${a.slotLevel}.current`]: a.slotMax }),
      to:   (a) => ({ [`system.spellResources.slots.${a.slotLevel}.current`]: Math.max(0, a.slotMax - 1) }) },
    /* A tracker stepped by a5e - Channel Divinity or Rage spent by an action,
       refilled by a rest - which writes the resource's value (a5e 1.5:
       system.resources.<slug>.value). The figure and its bar. */
    { name: 'a class resource spent', redraws: 0, skipUnless: 'resource',
      from: (a) => ({ [a.resourcePath]: a.resourceMax }),
      to:   (a) => ({ [a.resourcePath]: Math.max(0, a.resourceMax - 1) }) },
    /* The armour class typed in on the unlocked sheet is an effect of this
       sheet's (utils/armorClass.js). Its amount changing moves the figure on
       the shield - a field while unlocked - and the breakdown in its tooltip,
       and nothing else; its row under Effects shows neither. */
    { name: 'an AC correction changed', redraws: 0,
      from: () => [{ 'flags.a5e.sheetIsLocked': true }, { __acFix: 1 }],
      to:   () => ({ __acFix: 3 }) },
    { name: 'an AC correction changed, unlocked', redraws: 0,
      from: () => [{ 'flags.a5e.sheetIsLocked': false }, { __acFix: 1 }],
      to:   () => ({ __acFix: -2 }) },
    /* Rounds on a condition (ConditionAutomation): the number in the corner of
       its tile, counted down a round at a time in combat. */
    { name: 'a condition’s rounds counted down', redraws: 0,
      from: () => ({ 'flags.a5e-mancer.durations.blinded': 3 }),
      to:   () => ({ 'flags.a5e-mancer.durations.blinded': 2 }) },
    /* A condition that changes how the creature rolls and is rolled against
       (EffectKeys): the tile lights, and nothing else on the sheet is drawn
       from it. Dropping to 0 is two of those - it went unseen from 2.99.11 to
       2.99.15, a redraw each time somebody fell. */
    { name: 'stunned', redraws: 0,
      from: () => ({ __status: 'stunned', on: false }),
      to:   () => ({ __status: 'stunned', on: true }) },
    { name: 'stunned no more', redraws: 0,
      from: () => ({ __status: 'stunned', on: true }),
      to:   () => ({ __status: 'stunned', on: false }) },
    /* A change of turn: core has every combatant's sheet redraw (renderContext
       "updateCombat"). Nothing on the sheet is drawn from the encounter, so it
       stays as it is - two whole redraws a turn with two sheets open were the
       module's largest cost in a fight (2026-11-10). */
    { name: 'a change of turn', redraws: 0,
      from: () => ({ 'system.attributes.hp.value': 9 }),
      to:   () => ({ __turn: 1 }) },
    /* Coins: the field in the purse, and the carried weight where coins count.
       Credits are drawn only while held, so their first coin is a redraw. */
    { name: 'gold paid out', redraws: 0,
      from: () => ({ 'system.currency.gp': 120 }),
      to:   () => ({ 'system.currency.gp': 97 }) },
    /* Coins weighed, 123456 of them make a character encumbered, and the
       condition coming is a change of its own (an effect row): weighed off
       here, so the case is the purse and nothing else. */
    { name: 'a large purse', redraws: 0,
      from: () => [{ 'flags.a5e.trackCurrencyWeight': false }, { 'system.currency.sp': 3 }],
      to:   () => ({ 'system.currency.sp': 123456 }) },
    { name: 'credits appearing', redraws: 1,
      from: () => ({ 'system.currency.cr': 0 }),
      to:   () => ({ 'system.currency.cr': 15 }) },
    /* A flag no rule owns. A name would do, but Foundry trims one, and a
       trailing space is then no change at all — nothing renders, and the
       check would be asking a question nobody asked. */
    { name: 'a change nobody claims still redraws', redraws: 1,
      from: () => ({ 'flags.world.amLivePatchProbe': 1 }),
      to:   () => ({ 'flags.world.amLivePatchProbe': 2 }) }
  ];

  const names = (await ev(`game.actors.filter(a => a.isOwner).map(a => a.name)`)) ?? [];
  const wanted = names.filter((n) => n).slice(0, 60);
  const chosen = await ev(`(() => {
    const want = ${JSON.stringify(wanted)};
    const withSheet = want.map(n => game.actors.getName(n)).filter(a => a && (a.type === 'character' || a.type === 'npc'));
    const score = (a) => a.items.size + (Object.values(a.system?.spellResources?.slots ?? {}).some(s => s.max > 0) ? 1000 : 0);
    /* The two heaviest characters, and a monster: the NPC sheet extends this
       one and inherits _render, over a template of its own. */
    const ranked = withSheet.sort((x, y) => score(y) - score(x));
    const best = [...ranked.filter(a => a.type === 'character').slice(0, 2), ...ranked.filter(a => a.type === 'npc').slice(0, 1)];
    return best.map(a => ({ name: a.name, id: a.id, type: a.type, items: a.items.size }));
  })()`);

  step(`testing on ${chosen.map((c) => `${c.name} (${c.type}, ${c.items} items)`).join(', ')}`);
  await Promise.all(chosen.filter(c => !TYPE || c.type === TYPE).map(async (who) => {
    const AM = `window.__am['${who.id}']`;
    await ev(`(() => { ${AM} = window.__amNew(); return null; })()`);
    step(`opening ${who.name}`);
    const facts = await ev(`(async () => {
      const a = game.actors.get('${who.id}');
      await ${AM}.open(a);
      const slots = Object.entries(a.system?.spellResources?.slots ?? {}).find(([, s]) => (s.max ?? 0) > 0);
      return { name: a.name, type: a.type, hp: a.system.attributes.hp.value, hpMax: a.system.attributes.hp.max,
               temp: a.system.attributes.hp.temp ?? 0,
               exertion: a.system.attributes?.exertion?.current ?? null,
               slotLevel: slots?.[0] ?? null, slotMax: slots?.[1]?.max ?? null,
               slotDrawn: !!slots && ${AM}.st.sheet.element[0].querySelectorAll(
                 '[data-action="slot-pip"][data-level="' + slots[0] + '"], [data-action="slot-field"][data-level="' + slots[0] + '"]').length > 0,
               /* Items to toggle: drawn on the sheet, outside any container. */
               ...(() => {
                 const drawn = (i) => !!${AM}.st.sheet.element[0].querySelector('[data-item-id="' + i.id + '"]');
                 const obj = (kind) => a.items.find(i => i.type === 'object' && i.system?.objectType === kind && !i.system?.containerId && drawn(i));
                 const spell = a.items.find(i => i.type === 'spell' && Number(i.system?.level ?? 0) > 0 && Number(i.system?.prepared ?? 0) < 2 && drawn(i));
                 return { armorId: obj('armor')?.id ?? null, weaponId: obj('weapon')?.id ?? null, spellId: spell?.id ?? null };
               })(),
               ...(() => {
                 const input = [...${AM}.st.sheet.element[0].querySelectorAll('.am-tracker [data-action="resource-value"]')]
                   .find(i => i.closest('.am-tracker')?.querySelector('.max') && Number(i.closest('.am-tracker').querySelector('.max').textContent) >= 1);
                 return { resourcePath: input?.dataset.path ?? null,
                          resourceMax: input ? Number(input.closest('.am-tracker').querySelector('.max').textContent) : null,
                          resourceWas: input ? (foundry.utils.getProperty(a._source, input.dataset.path) ?? null) : null };
               })(),
               nodes: ${AM}.st.sheet.element[0].querySelectorAll('*').length };
    })()`);

    /* Every field a case writes, as it was, put back at the end. */
    const restore = await ev(`(() => { const a = game.actors.get('${who.id}');
      const r = { 'system.attributes.hp.value': a.system.attributes.hp.value,
                  'system.attributes.hp.temp': a.system.attributes.hp.temp ?? 0,
                  'flags.world.-=amLivePatchProbe': null,
                  'flags.a5e.sheetIsLocked': a.flags?.a5e?.sheetIsLocked ?? true };
      if (${JSON.stringify(facts.exertion)} !== null) r['system.attributes.exertion.current'] = a.system.attributes.exertion.current;
      const lv = ${JSON.stringify(facts.slotLevel)};
      if (lv) r['system.spellResources.slots.' + lv + '.current'] = a.system.spellResources.slots[lv].current;
      const ex = a.flags?.['a5e-mancer']?.exertion;
      if (a.type === 'npc') Object.assign(r, { 'flags.a5e-mancer.exertion': ex ?? { current: 0, max: 0 }, 'system.details.elite': a._source.system.details.elite, 'flags.a5e-mancer.elite': a.flags?.['a5e-mancer']?.elite ?? null });
      if (a.type === 'character') r['system.attributes.death'] = { success: a.system.attributes.death?.success ?? 0, failure: a.system.attributes.death?.failure ?? 0 };
      const rounds = a.flags?.['a5e-mancer']?.durations?.blinded;
      if (rounds === undefined) r['flags.a5e-mancer.durations.-=blinded'] = null;
      else r['flags.a5e-mancer.durations.blinded'] = rounds;
      for (const coin of ['gp', 'sp', 'cr']) r['system.currency.' + coin] = a.system.currency?.[coin] ?? 0;
      const res = ${JSON.stringify(facts.resourcePath)};
      if (res && ${JSON.stringify(facts.resourceWas)} !== null) r[res] = ${JSON.stringify(facts.resourceWas)};
      const weighed = a.flags?.a5e?.trackCurrencyWeight;
      if (weighed === undefined) r['flags.a5e.-=trackCurrencyWeight'] = null;
      else r['flags.a5e.trackCurrencyWeight'] = weighed;
      return r; })()`);
    /* And every item a case toggles, as it was. */
    const itemRestore = await ev(`(() => { const a = game.actors.get('${who.id}');
      return [${JSON.stringify(facts.armorId)}, ${JSON.stringify(facts.weaponId)}, ${JSON.stringify(facts.spellId)}].filter(Boolean)
        .map(id => { const s = a.items.get(id).system; return { __item: id, data: { 'system.equippedState': s.equippedState, 'system.damagedState': s.damagedState, 'system.prepared': s.prepared } }; }); })()`);

    for (const c of CASES) {
      if (ONLY && !ONLY.some((o) => c.name.includes(o))) continue;
      if (c.skipUnless === 'exertion' && facts.exertion === null) continue;
      if (c.skipUnless === 'slot' && !facts.slotLevel) continue;
      if (['npc', 'npcExertion'].includes(c.skipUnless) && facts.type !== 'npc') continue;
      if (c.skipUnless === 'character' && facts.type !== 'character') continue;
      if (c.skipUnless === 'armor' && !facts.armorId) continue;
      if (c.skipUnless === 'weapon' && !facts.weaponId) continue;
      if (c.skipUnless === 'spell' && !facts.spellId) continue;
      if (c.skipUnless === 'resource' && !facts.resourcePath) continue;
      const from = JSON.stringify(c.from(facts));
      const to   = JSON.stringify(c.to(facts));
      step(`${facts.name}: ${c.name}`);
      const out = await ev(`(async () => {
        await ${AM}.full(${from});
        const statuses = () => [...${AM}.st.actor.statuses].sort().join(',');
        const s0 = statuses();
        const live = await ${AM}.live(${to});
        const moved = s0 !== statuses();
        const truth = await ${AM}.full(${to});
        return { redraws: live.redraws, moved, same: live.html === truth,
                 lenLive: live.html.length, lenTruth: truth.length,
                 at: (() => { for (let i = 0; i < Math.min(live.html.length, truth.length); i++)
                        if (live.html[i] !== truth[i]) return { i, live: live.html.slice(Math.max(0, i - 60), i + 60), truth: truth.slice(Math.max(0, i - 60), i + 60) };
                      return null; })() };
      })()`);

      const who_ = `${facts.name}: ${c.name}`;
      check(`${who_} — drawn the same as a redraw`, out.same,
        out.same ? '' : `at ${out.at?.i}\n        patched … ${out.at?.live}\n        redrawn … ${out.at?.truth}`);
      /* A write whose preparing moved a condition — the monster that goes
         deaf at 269 — used to have to cost a redraw. The conditions are drawn
         in place now, so it is held to the same count as any other. */
      const want = typeof c.redraws === 'function' ? c.redraws(facts) : c.redraws;
      const ok = typeof want === 'object' ? out.redraws >= 1 && out.redraws <= want.max : out.redraws === want;
      const said = typeof want === 'object' ? `1–${want.max} redraws` : want ? `${want} redraw` : 'no redraw';
      check(`${who_} — ${said}${out.moved ? ' (a condition moved)' : ''}`, ok, `redrew ${out.redraws} time(s)`);
    }

    await ev(`${AM}.full(${JSON.stringify(restore)}).then(() => null)`);
    await ev(`${AM}.full({ __acFix: 0 }).then(() => null)`);
    if (!ONLY || ONLY.some((o) => 'stunned no more'.includes(o))) await ev(`${AM}.full({ __status: 'stunned', on: false }).then(() => null)`);
    for (const r of itemRestore ?? []) await ev(`${AM}.full(${JSON.stringify(r)}).then(() => null)`);
  }));
} finally {
  b.close();
}

/* ── Report ─────────────────────────────────────────────────────────────── */
const bad = results.filter(([, ok]) => !ok);
console.log('\nthe sheet after a patch, against a full redraw\n');
for (const [name, ok, detail] of results) {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `\n        ${detail}` : ''}`);
}
console.log(`\n${results.length - bad.length}/${results.length} checks passed`);
process.exit(bad.length ? 1 : 0);
