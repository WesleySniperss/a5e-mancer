import { AM } from './am.js';

export function registerSettings() {
  AM.log(3, 'Registering settings');

  // ---- Core ----
  game.settings.register(AM.ID, 'enable', {
    name: 'am.settings.enable.name',
    hint: 'am.settings.enable.hint',
    default: true, type: Boolean, scope: 'client', config: true, requiresReload: true
  });

  // One-time world migration marker: fill placeholder item icons with site icons
  game.settings.register(AM.ID, 'iconFillMigration', {
    scope: 'world', config: false, type: Number, default: 0
  });

  // The table's Fall Back: from any melee attack, and an attacker that follows is exposed (utils/fallBack.js)
  game.settings.register(AM.ID, 'fallBackRule', {
    name: 'am.settings.fall-back.name', hint: 'am.settings.fall-back.hint',
    scope: 'world', config: true, type: Boolean, default: true, requiresReload: true
  });
  // Magic maneuvers on the card of the spell they fit, reactions as cards of their own (utils/magicCast.js)
  game.settings.register(AM.ID, 'magicOffers', {
    name: 'am.settings.magic-offers.name', hint: 'am.settings.magic-offers.hint',
    scope: 'world', config: true, type: Boolean, default: true,
    onChange: () => import('./utils/magicCast.js').then(m => m.MagicCast.refresh()).catch(err => AM.log(1, 'Magic maneuvers on cards:', err))
  });

  // The skull on a monster's sheet makes it an elite by the book's template (utils/elite.js)
  game.settings.register(AM.ID, 'eliteRule', {
    name: 'am.settings.elite.name', hint: 'am.settings.elite.hint',
    scope: 'world', config: true, type: Boolean, default: true
  });

  // One-time world marker: the Fall Back master made in the world's House Rules folder (utils/houseRules.js)
  game.settings.register(AM.ID, 'fallBackSeeded', {
    scope: 'world', config: false, type: Number, default: 0
  });

  // One-time world migration marker: every tracker an a5e one, hand-written ones untouched by rests (A5eFixes.trackersInSystemOnce)
  game.settings.register(AM.ID, 'trackersInSystem', {
    scope: 'world', config: false, type: Number, default: 0
  });

  game.settings.register(AM.ID, 'loggingLevel', {
    name: 'am.settings.logger.name', hint: 'am.settings.logger.hint',
    scope: 'client', config: true, type: String,
    choices: { 0: 'am.settings.logger.off', 1: 'am.settings.logger.errors', 2: 'am.settings.logger.warnings', 3: 'am.settings.logger.verbose' },
    default: '2'
  });

  game.settings.register(AM.ID, 'enableNavigationButtons', {
    name: 'am.settings.nav-buttons.name', hint: 'am.settings.nav-buttons.hint',
    scope: 'world', config: true, type: Boolean, default: true
  });

  game.settings.register(AM.ID, 'enablePlayerCustomization', {
    name: 'am.settings.player-customization.name', hint: 'am.settings.player-customization.hint',
    scope: 'world', config: true, type: Boolean, default: true
  });

  game.settings.register(AM.ID, 'enableTokenCustomization', {
    name: 'am.settings.token-customization.name', hint: 'am.settings.token-customization.hint',
    scope: 'world', config: true, type: Boolean, default: false
  });

  // Client-scoped: the Beyond20 extension is installed per browser, so whether
  // the bridge is wanted is a per-user question, not a world setting.
  game.settings.register(AM.ID, 'enableBeyond20', {
    name: 'am.settings.beyond20.name', hint: 'am.settings.beyond20.hint',
    scope: 'client', config: true, type: Boolean, default: true, requiresReload: true
  });

  // Descriptions completed from a5e.tools: its links and what a5e's packs left out (utils/siteText.js)
  game.settings.register(AM.ID, 'siteText', {
    name: 'am.settings.site-text.name', hint: 'am.settings.site-text.hint',
    scope: 'world', config: true, type: Boolean, default: true, requiresReload: true
  });

  // Conditions run for the table (utils/conditionAutomation.js), one switch each
  for (const [key, name] of [['autoBlindVision', 'blind-vision'], ['autoConcentration', 'concentration'],
                             ['autoEncumbrance', 'encumbrance'], ['autoSaveEffects', 'save-effects']]) {
    game.settings.register(AM.ID, key, {
      name: `am.settings.${name}.name`, hint: `am.settings.${name}.hint`,
      scope: 'world', config: true, type: Boolean, default: true, requiresReload: true
    });
  }
  // Read at every turn, so it takes effect without a reload
  game.settings.register(AM.ID, 'autoStatusRounds', {
    name: 'am.settings.status-rounds.name', hint: 'am.settings.status-rounds.hint',
    scope: 'world', config: true, type: Boolean, default: true
  });
  // Every ability score change whispered to the GM (utils/abilityWatch.js), asked for; read at each change.
  // A new key, off: the old abilityWatch was on for every world while a cause was sought.
  game.settings.register(AM.ID, 'abilityChangeNotes', {
    name: 'am.settings.ability-watch.name', hint: 'am.settings.ability-watch.hint',
    scope: 'world', config: true, type: Boolean, default: false
  });

  // A Beyond20 initiative roll onto the character's combatant (Beyond20Service._addInitiative)
  game.settings.register(AM.ID, 'beyond20Initiative', {
    name: 'am.settings.beyond20-initiative.name', hint: 'am.settings.beyond20-initiative.hint',
    scope: 'client', config: true, type: Boolean, default: true
  });

  // Client-scoped to match Your Flavor itself: chat styling there is a per-user
  // choice, so whether a5e's cards join in is one too.
  game.settings.register(AM.ID, 'enableYourFlavor', {
    name: 'am.settings.your-flavor.name', hint: 'am.settings.your-flavor.hint',
    scope: 'client', config: true, type: Boolean, default: true, requiresReload: true
  });

  // Separate from the one above: this one is not about A5e at all. Foundry v14
  // dropped the #chat-log id that Your Flavor's own restyle pass looks for, so
  // on v14 nothing already in the log gets themed after a reload - for every
  // system. Kept switchable in case a future Your Flavor fixes it itself.
  game.settings.register(AM.ID, 'enableYourFlavorRestyle', {
    name: 'am.settings.your-flavor-restyle.name', hint: 'am.settings.your-flavor-restyle.hint',
    scope: 'client', config: true, type: Boolean, default: true, requiresReload: true
  });

  // The third of the workarounds for other people's code, and the most
  // intrusive: it wraps `stage.off` and `stage.removeAllListeners` and polls
  // once a second. Nothing here is a5e-mancer's own feature, so all three can
  // be switched off without touching the builder — worth having when the
  // module that lost the listener is fixed, or when this guard is the suspect.
  game.settings.register(AM.ID, 'enableCanvasPointerGuard', {
    name: 'am.settings.pointer-guard.name', hint: 'am.settings.pointer-guard.hint',
    scope: 'client', config: true, type: Boolean, default: true, requiresReload: true
  });

  // The scene's graphics lost, a dead dice box, a page that loads again: said,
  // mended where it can be, and kept in a record - see graphicsGuard.js. Each
  // browser has its own, as each has its own graphics card.
  game.settings.register(AM.ID, 'graphicsGuard', {
    name: 'am.settings.graphics-guard.name', hint: 'am.settings.graphics-guard.hint',
    scope: 'client', config: true, type: Boolean, default: true, requiresReload: true
  });
  // Foundry turned down on this computer in one step, and put back when off
  game.settings.register(AM.ID, 'lightGraphics', {
    name: 'am.settings.light-graphics.name', hint: 'am.settings.light-graphics.hint',
    scope: 'client', config: true, type: Boolean, default: false, requiresReload: true,
    onChange: (value) => {
      import('./utils/graphicsGuard.js')
        .then(({ GraphicsGuard }) => GraphicsGuard.setLight(value === true))
        .catch(err => AM.log(1, 'Light graphics:', err));
    }
  });
  // What light graphics changed, to put it back
  game.settings.register(AM.ID, 'lightGraphicsBefore', {
    scope: 'client', config: false, type: Object, default: {}
  });
  // Foundry blurs the map behind every window, and the browser works the blur
  // out again each time the map is drawn: one dialog took the graphics card
  // from 24 W to 45 W. Taken off by a class on the page; the rule is in
  // a5e-mancer.css. Each browser has its own, as each has its own battery.
  const windowBlur = (on) => document.body?.classList.toggle('am-no-window-blur', on !== true);
  game.settings.register(AM.ID, 'windowBlur', {
    name: 'am.settings.window-blur.name', hint: 'am.settings.window-blur.hint',
    scope: 'client', config: true, type: Boolean, default: false, onChange: windowBlur
  });
  windowBlur(game.settings.get(AM.ID, 'windowBlur'));
  // The map drawn when it has changed, not sixty times a second, and the page's
  // endless little animations in steps - see quietCanvas.js and quietPage.js
  const quietCanvas = (on) => Promise.all([import('./utils/quietCanvas.js'), import('./utils/quietPage.js')])
    .then(([{ QuietCanvas }, { QuietPage }]) => { QuietCanvas.on = on !== false; QuietPage.on = on !== false; })
    .catch(err => AM.log(1, 'Quiet canvas:', err));
  game.settings.register(AM.ID, 'quietCanvas', {
    name: 'am.settings.quiet-canvas.name', hint: 'am.settings.quiet-canvas.hint',
    scope: 'client', config: true, type: Boolean, default: true, onChange: quietCanvas
  });
  quietCanvas(game.settings.get(AM.ID, 'quietCanvas'));
  // What Foundry works out twice for every small change is worked out once - see lessWork.js
  game.settings.register(AM.ID, 'lessWork', {
    name: 'am.settings.less-work.name', hint: 'am.settings.less-work.hint',
    scope: 'world', config: true, type: Boolean, default: true
  });

  // A wound to a monster's token without Foundry building its actor twice - see quickTokens.js
  game.settings.register(AM.ID, 'quickTokens', {
    name: 'am.settings.quick-tokens.name', hint: 'am.settings.quick-tokens.hint',
    scope: 'world', config: true, type: Boolean, default: true
  });
  // A dead creature's token lies under every other - see deadBelow.js
  game.settings.register(AM.ID, 'deadBelow', {
    name: 'am.settings.dead-below.name', hint: 'am.settings.dead-below.hint',
    scope: 'world', config: true, type: Boolean, default: true
  });

  game.settings.register(AM.ID, 'enableRandomize', {
    name: 'am.settings.randomize.name', hint: 'am.settings.randomize.hint',
    scope: 'world', config: true, type: Boolean, default: true
  });

  // ---- Ability scores ----
  game.settings.register(AM.ID, 'abilityScoreDefault', {
    name: 'am.settings.ability-scores.default.name', hint: 'am.settings.ability-scores.default.hint',
    scope: 'world', config: true, type: Number, default: 8
  });

  game.settings.register(AM.ID, 'abilityScoreMin', {
    name: 'am.settings.ability-scores.min.name', hint: 'am.settings.ability-scores.min.hint',
    scope: 'world', config: true, type: Number, default: 8
  });

  game.settings.register(AM.ID, 'abilityScoreMax', {
    name: 'am.settings.ability-scores.max.name', hint: 'am.settings.ability-scores.max.hint',
    scope: 'world', config: true, type: Number, default: 15
  });

  // ---- Dice rolling ----
  game.settings.register(AM.ID, 'diceRollingMethod', {
    scope: 'client', config: false, type: String, default: 'standardArray'
  });

  game.settings.register(AM.ID, 'allowedMethods', {
    scope: 'world', config: false, type: Object,
    default: { standardArray: true, pointBuy: true, manual: true }
  });

  game.settings.register(AM.ID, 'customRollFormula', {
    name: 'am.settings.roll-formula.name', hint: 'am.settings.roll-formula.hint',
    scope: 'world', config: true, type: String, default: '4d6kh3'
  });

  game.settings.register(AM.ID, 'customStandardArray', {
    scope: 'world', config: false, type: String, default: '15,14,13,12,10,8'
  });

  game.settings.register(AM.ID, 'pointBuyTotal', {
    name: 'am.settings.point-buy.name', hint: 'am.settings.point-buy.hint',
    scope: 'world', config: true, type: Number, default: 27
  });

  game.settings.register(AM.ID, 'chainedRolls', {
    name: 'am.settings.chained-rolls.name', hint: 'am.settings.chained-rolls.hint',
    scope: 'world', config: true, type: Boolean, default: false
  });

  // Pause between the six rolls when rolling the whole array at once (ms).
  game.settings.register(AM.ID, 'rollDelay', {
    scope: 'client', config: false, type: Number, default: 400
  });

  // The a5e system's own grant engine opens a selection dialog for combat
  // traditions, maneuvers and spells whenever a class item is added or its level
  // changes. Offering the same picks in our UI means the character ends up with
  // both sets. On (default) we step aside and let the system ask.
  // A character's darkvision onto their token (TokenVision), unless a5e automates vision itself
  game.settings.register(AM.ID, 'darkvisionToTokens', {
    name: 'am.settings.darkvision-tokens.name', hint: 'am.settings.darkvision-tokens.hint',
    scope: 'world', config: true, type: Boolean, default: true
  });

  game.settings.register(AM.ID, 'deferToSystemGrants', {
    name: 'am.settings.defer-grants.name', hint: 'am.settings.defer-grants.hint',
    scope: 'world', config: true, type: Boolean, default: true
  });

  // Since a5e's grant dialog is where the picks happen, make it a better place to
  // pick: enforce the trait allowance it states and show what each option is.
  // The a5e system ships 5e SRD conversions next to its own books (dnd5e-spells,
  // dnd5e-items, …). Reading both returned every converted spell twice.
  game.settings.register(AM.ID, 'includeDnd5ePacks', {
    name: 'am.settings.dnd5e-packs.name', hint: 'am.settings.dnd5e-packs.hint',
    scope: 'world', config: true, type: Boolean, default: false
  });

  // Magic maneuvers are homebrew, so the compendium is built on request rather
  // than appearing in every world that installs the module.
  game.settings.register(AM.ID, 'buildMagicManeuverPack', {
    name: 'am.settings.mm-pack.name', hint: 'am.settings.mm-pack.hint',
    scope: 'world', config: true, type: Boolean, default: true,
    onChange: () => {
      import('./utils/magicManeuverPack.js')
        .then(({ MagicManeuverPack }) => MagicManeuverPack.ensure({ force: true }))
        .catch(err => AM.log(1, 'Magic maneuver pack build failed:', err));
    }
  });

  // Who gets magic maneuvers. The homebrew was written for the four full
  // casters, but that list was reachable only by editing the module's source —
  // so a table with its own caster, or one from a later book, had no way in.
  // Names are forgiving: "Psy Knight" and "psyknight" are the same class.
  // Spells named in feature text: "you learn the Guidance cantrip", domain
  // spell tables, "you always have X prepared". a5e grants none of them.
  game.settings.register(AM.ID, 'proseSpells', {
    name: 'am.settings.prose-spells.name', hint: 'am.settings.prose-spells.hint',
    scope: 'world', config: true, type: Boolean, default: true
  });

  game.settings.register(AM.ID, 'magicManeuverClasses', {
    name: 'am.settings.mm-classes.name', hint: 'am.settings.mm-classes.hint',
    scope: 'world', config: true, type: String,
    default: 'wizard, cleric, druid, bard',
    onChange: () => {
      import('./utils/maneuverService.js')
        .then(({ applyMagicManeuverClasses }) => applyMagicManeuverClasses())
        .catch(err => AM.log(1, 'Magic maneuver class list failed to apply:', err));
    }
  });

  // Content imported from a5e.tools (an archetype so far), built into a world
  // compendium the builder and the level-up read like a5e's own.
  game.settings.register(AM.ID, 'buildImportedPack', {
    name: 'am.settings.imported-pack.name', hint: 'am.settings.imported-pack.hint',
    scope: 'world', config: true, type: Boolean, default: true,
    onChange: () => {
      import('./utils/importedPack.js')
        .then(({ ImportedPack }) => ImportedPack.ensure({ force: true }))
        .catch(err => AM.log(1, 'Imported pack build failed:', err));
    }
  });
  // What each imported compendium was built from, as a hash of its data: the
  // items in one pack, the monsters in another and the exploration challenges
  // in a third, each rebuilt on its own.
  game.settings.register(AM.ID, 'importedPackHash', {
    scope: 'world', config: false, type: String, default: ''
  });
  game.settings.register(AM.ID, 'importedMonsterPackHash', {
    scope: 'world', config: false, type: String, default: ''
  });
  game.settings.register(AM.ID, 'importedChallengePackHash', {
    scope: 'world', config: false, type: String, default: ''
  });
  // Whether the imported compendia have been gathered into the module's own
  // sidebar folder. Once done, a GM who drags one out keeps it out.
  game.settings.register(AM.ID, 'importedPacksGathered', {
    scope: 'world', config: false, type: Boolean, default: false
  });

  // Which catalogue version the world's magic maneuver compendium was built
  // from. Hidden: it is bookkeeping, not a choice. It lives here rather than on
  // the pack because a compendium is a collection, not a document, and has no
  // flags of its own — writing one threw after the pack was already built.
  game.settings.register(AM.ID, 'magicManeuverPackVersion', {
    scope: 'world', config: false, type: Number, default: 0
  });

  game.settings.register(AM.ID, 'enhanceGrantDialog', {
    name: 'am.settings.enhance-grants.name', hint: 'am.settings.enhance-grants.hint',
    scope: 'world', config: true, type: Boolean, default: true
  });

  // ---- Compendium packs (per document type) ----
  for (const type of ['heritage', 'culture', 'background', 'destiny', 'class']) {
    game.settings.register(AM.ID, `${type}Packs`, {
      scope: 'world', config: false, type: Array, default: []
    });
  }

  // ---- Biography options ----
  game.settings.register(AM.ID, 'alignments', {
    name: 'am.settings.alignments.name', hint: 'am.settings.alignments.hint',
    scope: 'world', config: true, type: String,
    default: 'Lawful Good,Neutral Good,Chaotic Good,Lawful Neutral,True Neutral,Chaotic Neutral,Lawful Evil,Neutral Evil,Chaotic Evil'
  });

  game.settings.register(AM.ID, 'enableAlignmentFaithInputs', {
    name: 'am.settings.alignment-faith-inputs.name', hint: 'am.settings.alignment-faith-inputs.hint',
    scope: 'world', config: true, type: Boolean, default: false
  });

  // ---- Saved character options ----
  game.settings.register(AM.ID, 'savedOptions', {
    scope: 'client', config: false, type: Object, default: {}
  });

  AM.log(3, 'Settings registered');
}
