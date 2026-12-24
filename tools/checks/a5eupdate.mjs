/* After an a5e update: what moved that this module copies, or leans on.
 *
 * a5e 1.4.9 and 1.4.10 (2026-10) were content releases, and they still broke
 * things nothing reported: pool grants the builder read as "nothing to pick",
 * a class whose grants live only in 1.4's `config` shape, two index fields the
 * browser filters on. None of it threw. This lists, against the installed a5e:
 *
 *   1. index fields - compendiumIndexFix's FIELD_MAPPINGS against a5e's own
 *      (src/utils/db/indexCompendiaFields.ts);
 *   2. pool filters - grantPools' FILTERS against the browser's
 *      (src/view/dialogs/compendium-browser/utils/constructFilters.ts);
 *   3. grant types and selection modes (src/dataModels/item/Grants/) against
 *      the ones the module has been checked with; a pool on a type grantPools
 *      has no filters for stays a5e's window to ask;
 *   4. the count slip in a5e's feature and item grants - getSelectionComponent
 *      Props reading `this.selectionType` - which grantAbsorber works around;
 *   5. the a5e methods the module wraps or calls by name (a5eFixes, the
 *      absorber, the level-up);
 *   6. with --packs: every grant shape in a5e's packs, and the item and actor
 *      types, against the ones known when this was last brought up to date.
 *      A new shape is where new content breaks first.
 *   7. with --packs: the text the module adds from a5e.tools (data/siteText.js)
 *      against a5e's text as it is now. A block a5e now has itself steps aside
 *      on its own (insertBlocks), a word a5e links itself is not linked twice
 *      (linkText); what is listed is where a5e's text moved under an addition -
 *      a block whose place is gone goes to the end - and what can be dropped
 *      from the data the next time tools/import/build-site-text.cjs runs.
 *
 *   8. a5e 1.5.0's faults the module puts right - roll classes renamed, a
 *      resource read whole in a formula, quantity consumers, resource grants
 *      shipped marked applied (with --packs) - and whether each still is.
 *
 * A difference is a place to look, not a verdict - the README's rule.
 *
 *   node tools/checks/a5eupdate.mjs [--packs] [--system <path to systems/a5e>]
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const at = argv.indexOf('--system');
const SYS = at >= 0 ? argv[at + 1] : path.resolve(R, '..', '..', 'systems', 'a5e');
const WANT_PACKS = argv.includes('--packs');

/* What this file was last brought up to date with. */
const CHECKED_WITH = '1.5.6';

/* 1.5.0 added resource (in ResourceGrants.ts: the file names are read both ways),
   1.5.5 hitDice (a plain bonus, on the Bonuses tab like the rest; no pack uses it yet). */
const KNOWN_GRANT_TYPES = new Set([
  'ability', 'attack', 'currency', 'damage', 'exertion', 'expertiseDice', 'feature', 'healing', 'hitDice',
  'hitPoint', 'initiative', 'item', 'maneuver', 'movement', 'proficiency', 'resource', 'rollOverride',
  'senses', 'settings', 'skill', 'skillSpecialty', 'spell', 'trait'
]);

/* type/selectionType in a5e 1.5.0's packs; "-" is a grant still in 1.3's
   shape, which a5e migrates as it loads. 1.5.0 added the class resources
   (resource/-, 132) and a choice of skill specialties (skillSpecialty/limited,
   3) - both taken by the builder as they are, checked with tools/checks/a5e150.mjs. */
const KNOWN_SHAPES = new Set([
  'ability/-', 'attack/-', 'currency/-', 'damage/-', 'exertion/-', 'expertiseDice/-',
  'feature/-', 'feature/limited', 'feature/pool', 'healing/-', 'hitPoint/-', 'initiative/-',
  'item/-', 'item/limited', 'maneuver/limited', 'maneuver/pool', 'movement/-', 'proficiency/-',
  'resource/-', 'rollOverride/-', 'senses/-', 'settings/-', 'skill/-', 'skillSpecialty/-',
  'skillSpecialty/limited', 'skillSpecialty/pool', 'spell/limited', 'spell/pool', 'trait/-', '/-'
]);
const KNOWN_ITEM_TYPES = new Set(['archetype', 'background', 'class', 'culture', 'destiny', 'feature',
  'heritage', 'maneuver', 'object', 'spell', 'interaction', 'hacking', 'monsterFeature']);
const KNOWN_ACTOR_TYPES = new Set(['character', 'npc', 'party', 'follower', 'vehicle']);

