import { AM } from '../am.js';
import {
  ActorCreationService, CharacterArtPicker, DOMManager,
  EquipmentService, SavedOptions, StatRoller,
  ManeuverService, CLASS_MANEUVER_TABLES, getTraditions, traditionAllowed,
  traditionLoreHtml
} from '../utils/index.js';
import { SpellService, CLASS_SPELL_TABLES } from '../utils/spellService.js';
import { LoreTableService } from '../utils/loreTableService.js';
import { ItemDescPanel } from '../utils/itemDescPanel.js';
import { GrantAbsorber } from '../utils/grantAbsorber.js';
import { ProficiencyLedger } from '../utils/proficiencyLedger.js';
import { BuilderState } from '../utils/builderState.js';
import { BuilderEquipment } from '../utils/builderEquipment.js';
import { BuilderReview } from '../utils/builderReview.js';
import { OriginSpells } from '../utils/originSpells.js';
import { SiteText } from '../utils/siteText.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class A5eMancer extends HandlebarsApplicationMixin(ApplicationV2) {

  static DEFAULT_OPTIONS = {
    id: 'a5e-mancer-app',
    tag: 'form',
    /* The form is never submitted: Enter in the name field used to press the
       first submit button it found, which was "save and close". Creating and
       saving are plain buttons with actions of their own. */
    form: { handler: A5eMancer.formHandler, closeOnSubmit: false, submitOnChange: false },
    actions: {
      adjustScore:            StatRoller.adjustScore.bind(StatRoller),
      rollStat:               A5eMancer.rollStat,
      rollAbilityPool:        A5eMancer.rollAbilityPool,
      clearAbilityPool:       A5eMancer.clearAbilityPool,
      toggleGrantOption:      A5eMancer.toggleGrantOption,
      toggleMixedHeritage:    A5eMancer.toggleMixedHeritage,
      selectMixedGift:        A5eMancer.selectMixedGift,
      setCastingAbility:      A5eMancer.setCastingAbility,
      selectArchetype:        A5eMancer.selectArchetype,
      rollWealth:             A5eMancer.rollWealth,
      clearGold:              A5eMancer.clearGold,
      pickEquipment:          A5eMancer.pickEquipment,
      selectCharacterArt:     CharacterArtPicker.selectCharacterArt,
      selectTokenArt:         CharacterArtPicker.selectTokenArt,
      selectPlayerAvatar:     CharacterArtPicker.selectPlayerAvatar,
      createCharacter:        A5eMancer.createCharacter,
      saveOptions:            A5eMancer.saveOptions,
      resetOptions:           A5eMancer.resetOptions,
      discard:                A5eMancer.discard,
      goToStep:               A5eMancer.goToStep,
      randomize:              A5eMancer.randomizeAll,
      randomizeCharacterName: A5eMancer.randomizeName,
      randomizeTabContent:    A5eMancer.randomizeTabContent,
      cardSelect:             A5eMancer.cardSelect,
      clearCardSelection:     A5eMancer.clearCardSelection,
      rollLoreTable:          A5eMancer.rollLoreTable,
      rollAllLoreTables:      A5eMancer.rollAllLoreTables,
      setHpMethod:             A5eMancer.setHpMethod,
      rollHpDie:               A5eMancer.rollHpDie,
      takeTradition:          A5eMancer.takeTradition,
      filterManeuverTradition: A5eMancer.filterManeuverTradition,
      toggleManeuver:          A5eMancer.toggleManeuver,
      filterSpellLevel:        A5eMancer.filterSpellLevel,
      filterSpellSchool:       A5eMancer.filterSpellSchool,
      toggleSpell:             A5eMancer.toggleSpell,
      toggleBonusSpell:        A5eMancer.toggleBonusSpell
    },
    /* am-builder is what carries the two-column layout. It used to be on am-app,
       which all four of these windows wear — and only this one has the parts
       that grid lays out. See the note in a5e-mancer.css. */
    classes: ['a5e-mancer-app', 'am-app', 'am-builder'],
    position: { height: 700, width: 1100, top: 60 },
    window: {
      icon: 'fa-solid fa-hat-wizard',
      resizable: true,
      minimizable: true
    }
  };

  /**
   * `scrollable` is what keeps a tab where the player left it. Picking a grant
   * re-renders that part, and without this every pick threw the page back to the
   * top — the pills are usually far enough down that you lost your place on each
   * click. The empty selector means the part's own root, which is the element
   * carrying `overflow-y: auto` here; the description panel scrolls on its own
   * and is named separately.
   */
  static #TAB = (name) => ({
    template:   `modules/a5e-mancer/templates/tab-${name}.hbs`,
    classes:    ['am-app-tab-content'],
    scrollable: ['', '.am-description-panel']
  });

  static PARTS = {
    header:      { template: 'modules/a5e-mancer/templates/app-header.hbs', classes: ['am-app-header'] },
    tabs:        { template: 'modules/a5e-mancer/templates/app-nav.hbs',    classes: ['am-app-nav'] },
    start:        this.#TAB('start'),
    heritage:     this.#TAB('heritage'),
    heritageGift: this.#TAB('heritage-gift'),
    culture:      this.#TAB('culture'),
    background:   this.#TAB('background'),
    destiny:      this.#TAB('destiny'),
    class:        this.#TAB('class'),
    abilities:    this.#TAB('abilities'),
    maneuvers:    this.#TAB('maneuvers'),
    spells:       this.#TAB('spells'),
    equipment:    this.#TAB('equipment'),
    biography:    this.#TAB('biography'),
    finalize:     this.#TAB('finalize'),
    footer:      { template: 'modules/a5e-mancer/templates/app-footer.hbs', classes: ['am-app-footer'] }
  };

  /** BuilderState asks this class for the scores' prices without importing it. */
  static roller = StatRoller;

  /** Steps opened so far: one never opened is not nagged about yet. */
  visited = new Set(['start']);

  #creating = false;
  #discard  = false;

  constructor(...args) {
    super(...args);
    // Whatever the window before left behind; the saved draft is put back when this one opens
    BuilderState.reset();
  }

  get title() { return `${AM.NAME} | ${game.user.name}`; }

  /* ── context ─────────────────────────────────────────── */

  /**
   * Keep every scroll position in a part, not just the part's own.
   *
   * `scrollable` handles one element per selector, and the tabs have several
   * independent scrollers — the card grids carry their own `overflow-y` with a
   * max-height, so picking a spell reset the grid to the top even though the tab
   * itself had not moved. Everything that can scroll is recorded by its position
   * among its peers, which survives a re-render because the markup is rebuilt in
   * the same order.
   */
  static #SCROLLERS = '.am-card-grid, .am-description-panel, .am-inline-description';

  _preSyncPartState(partId, newElement, priorElement, state) {
    super._preSyncPartState(partId, newElement, priorElement, state);
    state.amScroll = [...priorElement.querySelectorAll(A5eMancer.#SCROLLERS)]
      .map(el => el.scrollTop);
  }

  _syncPartState(partId, newElement, priorElement, state) {
    super._syncPartState(partId, newElement, priorElement, state);
    const tops = state.amScroll;
    if (!tops?.some(Boolean)) return;

    /* Restore from the SAME scope the positions were recorded in.
     *
     * _preSyncPartState reads priorElement — one part. This used to write back
     * across this.element — the whole application. The two lists have different
     * lengths and different orders, so tops[i] landed on whichever scroller sat
     * at index i application-wide, normally one belonging to another tab. The
     * spell grid never got its own position back, which is why picking a spell
     * snapped the list to the top every time. */
    requestAnimationFrame(() => {
      const root = newElement?.isConnected
        ? newElement
        : this.element?.querySelector(`[data-application-part="${partId}"]`);
      if (!root) return;
      // After layout: the elements exist but have no height until the browser
      // has laid them out, and scrollTop on a zero-height box is dropped.
      root.querySelectorAll(A5eMancer.#SCROLLERS)
        .forEach((el, i) => { if (tops[i]) el.scrollTop = tops[i]; });
    });
  }

  /**
   * One list, by name. The groups are the compendiums they come from, drawn with
   * no heading: "Zevanchist, Ancestral Guardian, Atlantean" read as no order at all.
   */
  static #inOrder(type) {
    const docs = (AM.documents[type] ?? []).flatMap(g => g.docs ?? []);
    return docs.length ? [{ docs: docs.sort((a, b) => a.name.localeCompare(b.name)) }] : [];
  }

  async _prepareContext(options) {
    let bonusSpellChoices = [];
    try { bonusSpellChoices = await A5eMancer.#bonusSpellChoices(); }
    catch (err) { AM.log(2, 'Feature spell choices could not be read:', err); }
    try {
      return {
        bonusSpellChoices,
        heritageDocs:   A5eMancer.#inOrder('heritage'),
        cultureDocs:    A5eMancer.#inOrder('culture'),
        backgroundDocs: A5eMancer.#inOrder('background'),
        destinyDocs:    A5eMancer.#inOrder('destiny'),
        classDocs:      A5eMancer.#inOrder('class'),
        // Every part, never `options.parts`. A partial re-render passes only the
        // parts being redrawn, so building the nav from that list meant any
        // render that touched `tabs` rebuilt it with a single entry and the whole
        // left-hand menu vanished until the window was reopened.
        tabs:    this._getTabs()
      };
    } catch (err) {
      AM.log(1, 'Context error:', err);
      return { heritageDocs:[], cultureDocs:[], backgroundDocs:[], destinyDocs:[], classDocs:[], tabs:{} };
    }
  }

  /** A part just drawn is a new page: what was typed into the old one goes back in. */
  _attachPartListeners(partId, htmlElement, options) {
    super._attachPartListeners(partId, htmlElement, options);
    BuilderState.refill(htmlElement);
  }

  /* async: Foundry awaits it, and the maneuvers tab reads the archetype */
  async _preparePartContext(partId, context) {
    try {
      if (context.tabs?.[partId]) context.tab = context.tabs[partId];

      switch (partId) {
        case 'class': {
          context.selectedItem = A5eMancer.#buildSelectedItem('class');
          if (context.selectedItem) {
            const hitDie = AM.SELECTED.class?.hitDie ?? '';
            const hitNum = parseInt(hitDie.replace('d', '')) || 0;
            context.hitDie    = hitDie;
            context.hitDieNum = hitNum;
            context.hitDieAvg = hitNum > 0 ? Math.floor(hitNum / 2) + 1 : 0;
            context.hpChoice  = AM.hpChoice;
            A5eMancer.#addGrantContext(context, 'class');

            // The archetype. Classes differ on when it is picked — the cleric's
            // Divine Domain comes at 1st level, most others later.
            const arch = AM.archetypes ?? { level: 0, options: [], uuid: null };
            context.archetypeLevel = arch.level;
            context.archetypeAtOne = arch.level === 1 && arch.options.length > 0;
            context.archetypeOptions = arch.options.map(a => ({
              ...a, selected: a.uuid === arch.uuid
            }));
            context.archetypeChosen = arch.options.find(a => a.uuid === arch.uuid)?.name ?? '';
            // Loaded by selectArchetype; a5e's archetype text lists what it grants.
            context.archetypeDescription = arch.descriptionHtml ?? '';

            // ...and what it asks for. An archetype can ask as much as a class
            // does — a Divine Domain hands out skills and tools, several give a
            // choice of spell list — and every one of those questions used to
            // be skipped in silence, with the base set taken in its place.
            const archBlock = A5eMancer.#grantContext(context, 'archetype');
            context.archGrants    = archBlock?.grants   ?? [];
            context.archFeatures  = archBlock?.features ?? [];
            context.hasArchGrants = !!archBlock?.has;

            // Spellcasting ability, when the class leaves the choice open
            const cls = AM.itemGrants?.class;
            if (cls?.absorb && (cls.spellcastingOptions?.length ?? 0) > 1) {
              const abilities = CONFIG?.A5E?.abilities ?? {};
              context.castingOptions = cls.spellcastingOptions.map(key => ({
                key,
                label:    game.i18n.localize(abilities[key] ?? key),
                selected: key === cls.spellcastingAbility
              }));
            }
          }
          break;
        }

        case 'heritage':
        case 'culture':
        case 'background':
        case 'destiny':
          context.selectedItem = A5eMancer.#buildSelectedItem(partId);
          // Grants asked here so a5e's window never opens for this item
          A5eMancer.#addGrantContext(context, partId);
          if (partId === 'background') {
            const twice = A5eMancer.#grantContext(context, 'twice');
            context.twiceGrants = twice?.grants ?? [];
            context.hasTwice    = !!twice?.has;
          }
          break;

        case 'start': {
          context.cannotCreate = !(game.user.can('ACTOR_CREATE') || game.user.isGM);
          context.playerCustomizationEnabled = game.settings.get(AM.ID, 'enablePlayerCustomization');
          context.isGM = game.user.isGM;
          const chosen = context.isGM ? (BuilderState.fields.player ?? '') : '';
          context.players = game.users.filter(u => !u.isGM).map(u => ({ id: u.id, name: u.name, selected: u.id === chosen }));
          /* The person's own colour, not a red of ours: creating a character
             used to paint its player red, whoever they were. */
          const owner = game.users.get(chosen) ?? game.user;
          context.playerColor    = owner.color?.css ?? '#ffffff';
          context.playerPronouns = owner.pronouns ?? '';
          context.playerAvatar   = owner.avatar ?? '';
          break;
        }

        case 'heritageGift':
          // Gifts ARE the heritage's feature grants. Once the Heritage tab asks
          // for those itself, this tab would be the same choice a second time —
          // and picking in both would apply it twice.
          context.heritageSelected = !!AM.SELECTED.heritage?.uuid;
          context.heritageGifts    = AM.itemGrants?.heritage?.absorb ? []
            : (AM.heritageGifts || []).map(g => ({ ...g, checked: g.uuid === AM.SELECTED.heritageGift?.uuid }));
          break;

        case 'maneuvers': {
          const className = A5eMancer.#getSelectedClassName();
          const classKey  = className?.toLowerCase() ?? '';
          context.classSelected         = !!AM.SELECTED.class?.uuid;
          // The class's table, or its 1st-level archetype's (Eldritch Maneuvers)
          await ManeuverService.refreshCreationArchetype();
          context.maneuverInfo          = classKey ? ManeuverService.creationInfo(className) : null;
          // Combat maneuvers, or the magic schools from a later level
          context.isManeuverClass       = classKey ? (!!CLASS_MANEUVER_TABLES[classKey] || !!ManeuverService.magicTableFor(classKey)) : false;
          context.selectedManeuverUuids = AM.creationManeuvers?.uuids ?? [];
          context.selectedTraditions    = AM.creationManeuvers?.traditions ?? [];
          context.selectedManeuverNames = AM.creationManeuvers?.names ?? [];
          context.maneuversLoaded       = !!AM.allManeuversData;
          if (context.maneuverInfo && AM.allManeuversData) {
            context.inlineTraditions = A5eMancer.#buildTraditionPills(
              AM.allManeuversData, context.selectedTraditions, AM.maneuverFilter.tradition,
              context.maneuverInfo.allowedTraditions, context.maneuverInfo.maxDegree
            );
            context.visibleManeuvers = A5eMancer.#filterManeuvers(
              AM.allManeuversData, context.maneuverInfo.maxDegree,
              AM.maneuverFilter.tradition, context.selectedManeuverUuids
            );
            const open = AM.maneuverFilter.tradition ?? '';
            context.maneuverFilterTradition = open;
            const known = context.selectedTraditions.includes(open);
            const used  = known && context.visibleManeuvers.some(m => m.isSelected);
            context.traditionButton = open && context.maneuverInfo.traditions && !used
              && (known || context.selectedTraditions.length < context.maneuverInfo.traditions)
              ? { key: open, known, label: context.inlineTraditions.find(t => t.key === open)?.label ?? open } : null;
            context.chosenTraditionLabels = context.selectedTraditions.map(k => context.inlineTraditions.find(t => t.key === k)?.label ?? k);
          }
          break;
        }

        case 'spells': {
          const className = A5eMancer.#getSelectedClassName();
          const classKey  = className?.toLowerCase() ?? '';
          context.classSelected        = !!AM.SELECTED.class?.uuid;
          // The quota, computed once for the counter, the picker and the tab check
          context.spellInfo            = A5eMancer.spellQuota(className);
          context.isSpellcaster        = classKey ? (!!CLASS_SPELL_TABLES[classKey] || SpellService._dynamicIsSpellcaster) : false;
          context.selectedCantripCount = (AM.creationSpells?.cantrips ?? []).length;
          context.selectedSpellCount   = (AM.creationSpells?.spells ?? []).length;
          context.spellsLoaded         = !!AM.allSpellsData;
          if (context.spellInfo && AM.allSpellsData) {
            const result = A5eMancer.#filterSpells(
              AM.allSpellsData, context.spellInfo, AM.spellFilter,
              AM.creationSpells?.cantrips ?? [], AM.creationSpells?.spells ?? [],
              A5eMancer.#spellsElsewhere('class')
            );
            context.visibleSpells        = result.spells;
            context.spellLevelPills      = result.levelPills;
            context.spellSchoolPills     = result.schoolPills;
            context.spellLevelAllActive  = result.levelAllActive;
            context.spellSchoolAllActive = result.schoolAllActive;
          }
          break;
        }

        case 'equipment':
          Object.assign(context, BuilderEquipment.context());
          context.classSelected      = !!AM.SELECTED.class?.uuid;
          context.backgroundSelected = !!AM.SELECTED.background?.uuid;
          break;

        case 'abilities': {
          const method = StatRoller.getDiceRollingMethod();
          context.diceRollMethod  = method;
          // For point buy always start at MIN (8) so budget shows 27/27
          const pbScore = method === 'pointBuy' ? AM.ABILITY_SCORES.MIN : AM.ABILITY_SCORES.DEFAULT;
          context.abilities       = StatRoller.buildAbilitiesContext(pbScore);
          if (method === 'pointBuy') {
            // Bought already: the step is drawn with them, not back at 8
            for (const a of context.abilities) {
              const n = parseInt(BuilderState.fields[`abilities[${a.key}]`], 10);
              if (StatRoller.POINT_BUY_COSTS[n] !== undefined) a.currentScore = n;
            }
          }
          context.standardArray   = StatRoller.getStandardArrayValues();
          context.totalPoints     = StatRoller.getTotalPoints();
          context.pointsSpent     = StatRoller.calculateTotalPointsSpent(
            context.abilities.map(a => a.currentScore)
          );
          context.remainingPoints = context.totalPoints - context.pointsSpent;
          context.allowedMethods  = game.settings.get(AM.ID, 'allowedMethods');
          context.chainedRolls    = game.settings.get(AM.ID, 'chainedRolls');
          // Rolled-but-unassigned scores turn the manual tab into an assignment
          // grid, so a roll can be placed where the player wants it.
          context.rolledPool      = AM.rolledPool;
          context.hasRolledPool   = Array.isArray(AM.rolledPool) && AM.rolledPool.length > 0;
          if (context.hasRolledPool) {
            // 4d6kh3 repeats values often, so the dropdowns list each distinct
            // number once and the pool string tells DOMManager how many of each
            // may be spent. A plain "already selected" rule would lose a duplicate.
            context.rolledPoolOptions = [...new Set(AM.rolledPool)].sort((a, b) => b - a);
            context.rolledPoolCsv     = AM.rolledPool.join(',');
          }
          break;
        }

        case 'biography': {
          /* Read off the heritage's own trait grant, and read-only: nothing
             consumes a typed size at creation, so accepting one would only
             throw it away. */
          context.heritageSize = DOMManager.sizeLabel();

          // One rollable row per table found in the destiny/background text
          const rows = [];
          for (const src of ['background', 'destiny']) {
            for (const t of (AM.loreTables?.[src] ?? [])) {
              rows.push({
                key:     t.key,
                // Derived from the key, never from the loop index: the rows are
                // one combined list but the keys count from zero within each
                // source, so `@index` addressed a different field than the roll
                // wrote to — rolling Mementos filled Connections.
                inputId: `lore-${t.key.replace(/\./g, '-')}`,
                heading: t.heading,
                die:     t.die,
                source:  src,
                value:   AM.loreRolls?.[t.key] ?? ''
              });
            }
          }
          context.backgroundTables = rows.filter(r => r.source === 'background');
          context.destinyTables    = rows.filter(r => r.source === 'destiny');
          context.hasLoreTables    = rows.length > 0;

          // The fixed narrative fields below predate the lore tables, and ask
          // for the same things. Each is hidden when a real table covers it.
          const covers = (re, src = null) => rows.some(r =>
            re.test(r.heading) && (!src || r.source === src));
          context.needsConnections        = !covers(/connection/i, 'background');
          context.needsMementos           = !covers(/memento|keepsake|trinket/i);
          context.needsDestinyConnection  = !covers(/connection/i, 'destiny');
          context.needsDestinyFulfillment = !covers(/fulfil/i);
          context.needsDestinyMotivation  = !covers(/motivation|inspiration/i, 'destiny');
          context.needsDestinyGoals       = !covers(/goal/i);

          context.alignments = (game.settings.get(AM.ID, 'alignments') || '')
            .split(',').map(s => s.trim()).filter(Boolean);
          context.enableAlignmentFaithInputs = game.settings.get(AM.ID, 'enableAlignmentFaithInputs');
          context.selectedDestiny    = AM.SELECTED.destiny?.name ?? '';
          context.selectedBackground = AM.SELECTED.background?.name ?? '';
          break;
        }

        case 'finalize':
          context.review = await BuilderReview.build();
          break;

        case 'footer': {
          const here = this.tabGroups[BuilderState.GROUP];
          const name = (id) => id ? game.i18n.localize(`am.app.tab-names.${id}`) : '';
          context.navigationButtons = game.settings.get(AM.ID, 'enableNavigationButtons');
          context.randomizeButton   = game.settings.get(AM.ID, 'enableRandomize');
          context.previousStep      = BuilderState.neighbour(here, -1);
          context.nextStep          = BuilderState.neighbour(here, 1);
          context.previousTabName   = name(context.previousStep);
          context.nextTabName       = name(context.nextStep);
          context.isLastTab         = here === 'finalize';
          context.canCreateActor    = game.user.can('ACTOR_CREATE') || game.user.isGM;
          break;
        }
      }
    } catch (err) {
      AM.log(1, `Part context error for ${partId}:`, err);
    }
    return context;
  }

  static #ICONS = {
    start:       'fa-solid fa-door-open',
    heritage:    'fa-solid fa-dna',
    heritageGift:'fa-solid fa-gem',
    culture:     'fa-solid fa-city',
    background:  'fa-solid fa-scroll',
    destiny:     'fa-solid fa-compass',
    class:       'fa-solid fa-chess-rook',
    abilities:   'fa-solid fa-hand-fist',
    maneuvers:   'fa-solid fa-swords',
    spells:      'fa-solid fa-wand-magic-sparkles',
    equipment:   'fa-solid fa-shield-halved',
    biography:   'fa-solid fa-book-open',
    finalize:    'fa-solid fa-circle-check'
  };

  _getTabs() {
    const group = BuilderState.GROUP;
    const steps = BuilderState.steps();
    // The gift's step goes when the Heritage step asks for it; whoever stood there is moved back
    if (!steps.includes(this.tabGroups[group])) {
      this.tabGroups[group] = this.tabGroups[group] === 'heritageGift' ? 'heritage' : 'start';
    }
    return Object.fromEntries(steps.map(id => [id, {
      id, group,
      label:    game.i18n.localize(`am.app.tab-names.${id}`),
      cssClass: this.tabGroups[group] === id ? 'active' : '',
      icon:     A5eMancer.#ICONS[id]
    }]));
  }

  /* ── render lifecycle ─────────────────────────────────── */

  async _onFirstRender(ctx, opts) {
    await super._onFirstRender(ctx, opts);
    // Right-click a card to read it — the same panel the maneuver and spell
    // cards use everywhere. Bound once, to the window element, which lives as
    // long as the window: parts re-render inside it, it is never replaced.
    this.#detachDescPanel?.();
    this.#detachDescPanel = ItemDescPanel.attach(this.element);

    // Every field is remembered as it is typed: see BuilderState.fields
    const remember = (e) => {
      const el = e.target;
      if (!el?.name || el.type === 'radio') return;
      BuilderState.remember(el);
      if (el.name === 'character-name' || el.name.startsWith('abilities[')) DOMManager.updateTabIndicators(this.element);
    };
    this.element.addEventListener('input', remember);
    this.element.addEventListener('change', remember);

    const draft = SavedOptions.read();
    if (draft) this.#restoreDraft(draft);
  }

  async #restoreDraft(draft) {
    await this.busy('am.app.restoring', async () => {
      try {
        await DOMManager.restore(draft);
        for (const id of draft.visited ?? []) this.visited.add(id);
        await this.render(false);
        if (draft.tab && BuilderState.steps().includes(draft.tab)) this.changeTab(draft.tab, BuilderState.GROUP);
      } catch (err) {
        AM.log(1, 'The saved draft could not be put back:', err);
      }
    });
  }

  /** Hold the window while something longer runs: no click lands between two halves of it. */
  async busy(label, work) {
    const el = this.element;
    el?.classList.add('am-busy');
    if (el) el.dataset.busy = game.i18n.localize(label);
    try { return await work(); }
    finally {
      this.element?.classList.remove('am-busy');
      if (this.element) delete this.element.dataset.busy;
    }
  }

  async _onRender(ctx, opts) {
    await super._onRender(ctx, opts);
    DOMManager.initialize(this.element);
    // The review is drawn from the choices; one arriving late (a spell list, a restored draft) redraws it
    const parts = opts.parts ?? [];
    if (this.tabGroups[BuilderState.GROUP] === 'finalize' && parts.length
        && !parts.includes('finalize') && parts.some(p => p !== 'footer' && p !== 'tabs')) {
      this.render(false, { parts: ['finalize'] });
    }
    this.#showActiveStep();
  }

  #showActiveStep() {
    this.element?.querySelector('.am-app-nav a.item.active')?.scrollIntoView({ block: 'nearest' });
  }

  #detachDescPanel = null;

  async _preClose(opts) {
    await super._preClose(opts);
    // Closed is not thrown away: the draft waits for the next time. Only "Discard" drops it.
    if (this.#discard) await SavedOptions.clear();
    else if (BuilderState.touched) await SavedOptions.saveOptions(this.#draft());
    this.#detachDescPanel?.();
    this.#detachDescPanel = null;
    ItemDescPanel.close();
    DOMManager.cleanup();
  }

  _onClose(opts) {
    super._onClose(opts);
    if (AM.app === this) AM.app = null;
  }

  #draft() {
    return { ...BuilderState.snapshot(), tab: this.tabGroups[BuilderState.GROUP], visited: [...this.visited] };
  }

  changeTab(name, group, opts = {}) {
    super.changeTab(name, group, opts);
    if (group !== BuilderState.GROUP) return;
    this.visited.add(name);
    /* Drawn afresh on arrival where another step decides what it shows: the
       review, the prepared count that follows from Wisdom, the skill another
       origin has given meanwhile. The cards of an item not chosen yet are left. */
    const parts = ['footer'];
    if (BuilderState.ORIGINS.includes(name)) {
      if (AM.SELECTED[name]?.uuid) { delete AM.SELECTED[name].browsing; parts.push(name); }
    } else if (!['start', 'abilities', 'heritageGift'].includes(name)) parts.push(name);
    this.render(false, { parts });
    DOMManager.updateTabIndicators(this.element);
    this.#showActiveStep();
  }

  /* ── static actions ───────────────────────────────────── */

  static goToStep(_event, btn) {
    const step = btn?.dataset.step;
    if (step && BuilderState.steps().includes(step)) AM.app?.changeTab(step, BuilderState.GROUP);
  }

  static async rollStat(_event, btn) {
    const formula = game.settings.get(AM.ID, 'customRollFormula') || '4d6kh3';
    const idx     = btn.dataset.index;
    const input   = document.getElementById(`ability-${idx}-score`);
    if (!input) return;

    btn.disabled = true;
    try {
      const score = await StatRoller.rollSingleScore(formula);
      if (score === null) return;
      input.value = score;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      // Flash the field so it's obvious which score just landed
      input.classList.add('am-rolled');
      setTimeout(() => input.classList.remove('am-rolled'), 600);
    } finally {
      btn.disabled = false;
    }
  }

  /**
   * Roll all six scores into a pool. The tab then shows one dropdown per ability
   * holding those exact numbers, so the player decides which score goes where —
   * rolling used to nail each result to the ability whose button was clicked.
   */
  static async rollAbilityPool(_event, btn) {
    const formula = game.settings.get(AM.ID, 'customRollFormula') || '4d6kh3';
    if (btn) btn.disabled = true;
    try {
      const scores = await StatRoller.rollAllScores(formula);
      if (scores.length < 6) return;              // bad formula — notified already
      AM.rolledPool = scores.sort((a, b) => b - a);
      DOMManager.clearScores();
      await AM.app?.render(false, { parts: ['abilities'] });
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /** Pick which ability powers the class's spells, when it offers a choice. */
  static async setCastingAbility(_event, btn) {
    const store = AM.itemGrants?.class;
    if (!store?.absorb || !btn.dataset.ability) return;
    store.spellcastingAbility = btn.dataset.ability;
    await AM.app?.render(false, { parts: ['class'] });
  }

  /** Pick the class's archetype, for the classes that choose one at 1st level. */
  static async selectArchetype(_event, btn) {
    const arch = AM.archetypes;
    if (!arch || arch.level !== 1) return;
    for (const c of btn.closest('.am-card-grid')?.querySelectorAll('.am-card') ?? []) c.classList.toggle('am-card-selected', c === btn);
    // Clicking the chosen one again clears it — the same toggle the level-up
    // dialog uses, so a misclick does not need a different gesture to undo.
    await DOMManager.chooseArchetype(arch.uuid === btn.dataset.uuid ? null : btn.dataset.uuid);
    BuilderState.dropRedundant();
    // The spells tab too: the patron's list and the archetype's spell choices live there
    await AM.app?.render(false, { parts: ['class', 'maneuvers', 'spells', 'footer'] });
  }

  /** Turn mixed heritage on or off, or change which heritage the gift comes from. */
  static async toggleMixedHeritage(_event, btn) {
    const mix = AM.mixedHeritage;
    if (btn.dataset.source !== undefined) {
      mix.sourceUuid = btn.dataset.source || '';
      mix.enabled = !!mix.sourceUuid;
    } else {
      mix.enabled = !mix.enabled;
      if (!mix.enabled) { mix.sourceUuid = ''; mix.sourceName = ''; await DOMManager.chooseMixedGift(''); }
      else {
        // The gift comes from elsewhere, so the one taken here is put back with all it asked
        const store = AM.itemGrants?.heritage;
        for (const f of store?.features ?? []) if (GrantAbsorber.isGiftGrant(f)) delete store.choices[f.id];
        await DOMManager.refreshItemGrants('heritage');
      }
    }
    await DOMManager.loadMixedHeritageGifts();
    await AM.app?.render(false, { parts: ['heritage', 'spells'] });
  }

  static async selectMixedGift(_event, btn) {
    const mix = AM.mixedHeritage;
    await DOMManager.chooseMixedGift(mix.giftUuid === btn.dataset.uuid ? '' : btn.dataset.uuid);
    BuilderState.dropRedundant();
    await AM.app?.render(false, { parts: ['heritage', 'spells'] });
  }

  /**
   * Pick or unpick one option of an absorbed grant (background skill, ASI, …).
   * Enforces the grant's own `total`, which is the number a5e would allow.
   */
  static async toggleGrantOption(_event, btn) {
    const type    = btn.dataset.grantSource;
    const grantId = btn.dataset.grantId;
    const key     = btn.dataset.key;
    if (!type || !grantId || !key) return;

    const store = AM.itemGrants?.[type];
    if (!store?.absorb) return;

    const model = [...store.grants, ...store.features].find(g => g.id === grantId);
    if (!model) return;

    let picked = [...(store.choices[grantId] ?? [])];
    const at = picked.indexOf(key);
    if (at >= 0) {
      picked.splice(at, 1);
    } else {
      // Refused outright. Taking a proficiency twice gains nothing and costs the
      // option that could have been taken instead — which is the whole reason to
      // stop it rather than merely note it.
      if (ProficiencyLedger.blocks(null, model, key, { type, id: grantId })) {
        ui.notifications.warn(game.i18n.localize('am.grants.duplicate-warn'));
        return;
      }
      // One of one is swapped, as a radio button is; more are counted
      if (model.total === 1) picked = [];
      if (picked.length >= model.total) {
        ui.notifications.warn(game.i18n.format('am.grants.limit-reached', { n: model.total, label: model.label }));
        return;
      }
      picked.push(key);
    }
    store.choices[grantId] = picked;
    // Choosing a gift brings its own contents into the tree, and dropping one
    // takes them out again — so the tree is rebuilt before the tab redraws.
    await DOMManager.refreshItemGrants(type);
    BuilderState.dropRedundant();
    // A choice on the archetype can bring maneuvers (Eldritch Maneuvers)
    if (type === 'archetype') await ManeuverService.refreshCreationArchetype();
    // ...and spells: a warlock's patron list is a choice on the archetype
    if (type === 'archetype' || type === 'class') await DOMManager.loadClassSpells();
    // The archetype's pickers sit on the class tab, a mixed gift's on the heritage's.
    // The spells tab shows what a choice there owes: the list, and the spell picks.
    const parts = [{ archetype: 'class', mixedGift: 'heritage', twice: 'background' }[type] ?? type, 'spells'];
    if (type === 'archetype') parts.push('maneuvers', 'footer');
    await AM.app?.render(false, { parts });
  }

  /** Discard the pool and go back to rolling each ability on its own. */
  static async clearAbilityPool() {
    AM.rolledPool = null;
    DOMManager.clearScores();
    await AM.app?.render(false, { parts: ['abilities'] });
  }

  static async rollWealth() {
    const formula = AM.equipmentData?.wealthFormula;
    if (!formula) return;
    BuilderEquipment.picks.rolled = await EquipmentService.rollWealth(formula);
    BuilderEquipment.picks.gold   = null;
    await AM.app?.render(false, { parts: ['equipment'] });
  }

  /** Back from a figure written by hand to the class's gold less the set. */
  static async clearGold() {
    BuilderEquipment.picks.gold = null;
    await AM.app?.render(false, { parts: ['equipment'] });
  }

  static async pickEquipment(_event, btn) {
    const { source, group, idx } = btn.dataset;
    BuilderEquipment.toggle(source, Number(group), Number(idx));
    await AM.app?.render(false, { parts: ['equipment'] });
  }

  static randomizeName() {
    const input = document.getElementById('character-name');
    BuilderState.fields['character-name'] = A5eMancer.#aName();
    if (input) { input.value = BuilderState.fields['character-name']; input.dispatchEvent(new Event('input', { bubbles: true })); }
  }

  static #aName() {
    const syllables = ['Al','Bran','Cas','Dra','El','Fae','Gil','Hed','Im','Jal',
                       'Kae','Lor','Mar','Niv','Om','Pael','Qin','Ryn','Ser','Thal',
                       'Um','Val','Wyr','Xan','Yav','Zel'];
    const pick = () => syllables[Math.floor(Math.random() * syllables.length)];
    return `${pick()}${pick().toLowerCase()}${pick().toLowerCase()}`;
  }

  static async cardSelect(_event, btn) {
    const { type, uuid } = btn.dataset;
    if (!type || !uuid) return;
    // At once, before anything is loaded: the click is answered
    for (const c of btn.closest('.am-card-grid')?.querySelectorAll('.am-card') ?? []) {
      c.classList.toggle('am-card-selected', c === btn);
      c.classList.toggle('am-card-loading', c === btn);
    }
    await DOMManager.select(type, uuid);
    btn.classList.remove('am-card-loading');
  }

  static clearCardSelection(_event, btn) {
    const type = btn.dataset.type;
    const sel = AM.SELECTED[type];
    if (sel) sel.browsing = true;
    AM.app?.render(false, { parts: [type] });
  }

  /** Fill in the grant pickers for an origin tab, if we took its grants over. */
  static #addGrantContext(context, type) {
    const block = A5eMancer.#grantContext(context, type);
    if (block) {
      context.bgGrants    = block.grants;
      context.bgFeatures  = block.features;
      context.hasBgGrants = block.has;
    }
    if (type === 'heritage') A5eMancer.#addMixedHeritageContext(context);
  }

  /**
   * The same pickers as a plain object, for a tab that shows two sets of them.
   *
   * The class tab does: the class's own grants, and — for a class that picks
   * its archetype at 1st level — the archetype's. Both cannot write the context
   * keys the partial reads, so this hands the block back and the caller decides
   * where it lands; the partial takes those names as arguments.
   */
  static #grantContext(context, type) {
    const store = AM.itemGrants?.[type];
    if (!context.selectedItem || !store?.absorb) return null;

    const withState = (g) => {
      const picked = store.choices[g.id] ?? [];
      // Everything of this kind already held, from the other origins and — when
      // one exists — from the character themselves.
      const held = ProficiencyLedger.held(null, g, { type, id: g.id });
      return {
        ...g,
        grantType: type,
        options:   (g.options ?? []).map(o => ({
          ...o,
          selected:  picked.includes(o.key),
          duplicate: !picked.includes(o.key) && held.has(o.key)
        })),
        chosen:    picked.length,
        complete:  BuilderState.owed(type, g, store.choices) === 0
      };
    };

    // A block is worth showing only if it has something to pick or something to
    // report. Without this the heading and its hint could stand over nothing at
    // all, which reads as a section that failed to load.
    const shows = (g) => g.options.length > 0 || g.baseLabels.length > 0;
    // The questions first: what is given anyway needs no answer
    const asksFirst = (a, b) => (b.options.length > 0) - (a.options.length > 0);

    const elsewhere = type === 'class' ? BuilderState.traditionGrant()?.id : null;   // the Maneuvers step asks for these
    const grants   = store.grants.filter(g => g.id !== elsewhere).map(withState).filter(shows).sort(asksFirst);
    const features = store.features.map(withState).filter(shows).sort(asksFirst);
    return { grants, features, has: grants.length > 0 || features.length > 0 };
  }

  /**
   * The mixed-heritage control: take the gift from a different heritage.
   *
   * Only the gift moves. a5e's rule is one sentence — "with your Narrator's
   * approval, you can choose a heritage gift from a heritage other than the one
   * you originally chose" — so traits, size and speed stay where they are, and
   * the control appears only on a heritage that actually offers a gift.
   */
  static #addMixedHeritageContext(context) {
    const gift = (context.bgFeatures ?? []).find(f => GrantAbsorber.isGiftGrant(f));
    if (!gift) return;

    const mix = AM.mixedHeritage;
    context.mixedAvailable = true;
    context.mixedEnabled   = !!mix.enabled;
    context.mixedSourceName = mix.sourceName ?? '';
    context.mixedOptions    = (mix.options ?? []).map(o => ({
      ...o, selected: o.key === mix.giftUuid
    }));
    // Every heritage but the one already chosen
    context.mixedHeritages = (A5eMancer.#inOrder('heritage')[0]?.docs ?? [])
      .filter(d => d.uuid !== AM.SELECTED.heritage?.uuid)
      .map(d => ({ uuid: d.uuid, name: d.name, selected: d.uuid === mix.sourceUuid }));

    // Its own gift row is replaced by the mixed one, not shown alongside it
    if (mix.enabled) {
      context.bgFeatures = context.bgFeatures.filter(f => !GrantAbsorber.isGiftGrant(f));
      context.hasBgGrants = context.bgGrants.length > 0 || context.bgFeatures.length > 0;
      // ...and what the other gift asks in its turn, which nothing used to ask
      const block = A5eMancer.#grantContext(context, 'mixedGift');
      context.mixedGrants    = block?.grants   ?? [];
      context.mixedFeatures  = block?.features ?? [];
      context.hasMixedGrants = !!block?.has;
    }
  }

  static #buildSelectedItem(type) {
    const sel = AM.SELECTED[type];
    if (!sel?.uuid || sel.browsing || sel.descriptionHtml === undefined) return null;
    return { name: sel.name ?? '', img: sel.img ?? '', descriptionHtml: sel.descriptionHtml ?? '' };
  }

  /* ── at random ────────────────────────────────────────── */

  static #any(list) { return list[Math.floor(Math.random() * list.length)]; }

  static async randomizeTabContent(_event, btn) {
    const forTab = btn.dataset.for;
    if (!AM.app || !forTab) return;
    if (forTab === 'abilities') {
      await A5eMancer.#randomizeAbilities();
      await AM.app.render(false, { parts: ['abilities'] });
    } else if (forTab === 'heritageGift') {
      const gift = A5eMancer.#any(AM.heritageGifts ?? []);
      if (gift) AM.SELECTED.heritageGift = { uuid: gift.uuid, name: gift.name };
      await AM.app.render(false, { parts: ['heritageGift'] });
    } else {
      const uuid = A5eMancer.#randomItem(forTab);
      if (uuid) await DOMManager.select(forTab, uuid);
    }
  }

  static #randomItem(type) {
    const docs = (AM.documents?.[type] ?? []).flatMap(g => g.docs ?? []);
    return A5eMancer.#any(docs)?.uuid ?? null;
  }

  /** Find a discovered lore table by its `<source>.<index>` key. */
  static #findLoreTable(key) {
    for (const list of Object.values(AM.loreTables ?? {})) {
      const hit = (list ?? []).find(t => t.key === key);
      if (hit) return hit;
    }
    return null;
  }

  /** Roll one of the tables found in the destiny/background description. */
  static rollLoreTable(_event, btn) {
    const key = btn?.dataset.key;
    const table = key ? A5eMancer.#findLoreTable(key) : null;
    if (!table) {
      // Returning quietly here made a broken roll indistinguishable from a
      // button that does nothing, which is how this went unnoticed twice.
      AM.log(2, `No lore table for key "${key}". Loaded: `
                + JSON.stringify(Object.fromEntries(
                    Object.entries(AM.loreTables ?? {})
                      .map(([k, v]) => [k, (v ?? []).map(t => t.key)]))));
      ui.notifications.warn(game.i18n.localize('am.app.lore.not-found'));
      return;
    }

    const text = LoreTableService.roll(table);
    AM.loreRolls[key] = text;
    BuilderState.fields[`lore[${key}]`] = text;

    // Write straight into the field so the value survives without a re-render.
    // The id is built from the whole key — `replace` without /g left a dot in
    // any key with more than one, which matched nothing.
    const input = document.getElementById(`lore-${key.replace(/\./g, '-')}`);
    if (input) input.value = text;
  }

  /** Roll every table still empty - or, when none is, every one again. */
  static rollAllLoreTables() {
    const tables = Object.values(AM.loreTables ?? {}).flat().filter(Boolean);
    const empty = tables.filter(t => !String(BuilderState.fields[`lore[${t.key}]`] ?? '').trim());
    for (const table of (empty.length ? empty : tables)) {
      A5eMancer.rollLoreTable(null, { dataset: { key: table.key } });
    }
  }

  /**
   * Fill in at random whatever is not chosen yet; on a finished character, all
   * of it anew, once that is confirmed.
   *
   * It used to pick the five items a third of a second apart, whether or not
   * the last had loaded, and left every choice on them open: skills, gift,
   * archetype. Each step is waited for now, and the picks are made as well.
   */
  static async randomizeAll() {
    const app = AM.app;
    if (!app || app.#creating) return;
    if (!BuilderState.pending().length) {
      const again = await A5eMancer.#confirm('am.app.randomize', 'am.app.randomize-again');
      if (!again) return;
      const name = BuilderState.fields['character-name'];
      BuilderState.reset();
      if (name) BuilderState.fields['character-name'] = name;
    }

    await app.busy('am.app.randomizing', async () => {
      if (!String(BuilderState.fields['character-name'] ?? '').trim()) BuilderState.fields['character-name'] = A5eMancer.#aName();

      await Promise.all(BuilderState.ORIGINS.map(async (type) => {
        if (AM.SELECTED[type]?.uuid) return;
        const uuid = A5eMancer.#randomItem(type);
        if (uuid) await DOMManager.select(type, uuid, { quiet: true });
      }));

      if (AM.archetypes.level === 1 && AM.archetypes.options.length && !AM.archetypes.uuid) {
        await DOMManager.chooseArchetype(A5eMancer.#any(AM.archetypes.options).uuid);
      }
      if (AM.heritageGifts.length && !AM.SELECTED.heritageGift?.uuid) {
        const gift = A5eMancer.#any(AM.heritageGifts);
        AM.SELECTED.heritageGift = { uuid: gift.uuid, name: gift.name };
      }
      const mix = AM.mixedHeritage;
      if (mix.enabled && !mix.giftUuid && mix.options?.length) await DOMManager.chooseMixedGift(A5eMancer.#any(mix.options).key);

      // One source after another: each pick narrows what the next may take
      for (const type of ['heritage', 'mixedGift', 'culture', 'background', 'destiny', 'class', 'archetype']) await A5eMancer.#randomizeGrants(type);
      BuilderState.dropRedundant();
      await A5eMancer.#randomizeGrants('twice');
      await ManeuverService.refreshCreationArchetype();

      if (Object.values(BuilderState.scores()).some(v => v === null) || BuilderState.pointsLeft() > 0) await A5eMancer.#randomizeAbilities();

      await DOMManager.loadClassSpells();
      await A5eMancer.#bonusSpellChoices();
      for (const c of AM.builderSpellChoices) {
        const list = AM.creationBonusSpells[c.key] ??= [];
        const taken = A5eMancer.#spellsElsewhere(c.key);
        for (const o of A5eMancer.#shuffle([...c.options])) {
          if (list.length >= c.count) break;
          if (!list.includes(o.uuid) && !taken.has(o.name.toLowerCase())) { list.push(o.uuid); taken.add(o.name.toLowerCase()); }
        }
      }
      await A5eMancer.#randomizeManeuvers();
      A5eMancer.#randomizeSpells();

      const gear = BuilderEquipment.picks;
      for (const source of ['class', 'background']) {
        (AM.equipmentData?.[source]?.choices ?? []).forEach((g, i) => {
          const list = gear[source][i] ??= [];
          if (list.includes(BuilderEquipment.GOLD_ONLY)) return;
          for (const idx of A5eMancer.#shuffle(g.options.map((_, n) => n))) {
            if (list.length >= g.total) break;
            if (!list.includes(idx)) list.push(idx);
          }
        });
      }
      if (EquipmentService.readWealth(AM.equipmentData?.wealthFormula).dice && gear.rolled === null) {
        gear.rolled = await EquipmentService.rollWealth(AM.equipmentData.wealthFormula);
      }
      const tables = Object.values(AM.loreTables ?? {}).flat().filter(Boolean);
      if (tables.some(t => !String(BuilderState.fields[`lore[${t.key}]`] ?? '').trim())) A5eMancer.rollAllLoreTables();

      await app.render(false);
    });
  }

  /** The open choices of one source. A pick can open others, so it is asked again until none is. */
  static async #randomizeGrants(type) {
    const store = AM.itemGrants?.[type];
    if (!store?.absorb) return;
    for (let round = 0; round < 6; round++) {
      let changed = false;
      for (const g of [...store.grants, ...store.features]) {
        if (type === 'heritage' && AM.mixedHeritage?.enabled && GrantAbsorber.isGiftGrant(g)) continue;
        if (type === 'class' && g.id === BuilderState.traditionGrant()?.id) continue;
        const n = BuilderState.owed(type, g, store.choices);
        if (!n) continue;
        const picked = store.choices[g.id] ?? [];
        const held = ProficiencyLedger.held(null, g, { type, id: g.id });
        const open = g.options.map(o => o.key).filter(k => !picked.includes(k) && !held.has(k));
        store.choices[g.id] = [...picked, ...A5eMancer.#shuffle(open).slice(0, n)];
        changed = true;
      }
      if (!changed) return;
      await DOMManager.refreshItemGrants(type);
    }
  }

  /** Fisher–Yates shuffle (in place); returns the array. */
  static #shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  /** Pick random valid maneuvers for the selected class (quota + allowed traditions + degree). */
  static async #randomizeManeuvers() {
    const className = A5eMancer.#getSelectedClassName();
    const info = className ? ManeuverService.creationInfo(className) : null;
    const have = AM.creationManeuvers ?? { uuids: [], traditions: [], names: [] };
    if (!info || (have.uuids.length >= info.maneuversKnown && have.traditions.length >= (info.traditions ?? 0))) return;

    if (!AM.allManeuversData) {
      try { AM.allManeuversData = await ManeuverService.loadAllManeuvers(); } catch { return; }
    }
    const data = AM.allManeuversData;
    if (!data) return;

    // Traditions with at least one maneuver at/under the class's max degree…
    let tradKeys = [...data.keys()].filter(key => {
      const tradMap = data.get(key);
      return tradMap && [...tradMap.entries()].some(([deg, arr]) => deg <= info.maxDegree && arr.length);
    });
    // …restricted to those the class may choose from. Always asked, not only
    // when the class names a list: "any tradition" still never means a magic
    // school, and traditionAllowed is what knows that.
    tradKeys = tradKeys.filter(k => traditionAllowed(k, info.allowedTraditions));
    if (!tradKeys.length) return;

    // What was chosen by hand stays; chance fills the rest
    const chosenTraditions = [...have.traditions, ...A5eMancer.#shuffle(tradKeys).filter(k => !have.traditions.includes(k))]
      .slice(0, Math.max(have.traditions.length, info.traditions ?? 0));
    const pool = [];
    for (const t of chosenTraditions) {
      for (const [deg, arr] of data.get(t) ?? []) {
        if (deg <= info.maxDegree) pool.push(...arr.map(m => ({ uuid: m.uuid, name: m.name, tradition: t })));
      }
    }
    // A maneuver taught by two traditions is one maneuver
    const picks = [...new Map(A5eMancer.#shuffle(pool).map(p => [p.name, p])).values()]
      .filter(p => !have.names.includes(p.name)).slice(0, Math.max(0, info.maneuversKnown - have.uuids.length));
    AM.creationManeuvers = {
      uuids:      [...have.uuids, ...picks.map(p => p.uuid)],
      traditions: chosenTraditions, taken: chosenTraditions,
      names:      [...have.names, ...picks.map(p => p.name)].sort()
    };
    BuilderState.syncTraditions();
  }

  /* ── spells ───────────────────────────────────────────── */

  /**
   * What the spell tab may hold, for the class chosen and the character as built
   * so far. One answer for the counter, the click that enforces it, the
   * randomiser and the tab check.
   *
   *   - the class's own numbers at 1st level
   *   - a caster who prepares from the whole list (cleric, druid, herald, witch)
   *     is capped at what they can prepare: the ability modifier + level, from
   *     the score on the abilities tab plus the ability increases already
   *     chosen on the origin tabs. When the score cannot be read the cap is
   *     left off rather than guessed low.
   *
   * What an origin lets the character choose is not in it: that is a choice of
   * its own, from its own list - see originSpells.js.
   */
  static spellQuota(className) {
    const info = className ? SpellService.getClassSpellInfo(className) : null;
    if (!info) return null;
    const cap = () => SpellService.preparedCountFor(className, 1, (ability) => A5eMancer.#projectedScore(ability));
    if ((info.spellsKnown ?? 0) < 0) {
      const n = cap();
      return n === null ? info : { ...info, spellsKnown: n, preparedCap: true };
    }
    if (info.type === 'prepared') {
      /* A wizard picks six for the spellbook and prepares fewer of them:
         Intelligence modifier + level. Only the six were shown, so how many
         of them would be prepared was nowhere on the page. */
      const n = cap();
      if (n !== null) return { ...info, preparedOfBook: Math.min(n, info.spellsKnown) };
    }
    return info;
  }

  /**
   * An ability score as it will be once the character is made: the abilities
   * tab, plus every ability increase an absorbed origin grant carries - its
   * fixed ones and the ones picked. a5e's backgrounds give theirs this way, a
   * point to a named ability and one of the player's choice.
   * @returns {number|null} null while the score is not set
   */
  static #projectedScore(ability) {
    if (!ability || ability === 'spellcasting') {
      ability = AM.itemGrants?.class?.spellcastingAbility || null;
      if (!ability || ability === 'none') return null;
    }
    const base = BuilderState.scores()[ability] ?? null;
    return base === null ? null : base + (A5eMancer.originAbilityIncreases()[ability]?.bonus ?? 0);
  }

  /**
   * The ability increases the chosen origins, class and archetype will give,
   * per ability, with where each comes from - the same numbers creation will
   * write through a5e's grants, read off the same trees.
   *
   * Only for items whose grants the builder asks for itself. One a5e still
   * handles asks in its own window at creation, and its picks cannot be known
   * here.
   *
   * @returns {Object<string, {bonus: number, sources: string[]}>}
   */
  static originAbilityIncreases() {
    const total = {};
    for (const store of Object.values(AM.itemGrants ?? {})) {
      if (!store?.absorb) continue;
      const each = GrantAbsorber.abilityIncreases(
        [...(store.grants ?? []), ...(store.fixedAbilities ?? [])], store.choices ?? {});
      for (const [key, v] of Object.entries(each)) {
        total[key] ??= { bonus: 0, sources: [] };
        total[key].bonus += v.bonus;
        total[key].sources.push(...v.sources);
      }
    }
    return total;
  }

  static #bonusCache = { key: '', choices: [], auto: new Set() };

  /**
   * Spell choices the features chosen so far owe - read from the class's, the
   * archetype's and the origins' grant trees, all at 1st level - and the spells
   * those features give outright.
   */
  static async #bonusSpellChoices() {
    const { ProseSpells } = await import('../utils/proseSpells.js');
    const docs = [];
    for (const type of ['class', 'archetype', 'heritage', 'mixedGift', 'culture', 'background', 'destiny']) {
      const store = AM.itemGrants?.[type];
      if (type === 'mixedGift' && AM.mixedHeritage?.giftUuid) {
        try { docs.push(await fromUuid(AM.mixedHeritage.giftUuid)); } catch { /* unreadable: nothing to ask */ }
      }
      if (store?.absorb) docs.push(...await ProseSpells.docsFromGrantModels(store.features, store.choices));
    }
    const list = [...new Map(docs.filter(Boolean).map(d => [d.uuid, d])).values()];
    const key = list.map(d => d.uuid).sort().join('|');
    if (A5eMancer.#bonusCache.key !== key) {
      const choices = [], auto = new Set();
      if (ProseSpells.enabled) {
        const lookup = await ProseSpells.lookup();
        choices.push(...ProseSpells.owedChoices(list.map(doc => ({ doc, isNew: true, level: 1 })), lookup));
        for (const doc of list) {
          const given = ProseSpells.parse(SiteText.stored(doc), lookup, { classKey: ProseSpells.classKeyOf(doc), name: doc.name }).auto;
          for (const g of given) if (!g.atLevel || g.atLevel <= 1) auto.add(String(g.name).toLowerCase());
        }
      }
      choices.push(...await OriginSpells.choices(list));
      A5eMancer.#bonusCache = { key, choices, auto };
      // What a feature gives needs no pick of it: the pick is free for another
      A5eMancer.#dropGivenSpells(auto);
    }
    const { choices } = A5eMancer.#bonusCache;
    AM.builderSpellChoices = choices;
    // Picks of a gift or culture since changed are not carried along
    for (const k of Object.keys(AM.creationBonusSpells ?? {})) if (!choices.some(c => c.key === k)) delete AM.creationBonusSpells[k];
    return ProseSpells.decorate(choices, AM.creationBonusSpells, 'toggleBonusSpell').map(c => {
      const taken = A5eMancer.#spellsElsewhere(c.key);
      return { ...c, options: c.options.map(o => ({ ...o, duplicate: !o.selected && taken.has(o.name.toLowerCase()) })) };
    });
  }

  static #spellName(uuid) {
    try { return String(fromUuidSync(uuid)?.name ?? '').toLowerCase(); } catch { return ''; }
  }

  static #dropGivenSpells(auto) {
    const picks = AM.creationSpells;
    if (!picks || !auto.size) return;
    const keep = (list) => (list ?? []).filter(u => !auto.has(A5eMancer.#spellName(u)));
    AM.creationSpells = { ...picks, cantrips: keep(picks.cantrips), spells: keep(picks.spells),
      names: (picks.names ?? []).filter(n => !auto.has(n.toLowerCase())) };
  }

  /** Names of spells the character has by some other choice than this one: 'class', or a feature's key. */
  static #spellsElsewhere(except) {
    const names = new Set(A5eMancer.#bonusCache.auto);
    if (except !== 'class') for (const u of [...(AM.creationSpells?.cantrips ?? []), ...(AM.creationSpells?.spells ?? [])]) names.add(A5eMancer.#spellName(u));
    for (const c of A5eMancer.#bonusCache.choices) {
      if (c.key === except) continue;
      for (const u of AM.creationBonusSpells?.[c.key] ?? []) names.add(String(c.options.find(o => o.uuid === u)?.name ?? '').toLowerCase());
    }
    names.delete('');
    return names;
  }

  static async toggleBonusSpell(_event, btn) {
    const { ProseSpells } = await import('../utils/proseSpells.js');
    const { choice, uuid, name } = btn.dataset;
    const picked = AM.creationBonusSpells?.[choice]?.includes(uuid);
    if (!picked && A5eMancer.#spellsElsewhere(choice).has(String(name ?? '').toLowerCase())) {
      ui.notifications.warn(game.i18n.localize('am.grants.duplicate-warn'));
      return;
    }
    const model = A5eMancer.#bonusCache.choices.find(c => c.key === choice);
    if (!picked && model?.count === 1) AM.creationBonusSpells[choice] = [];      // one of one is swapped
    if (ProseSpells.toggle(AM.creationBonusSpells, A5eMancer.#bonusCache.choices, choice, uuid)) {
      await AM.app?.render(false, { parts: ['spells'] });
    }
  }

  /** Pick random valid cantrips + spells for the selected class (respecting quotas). */
  static #randomizeSpells() {
    const info = A5eMancer.spellQuota(A5eMancer.#getSelectedClassName());
    const data = AM.allSpellsData;
    if (!info || !data) return;
    const taken = A5eMancer.#spellsElsewhere('class');
    const free = (list) => A5eMancer.#shuffle((list ?? []).filter(s => !taken.has(s.name.toLowerCase())));
    const fill = (have, pool, n) => [...have, ...pool.map(s => s.uuid).filter(u => !have.includes(u))].slice(0, Math.max(have.length, n));

    const pool = [];
    for (let lvl = 1; lvl <= (info.maxLevel ?? 1); lvl++) pool.push(...(data.get(lvl) ?? []));
    /* Keyed on the count, not the caster type: the wizard prepares, but from a
       spellbook holding exactly six at 1st level, so it has a real number like a
       known caster does. Only the open-ended ones (-1) get the handful. */
    const cap  = info.spellsKnown ?? 0;
    const cantrips = fill(AM.creationSpells?.cantrips ?? [], free(data.get(0)), info.cantrips ?? 0);
    const spells   = fill(AM.creationSpells?.spells ?? [], free(pool), cap < 0 ? 4 : cap);
    const all = [...data.values()].flat();
    AM.creationSpells = { cantrips, spells, names: [...cantrips, ...spells].map(u => all.find(s => s.uuid === u)?.name).filter(Boolean).sort() };
  }

  /** Scores at random by the method in use; written to the fields, drawn by the caller. */
  static async #randomizeAbilities() {
    const method = StatRoller.getDiceRollingMethod();
    const put = (scores) => BuilderState.ABILITIES.forEach((key, i) => {
      if (scores[i] !== undefined) BuilderState.fields[`abilities[${key}]`] = String(scores[i]);
      // The page still shows the old step, and the page is what is read first
      const el = AM.app?.element?.querySelector(`[name="abilities[${key}]"]`);
      if (el && scores[i] !== undefined) el.value = String(scores[i]);
    });

    if (method === 'standardArray') {
      put(A5eMancer.#shuffle([...StatRoller.getStandardArrayValues()]));
    } else if (method === 'manualFormula') {
      const formula = game.settings.get(AM.ID, 'customRollFormula') || '4d6kh3';
      const scores = await StatRoller.rollAllScores(formula);
      if (scores.length < 6) return;
      // Roll a fresh pool and drop the results into random abilities — the player
      // can still reshuffle them by hand afterwards.
      AM.rolledPool = [...scores].sort((a, b) => b - a);
      put(A5eMancer.#shuffle([...scores]));
    } else if (method === 'pointBuy') {
      const { MIN, MAX } = StatRoller.POINT_BUY_BOUNDS;
      const min    = Math.max(AM.ABILITY_SCORES.MIN, MIN);
      const max    = Math.min(AM.ABILITY_SCORES.MAX, MAX);
      const costs  = StatRoller.POINT_BUY_COSTS;
      const scores = Array(6).fill(min);
      let left = StatRoller.getTotalPoints() - StatRoller.calculateTotalPointsSpent(scores);
      // Randomly spend points until the budget is exhausted or no moves remain
      for (let attempts = 0; left > 0 && attempts < 10000; attempts++) {
        const i    = Math.floor(Math.random() * 6);
        const next = scores[i] + 1;
        if (next > max) continue;
        const extra = (costs[next] ?? 0) - (costs[scores[i]] ?? 0);
        if (extra <= left) { scores[i] = next; left -= extra; }
      }
      put(scores);
    }
  }

  /* ── keeping, dropping, making ────────────────────────── */

  static async #confirm(title, text, extra = '') {
    const D = foundry.applications.api.DialogV2;
    return D.confirm({
      window: { title: game.i18n.localize(title), icon: 'fa-solid fa-hat-wizard' },
      classes: ['am-builder-confirm'],
      content: `<p>${game.i18n.localize(text)}</p>${extra}`,
      rejectClose: false, modal: true
    }).catch(() => false);
  }

  /** Keep the draft and close. */
  static async saveOptions() {
    await AM.app?.close();
    ui.notifications.info('am.app.optionsSaved', { localize: true });
  }

  /** Throw the draft away and close. */
  static async discard() {
    const app = AM.app;
    if (!app) return;
    if (BuilderState.touched && !await A5eMancer.#confirm('am.app.discard-title', 'am.app.discard-confirm')) return;
    app.#discard = true;
    await app.close();
  }

  static async resetOptions() {
    const app = AM.app;
    if (!app) return;
    if (BuilderState.touched && !await A5eMancer.#confirm('am.app.reset', 'am.app.reset-confirm')) return;
    await SavedOptions.clear();
    BuilderState.reset();
    app.visited = new Set(['start']);
    app.tabGroups[BuilderState.GROUP] = 'start';
    await app.render(false);
    ui.notifications.info('am.app.optionsReset', { localize: true });
  }

  /**
   * Make the character. The window closes when there is one, and not before:
   * without a name it used to close all the same, and take the scores and the
   * biography with it.
   */
  static async createCharacter() {
    const app = AM.app;
    if (!app || app.#creating) return;
    const pending = BuilderState.pending();
    const must = !String(BuilderState.fields['character-name'] ?? '').trim() ? ['start', 'am.errors.enter-name']
      : !AM.SELECTED.class?.uuid ? ['class', 'am.errors.select-class'] : null;
    if (must) {
      app.visited.add('finalize');
      app.changeTab(must[0], BuilderState.GROUP);
      ui.notifications.warn(must[1], { localize: true });
      return;
    }
    app.#creating = true;
    try {
      if (pending.length) {
        const esc = foundry.utils.escapeHTML;
        const list = `<ul>${pending.map(p => `<li><b>${esc(game.i18n.localize(`am.app.tab-names.${p.tab}`))}</b>: ${esc(p.text)}</li>`).join('')}</ul>`;
        if (!await A5eMancer.#confirm('am.app.submit', 'am.app.create-anyway', list)) return;
      }
      await app.busy('am.app.creating', async () => {
        const actor = await ActorCreationService.createCharacter(null, { object: BuilderState.formData() });
        if (!actor) return;
        app.#discard = true;             // made: there is no draft of it to come back to
        await app.close();
        BuilderState.reset();
      });
    } finally { app.#creating = false; }
  }

  static #getSelectedClassName() { return AM.SELECTED.class?.name ?? ''; }

  /* ── HP picker (class tab) ────────────────────────────── */

  static setHpMethod(_event, btn) {
    const method = btn.dataset.method;
    if (!['max', 'avg', 'roll'].includes(method)) return;
    AM.hpChoice = { method, value: method === 'roll' ? (AM.hpChoice.rolled || 0) : 0, rolled: AM.hpChoice.rolled || 0 };
    AM.app?.render(false, { parts: ['class'] });
  }

  static rollHpDie() {
    const hitDie = AM.SELECTED.class?.hitDie ?? '';
    const num = parseInt(hitDie.replace('d', '')) || 0;
    if (!num) return;
    const value = 1 + Math.floor(Math.random() * num);
    AM.hpChoice = { method: 'roll', value, rolled: value };
    AM.app?.render(false, { parts: ['class'] });
  }

  /* ── Inline maneuver browser ──────────────────────────── */

  static filterManeuverTradition(_event, btn) {
    AM.maneuverFilter = { tradition: btn.dataset.tradition || null };
    AM.app?.render(false, { parts: ['maneuvers'] });
  }

  static toggleManeuver(_event, btn) {
    const uuid      = btn.dataset.uuid;
    const tradition = btn.dataset.tradition;
    if (!uuid) return;

    const className = A5eMancer.#getSelectedClassName();
    const info      = ManeuverService.creationInfo(className);
    if (!info) return;

    const uuids      = [...(AM.creationManeuvers?.uuids ?? [])];
    const traditions = [...(AM.creationManeuvers?.traditions ?? [])];
    const names      = [...(AM.creationManeuvers?.names ?? [])];
    const manName    = btn.dataset.name ?? '';
    const idx        = uuids.indexOf(uuid);

    if (idx >= 0) {
      uuids.splice(idx, 1);
      const ni = names.indexOf(manName);
      if (ni >= 0) names.splice(ni, 1);
      if (tradition) {
        const tradMap = AM.allManeuversData?.get(tradition);
        const stillUsing = tradMap
          ? uuids.some(u => [...tradMap.values()].flat().some(m => m.uuid === u))
          : false;
        // One taken by itself stays; one that came with its maneuver goes with it
        if (!stillUsing && !AM.creationManeuvers?.taken?.includes(tradition)) {
          const ti = traditions.indexOf(tradition);
          if (ti >= 0) traditions.splice(ti, 1);
        }
      }
    } else {
      if (uuids.length >= info.maneuversKnown) {
        ui.notifications.warn(game.i18n.format('am.maneuvers.slots-full', { n: info.maneuversKnown }));
        return;
      }
      if (tradition && !traditionAllowed(tradition, info.allowedTraditions)) {
        ui.notifications.warn(game.i18n.localize('am.grants.tradition-not-allowed'));
        return;
      }
      if (tradition && !traditions.includes(tradition) && traditions.length >= info.traditions) {
        ui.notifications.warn(game.i18n.format('am.app.maneuvers.tradition-limit', { n: info.traditions }));
        return;
      }
      if (tradition && !traditions.includes(tradition)) traditions.push(tradition);
      uuids.push(uuid);
      if (manName) names.push(manName);
    }

    AM.creationManeuvers = { uuids, traditions, names: [...names].sort(), taken: AM.creationManeuvers?.taken ?? [] };
    BuilderState.syncTraditions();
    AM.app?.render(false, { parts: ['maneuvers'] });
  }

  /** Learn the tradition being looked at without a maneuver of it, or give it back. */
  static takeTradition(_event, btn) {
    const key  = btn.dataset.tradition;
    const info = ManeuverService.creationInfo(A5eMancer.#getSelectedClassName());
    if (!key || !info) return;
    const now = AM.creationManeuvers ?? { uuids: [], traditions: [], names: [] };
    let traditions = [...now.traditions], taken = [...(now.taken ?? [])];
    if (traditions.includes(key)) {
      traditions = traditions.filter(t => t !== key);
      taken = taken.filter(t => t !== key);
    } else {
      if (traditions.length >= info.traditions) {
        ui.notifications.warn(game.i18n.format('am.app.maneuvers.tradition-limit', { n: info.traditions }));
        return;
      }
      traditions.push(key); taken.push(key);
    }
    AM.creationManeuvers = { ...now, traditions, taken };
    BuilderState.syncTraditions();
    AM.app?.render(false, { parts: ['maneuvers'] });
  }

  static #buildTraditionPills(allData, selectedTraditions, activeTradition,
                              allowedTraditions = null, maxDegree = Infinity) {
    // Maneuvers of this tradition the character could actually take right now
    const reachable = (key) => {
      const tradMap = allData?.get(key);
      if (!tradMap) return 0;
      let n = 0;
      for (const [degree, arr] of tradMap) if (degree <= maxDegree) n += arr.length;
      return n;
    };

    return getTraditions()
      // Restrict to the traditions this class may choose from. Without this every
      // tradition in the system was offered, whatever the class table allows.
      // null = "any tradition of your choice" (Fighter, Trooper).
      .filter(t => traditionAllowed(t.key, allowedTraditions))
      // …and drop any whose maneuvers are all above the degree this level allows,
      // which otherwise showed up as a pill that opens an empty list.
      .map(t => ({ ...t, count: reachable(t.key) }))
      .filter(t => t.count > 0)
      .map(t => ({
        key:    t.key,
        label:  t.label,
        active: t.key === activeTradition,
        used:   selectedTraditions.includes(t.key),
        count:  t.count,
        // The tradition's own text, for right-click
        lore:   traditionLoreHtml(t.key)
      }));
  }

  static #filterManeuvers(allData, maxDegree, traditionFilter, selectedUuids) {
    if (!allData || !traditionFilter) return [];
    const tradMap = allData.get(traditionFilter);
    if (!tradMap) return [];
    const result = [];
    for (const [degree, maneuvers] of tradMap) {
      if (degree > maxDegree) continue;
      for (const m of maneuvers) {
        result.push({ ...m, isSelected: selectedUuids.includes(m.uuid) });
      }
    }
    return result.sort((a, b) => a.degree - b.degree || a.name.localeCompare(b.name));
  }

  /* ── Inline spell browser ─────────────────────────────── */

  static filterSpellLevel(_event, btn) {
    const raw   = btn.dataset.level;
    const level = raw === '' ? null : parseInt(raw);
    AM.spellFilter = { ...AM.spellFilter, level: isNaN(level) ? null : level };
    AM.app?.render(false, { parts: ['spells'] });
  }

  static filterSpellSchool(_event, btn) {
    AM.spellFilter = { ...AM.spellFilter, school: btn.dataset.school || null };
    AM.app?.render(false, { parts: ['spells'] });
  }

  static toggleSpell(_event, btn) {
    const uuid  = btn.dataset.uuid;
    const level = parseInt(btn.dataset.level ?? '0');
    if (!uuid) return;

    const className = A5eMancer.#getSelectedClassName();
    // The same quota the counter shows, preparation cap included
    const info      = A5eMancer.spellQuota(className);
    if (!info) return;

    const isCantrip = level === 0;
    const cantrips  = [...(AM.creationSpells?.cantrips ?? [])];
    const spells    = [...(AM.creationSpells?.spells ?? [])];
    const names     = [...(AM.creationSpells?.names ?? [])];
    const spellName = btn.dataset.name ?? '';
    if (![...cantrips, ...spells].includes(uuid) && A5eMancer.#spellsElsewhere('class').has(spellName.toLowerCase())) {
      ui.notifications.warn(game.i18n.localize('am.grants.duplicate-warn'));
      return;
    }

    if (isCantrip) {
      const idx = cantrips.indexOf(uuid);
      if (idx >= 0) {
        cantrips.splice(idx, 1);
        const ni = names.indexOf(spellName); if (ni >= 0) names.splice(ni, 1);
      } else {
        if (cantrips.length >= (info.cantrips ?? 0)) {
          ui.notifications.warn(game.i18n.format('am.spells.cantrips-full', { n: info.cantrips }));
          return;
        }
        cantrips.push(uuid);
        if (spellName) names.push(spellName);
      }
    } else {
      const idx = spells.indexOf(uuid);
      if (idx >= 0) {
        spells.splice(idx, 1);
        const ni = names.indexOf(spellName); if (ni >= 0) names.splice(ni, 1);
      } else {
        // A positive count is a real cap whoever holds it — see the randomiser
        // above. -1 means prepare from the whole list, so nothing to enforce.
        if ((info.spellsKnown ?? 0) > 0 && spells.length >= info.spellsKnown) {
          ui.notifications.warn(game.i18n.format('am.spells.spells-full', { n: info.spellsKnown }));
          return;
        }
        spells.push(uuid);
        if (spellName) names.push(spellName);
      }
    }

    AM.creationSpells = { cantrips, spells, names: [...names].sort() };
    AM.app?.render(false, { parts: ['spells'] });
  }

  static #filterSpells(allData, spellInfo, filter, selectedCantrips, selectedSpells, elsewhere = new Set()) {
    const maxLevel    = spellInfo?.maxLevel ?? 1;
    const filterLevel = filter.level ?? null;
    const filterSchool = filter.school ?? null;
    const levelsSet   = new Set();
    const schoolsMap  = new Map();
    const spells      = [];

    for (const [level, levelSpells] of allData) {
      if (level > maxLevel || levelSpells.length === 0) continue;
      levelsSet.add(level);
      for (const spell of levelSpells) {
        if (spell.school && !schoolsMap.has(spell.school))
          schoolsMap.set(spell.school, spell.schoolLabel || spell.school);
      }
    }

    for (const [level, levelSpells] of allData) {
      if (level > maxLevel) continue;
      if (filterLevel !== null && filterLevel !== level) continue;
      for (const spell of levelSpells) {
        if (filterSchool && spell.school !== filterSchool) continue;
        const isCantrip  = level === 0;
        const isSelected = isCantrip
          ? selectedCantrips.includes(spell.uuid)
          : selectedSpells.includes(spell.uuid);
        spells.push({ ...spell, isSelected, isCantrip, duplicate: !isSelected && elsewhere.has(spell.name.toLowerCase()) });
      }
    }

    const levelPills = [...levelsSet].sort((a, b) => a - b).map(level => ({
      level,
      label: level === 0
        ? game.i18n.localize('am.spells.cantrip')
        : game.i18n.format('am.spells.level-n', { n: level }),
      active: filterLevel === level
    }));

    const schoolPills = [...schoolsMap.entries()]
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([key, label]) => ({ key, label, active: filterSchool === key }));

    return { spells, levelPills, schoolPills, levelAllActive: filterLevel === null, schoolAllActive: !filterSchool };
  }

  /** Nothing is submitted: see the form option. */
  static async formHandler() {}
}
