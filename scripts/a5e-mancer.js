import { AM } from './am.js';
import { registerSettings } from './settings.js';
import { A5eMancer } from './app/A5eMancer.js';
import { LevelUpDialog } from './app/LevelUpDialog.js';
import { A5eCharacterSheet } from './app/A5eCharacterSheet.js';
import { A5eNPCSheet } from './app/A5eNPCSheet.js';
import { DocumentService, StatRoller, Beyond20Service, YourFlavorService, GrantDialogEnhancer, MagicManeuverPack, ImportedPack } from './utils/index.js';
import { registerMagicSchools, ManeuverService } from './utils/maneuverService.js';
import { iconForItem } from './data/a5eIcons.js';
import { installCompendiumFilterFix } from './utils/compendiumIndexFix.js';
import { HiddenSources } from './utils/hiddenSources.js';
import { ConditionSource } from './utils/conditionSource.js';
import { ItemRepair } from './utils/itemRepair.js';
import { FreshStyles } from './utils/freshStyles.js';
import { A5eFixes } from './utils/a5eFixes.js';
import { StatusOnce } from './utils/statusOnce.js';
import { QuickTokens } from './utils/quickTokens.js';
import { DeadBelow } from './utils/deadBelow.js';
import { DeadMark } from './utils/deadMark.js';
import { LessWork } from './utils/lessWork.js';
import { TokenVision } from './utils/tokenVision.js';
import { FeatureAutomation } from './utils/featureAutomation.js';
import { ForeignMarkup } from './utils/foreignMarkup.js';
import { CardSummary } from './utils/cardSummary.js';
import { SiteText } from './utils/siteText.js';
import { CardLook } from './utils/cardLook.js';
import { ConditionAutomation } from './utils/conditionAutomation.js';
import { ManeuverSaves } from './utils/maneuverSaves.js';
import { MagicCast } from './utils/magicCast.js';
import { FallBack } from './utils/fallBack.js';
import { EffectKeys } from './utils/effectKeys.js';
import { PressAttack } from './utils/pressAttack.js';
import { Elite } from './utils/elite.js';
import { EliteTurns } from './utils/eliteTurns.js';
import { EliteItems } from './utils/eliteItems.js';
import { EliteTemper } from './utils/eliteTemper.js';
import { EliteTies } from './utils/eliteTies.js';
import { EliteCard } from './utils/eliteCard.js';
import { EliteActs } from './utils/eliteActs.js';
import { EliteMap } from './utils/eliteMap.js';
import { EliteLook } from './utils/eliteLook.js';
import { EliteDialog } from './app/EliteDialog.js';
import { HouseRules } from './utils/houseRules.js';
import { AbilityWatch } from './utils/abilityWatch.js';
import { DocumentLinks } from './utils/documentLinks.js';
import { LinkMend } from './utils/linkMend.js';
import { InitiativeRelay } from './utils/initiativeRelay.js';
import { PartRolls } from './utils/partRolls.js';
import { GraphicsGuard } from './utils/graphicsGuard.js';
import { QuietCanvas } from './utils/quietCanvas.js';
/* As a namespace, read where it is used: a name imported from a file the browser
   holds an older copy of stops the whole module loading - see fresh-scripts.js. */
import * as LivePatch from './utils/livePatch.js';

/* AM moved to scripts/am.js, where it imports nothing and so cannot be part
   of an import cycle. Re-exported here so the old path keeps resolving. */
export { AM } from './am.js';


/* ============================================================
   Hooks
   ============================================================ */