/* The a5e names the module wraps or calls without a fallback that would say so. */
const PATCH_POINTS = [
  ['prepareData', 'a5eFixes.idempotentPrepare'],
  ['prepareBaseData', 'a5eFixes.idempotentAbilities'],
  ['prepareCreatureDerivedData', 'a5eFixes.idempotentAbilities'],
  ['applyActiveEffects', 'a5eFixes.effectPhaseOnce'],
  ['_preCreate', 'a5eFixes.effectStart'],
  ['_onEndTurn', 'a5eFixes.skippedTurnEnd'],
  ['prepareSkills', 'a5eFixes.skillExpertise'],
  ['getGrantedTraits', 'a5eFixes.grantedTraits'],
  ['conditionChanges', 'a5eFixes.paralyzedAdvantage'],
  ['createLeveledGrants', 'GrantAbsorber.levelUpWithoutDialog'],
  ['getSelectionComponentProps', 'GrantAbsorber#specOf'],
  ['requiresConfig', 'GrantAbsorber#needsConfig'],
  ['getApplyData', 'GrantAbsorber#applyData'],
  ['triggerRest', 'the sheet\'s rest buttons'],
  ['applyDamage', 'the sheet\'s hit point field'],
  ['applyHealing', 'the sheet\'s hit point field']
];

let problems = 0;
const say = (s = '') => console.log(s);
const flag = (s) => { problems++; console.log(`  ! ${s}`); };
const ok = (s) => console.log(`  ok ${s}`);

/* ── a5e's sources, out of its source map ── */
const sysJson = (() => { try { return JSON.parse(fs.readFileSync(path.join(SYS, 'system.json'), 'utf8')); } catch { return null; } })();
if (!sysJson) {
  console.log(`no a5e system at ${SYS}; nothing to check against`);
  process.exit(0);
}
say(`a5e ${sysJson.version} (this check was brought up to date with ${CHECKED_WITH})`);