Hooks.on('init', () => {
  /* Before anything renders: a host that caches the module's stylesheets by
     their bare path can serve last version's under this version's markup.
     See FreshStyles. Runs whether or not the module is enabled - the styles
     load either way. */
  FreshStyles.install().catch((err) => console.warn('a5e-mancer | fresh styles:', err));

  try {
    /* Settings first: AM.init reads them. It used to call registerSettings
       itself, which is why AM could not live outside this file. */
    registerSettings();
    AM.init();
  } catch(e) {
    console.error('a5e-mancer | init error:', e);
  }

  /* Descriptions completed from a5e.tools - see siteText.js. At init: the
     world's items are prepared before setup. */
  try { SiteText.install(); } catch (err) { console.error('a5e-mancer | site text:', err); }

  // What we write in the chat, drawn as a5e draws its cards. Before the rest: they put their rows into it - see cardLook.js
  try { CardLook.install(); } catch (err) { console.error('a5e-mancer | card look:', err); }
  // Conditions run for the table: blinded, concentration, encumbered, saves - see conditionAutomation.js
  try { ConditionAutomation.install(); } catch (err) { console.error('a5e-mancer | condition automation:', err); }
  // Ice's and Psychic's disadvantage on the next save, on the creature the spell struck - see maneuverSaves.js
  try { ManeuverSaves.install(); } catch (err) { console.error('a5e-mancer | maneuver saves:', err); }
  // Magic maneuvers offered on the spell's card, and run - see magicCast.js, magicEffects.js, magicDamage.js
  try { MagicCast.install(); } catch (err) { console.error('a5e-mancer | magic maneuvers:', err); }
  // The table's Fall Back: from any melee attack; an attacker that follows is exposed - see fallBack.js
  try { FallBack.install(); } catch (err) { console.error('a5e-mancer | fall back:', err); }
  // Press the Attack: its die against the pressed creature, Exposed, ended by Fall Back - see pressAttack.js
  try { PressAttack.install(); } catch (err) { console.error('a5e-mancer | press the attack:', err); }
  // The skull at the top of a monster's sheet makes it an elite: figures (elite.js), a second turn (eliteTurns.js), whom it goes for (eliteTemper.js), three abilities of its kind (eliteActs.js)
  try { Elite.install(); EliteItems.install(); EliteTurns.install(); EliteTemper.install(); EliteTies.install(); EliteCard.install(); EliteActs.install(); EliteMap.install(); EliteLook.install(); EliteDialog.install(); } catch (err) { console.error('a5e-mancer | elite:', err); }
  // The world's House Rules folder: an actor's item follows its master there - see houseRules.js
  try { HouseRules.install(); } catch (err) { console.error('a5e-mancer | house rules:', err); }

  // Ability scores: what was wrong and put right told to the GM, every change when asked - see abilityWatch.js
  try { AbilityWatch.install(); } catch (err) { console.error('a5e-mancer | ability watch:', err); }

  // An actor prepared twice must not get its ability bonuses twice - see A5eFixes.idempotentPrepare
  try { A5eFixes.idempotentPrepare(); } catch (err) { console.error('a5e-mancer | idempotent prepare:', err); }
  try { A5eFixes.idempotentAbilities(); } catch (err) { console.error('a5e-mancer | idempotent abilities:', err); }
  try { A5eFixes.effectPhaseOnce(); } catch (err) { console.error('a5e-mancer | effect phase once:', err); }
  // Conditions change the rolls their rules say: keys a5e writes and never reads - see effectKeys.js
  try { EffectKeys.install(); } catch (err) { console.error('a5e-mancer | effect keys:', err); }
  // An actor's effect with a duration gets its start, so it counts down and ends - see A5eFixes.effectStart
  try { A5eFixes.effectStart(); } catch (err) { console.error('a5e-mancer | effect start:', err); }
  // "Next round" past a combatant that never had a turn stops the turn's events - see A5eFixes.skippedTurnEnd
  try { A5eFixes.skippedTurnEnd(); } catch (err) { console.error('a5e-mancer | skipped turn end:', err); }
  // Rolls stored under a5e 1.4 are read again under 1.5 - see A5eFixes.oldRollNames
  try { A5eFixes.oldRollNames(); } catch (err) { console.error('a5e-mancer | old roll names:', err); }
  // @resource.sneak-attack in a formula is the class figure again, not an object - see A5eFixes.resourceFormulas
  try { A5eFixes.resourceFormulas(); } catch (err) { console.error('a5e-mancer | resource formulas:', err); }
  // A chat card whose item is gone - a deleted token's attack - is drawn again - see A5eFixes.goneItemCards
  try { A5eFixes.goneItemCards(); } catch (err) { console.error('a5e-mancer | gone item cards:', err); }
  // The first change to a new token's creature stays on the server - see A5eFixes.ownDelta
  try { A5eFixes.ownDelta(); } catch (err) { console.error('a5e-mancer | own delta:', err); }
  // A condition's effect keeps its rules text, not the key of it - see A5eFixes.conditionText
  try { A5eFixes.conditionText(); } catch (err) { console.error('a5e-mancer | condition text:', err); }
  // "dead" put on by a5e, Monk's Combat Details and Combat Booster at once is put on once - see statusOnce.js
  try { StatusOnce.install(); } catch (err) { console.error('a5e-mancer | status once:', err); }
  // A monster's token is put together once for a wound and not twice - see quickTokens.js
  try { QuickTokens.install(); } catch (err) { console.error('a5e-mancer | quick tokens:', err); }
  // A small change to a character without everything of theirs being validated anew - see lessWork.js
  try { LessWork.install(); } catch (err) { console.error('a5e-mancer | less work:', err); }
  // Whoever steps onto a dead creature stays on top of it - see deadBelow.js
  try { DeadBelow.install(); } catch (err) { console.error('a5e-mancer | dead below:', err); }
  // A red cross on the dead instead of the white skull - see deadMark.js
  try { DeadMark.install(); } catch (err) { console.error('a5e-mancer | dead mark:', err); }
  // A player's initiative with no encounter on their scene goes to the GM's client - see initiativeRelay.js
  try { InitiativeRelay.install(); } catch (err) { console.error('a5e-mancer | initiative relay:', err); }


  /* ── Handlebars partials ── */
  Handlebars.registerPartial('am-controls',
    '<div class="am-item-controls">' +
    '<a data-action="item-chat" data-id="{{id}}" title="Chat"><i class="fa-solid fa-comment"></i></a>' +
    '<a data-action="item-edit" data-id="{{id}}" title="Edit"><i class="fa-solid fa-pen"></i></a>' +
    '<a data-action="item-delete" data-id="{{id}}" title="Delete"><i class="fa-solid fa-trash"></i></a>' +
    '</div>'
  );

  Handlebars.registerPartial('am-action-row',
    '<div class="am-action-row" data-item-id="{{id}}">' +
    '<img src="{{img}}" class="am-ico" alt="" />' +
    '<span class="am-item-name">{{name}}</span>' +
    '{{#if atkBonus}}<span class="am-atk-tag">{{atkBonus}}</span>{{/if}}' +
    '{{#if dmg}}<span class="am-dmg-tag am-dim">{{dmg}}</span>{{/if}}' +
    '{{#if degree}}<span class="am-degree-pip">{{degree}}°</span>{{/if}}' +
    '{{#if exertion}}<span class="am-ex-cost"><i class="fa-solid fa-bolt"></i>{{exertion}}</span>{{/if}}' +
    '<div class="am-row-right">' +
    '<button type="button" data-action="item-use" data-id="{{id}}" class="am-use-btn">Use</button>' +
    '{{> am-controls id=id}}' +
    '</div>' +
    '</div>'
  );

  Handlebars.registerPartial('am-spell-row',
    '<div class="am-action-row am-spell-row-item" data-item-id="{{id}}">' +
    '<img src="{{img}}" class="am-ico" alt="" />' +
    '<span class="am-item-name">{{name}}</span>' +
    '{{#if concentration}}<span class="am-tag am-tag-c" title="Concentration">C</span>{{/if}}' +
    '{{#if ritual}}<span class="am-tag am-tag-r" title="Ritual">R</span>{{/if}}' +
    '{{#if school}}<span class="am-school am-dim">{{school}}</span>{{/if}}' +
    '<div class="am-row-right">' +
    '<button type="button" data-action="item-use" data-id="{{id}}" class="am-use-btn am-cast-btn">Cast</button>' +
    '{{> am-controls id=id}}' +
    '</div>' +
    '</div>'
  );

  Handlebars.registerPartial('am-item-props',
    '<div class="am-item-props">' +
    '{{#if schoolLabel}}<span class="am-chip am-chip-school">{{schoolLabel}}</span>{{/if}}' +
    '{{#if dmgFull}}<span class="am-chip am-chip-dmg">{{dmgFull}}</span>{{/if}}' +
    '{{#if range}}<span class="am-chip am-chip-range">{{range}}</span>{{/if}}' +
    '{{#if duration}}<span class="am-chip am-chip-dur">{{duration}}</span>{{/if}}' +
    '{{#if saveDC}}<span class="am-chip am-chip-save">{{saveDC}}</span>{{/if}}' +
    '{{#if shortDesc}}<span class="am-chip am-chip-desc">{{shortDesc}}</span>{{/if}}' +
    '</div>'
  );

  /* ── Sheet registration ── */
  Actors.registerSheet('a5e', A5eCharacterSheet, {
    types: ['character'],
    makeDefault: true,
    label: 'A5e Mancer Sheet'
  });

  Actors.registerSheet('a5e', A5eNPCSheet, {
    types: ['npc'],
    makeDefault: true,
    label: 'A5e Mancer NPC Sheet'
  });
});

/* ── Setup — runs after all system init hooks, safe to mutate CONFIG ──── */
Hooks.once('setup', () => {
  // dnd5e and 5etools markup in a5e text, read as words, rolls and links - see foreignMarkup.js
  try { ForeignMarkup.register(); } catch (err) { AM.log(1, 'Text enrichers failed:', err); }
  // Links whose document is gone lead to the document of the same name - see linkMend.js
  try { LinkMend.install(); } catch (err) { AM.log(1, 'Link mending failed:', err); }
  // Chat cards with range, target, area and components, from the compendium entry for a stub - see cardSummary.js
  try { CardSummary.install(); } catch (err) { AM.log(1, 'Card summaries failed:', err); }
});

/**
 * The module's own statuses in the token's menu: Disarmed, and the table's
 * Exposed (fallBack.js). At ready: a5e's setup is asynchronous and starts the
 * list over from its own conditions after every module's setup hook, so what
 * was added there was gone before anyone saw it (Disarmed, found 2026-12-25).
 */
function addStatuses() {
  const disarmed = {
    id:          'disarmed',
    label:       'Disarmed',
    name:        'Disarmed',
    // v13 reads `img`; keep `icon` for v12 compat. The effects-panel duration
    // matcher also matches on `img`, so without it disarmed gets no badge.
    img:         'modules/a5e-mancer/assets/icons/disarmed.svg',
    icon:        'modules/a5e-mancer/assets/icons/disarmed.svg',
    // None linked: a5e switches a status's linked ones on with it, and its own id among them is itself again
    statuses:    [],
    description: 'The creature cannot hold weapons or make weapon attacks. It drops any held weapons.'
  };
  for (const status of [disarmed, FallBack.status?.()]) {
    if (status && !CONFIG.statusEffects.some(s => s.id === status.id)) CONFIG.statusEffects.push(status);
  }
}
Hooks.once('ready', () => { try { addStatuses(); DeadMark.ready(); } catch (err) { AM.log(1, 'Statuses not added:', err); } });

/* ── Compendium browser filter fix ──────────────────────── */
/* Pure system bugfix (no module UI involved), so it runs even when the module's
   `enable` setting is off. Only INSTALLS a lazy trigger here — the actual index
   enrichment runs the first time the browser is opened, keeping it off the
   world-load critical path. See compendiumIndexFix.js. */
Hooks.once('ready', () => { installCompendiumFilterFix(); });

/* Faults in a5e itself, each repaired only while a5e still has it (a5eFixes.js). */
Hooks.once('ready', () => { try { A5eFixes.install(); } catch (err) { AM.log(1, 'a5e fixes failed:', err); } });

/* The attack alone and the damage alone, from an item's Actions table, rolled through a5e (partRolls.js). */
Hooks.once('ready', () => { try { PartRolls.install(); } catch (err) { AM.log(1, 'part rolls failed:', err); } });

/* The scene's graphics lost, a dead dice box, a page that loads again by itself: said, mended where it can be,
   and kept in a record for a5eMancer.sessionReport() (graphicsGuard.js). */
Hooks.once('ready', () => { try { GraphicsGuard.install(); } catch (err) { AM.log(1, 'graphics guard failed:', err); } });
// On a phone light graphics comes on by itself, once, before the canvas is drawn - see GraphicsGuard.phoneDefault
Hooks.once('setup', () => { try { GraphicsGuard.phoneDefault?.(); } catch (err) { AM.log(1, 'light graphics, phone:', err); } try { GraphicsGuard.shadeDice(); } catch (err) { AM.log(1, 'light graphics, dice:', err); } });
/* The map drawn when it has changed, not sixty times a second regardless (quietCanvas.js). */
Hooks.on('canvasReady', () => { try { QuietCanvas.install(); } catch (err) { AM.log(1, 'quiet canvas failed:', err); } });

/* A character's darkvision carried to their token (tokenVision.js). */
Hooks.once('ready', () => { try { TokenVision.installHooks(); } catch (err) { AM.log(1, 'Token vision hooks failed:', err); } });

/* Features whose bonuses a5e left in the text (featureAutomation.js). */
Hooks.once('ready', () => { try { FeatureAutomation.install(); } catch (err) { AM.log(1, 'Feature automation failed:', err); } });

/* Spells features name in their text; see ProseSpells. */
Hooks.once('ready', () => {
  import('./utils/proseSpells.js')
    .then(({ ProseSpells }) => ProseSpells.installHooks())
    .catch(err => AM.log(1, 'Feature spell hooks could not be installed:', err));
});

/* ── Beyond20 bridge ────────────────────────────────────── */
/* Installed early and independently of document loading: the extension can
   dispatch its events as soon as the page is up, and we do not want to miss a
   roll while the compendium indexes are still being read. */
Hooks.once('ready', () => {
  if (!game.settings.get(AM.ID, 'enable')) return;
  // Before anything reads a tradition label. The six magic schools are traditions
  // as far as the rest of the code is concerned, which is what makes their
  // maneuvers behave identically to a fighter's.
  registerMagicSchools();
  /* Let the installed books fill in the maneuver progressions before any
     sheet or level-up asks for one. See ManeuverService.loadClassProgressions:
     the tables are in the class descriptions, so hand-copying them was never
     necessary and never covered enough classes. */
  /* The same for spells: the tables and swap rules of the casters SPELLS_KNOWN
     does not list are in their Spellcasting features. */
  import('./utils/spellService.js')
    .then(({ SpellService }) => SpellService.loadSpellcastingFeatures())
    .catch(err => AM.log(1, 'Spellcasting features could not be read from the compendia:', err));
  ManeuverService.loadClassProgressions().catch(err =>
    AM.log(1, 'Class progressions could not be read from the compendia:', err));
  Beyond20Service.init();
  // Creature links that open their sheet with Monk's Enhanced Journal active, links kept as HTML - see documentLinks.js
  try { DocumentLinks.install(); } catch (err) { AM.log(1, 'Document links:', err); }
  /* Teaches Your Flavor about a5e's chat cards, which it otherwise skips
     entirely - see yourFlavorService.js. Safe to install here even though Your
     Flavor has not booted yet; the bridge waits for its API itself. */
  YourFlavorService.init();
  // Adds trait limits and descriptions to a5e's own grant dialog — see
  // grantDialogEnhancer.js. Registered here so it is live before any level-up.
  GrantDialogEnhancer.register();
  // Homebrew compendium, built from inside Foundry — see magicManeuverPack.js
  MagicManeuverPack.registerSource();
  MagicManeuverPack.ensure().catch(err => AM.log(1, 'Magic maneuver pack:', err));
  // Knowing a magic maneuver brings the exertion pool to pay for it
  MagicManeuverPack.installHooks();
  MagicManeuverPack.sweep().catch(err => AM.log(1, 'Magic maneuver exertion pools:', err));
  // Content imported from a5e.tools - see importedPack.js
  ImportedPack.registerSource();
  ImportedPack.ensure().catch(err => AM.log(1, 'Imported pack:', err))
    // a5e's Hidden Compendium Sources, which a5e itself applies too early to hide anything - see hiddenSources.js
    .finally(() => HiddenSources.apply());
});