const sources = new Map();
try {
  const map = JSON.parse(fs.readFileSync(path.join(SYS, 'a5e.js.map'), 'utf8'));
  map.sources.forEach((src, i) => {
    const text = map.sourcesContent?.[i];
    if (text == null) return;
    const clean = src.replace(/^(\.\.\/)+/, '').replace(/[?#].*$/, '');
    if (clean.startsWith('src/')) sources.set(clean, text);
  });
} catch (err) {
  console.log(`a5e.js.map could not be read (${err.message}); only the packs can be checked`);
}
const source = (suffix) => [...sources].find(([p]) => p.endsWith(suffix))?.[1] ?? null;

/* An object literal after `name ... = {`, as a value: these files hold plain data. */
function literal(text, name) {
  const start = text?.search(new RegExp(`\\b${name}\\b[^=]*=\\s*\\{`));
  if (start == null || start < 0) return null;
  const open = text.indexOf('{', start);
  let depth = 0, end = open;
  for (; end < text.length; end++) {
    if (text[end] === '{') depth++;
    else if (text[end] === '}') { depth--; if (!depth) break; }
  }
  try { return Function(`"use strict"; return (${text.slice(open, end + 1)});`)(); }
  catch { return null; }
}
const ours = (file) => fs.readFileSync(path.join(R, file), 'utf8');

/* ── 1. index fields ── */
say('\nindex fields (compendiumIndexFix FIELD_MAPPINGS)');
{
  const theirs = literal(source('utils/db/indexCompendiaFields.ts'), 'FIELD_MAPPINGS');
  const mine = literal(ours('scripts/utils/compendiumIndexFix.js'), 'FIELD_MAPPINGS');
  if (!theirs || !mine) flag('could not read one of the two field lists');
  else {
    let same = true;
    for (const type of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const a = new Set(theirs[type] ?? []), b = new Set(mine[type] ?? []);
      const missing = [...a].filter(f => !b.has(f)), extra = [...b].filter(f => !a.has(f));
      if (!theirs[type]) { flag(`${type}: ours only`); same = false; continue; }
      if (!mine[type]) { flag(`${type}: new in a5e (${[...a].join(', ')})`); same = false; continue; }
      if (missing.length) { flag(`${type}: a5e indexes ${missing.join(', ')} too`); same = false; }
      if (extra.length) { flag(`${type}: ours has ${extra.join(', ')}, a5e does not`); same = false; }
    }
    if (same) ok('the same as a5e\'s');
  }
}

/* ── 2. pool filters ── */
say('\npool filters (grantPools FILTERS)');
{
  const text = source('compendium-browser/utils/constructFilters.ts');
  const typeMap = text ? Object.fromEntries([...(text.match(/const typeMap\s*=\s*\{([^}]*)\}/)?.[1] ?? '')
    .matchAll(/(\w+)\s*:\s*(\w+)/g)].map(m => [m[1], m[2]])) : {};
  const mine = literal(ours('scripts/utils/grantPools.js'), 'FILTERS');
  if (!text || !mine) flag('could not read one of the two filter tables');
  else {
    for (const [grantType, spec] of Object.entries(mine)) {
      const theirs = typeMap[spec.type] ? literal(text, typeMap[spec.type]) : null;
      if (!theirs) { flag(`${grantType}: a5e's browser has no filters for "${spec.type}"`); continue; }
      const diffs = [];
      for (const name of new Set([...Object.keys(theirs), ...Object.keys(spec.filters)])) {
        const a = theirs[name], b = spec.filters[name];
        if (!a) { diffs.push(`${name} is ours only`); continue; }
        if (!b) { diffs.push(`${name} is new in a5e - a pool using it is left to a5e`); continue; }
        if (a.key !== b.key || a.type !== b.type) diffs.push(`${name}: a5e reads ${a.key} as ${a.type}`);
        const subs = new Set([...Object.keys(a.subFilters ?? {}), ...Object.keys(b.subFilters ?? {})]);
        for (const s of subs) {
          const x = a.subFilters?.[s], y = b.subFilters?.[s];
          if (!x || !y || x.key !== y.key || x.type !== y.type) diffs.push(`${name}.${s} differs`);
        }
      }
      if (diffs.length) for (const d of diffs) flag(`${grantType}: ${d}`);
      else ok(`${grantType} (${spec.type})`);
    }
  }
}

/* ── 3. grant types and their selection modes ── */
say('\ngrant types');
{
  const files = [...sources.keys()].filter(p => /dataModels\/item\/Grants\/(\w+?)Grants?\.ts$/.test(p) && !/BaseGrant/.test(p));
  if (!files.length) flag('no grant sources found');
  const pools = new Set(Object.keys(literal(ours('scripts/utils/grantPools.js'), 'FILTERS') ?? {}));
  for (const file of files) {
    const name = file.match(/(\w+?)Grants?\.ts$/)[1];
    const type = name[0].toLowerCase() + name.slice(1);
    const text = sources.get(file);
    const modes = text.match(/selectionType:\s*new fields\.StringField\(\{[\s\S]*?choices:\s*\{([^}]*)\}/)?.[1];
    const choices = modes ? [...modes.matchAll(/(\w+)\s*:/g)].map(m => m[1]) : [];
    const known = KNOWN_GRANT_TYPES.has(type);
    if (!known) flag(`${type}: a grant type the module has not been checked with`);
    if (choices.includes('pool') && !pools.has(type)) {
      say(`  -  ${type}: its pools are left to a5e's window (grantPools has no filters for it)`);
    }
    const unknownModes = choices.filter(c => c !== 'limited' && c !== 'pool');
    if (unknownModes.length) flag(`${type}: selection mode(s) ${unknownModes.join(', ')}`);
  }
  const fileOf = (t) => new RegExp(`/${t[0].toUpperCase()}${t.slice(1)}Grants?\\.ts$`);
  const missing = [...KNOWN_GRANT_TYPES].filter(t => !files.some(f => fileOf(t).test(f)));
  if (missing.length) flag(`gone from a5e: ${missing.join(', ')}`);
  else if (files.length) ok(`${files.length} grant types, none new`);
}

/* ── 4. the count slip ── */
say('\ncount of a limited feature or item grant');
{
  for (const name of ['FeatureGrant', 'ItemGrant']) {
    const text = source(`Grants/${name}.ts`);
    if (!text) { flag(`${name}.ts not found`); continue; }
    if (/this\.selectionType\s*===/.test(text)) ok(`${name} still reads this.selectionType - grantAbsorber's own count stays needed`);
    else say(`  -  ${name} no longer reads this.selectionType: grantAbsorber's count from config.*.total may be retired`);
  }
}

/* ── 4b. an effect phase applied once a preparation ── */
say('\neffect phases');
{
  const text = source('documents/actor/actor.svelte.ts');
  const body = text?.slice(text.indexOf('applyActiveEffects(phase'), text.indexOf('applyActiveEffects(phase') + 800) ?? '';
  if (!body) flag('applyActiveEffects not found in a5e\'s actor');
  else if (/_completedActiveEffectPhases\.has\(/.test(body)) say('  -  a5e\'s applyActiveEffects now tests a phase already applied: a5eFixes.effectPhaseOnce turns itself off');
  else ok('a5e\'s applyActiveEffects still lacks core\'s once-a-phase test - effectPhaseOnce stays needed');
}

/* ── 4c. what a5e 1.5.0 broke, put right by a5eFixes while it is so ── */
say('\na5e 1.5 faults');
{
  let bundle = '';
  try { bundle = fs.readFileSync(path.join(SYS, 'a5e.js'), 'utf8'); } catch { /* the map alone */ }
  const rollName = bundle.match(/BaseRoll = class ([\w$]+) extends Roll\b/)?.[1];
  if (!rollName) say('  -  BaseRoll\'s declaration not found in a5e.js: is oldRollNames still right?');
  else if (rollName === 'e') ok('a5e\'s rolls are still called "e", as 1.4 stored them - oldRollNames stays off');
  else ok(`a5e's rolls are called "${rollName}" - oldRollNames reads the ones 1.4 stored as "e"`);
  const action = source('dataModels/item/actions/ActionDataModel.ts') ?? '';
  if (/quantity:\s*grouped\.hitDice/.test(action)) ok('getConsumersByType still files quantity under hitDice (#714) - quantityConsumers stays needed');
  else say('  -  getConsumersByType reads quantity again: a5eFixes.quantityConsumers turns itself off');
  const resources = source('dataModels/fields/ResourcesField.ts');
  const actorSrc = source('documents/actor/actor.svelte.ts') ?? '';
  if (resources === null) say('  -  ResourcesField.ts not found: an a5e before 1.5, or it moved');
  else if (/data\.resource\[slug\]\s*=\s*resource\?\.getRollData/.test(actorSrc)) {
    /* 1.5.1: each resource puts its own figure in the roll data, but a uses maximum written as a formula is
       worked out with no roll data, and goes into the roll with its @ references unread */
    if (/getDeterministicBonus\(this\.max,\s*\{\}/.test(resources)) ok('resources give their figure in the roll data (1.5.1), a formula maximum still worked out with no data - resourceFormulas fills it in');
    else say('  -  a resource\'s figure in the roll data is worked out with data now: resourceFormulas has nothing left to do there');
  }
  else if (/toString\s*\(/.test(resources)) say('  -  a5e\'s resources give a figure of their own in a formula: resourceFormulas turns itself off');
  else ok('a resource read whole in a formula is still an object - resourceFormulas stays needed');
  /* A card whose item is gone (a deleted token's attack): ItemCard read item.name of nothing (1.5.1) */
  const card = source('view/chat/ItemCard.svelte');
  if (card === null) say('  -  ItemCard.svelte not found: is goneItemCards still right?');
  else if (/const item = message\?\.item;/.test(card) && /[=(]\s*item\.name\b/.test(card)) ok('ItemCard still reads the name of an item that may be gone - goneItemCards stays needed');
  else say('  -  ItemCard no longer reads item.name unguarded: a5eFixes.goneItemCards can go');
}

/* ── 5. names the module leans on ── */
say('\na5e methods the module wraps or calls');
{
  const all = [...sources.values()].join('\n');
  let missing = 0;
  for (const [name, user] of PATCH_POINTS) {
    if (!new RegExp(`\\b${name}\\b`).test(all)) { flag(`${name} is gone (used by ${user})`); missing++; }
  }
  if (!missing && sources.size) ok(`all ${PATCH_POINTS.length} still there`);
}

/* ── 6. the packs ── */
if (WANT_PACKS) {
  say('\npacks (a copy, so a running Foundry\'s locks do not matter)');
  let ClassicLevel;
  try { ({ ClassicLevel } = await import('classic-level')); }
  catch { flag('classic-level is not installed beside the module; the packs are not read'); }
  if (ClassicLevel) {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'a5eupdate-'));
    try {
      fs.cpSync(path.join(SYS, 'packs'), copy, { recursive: true, filter: (src) => path.basename(src) !== 'LOCK' });
      const shapes = new Map(), itemTypes = new Map(), actorTypes = new Map();
      let resourceGrants = 0, shippedApplied = 0;
      const note = (map, key, where) => { if (!map.has(key)) map.set(key, []); map.get(key).push(where); };
      const { SITE_TEXT } = await import(pathToFileURL(path.join(R, 'scripts', 'data', 'siteText.js')).href);
      const siteDocs = new Map();       // a5e's documents the site text completes, by id
      for (const pack of fs.readdirSync(copy)) {
        const dir = path.join(copy, pack);
        if (!fs.statSync(dir).isDirectory()) continue;
        const db = new ClassicLevel(dir, { valueEncoding: 'json' });
        await db.open();
        for await (const [key, doc] of db.iterator()) {
          if (/^!items![^.!]+$/.test(key)) {
            note(itemTypes, doc.type, `${pack}:${doc.name}`);
            if (SITE_TEXT.entries[doc._id]) siteDocs.set(doc._id, doc);
            for (const g of Object.values(doc.system?.grants ?? {})) {
              note(shapes, `${g?.type || g?.grantType || ''}/${g?.config?.selectionType ?? '-'}`, `${pack}:${doc.name}`);
              if ((g?.type || g?.grantType) === 'resource') { resourceGrants++; if (g?.applied?.isApplied) shippedApplied++; }
            }
          } else if (/^!actors![^.!]+$/.test(key)) note(actorTypes, doc.type, `${pack}:${doc.name}`);
        }
        await db.close();
      }
      const report = (label, map, known) => {
        const fresh = [...map].filter(([k]) => !known.has(k));
        if (!fresh.length) { ok(`${label}: ${map.size}, none new`); return; }
        for (const [k, where] of fresh) flag(`${label} "${k}" x${where.length}, e.g. ${where.slice(0, 3).join(' / ')}`);
      };
      report('grant shape', shapes, KNOWN_SHAPES);
      report('item type', itemTypes, KNOWN_ITEM_TYPES);
      report('actor type', actorTypes, KNOWN_ACTOR_TYPES);
      const pools = [...shapes].filter(([k]) => k.endsWith('/pool'));
      if (pools.length) say(`  -  pool grants: ${pools.map(([k, w]) => `${k} x${w.length}`).join(', ')}`);
      if (shippedApplied) ok(`${shippedApplied} of ${resourceGrants} resource grants ship marked applied - a5eFixes.resourceEntries stays needed`);
      else if (resourceGrants) say(`  -  no resource grant ships marked applied any more (${resourceGrants} in all): resourceEntries only mends older characters`);

      say('\ntext added from a5e.tools, against a5e\'s text now');
      const core = await import(pathToFileURL(path.join(R, 'scripts', 'utils', 'siteTextCore.js')).href);
      const has = [], placeless = [], ownLinks = [], wordless = [];
      let adds = 0, links = 0;
      for (const [id, doc] of siteDocs) {
        const entry = SITE_TEXT.entries[id];
        const html = typeof doc.system?.description === 'string' ? doc.system.description : (doc.system?.description?.value ?? '');
        const anchors = core.blocksOf(html).map(core.anchorOf);
        for (const [anchor, add] of entry.add ?? []) {
          adds++;
          if (core.holdsBlock(html, add)) has.push(doc.name);
          else if (anchor !== '^' && !anchors.some(a => a && a.startsWith(anchor))) placeless.push(doc.name);
        }
        // Links go in after the blocks, and some are on the blocks' own words (a Bag of Tricks' beasts)
        const completed = core.insertBlocks(html, entry.add);
        for (const [text, , occ] of entry.links ?? []) {
          links++;
          const spot = core.occurrences(completed, text)[occ ?? 0];
          if (!spot) wordless.push(`${doc.name}: "${text}"`);
          else if (!spot.linkable) ownLinks.push(`${doc.name}: "${text}"`);
        }
      }
      const some = (list) => [...new Set(list)].slice(0, 6).join(' / ');
      say(`  -  ${siteDocs.size} of a5e's documents completed: ${adds} block(s), ${links} link(s)`);
      if (has.length) say(`  -  ${has.length} block(s) a5e now has itself, left out by themselves: ${some(has)}`);
      if (ownLinks.length) say(`  -  ${ownLinks.length} word(s) a5e now links itself, not linked twice: ${some(ownLinks)}`);
      if (placeless.length) flag(`${placeless.length} block(s) whose place in a5e's text is gone, put at the end: ${some(placeless)}`);
      if (wordless.length) flag(`${wordless.length} link(s) whose words a5e's text no longer has: ${some(wordless)}`);
      if (!has.length && !ownLinks.length && !placeless.length && !wordless.length) ok('a5e\'s text is as the additions were made for');
    } finally {
      fs.rmSync(copy, { recursive: true, force: true });
    }
  }
}

say(`\n${problems ? `${problems} place(s) to look at` : 'nothing to look at'}`);
process.exit(0);