/* ── Public API ─────────────────────────────────────────── */
/* Registered on its own hook rather than inside the one above, so the
   diagnostic stays reachable even in a world where the module is switched off
   and that hook returns early — being unable to ask "why is nothing working"
   precisely when nothing is working would defeat the point. */
Hooks.once('ready', () => {
  const module = game.modules.get(AM.ID);
  if (!module) return;
  module.api = {
    /* Snapshot of the Your Flavor bridge, for a fault that only shows up
       intermittently — see YourFlavorService.diagnose(). */
    yfDiag: () => YourFlavorService.diagnose(),
    /* Fill an actor's stub items back in from the compendium entries they came
       from — see itemRepair.js.

       AM.repairItems exists too, but AM is a module export and not a global:
       typing it in the console answers "AM is not defined", so the macro and
       console route its own comment promises only exists here. */
    repairItems: (actor, options) => AM.repairItems(actor ?? game.user?.character, options),

    /* Why is that window empty, or covered?

       Asked four times and diagnosed wrongly three, because the two things
       that would answer it cannot be seen from outside the browser: what the
       compendium read actually returned, and what element is on top of the
       window. Foundry takes right-click, which makes DevTools awkward to
       reach mid-game, so this reports both into chat instead.

       game.modules.get("a5e-mancer").api.diagnose()   — or the macro. */
    diagnose: () => _diagnose()
  };
});

/**
 * What the pickers read, and what is standing on top of them.
 *
 * The second half is the point. "Covered by something invisible" is not a
 * thing a stylesheet can be read for — the covering element may belong to
 * another module, or to Foundry, or be a leftover of a window that closed
 * badly. document.elementFromPoint at the middle of the window names it
 * outright.
 */
async function _diagnose() {
  const lines = [];
  const say = (s) => lines.push(s);

  say(`<b>A5e Mancer ${game.modules.get(AM.ID)?.version ?? ""}</b>`);

  /* What the loaders last saw. */
  const { ManeuverService } = await import("./utils/maneuverService.js");
  const { SpellService }    = await import("./utils/spellService.js");
  for (const [name, svc] of [["Maneuvers", ManeuverService], ["Spells", SpellService]]) {
    const r = svc.lastLoadReport;
    if (!r) { say(`${name}: not loaded yet — open the picker once, then run this again.`); continue; }
    say(`${name}: <b>${r.maneuvers ?? r.spells ?? 0}</b> from ${r.read}/${r.packs} packs`
      + (r.filteredBy ? `, filtered to ${r.filteredBy}` : "")
      + (r.untraditioned ? ` — <b>${r.untraditioned} with no tradition</b>` : "")
      + (r.unclassed ? ` — <b>${r.unclassed} with no class list</b>` : "")
      + (r.failed?.length ? `<br>&nbsp;&nbsp;could not read: ${r.failed.join("; ")}` : ""));
  }

  /* Every window of ours that is open, its size, and what is on top of it. */
  const ours = [...document.querySelectorAll(".a5e-mancer-app, .a5e-mancer-sheet")];
  if (!ours.length) say("No mancer window is open — open the one that misbehaves, then run this again.");
  for (const el of ours) {
    const r = el.getBoundingClientRect();
    const z = getComputedStyle(el).zIndex;
    say(`<hr><b>${el.id || el.className.split(" ")[0]}</b> — ${Math.round(r.width)}×${Math.round(r.height)}, z-index ${z}`);
    if (r.width < 2 || r.height < 2) { say("&nbsp;&nbsp;the window itself has no size."); continue; }

    /* The content area, which is what actually goes blank. */
    const body = el.querySelector(".window-content");
    if (body) {
      const b = body.getBoundingClientRect();
      say(`&nbsp;&nbsp;content ${Math.round(b.width)}×${Math.round(b.height)}`
        + (b.height < 8 ? " — <b>collapsed</b>" : ""));
    }

    /* Cards present but unseen is a different fault from no cards. */
    const cards = el.querySelectorAll(".am-maneuver-card, .am-spell-card, .am-card, .tidy-table-row-container");
    let visible = 0;
    for (const c of cards) { const cr = c.getBoundingClientRect(); if (cr.width > 1 && cr.height > 1) visible++; }
    if (cards.length) say(`&nbsp;&nbsp;${cards.length} cards in the DOM, <b>${visible}</b> with a size`);

    /* The controls reported dead, each asked the only question that matters:
       is the thing under your pointer actually this button? A listener cannot
       be seen from script, but a button with something on top of it can. */
    for (const [what, sel] of [['padlock', '[data-action="toggle-lock"]'],
                               ['a settings switch', '[data-action="setting-toggle"]'],
                               ['the AC badge', '.ac-container .shield']]) {
      const btn = el.querySelector(sel);
      if (!btn) { say(`&nbsp;&nbsp;${what}: not in this window`); continue; }
      const b = btn.getBoundingClientRect();
      if (b.width < 1 || b.height < 1) { say(`&nbsp;&nbsp;${what}: <b>has no size</b>`); continue; }
      const over = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      const mine = over && (btn === over || btn.contains(over) || over.contains(btn));
      say(`&nbsp;&nbsp;${what}: ${Math.round(b.width)}×${Math.round(b.height)} — `
        + (mine ? 'clickable'
                : `<b>BLOCKED by</b> &lt;${over?.tagName.toLowerCase()} class="${over?.className}"&gt;`));
    }

    /* And the answer to "covered by something invisible". */
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    if (!top) { say("&nbsp;&nbsp;nothing is at the centre of this window."); continue; }
    if (el.contains(top)) {
      say(`&nbsp;&nbsp;centre belongs to this window (&lt;${top.tagName.toLowerCase()} class="${top.className}"&gt;) — not covered.`);
    } else {
      const owner = top.closest("[id]") ?? top;
      say(`&nbsp;&nbsp;<b>COVERED BY</b> &lt;${top.tagName.toLowerCase()} class="${top.className}"&gt;`
        + `<br>&nbsp;&nbsp;inside <b>#${owner.id || "(no id)"}</b>, z-index ${getComputedStyle(owner).zIndex}`);
    }
  }

  const content = lines.join("<br>");
  ChatMessage.create({ content, whisper: [game.user.id] });
  AM.log(3, "diagnose:", content.replace(/<[^>]+>/g, " "));
  return content;
}

/* ── Shared template parts ──────────────────────────────────
   Asked for at setup and all at once. They were asked for on ready, one after
   another, and a sheet opened in the meantime (a slow machine, a client busy
   loading) failed with "The partial am-note-field could not be found". The
   sheet waits for AM.partials before it draws. */
Hooks.once('setup', () => {
  if (!game.settings.get(AM.ID, 'enable')) return;

  // The origin tabs share one grant-picker block; it lives in a file rather than
  // being a fourth inline copy, so it has to be compiled and registered by hand.
  const getTpl = foundry.applications?.handlebars?.getTemplate ?? globalThis.getTemplate;
  AM.partials = Promise.all([
    ['am-item-grants',   'partial-item-grants.hbs'],
    // The spell browser is used by both level-up branches; the level-up half had
    // no spell section at all before it was pulled out here.
    ['am-spell-browser', 'partial-spell-browser.hbs'],
    // Spells a feature lets the character choose; builder and level-up alike.
    ['am-bonus-spells',  'partial-bonus-spells.hbs'],
    // One kind of maneuver a level teaches, combat or magic; both level-up branches.
    ['am-maneuver-picker', 'partial-maneuver-picker.hbs'],
    // The character sheet is Tidy's Quadrone markup; its item table and item
    // row are the two shapes it repeats, so they live as partials rather than
    // being written out once per tab. See templates/sheet/ and tidy/README.md.
    ['tidy-table',       'sheet/partial-tidy-table.hbs'],
    ['tidy-row',         'sheet/partial-tidy-row.hbs'],
    // One written page of the Notes tab. It is a partial because the choice
    // it makes — an editor when unlocked, the text when locked — was written
    // out eight times and all eight had it the wrong way round.
    ['am-note-field',    'sheet/partial-note-field.hbs']
  ].map(async ([name, file]) => {
    try {
      Handlebars.registerPartial(name, await getTpl(`modules/a5e-mancer/templates/${file}`));
    } catch (err) {
      // Without it the tab would throw on render — register a no-op instead
      Handlebars.registerPartial(name, '');
      AM.log(1, `Could not register the ${name} partial:`, err);
    }
  })).then(() => { AM.partialsReady = true; });
});

/* ── Ready ──────────────────────────────────────────────── */
Hooks.once('ready', async () => {
  if (!game.settings.get(AM.ID, 'enable')) return;
  await AM.partials;

  await DocumentService.loadAndInitializeDocuments();
  const arr = game.settings.get(AM.ID, 'customStandardArray') || StatRoller.getDefaultStandardArray();
  if (!arr || arr.trim() === '')
    game.settings.set(AM.ID, 'customStandardArray', StatRoller.getDefaultStandardArray());
  globalThis.a5eMancer = { AM, reseedRules: async () => (await import('./utils/tableRules.js')).TableRules.seed({ again: true }), beyond20Report: () => Beyond20Service.report(), linkReport: () => LinkMend.report(), sessionReport: () => GraphicsGuard.report(),
    checkDrift: (when) => AbilityWatch.checkDrift(when) };
  Hooks.callAll('a5eMancer.Ready');

  /* One-time world migration (v2): bring existing items in line with the icon
     policy — site icon wherever the site has one (exact match; keyword for
     ability-like items; anything for placeholder art), standard art elsewhere.
     GM only, marked done via world setting. */
  if (game.user.isGM && (game.settings.get(AM.ID, 'iconFillMigration') ?? 0) < 2) {
    try {
      let changed = 0;
      const iconOf = (item) => iconForItem(item.name, item.type, item.img ?? '');
      for (const actor of game.actors) {
        const updates = [];
        for (const item of actor.items) {
          const icon = iconOf(item);
          if (icon && icon !== item.img) updates.push({ _id: item.id, img: icon });
        }
        if (updates.length) {
          await actor.updateEmbeddedDocuments('Item', updates);
          changed += updates.length;
        }
      }
      for (const item of game.items) {
        const icon = iconOf(item);
        if (icon && icon !== item.img) { await item.update({ img: icon }); changed++; }
      }
      await game.settings.set(AM.ID, 'iconFillMigration', 2);
      if (changed) {
        AM.log(3, `Icon migration v2: ${changed} item icons updated`);
        ui.notifications.info(`A5e Mancer: updated icons on ${changed} items.`);
      }
    } catch (err) {
      AM.log(1, 'Icon migration failed:', err);
    }
  }
});

/* ── Actors sidebar button ──────────────────────────────── */
function _injectActorDirButton() {
  if (!game.settings.get(AM.ID, 'enable')) return;
  if (document.querySelector('.am-actortab-button')) return;

  // Primary: find the "Create Actor" button and inject into its parent container.
  // This is the most version-agnostic approach — works in v12 and v13 regardless of
  // whether the container uses .header-actions, .action-buttons, or bare <header>.
  const createBtn = document.querySelector(
    '#sidebar [data-action="createDocument"], ' +
    '.actor-directory [data-action="createDocument"], ' +
    '#actors [data-action="createDocument"]'
  );

  // Fallback: look for common container class names used across Foundry versions
  const header = createBtn?.parentElement ?? document.querySelector(
    '[data-tab="actors"] .header-actions, [data-tab="actors"] .action-buttons, ' +
    '[data-tab="actors"] .directory-header,   [data-tab="actors"] header, ' +
    '.actor-directory .header-actions,        .actor-directory .action-buttons, ' +
    '.actor-directory .directory-header, ' +
    '#actors .header-actions, #actors .action-buttons, ' +
    '#actors .directory-header, #actors header'
  );

  if (!header) {
    AM.log(2, 'A5e Mancer: could not find actors header to inject button. Sidebar HTML:',
      document.querySelector('#sidebar')?.innerHTML?.slice(0, 600) ?? '(no #sidebar)');
    return;
  }

  const btn = document.createElement('button');
  btn.type      = 'button';
  btn.className = 'am-actortab-button';
  btn.title     = game.i18n.localize('am.actortab-button.hint');
  btn.innerHTML = `<i class="fa-solid fa-hat-wizard" style="color:var(--user-color)"></i> ${game.i18n.localize('am.actortab-button.name')}`;
  btn.addEventListener('click', () => {
    // Open already: brought forward. A second click used to close it, half-made character and all
    if (AM.app?.rendered) { AM.app.maximize?.(); AM.app.bringToFront?.(); return; }
    AM.app = new A5eMancer();
    AM.app.render(true);
  });
  header.appendChild(btn);
}

// Fire on actors directory render (v12 + v13 compatible — ignore params, query DOM directly)
Hooks.on('renderActorDirectory', () => requestAnimationFrame(_injectActorDirButton));
// Fire when the user switches sidebar tabs (actors tab might not render until first visit)
Hooks.on('changeSidebarTab',    () => requestAnimationFrame(_injectActorDirButton));
// Fallback: try at increasing delays after game ready in case hooks don't fire
Hooks.on('ready', () => [100, 500, 1500, 3000].forEach(ms => setTimeout(_injectActorDirButton, ms)));

/* ── Level Up button on character sheet ──────────────────── */
Hooks.on('renderActorSheet', (sheet, html) => {
  const actor = sheet.actor;
  if (!actor) return;
  if (!game.settings.get(AM.ID, 'enable')) return;

  // Only inject into NON-a5e-mancer sheets (avoid double buttons on our own sheet)
  if (sheet instanceof A5eCharacterSheet || sheet instanceof A5eNPCSheet) return;
  if (actor.type !== 'character') return;

  // v14-safe: don't reference the jQuery global (a deprecation shim); jQuery
  // objects carry a `.jquery` version string, plain HTMLElements do not.
  const el = html?.jquery ? html[0] : html;
  if (!el || el.querySelector('.am-levelup-btn')) return;

  const lvlBtn = document.createElement('button');
  lvlBtn.type = 'button';
  // Icon-only, sized to sit inline with Foundry's native window header controls.
  lvlBtn.className = 'am-levelup-btn header-control icon fa-solid fa-angles-up';
  lvlBtn.dataset.tooltip = game.i18n.localize('am.levelup.button-hint');
  lvlBtn.setAttribute('aria-label', game.i18n.localize('am.levelup.button'));
  lvlBtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); AM.openLevelUp(actor); });

  // Insert before the first system control icon (minimize/close) in the window header
  const windowHeader = el.querySelector('.window-header');
  const firstControl = windowHeader?.querySelector('.header-control');
  if (firstControl) {
    windowHeader.insertBefore(lvlBtn, firstControl);
  } else {
    // Fallback: append to whatever header area is available
    const area = el.querySelector('.window-header .header-elements') ??
                 el.querySelector('.sheet-header .header-details') ??
                 windowHeader;
    area?.appendChild(lvlBtn);
  }
});

/* ── Re-render Token HUD when conditions change from outside the HUD ─── */
/* A5e's Svelte component only reacts to system.attributes changes (multi-level
   conditions like Strife/Fatigue). Regular ActiveEffect creation/deletion from
   the character sheet doesn't update it — force a full re-render so fresh
   _getActiveConditions() data is picked up. */
Hooks.on('createActiveEffect', (effect) => {
  if (!(effect.parent instanceof Actor)) return;
  if (!effect.statuses?.size) return;
  const hud = canvas?.hud?.token;
  if (hud?.rendered && hud.object?.actor?.id === effect.parent.id) hud.render();
  setTimeout(_updateEffectsPanelDurations, 100);
});

/* ── Auto-clear duration flags when a status effect is removed ───────── */
/* Debounced: "clear all" deletes many effects simultaneously, causing race
   conditions if each hook call reads/writes flags independently.
   We wait 150ms for all deletions to settle, then reconcile once. */
const _durationReconcileTimers = new Map();
Hooks.on('deleteActiveEffect', (effect) => {
  const actor = effect.parent;
  if (!(actor instanceof Actor)) return;
  if (!effect.statuses?.size) return;

  /* Force Token HUD re-render so conditions show as inactive immediately */
  const hud = canvas?.hud?.token;
  if (hud?.rendered && hud.object?.actor?.id === actor.id) hud.render();
  setTimeout(_updateEffectsPanelDurations, 100);

  if (!actor.isOwner) return;

  clearTimeout(_durationReconcileTimers.get(actor.id));
  _durationReconcileTimers.set(actor.id, setTimeout(async () => {
    _durationReconcileTimers.delete(actor.id);
    const activeStatuses = new Set([...(actor.statuses ?? [])]);
    const durs = actor.getFlag?.('a5e-mancer', 'durations') ?? {};
    const gone = Object.keys(durs).filter(id => !activeStatuses.has(id));
    if (gone.length) await ConditionAutomation.clearRounds(actor, gone);
  }, 150));
});

/* ── Effects Panel: re-apply badges when selected token changes ──────── */
Hooks.on('controlToken', () => { setTimeout(_updateEffectsPanelDurations, 100); });

/* ── Effects Panel: re-apply badges when the actor it shows changes ─────
   Its flags are the numbers; and a level of fatigue or strife has a5e write the
   row's style attribute anew, which takes our number's variables with it. */
Hooks.on('updateActor', (actor) => {
  if (actor?.uuid === _effectsPanelActor()?.uuid) setTimeout(_updateEffectsPanelDurations, 100);
});

/* ── Effects Panel: a5e draws its rows when it likes ─────────────────────
   A row for a new effect, all of them for another token, the panel itself at
   each scene. Whatever drew them, they get their numbers. Only the panel is
   watched, and for rows coming and going: #ui-right also holds the chat. */
function _watchEffectsPanel() {
  const ui = document.querySelector('#ui-right');
  if (!ui || _watchEffectsPanel.watching) return;
  _watchEffectsPanel.watching = true;
  const soon = () => {
    clearTimeout(soon.timer);
    soon.timer = setTimeout(_updateEffectsPanelDurations, 50);
  };
  const rows = new MutationObserver(soon);
  let watched = null;
  const find = () => {
    const panel = document.querySelector('#a5e-effects-panel');
    if (panel === watched) return;
    rows.disconnect();
    watched = panel;
    if (panel) { rows.observe(panel, { childList: true, subtree: true }); soon(); }
  };
  new MutationObserver(find).observe(ui, { childList: true });
  find();
}
Hooks.on('canvasReady', _watchEffectsPanel);

/* ── Rounds an effect has left: they change with the turn and the clock ──
   A status an effect with a duration put on shows what is left of it
   (ConditionAutomation.roundsOf), and that moves without any flag being
   written: at a turn, when the world's time goes on, when the effect comes.
   The effects panel, an open token HUD and our sheets get their numbers set
   in place. The HUD is not drawn again for it: a draw forgets the status the
   pointer is on, and a clock ticking the world's time on would take every
   key pressed over a status with it. */
function _redrawRounds() {
  clearTimeout(_redrawRounds.timer);
  _redrawRounds.timer = setTimeout(() => {
    _updateEffectsPanelDurations();
    const hud = canvas?.hud?.token;
    const el = hud?.rendered ? (hud.element instanceof HTMLElement ? hud.element : hud.element?.[0]) : null;
    const actor = hud?.object?.actor;
    if (el && actor) el.querySelectorAll('button.condition-container[data-status-id]').forEach(btn => _stampHudButton(btn, actor));
    for (const app of Object.values(ui.windows)) {
      if (app instanceof A5eCharacterSheet && app.rendered) LivePatch.redrawConditionRounds?.(app);
    }
  }, 150);
}

/* The number a status shows: rounds put on by hand, or what is left of the
   effect that put it on. */
function _roundsShown(actor, id) {
  return ConditionAutomation.roundsOf?.(actor, id)?.n ?? actor.getFlag?.('a5e-mancer', 'durations')?.[id] ?? null;
}

/* The number on one of the token HUD's status buttons, set in place. */
function _stampHudButton(btn, actor) {
  const id = btn.dataset.statusId;

  /* Reset counter state (Svelte may reuse DOM nodes across re-renders) */
  btn.classList.remove('am-duration-counter');
  btn.style.removeProperty('--am-duration');
  btn.style.removeProperty('--am-duration-col');

  if (_A5E_MULTILEVEL.has(id)) return; /* A5e shows this one — don't duplicate */

  const rounds = _roundsShown(actor, id);
  if (rounds != null) {
    btn.classList.add('am-duration-counter');
    btn.style.setProperty('--am-duration', `'${rounds}'`);
    btn.style.setProperty('--am-duration-col', _DURATION_COLORS[rounds] ?? '#e00006');
  }
}
Hooks.on('combatTurnChange', _redrawRounds);
Hooks.on('updateCombat', _redrawRounds);
Hooks.on('updateWorldTime', _redrawRounds);
for (const hook of ['createActiveEffect', 'updateActiveEffect']) Hooks.on(hook, () => _redrawRounds());

/* ── Token HUD: duration tracking (hover status + press 1–9, 0 for 10) ── */
/* A5e renders its Token HUD via Svelte 5 into TokenHUDA5e.
   Each setFlag triggers a re-render → renderTokenHUDA5e fires again.
   We keep ONE module-level handler and remove it before every re-registration
   to prevent handler stacking and duplicate condition creation. */

/* Multi-level conditions already have A5e's own counter — skip ours to avoid duplication */
const _A5E_MULTILEVEL = ConditionAutomation.LEVELLED;
/* Same color gradient A5e uses for its level counters */
const _DURATION_COLORS = { 1:'#919f00', 2:'#a09200', 3:'#af8300', 4:'#bd7100', 5:'#cb5c00', 6:'#d63f00', 7:'#e00006', 8:'#e00006', 9:'#e00006', 10:'#e00006' };

let _hudKeydownHandler = null;
let _hudHoveredBtn    = null;

/**
 * Put the token HUD's status palette in alphabetical order, with the conditions
 * another module owns after them.
 *
 * a5e renders the palette straight from `CONFIG.statusEffects`, which is
 * registration order: the system's own list, then whatever each module appended
 * as it loaded. Fifty-eight icons in load order are a scan every single time.
 *
 * Core resolves a status by key as well as by search (`CONFIG.statusEffects[id]`),
 * and the token's menu is made of those keys. Since v14 the list is a Proxy that
 * writes the keys itself, and drops the one of whatever stood at an index that is
 * written over: `sort` in place moved the entries and lost the keys of most that
 * moved, so the first menu opened had none of the statuses modules added. A
 * sorted copy goes back entry by entry instead, as core's own setter does.
 *
 * @returns {boolean} whether the order actually changed
 */
function sortStatusEffects() {
  const list = CONFIG?.statusEffects;
  if (!Array.isArray(list) || list.length < 2) return false;

  try {
    const before   = list.map(s => s?.id).join('|');
    const collator = new Intl.Collator(game.i18n?.lang ?? 'en', { sensitivity: 'base', numeric: true });
    const label    = (s) => game.i18n.localize(s?.name ?? s?.label ?? s?.id ?? '');

    const sorted = [...list].sort((a, b) => {
      // A module that runs its own conditions keeps them together at the end —
      // they belong to a different game than the system's own status list.
      const fa = ConditionSource.isForeign(a, a?.id) ? 1 : 0;
      const fb = ConditionSource.isForeign(b, b?.id) ? 1 : 0;
      if (fa !== fb) return fa - fb;
      return collator.compare(label(a), label(b));
    });

    const changed = before !== sorted.map(s => s?.id).join('|');
    if (changed) {
      list.length = 0;
      list.push(...sorted);
    }
    if (changed) AM.log(3, `Sorted ${list.length} status effects for the token HUD`);
    return changed;
  } catch (err) {
    AM.log(2, 'Could not sort the status effects:', err);
    return false;
  }
}

/* Sorted once every module has registered. Deferred past `ready` on purpose:
   modules append their own statuses from their `ready` handlers, and this has
   to run after the last of them. */
Hooks.once('ready', () => setTimeout(() => { addStatuses(); sortStatusEffects(); }, 0));

/* Drop a condition's duration badge.
   The deleteActiveEffect hook below reconciles these on its own, but switching
   OFF an item's effect is an update rather than a deletion, so that hook never
   fires and the badge would outlive the condition it counted for. */
async function _clearDurationFlag(actor, id) {
  await ConditionAutomation.clearRounds(actor, [id]);
}

/* ── Effects Panel (right sidebar): stamp duration badges onto items ──── */
/* A5e's Svelte panel lives at article#a5e-effects-panel inside #ui-right.
   Each item: img.a5e-effect-item__icon → root = img.parentElement.parentElement.
   We set data-am-condition-id on the root so CSS can target it, then add
   the am-duration-counter class + CSS vars matching A5e's counter style. */
function _effectsPanelActor() {
  /* The actor the panel shows, as a5e picks it: the first token under control */
  return canvas?.tokens?.controlled?.at(0)?.document?.actor ?? null;
}

function _updateEffectsPanelDurations() {
  const actor = _effectsPanelActor();
  const panel = document.querySelector('#a5e-effects-panel');
  if (!actor || !panel) return;

  panel.querySelectorAll('img.a5e-effect-item__icon').forEach(img => {
    const root = img.parentElement?.parentElement;
    if (!root) return;

    /* The row's effect: a5e writes its name on the icon. A spell's effect has
       a picture of its own, which no status has - and it may carry no status. */
    const effect = actor.effects?.find(e => e.name === img.alt) ?? null;
    let condId = effect?.statuses?.size ? [...effect.statuses][0] : null;

    /* Else match icon src to a status condition via CONFIG.statusEffects */
    if (!condId) {
      for (const se of (CONFIG.statusEffects ?? [])) {
        if (se.img && img.src?.endsWith(se.img)) { condId = se.id; break; }
      }
    }

    /* Clear previous state first (Svelte may reuse nodes across re-renders) */
    root.classList.remove('am-duration-counter');
    root.style.removeProperty('--am-duration');
    root.style.removeProperty('--am-duration-col');

    if (_A5E_MULTILEVEL.has(condId) || !(condId || effect)) return;

    root.dataset.amConditionId = condId ?? effect.id;

    const rounds = condId ? _roundsShown(actor, condId) : (ConditionAutomation.effectRounds?.(effect) ?? null);
    if (rounds != null) {
      root.classList.add('am-duration-counter');
      root.style.setProperty('--am-duration', `'${rounds}'`);
      root.style.setProperty('--am-duration-col', _DURATION_COLORS[rounds] ?? '#e00006');
    }
  });
}

Hooks.on('renderTokenHUDA5e', (hud, html) => {
  /* Always tear down the previous handler before setting up a new one */
  if (_hudKeydownHandler) {
    window.removeEventListener('keydown', _hudKeydownHandler, true);
    _hudKeydownHandler = null;
  }
  _hudHoveredBtn = null;

  const actor = hud.object?.actor;
  if (!actor) return;

  /* Safety net for a module that registered a status later than the deferred
     sort after `ready`. Cheap, and a no-op once the order is already right —
     the palette it corrects is the one shown on the next open. */
  sortStatusEffects();

  const el   = html?.jquery ? html[0] : html;

  /* A5e Svelte component renders: button.condition-container[data-status-id].
     Skip multi-level conditions — A5e already shows their counter (fatigue-counter etc).
     For the rest: add class + CSS vars, matching A5e's h3::before counter style. */
  el.querySelectorAll('button.condition-container[data-status-id]').forEach(btn => {
    _stampHudButton(btn, actor);
    if (_A5E_MULTILEVEL.has(btn.dataset.statusId)) return;

    /* Guard against duplicate listeners if Svelte reuses the same DOM node */
    if (!btn.dataset.amHudInit) {
      btn.dataset.amHudInit = '1';
      btn.addEventListener('mouseenter', () => { _hudHoveredBtn = btn; });
      btn.addEventListener('mouseleave', () => { if (_hudHoveredBtn === btn) _hudHoveredBtn = null; });

      /* Left-click is left entirely to a5e. Removing a condition is the right
         button's job. Right-click is handled once on the HUD root below. */
    }
  });

  /* Right-click clears a condition — a5e binds that to `auxclick`, and its
     handler reaches only the actor's own effects, as does its Clear All
     (`_clearAllConditions` reduces over `actor.effects`). A condition an ITEM
     is applying ignored the gesture entirely.

     Delegated from the HUD root rather than bound per button. The per-button
     version silently did nothing: it could only reach the buttons that existed
     at the moment this hook ran, and the status palette is not among them until
     the tray is opened. Delegation also survives Svelte swapping a node out,
     and catches the <img> inside the button, which is what the pointer is
     actually over.

     `contextmenu` is a different event from a5e's `auxclick`, so the two run
     alongside each other: this takes only the item-applied sources, a5e keeps
     the actor-owned ones, and neither removes the other's. */
  if (!el.dataset.amCondMenu) {
    el.dataset.amCondMenu = '1';
    el.addEventListener('contextmenu', async (ev) => {
      const btn = ev.target?.closest?.('[data-status-id]');
      const id  = btn?.dataset?.statusId;
      if (!id) return;

      // Read the actor live: one HUD element outlives the token it opened on.
      const target = canvas?.hud?.token?.object?.actor ?? actor;
      if (!target?.isOwner) return;

      const fromItems = ConditionSource.findAll(target, id)
        .filter(s => !s.owned && !s.foreign);
      if (!fromItems.length) return;              // a5e's auxclick has it covered

      ev.preventDefault();
      ev.stopPropagation();
      for (const src of fromItems) await src.effect.update({ disabled: true });
      await _clearDurationFlag(target, id);

      ui.notifications.info(game.i18n.format('am.sheet.condition-from-item', {
        condition: btn.getAttribute('title') || id,
        item: [...new Set(fromItems.map(s => s.item.name))].join(', ')
      }));
      canvas?.hud?.token?.render();
    });
  }

  /* Clear All leaves item-applied conditions standing: a5e's
     `_clearAllConditions` reduces over `actor.effects`, so a condition a spell
     is holding survives a button whose whole promise is that nothing survives
     it. This runs alongside and switches those off too — except the ones
     another module runs the life cycle of. See ConditionSource.FOREIGN_*. */
  const clearAll = el.querySelector('.clear-all-conditions');
  if (clearAll && !clearAll.dataset.amHudInit && actor.isOwner) {
    clearAll.dataset.amHudInit = '1';
    clearAll.addEventListener('click', async () => {
      const items = [];
      const kept  = [];
      for (const status of (CONFIG.statusEffects ?? [])) {
        if (!status?.id) continue;
        const { disabled, skipped } = await ConditionSource.clear(actor, status.id, { skipForeign: true });
        items.push(...disabled);
        kept.push(...skipped);
      }
      if (!items.length && !kept.length) return;

      if (items.length) {
        AM.log(3, `Clear All also switched off ${items.length} item-applied condition(s)`);
      }
      if (kept.length) {
        // Silence here would read as a bug — the button says "all".
        ui.notifications.info(game.i18n.format('am.sheet.conditions-kept', {
          list: [...new Set(kept)].join(', ')
        }));
      }
      canvas?.hud?.token?.render();
    });
  }

  /* Listened for in the capture phase, ahead of core: the digit is the
     status's, and core's own window listener would run the hotbar macro of
     that number as well (0 is its tenth slot). */
  _hudKeydownHandler = async (ev) => {
    if (!_hudHoveredBtn) return;
    const n = ConditionAutomation.roundsFromKey(ev);
    if (!n) return;
    ev.preventDefault();
    ev.stopPropagation();

    const id = _hudHoveredBtn.dataset.statusId;

    /* Determine active state from actor data, not CSS class. Item-applied
       conditions count: a5e puts an item's effect on the owner whenever it is
       typed 'passive', which is the default, so reading `actor.effects` alone
       saw a condition a spell was holding on as off and toggled a duplicate on
       top of it. See ConditionSource. */
    const isActive = !!ConditionSource.find(actor, id);

    if (!isActive) {
      if (typeof actor.toggleStatusEffect === 'function') {
        try { await actor.toggleStatusEffect(id, { active: true }); } catch {}
      }
    }

    /* The number is rounds: ConditionAutomation counts it down in combat. The
       same digit again on the same count takes it off. */
    const currentDurs = foundry.utils.deepClone(actor.getFlag?.('a5e-mancer', 'durations') ?? {});
    if (isActive && currentDurs[id] === n) {
      delete currentDurs[id];
    } else {
      currentDurs[id] = n;
    }

    /* Update button in-place immediately; re-render will also fix it shortly */
    const targetBtn = _hudHoveredBtn;
    if (currentDurs[id] != null) {
      targetBtn.classList.add('am-duration-counter');
      targetBtn.style.setProperty('--am-duration', `'${currentDurs[id]}'`);
      targetBtn.style.setProperty('--am-duration-col', _DURATION_COLORS[currentDurs[id]] ?? '#e00006');
    } else {
      targetBtn.classList.remove('am-duration-counter');
      targetBtn.style.removeProperty('--am-duration');
      targetBtn.style.removeProperty('--am-duration-col');
    }

    await ConditionAutomation.setRounds(actor, id, currentDurs[id] ?? null);
  };

  window.addEventListener('keydown', _hudKeydownHandler, true);

  Hooks.once('closeTokenHUDA5e', () => {
    if (_hudKeydownHandler) {
      window.removeEventListener('keydown', _hudKeydownHandler, true);
      _hudKeydownHandler = null;
    }
    _hudHoveredBtn = null;
  });
});
