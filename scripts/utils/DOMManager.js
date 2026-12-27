import { AM } from '../am.js';
import { DocumentService } from './documentService.js';
import { EquipmentService } from './equipmentService.js';
import { ManeuverService } from './maneuverService.js';
import { SpellService } from './spellService.js';
import { GrantAbsorber } from './grantAbsorber.js';
import { LoreTableService } from './loreTableService.js';
import { LevelUpService } from './levelUpService.js';
import { grantLists, grantTypeOf } from './grantFormat.js';
import { HoverPanel } from './hoverPanel.js';
import { BuilderState } from './builderState.js';
import { BuilderEquipment } from './builderEquipment.js';

/**
 * The builder's page: what is wired to it after each draw, and what choosing a
 * heritage, a class and the rest of them loads.
 */
export class DOMManager {
  static #listeners  = [];
  static #descCache  = new Map(); // uuid → enriched HTML
  static #descShown  = new Map(); // which card each description panel shows, across renders

  /* ── wiring ───────────────────────────────────────────── */

  static initialize(form) {
    this.cleanup();
    const on = (el, type, fn) => { el.addEventListener(type, fn); this.#listeners.push({ el, type, fn }); };

    // The chosen card, when the cards are open over a choice already made
    for (const grid of form.querySelectorAll('.am-card-browser .am-card-grid[data-type]')) {
      const uuid = AM.SELECTED[grid.dataset.type]?.uuid;
      for (const card of grid.querySelectorAll('.am-card')) card.classList.toggle('am-card-selected', !!uuid && card.dataset.uuid === uuid);
    }

    // ── Card search inputs ────────────────────────────────
    for (const input of form.querySelectorAll('.am-card-search')) {
      on(input, 'input', () => {
        const q = input.value.toLowerCase().trim();
        const grid = form.querySelector(`.am-card-grid[data-type="${input.dataset.for}"]`);
        if (!grid) return;
        for (const card of grid.querySelectorAll('.am-card')) card.hidden = !!(q && !card.dataset.name.toLowerCase().includes(q));
      });
    }

    // ── Heritage Gift radio buttons ──────────────────────
    for (const radio of form.querySelectorAll('.am-gift-option')) {
      on(radio, 'change', () => {
        AM.SELECTED.heritageGift = { uuid: radio.dataset.uuid || '', name: radio.dataset.name || '' };
        this.updateTabIndicators(form);
      });
    }

    // ── Standard array uniqueness ────────────────────────
    const arrayDropdowns = [...form.querySelectorAll('.ability-dropdown')];
    if (arrayDropdowns.length) {
      // How many times each value may be used. A rolled pool can hold the same
      // number twice (4d6kh3 repeats often), so capacity is a count, not a flag.
      // Without data-ability-pool every value has capacity 1 — the standard array.
      const poolCsv = form.querySelector('.ability-container[data-ability-pool]')
        ?.dataset.abilityPool ?? '';
      const capacity = new Map();
      for (const raw of poolCsv.split(',')) {
        const v = raw.trim();
        if (v) capacity.set(v, (capacity.get(v) ?? 0) + 1);
      }

      const enforceUnique = () => {
        const used = new Map();
        for (const dd of arrayDropdowns) {
          if (!dd.value) continue;
          used.set(dd.value, (used.get(dd.value) ?? 0) + 1);
        }
        for (const dd of arrayDropdowns) {
          const current = dd.value;
          for (const opt of dd.options) {
            if (!opt.value) continue;
            const max   = capacity.get(opt.value) ?? 1;
            const taken = (used.get(opt.value) ?? 0) - (opt.value === current ? 1 : 0);
            opt.disabled = taken >= max;
          }
        }
      };
      for (const dd of arrayDropdowns) on(dd, 'change', enforceUnique);
      enforceUnique();
    }

    // ── Roll method selector ─────────────────────────────
    const rollMethodSel = form.querySelector('#roll-method');
    if (rollMethodSel) {
      on(rollMethodSel, 'change', async (e) => {
        await game.settings.set(AM.ID, 'diceRollingMethod', e.target.value);
        /* Scores of one method are not scores of another: three abilities at 10
           are fine bought and impossible from the array. */
        this.clearScores();
        AM.app?.render(false, { parts: ['abilities'] });
      });
    }

    // ── Token art link ───────────────────────────────────
    const linkChk = form.querySelector('#link-token-art');
    if (linkChk) {
      const row = form.querySelector('#token-art-row');
      const sync = () => { if (row) row.style.display = linkChk.checked ? 'none' : ''; };
      on(linkChk, 'change', sync);
      sync();
    }

    // ── Who the character is for: their colour, their pronouns ──
    const player = form.querySelector('#player-assignment');
    if (player) {
      on(player, 'change', () => {
        for (const k of ['player-color', 'player-pronouns', 'player-avatar']) delete BuilderState.fields[k];
        AM.app?.render(false, { parts: ['start'] });
      });
    }

    // ── Starting gold ────────────────────────────────────
    const gold = form.querySelector('#starting-wealth-amount');
    if (gold) {
      on(gold, 'input', () => {
        const n = parseInt(gold.value, 10);
        BuilderEquipment.picks.gold = Number.isFinite(n) && n >= 0 ? n : null;
        this.updateTabIndicators(form);
      });
    }

    // Right-click for the full description is bound once per window, in
    // A5eMancer._onFirstRender - not here, where every render re-bound it.

    // ── Inline card description hover ────────────────────
    // The text stays when the pointer leaves, so its links can be clicked - see hoverPanel.js
    form.querySelectorAll('.am-inline-card-grid').forEach((grid, i) => {
      const panel = grid.closest('.lu-section, fieldset')?.querySelector('.am-inline-description');
      if (!panel) return;
      const hintHtml = `<p class="am-hint am-inline-desc-hint">${game.i18n.localize('am.app.hover-for-description')}</p>`;
      if (!panel.innerHTML.trim()) panel.innerHTML = hintHtml;

      const where = `${grid.closest('[data-tab]')?.dataset.tab ?? ''}:${i}`;
      if (!this.#descShown.has(where)) this.#descShown.set(where, {});
      const off = HoverPanel.bind(grid, panel, {
        keyOf: HoverPanel.uuidOf,
        htmlOf: (uuid) => this.#descCache.get(uuid) ?? (async () => {
          const html = await DocumentService.getEnrichedDescription(uuid);
          const content = html || `<p class="am-hint">${game.i18n.localize('am.app.no-description')}</p>`;
          this.#descCache.set(uuid, content);
          return content;
        })(),
        memory: this.#descShown.get(where),
        has: HoverPanel.holds(grid)
      });
      this.#listeners.push({ type: '__cleanup', fn: off });
    });

    this.updateTabIndicators(form);
    this.updateAbilityIncreases(form);
  }

  static cleanup() {
    for (const { el, type, fn } of this.#listeners) {
      // '__cleanup' entries hold a teardown function rather than a listener
      try { type === '__cleanup' ? fn() : el.removeEventListener(type, fn); } catch {}
    }
    this.#listeners = [];
  }

  static clearScores() {
    for (const key of BuilderState.ABILITIES) delete BuilderState.fields[`abilities[${key}]`];
  }

  /* ── choosing an item ─────────────────────────────────── */

  /** Which choice of each kind is the last one made: loads finish out of order. */
  static #turn = {};

  static #cardOf(type, uuid) {
    for (const group of (AM.documents?.[type] ?? [])) {
      const doc = group.docs?.find(d => d.uuid === uuid);
      if (doc) return doc;
    }
    return null;
  }

  /**
   * Choose a heritage, culture, background, destiny or class, and load all that
   * comes with it. Returns when it is loaded and drawn, so what follows - the
   * randomiser, a restored draft - can go on from there instead of waiting a
   * guessed third of a second.
   *
   * @param {object} [opts]
   * @param {boolean} [opts.quiet]  load only; the caller draws the page
   * @returns {Promise<boolean>} false when a later choice overtook this one
   */
  static async select(type, uuid, { quiet = false } = {}) {
    if (!uuid) return false;
    const draw = (parts) => quiet ? null : AM.app?.render(false, { parts });

    // The same one again: back to it, with every pick made on it
    if (AM.SELECTED[type]?.uuid === uuid && AM.SELECTED[type].descriptionHtml !== undefined) {
      delete AM.SELECTED[type].browsing;
      await draw([type]);
      return true;
    }

    const turn = this.#turn[type] = (this.#turn[type] ?? 0) + 1;
    const current = () => this.#turn[type] === turn;
    const card = this.#cardOf(type, uuid);
    AM.SELECTED[type] = { value: '', id: '', uuid, name: card?.name ?? '', img: card?.img ?? '' };
    if (type === 'heritage') {
      // A gift taken from, or instead of, the old heritage's goes with it
      AM.mixedHeritage = { enabled: false, sourceUuid: '', sourceName: '', giftUuid: '', options: [] };
      AM.itemGrants.mixedGift = null;
      AM.SELECTED.heritageGift = { name: '', uuid: '' };
      AM.heritageGifts = [];
    }
    if (type === 'class') this.#clearClass();

    const [html] = await Promise.all([
      DocumentService.getEnrichedDescription(uuid),
      // Grants we can ask for ourselves, so a5e's window stays shut for this item
      this.loadItemGrants(type, uuid),
      type === 'heritage' ? this.#sizeFromHeritage(uuid).then(size => { if (current()) AM.heritageSize = size; }) : null,
      // Lore tables live in the description; the Biography step rolls them
      type === 'destiny' || type === 'background' ? this.#loadLore(type, uuid, current) : null,
      type === 'background' ? this.#loadBackgroundGear(uuid, current) : null,
      type === 'class' ? this.#loadClass(uuid, current) : null
    ]);
    if (!current()) return false;
    AM.SELECTED[type].descriptionHtml = html || `<p>${game.i18n.localize('am.app.no-description')}</p>`;

    // Gifts are the heritage's feature grants: asked here only when a5e has kept those
    if (type === 'heritage' && !AM.itemGrants?.heritage?.absorb) {
      const gifts = await EquipmentService.loadHeritageGifts(uuid);
      if (!current()) return false;
      AM.heritageGifts = gifts;
    }

    if (!quiet) BuilderState.dropRedundant();
    const also = {
      heritage: ['tabs', 'heritageGift', 'spells', 'biography'], culture: ['spells'],
      background: ['spells', 'equipment', 'biography'], destiny: ['biography'],
      class: ['tabs', 'maneuvers', 'spells', 'equipment']
    }[type] ?? [];
    await draw([type, ...also, 'footer']);
    return true;
  }

  /* ── what each kind loads ─────────────────────────────── */

  /**
   * The size a heritage sets, as a label.
   *
   * a5e hands size out as a trait grant with a fixed base and nothing to
   * choose — which is precisely the shape GrantAbsorber's picker model drops,
   * since a grant with no options is not a question to ask. So it is read
   * straight off the item here. Where it is a choice (a Human's), see sizeLabel.
   */
  static async #sizeFromHeritage(uuid) {
    try {
      const doc = await fromUuid(uuid);
      for (const grant of Object.values(doc?.system?.grants ?? {})) {
        if (grantTypeOf(grant) !== 'trait') continue;
        const traits = grantLists(grant, 'traits');
        if ((traits.traitType || grant?.traits?.traitType) !== 'size') continue;
        const key = traits.base[0];
        if (!key) continue;
        const label = CONFIG?.A5E?.actorSizes?.[key];
        return label ? (game.i18n.localize(label) || label) : key;
      }
    } catch (err) {
      AM.log(2, 'Could not read the size from the heritage:', err);
    }
    return '';
  }

  /** The size as it stands: set by the heritage, picked on its step, or still to pick there. */
  static sizeLabel() {
    const store = AM.itemGrants?.heritage;
    const model = store?.absorb ? store.grants.find(g => g.type === 'trait' && g.traitType === 'size') : null;
    if (!model?.options?.length) return AM.heritageSize ?? '';
    const picked = store.choices?.[model.id] ?? [];
    if (picked.length) return model.options.filter(o => picked.includes(o.key)).map(o => o.label).join(', ');
    return game.i18n.format('am.app.biography.size-choose', { list: model.options.map(o => o.label).join(' / ') });
  }

  /**
   * The roll tables of a destiny or background. What was rolled on the old
   * one's goes with it; words of the player's own stay, on the new one's table
   * of the same heading.
   */
  static async #loadLore(type, uuid, current) {
    const tables = await LoreTableService.load(uuid, type);
    if (!current()) return;
    const own = new Map();
    for (const t of AM.loreTables?.[type] ?? []) {
      const field = `lore[${t.key}]`;
      const text = BuilderState.fields[field];
      if (text && text !== AM.loreRolls[t.key]) own.set(t.heading, text);
      delete BuilderState.fields[field];
      delete AM.loreRolls[t.key];
    }
    AM.loreTables[type] = tables;
    for (const t of tables) if (own.has(t.heading)) BuilderState.fields[`lore[${t.key}]`] = own.get(t.heading);
  }

  static async #loadBackgroundGear(uuid, current) {
    const gear = await EquipmentService.loadStartingEquipment(uuid, 'background');
    if (!current()) return;
    (AM.equipmentData ??= {}).background = gear;
    BuilderEquipment.reset('background');
  }

  /** What was gathered for the class before: its picks would go to an archetype never taken. */
  static #clearClass() {
    AM.archetypes            = { level: 0, options: [], uuid: null };
    AM.archetypeManeuverInfo = null;
    AM.itemGrants.archetype  = null;
    AM.creationManeuvers = null;
    AM.creationSpells    = null;
    AM.allManeuversData  = null;
    AM.allSpellsData     = null;
    AM.maneuverFilter    = { tradition: null };
    AM.spellFilter       = { level: null, school: null };
    AM.hpChoice          = { method: 'max', value: 0 };
  }

  static async #loadClass(uuid, current) {
    const [gear, wealth, classItem] = await Promise.all([
      EquipmentService.loadStartingEquipment(uuid, 'class'),
      EquipmentService.getStartingWealthFormula(uuid),
      fromUuid(uuid).catch(() => null),
    ]);
    if (!current()) return;
    AM.equipmentData ??= {};
    AM.equipmentData.class = gear;
    AM.equipmentData.wealthFormula = wealth;
    BuilderEquipment.reset('class');
    await SpellService.loadClassSpellInfo(uuid);
    if (!current()) return;

    /* The class NAME, which the spell and maneuver steps look their tables up
       by. An empty one applies no class filter at all: that is how a cleric's
       spell step once offered every spell in every compendium. */
    if (classItem) {
      AM.SELECTED.class.name = classItem.name ?? AM.SELECTED.class.name;
      /* a5e keeps the hit die at system.hp.hitDiceSize, as a NUMBER. Old names
         kept as fallbacks in case a homebrew class carries them. */
      const size = classItem.system?.hp?.hitDiceSize
        ?? classItem.system?.hitDice
        ?? classItem.system?.hitDie
        ?? '';
      AM.SELECTED.class.hitDie = typeof size === 'number' && size > 0
        ? `d${size}`
        : String(size || '');
      try {
        // Some classes pick their archetype at 1st level — the cleric's Divine
        // Domain is the one everybody notices. `archetypeLevel` is the class
        // item's own field, so this asks the class rather than keeping a list.
        const level = LevelUpService.archetypeLevelOf(classItem);
        const options = level === 1 ? await LevelUpService.getArchetypesForClass(classItem) : [];
        if (!current()) return;
        AM.archetypes = { level, options, uuid: null };
      } catch (err) {
        AM.log(2, 'Could not read the class for its archetype level:', err);
      }
    }

    // Loaded behind the page; each step is drawn again when its own arrives
    ManeuverService.loadAllManeuvers().then(data => {
      if (!current()) return;
      AM.allManeuversData = data;
      AM.app?.render(false, { parts: ['maneuvers'] });
    }).catch(err => AM.log(1, 'The maneuvers could not be loaded:', err));
    this.loadClassSpells().then(done => { if (done && current()) AM.app?.render(false, { parts: ['spells'] }); });
  }

  static #spellLoad = 0;

  /**
   * The class's spell list, with whatever the features chosen so far add to it.
   *
   * A warlock's patron list is chosen on the class step, after the class's own
   * list was loaded, and the builder has no actor for SpellService to read an
   * expanded list from. The class's and the archetype's chosen features stand in
   * for one. Rare spells are left out: a5e lets none be chosen "when selecting
   * new spells at character creation".
   *
   * @returns {Promise<boolean>} whether this load is the one that counts
   */
  static async loadClassSpells() {
    const className = AM.SELECTED.class?.name ?? '';
    // No name means the class could not be read; an unfiltered list is never
    // the right answer to that, so nothing is offered until it can be.
    if (!className) return false;
    const mine = ++this.#spellLoad;
    try {
      const { ProseSpells } = await import('./proseSpells.js');
      const docs = [];
      for (const type of ['class', 'archetype']) {
        const store = AM.itemGrants?.[type];
        if (store?.absorb) docs.push(...await ProseSpells.docsFromGrantModels(store.features, store.choices));
      }
      if (mine !== this.#spellLoad) return false;
      /* The set is static and the level-up and spell windows fill it from the
         character they last opened: gathered anew each time, or a warlock's
         patron spells stay admitted for the next character built here. */
      await SpellService.collectExpandedLists(docs);
      const data = await SpellService.loadSpells(className, SpellService.getClassSpellInfo(className)?.maxLevel ?? 1);
      if (mine !== this.#spellLoad) return false;
      AM.allSpellsData = SpellService.withoutRare(data);
      return true;
    } catch (err) {
      AM.log(1, 'The spell list could not be loaded:', err);
      return false;
    }
  }

  /* ── grants ───────────────────────────────────────────── */

  /**
   * Work out whether the builder can ask for this item's grants itself. When it
   * can, the item is later created with `noGrant: true` and a5e's window never
   * opens for it — that is how five sequential pop-ups become none.
   *
   * The class carries three things that are not grants at all — level hit points,
   * the spellcasting ability and the spell book — so absorbing it also means
   * running GrantAbsorber.applyClassTail afterwards.
   */
  static async loadItemGrants(type, uuid) {
    AM.itemGrants[type] = null;
    if (!AM.deferToSystemGrants) return;   // GM chose to keep our old pickers
    // A slower load of a card left behind must not put its grants under the new one
    const wanted = () => {
      const now = { archetype: AM.archetypes?.uuid, mixedGift: AM.mixedHeritage?.giftUuid }[type] ?? AM.SELECTED?.[type]?.uuid;
      return !now || now === uuid;
    };
    try {
      const doc = await fromUuid(uuid);
      if (!doc) return;
      // Creation is always 1st level, for both the character and the class
      const lv = { charLevel: 1, clsLevel: 1 };
      if (!await GrantAbsorber.canAbsorb(doc, lv)) {
        AM.log(3, `${type} ${doc.name}: grants left to a5e (unsupported grant present)`);
        return;
      }
      // The whole tree, not just the top level: a5e nests the choices that matter
      // inside the features an item grants, and asking only the top level meant
      // every one of those silently took its base set.
      const tree = await GrantAbsorber.describeTree(doc, lv);
      const store = {
        absorb:   true,
        uuid,                      // kept so the tree can be rebuilt on a change
        grants:   tree.grants,
        features: tree.features,
        fixedAbilities: tree.fixedAbilities ?? [],
        fixed:    tree.fixed ?? [],
        choices:  {}
      };
      if (type === 'class') {
        // Offer the ability only when the class actually leaves it open
        const opts = doc.system?.spellcasting?.ability?.options ?? [];
        store.spellcastingOptions = [...opts];
        store.spellcastingAbility = opts[0] ?? doc.system?.spellcasting?.ability?.base ?? '';
      }
      if (wanted()) AM.itemGrants[type] = store;
    } catch (err) {
      AM.log(2, `Could not read ${type} grants:`, err);
    }
  }

  /**
   * Rebuild an origin's grant tree against the choices made so far.
   *
   * The tree depends on those choices: a gift's own contents only belong in it
   * once the gift is taken. Picking one therefore changes what there is to show,
   * so the tree is described again rather than filtered — the sub-grants of the
   * newly chosen option have to be read from its document, and they were never
   * fetched while it was unchosen.
   */
  static async refreshItemGrants(type) {
    const store = AM.itemGrants?.[type];
    if (!store?.absorb || !store.uuid) return;
    try {
      const doc = await fromUuid(store.uuid);
      if (!doc) return;
      const lv = { charLevel: 1, clsLevel: 1 };
      const tree = await GrantAbsorber.describeTree(doc, lv, { choices: store.choices ?? {} });
      store.grants   = tree.grants;
      store.features = tree.features;
      store.fixedAbilities = tree.fixedAbilities ?? [];
      store.fixed          = tree.fixed ?? [];

      // A choice that no longer has a row — its parent option was deselected —
      // must not stay in the answers, or it would be applied for a gift the
      // character does not have.
      const live = new Set([...tree.grants, ...tree.features].map(g => g.id));
      for (const id of Object.keys(store.choices ?? {})) {
        if (!live.has(id)) delete store.choices[id];
      }
    } catch (err) {
      AM.log(2, `Could not rebuild ${type} grants:`, err);
    }
  }

  /**
   * Take an archetype at 1st level, or none, with its text and its grants.
   * The cards are a name and a picture, which is not enough to choose between
   * seventeen Divine Domains; its description lists what it gives.
   */
  static async chooseArchetype(uuid) {
    const arch = AM.archetypes;
    arch.uuid = uuid || null;
    arch.descriptionHtml = '';
    AM.itemGrants.archetype = null;
    if (arch.uuid) {
      const [html] = await Promise.all([
        DocumentService.getEnrichedDescription(uuid).catch(() => ''),
        this.loadItemGrants('archetype', uuid)
      ]);
      if (AM.archetypes !== arch || arch.uuid !== uuid) return;
      arch.descriptionHtml = html;
    }
    await ManeuverService.refreshCreationArchetype();
    await this.loadClassSpells();
  }

  /**
   * The gift options of a heritage other than the one chosen.
   *
   * a5e: "With your Narrator's approval, you can choose a heritage gift from a
   * heritage other than the one you originally chose" — only the gift. Traits,
   * size and speed stay with the heritage itself, so nothing else is touched.
   */
  static async loadMixedHeritageGifts() {
    const mix = AM.mixedHeritage;
    mix.options = [];
    if (!mix.enabled || !mix.sourceUuid) return;

    try {
      const doc = await fromUuid(mix.sourceUuid);
      if (!doc) return;
      mix.sourceName = doc.name;

      // Creation is 1st level, which is what separates Gifts from Paragon Gifts
      const lv = { charLevel: 1, clsLevel: 1 };
      const features = await GrantAbsorber.describeFeatures(doc, lv);
      const gift = features.find(f => GrantAbsorber.isGiftGrant(f));
      mix.options = gift?.options ?? [];

      // A gift from the old source is not on the new one's list
      if (!mix.options.some(o => o.key === mix.giftUuid)) await this.chooseMixedGift('');
      AM.log(3, `Mixed heritage: ${mix.options.length} gift(s) offered from ${doc.name}`);
    } catch (err) {
      AM.log(2, 'Could not read the other heritage\'s gifts:', err);
    }
  }

  /** The gift taken from the other heritage, and what it asks in its turn. */
  static async chooseMixedGift(uuid) {
    AM.mixedHeritage.giftUuid = uuid || '';
    AM.itemGrants.mixedGift = null;
    if (uuid) await this.loadItemGrants('mixedGift', uuid);
  }

  /* ── the draft ────────────────────────────────────────── */

  /**
   * Put a saved draft back: the items chosen, then the picks made on them.
   * Drawn by the caller, once.
   */
  static async restore(draft) {
    if (!draft || typeof draft !== 'object') return;
    if (draft.version !== 2) draft = this.#oldDraft(draft);
    AM.builderFields = { ...(draft.fields ?? {}) };

    await Promise.all(BuilderState.ORIGINS.map(async (type) => {
      const uuid = draft.selected?.[type]?.uuid;
      if (!uuid) return;
      let there = null;
      try { there = await fromUuid(uuid); } catch { there = null; }
      if (there) await this.select(type, uuid, { quiet: true });
      else AM.log(2, `The ${type} of the saved draft is gone: ${uuid}`);
    }));

    const picksOf = async (type) => {
      const saved = draft.choices?.[type], store = AM.itemGrants?.[type];
      if (!saved || !store?.absorb) return;
      store.choices = foundry.utils.deepClone(saved.picks ?? {});
      if (saved.casting && store.spellcastingOptions?.includes(saved.casting)) store.spellcastingAbility = saved.casting;
      await this.refreshItemGrants(type);
      /* An option the item no longer has: a5e's packs move on between two evenings */
      for (const g of [...store.grants, ...store.features]) {
        const known = store.choices[g.id]?.filter(k => g.options.some(o => o.key === k));
        if (known && known.length !== store.choices[g.id].length) store.choices[g.id] = known;
      }
    };
    for (const type of BuilderState.ORIGINS) await picksOf(type);

    if (draft.archetype && AM.archetypes.options.some(a => a.uuid === draft.archetype)) {
      await this.chooseArchetype(draft.archetype);
      await picksOf('archetype');
      await ManeuverService.refreshCreationArchetype();
    }
    if (draft.mixed?.enabled && AM.itemGrants?.heritage?.absorb) {
      Object.assign(AM.mixedHeritage, { enabled: true, sourceUuid: draft.mixed.sourceUuid ?? '', giftUuid: draft.mixed.giftUuid ?? '' });
      await this.loadMixedHeritageGifts();
      if (AM.mixedHeritage.giftUuid) { await this.chooseMixedGift(AM.mixedHeritage.giftUuid); await picksOf('mixedGift'); }
    }
    if (AM.heritageGifts.some(g => g.uuid === draft.gift?.uuid)) AM.SELECTED.heritageGift = { ...draft.gift };
    if (AM.SELECTED.class?.uuid) {
      if (draft.maneuvers) AM.creationManeuvers = draft.maneuvers;
      if (draft.spells)    AM.creationSpells    = draft.spells;
      if (draft.hp)        AM.hpChoice          = draft.hp;
      await this.loadClassSpells();
    }
    BuilderState.syncTwice();
    await picksOf('twice');
    AM.creationBonusSpells = draft.bonusSpells ?? {};
    AM.rolledPool     = draft.pool ?? null;
    AM.loreRolls      = draft.lore ?? {};
    if (draft.equipment) AM.equipmentPicks = draft.equipment;
  }

  /** A draft of 2.99.9 and before: the form's fields, the choices among them by "id (pack) [uuid]". */
  static #oldDraft(saved) {
    const draft = { version: 2, selected: {}, fields: {} };
    for (const [key, value] of Object.entries(saved)) {
      const uuid = BuilderState.ORIGINS.includes(key) ? /\[([^\]]+)\]/.exec(String(value))?.[1] : null;
      if (uuid) draft.selected[key] = { uuid };
      else if (typeof value === 'string' && value && !/Uuid|EquipmentChoice|^hp|^startingWealth$|^player/.test(key)) draft.fields[key] = value;
    }
    return draft;
  }

  /* ── indicators ───────────────────────────────────────── */

  /**
   * "+1" under each ability the chosen background, feats and features raise,
   * with where it comes from on hover.
   */
  static updateAbilityIncreases(form) {
    let increases = {};
    try { increases = AM.app?.constructor?.originAbilityIncreases?.() ?? {}; }
    catch (err) { AM.log(2, 'Ability increases could not be read:', err); }
    for (const el of form?.querySelectorAll('.am-ability-increase[data-ability]') ?? []) {
      const inc = increases[el.dataset.ability];
      el.textContent = inc ? `+${inc.bonus}` : '';
      if (inc) el.dataset.tooltip = inc.sources.join('; ');
      else delete el.dataset.tooltip;
    }
  }

  /**
   * The mark beside each step: how much is still to choose there, a check when
   * nothing is, and nothing at all for a step not opened yet or one with
   * nothing in it to choose. They used to say only whether the item itself was
   * chosen, so a class with six open choices was marked done.
   */
  static updateTabIndicators(form) {
    if (!form) return;
    const owed = new Map();
    for (const p of BuilderState.pending()) owed.set(p.tab, (owed.get(p.tab) ?? 0) + p.n);
    const seen = AM.app?.visited ?? new Set();
    let done = 0, steps = 0;
    for (const link of form.querySelectorAll('.am-app-nav a.item[data-tab]')) {
      const id = link.dataset.tab;
      const applies = BuilderState.applies(id);
      const n = owed.get(id) ?? 0;
      const chosen = BuilderState.ORIGINS.includes(id) && !!AM.SELECTED[id]?.uuid;
      const waits = ['maneuvers', 'spells', 'equipment'].includes(id) && !AM.SELECTED.class?.uuid;
      const state = !applies ? 'na'
        : id === 'finalize' || id === 'biography' || waits ? ''
        : n ? (seen.has(id) || seen.has('finalize') || chosen ? 'todo' : '')
        : 'done';
      for (const s of ['na', 'todo', 'done']) link.classList.toggle(`am-step-${s}`, s === state);
      // The biography is free text and the review only shows: neither is ever "done"
      if (applies && id !== 'finalize' && id !== 'biography') { steps++; if (state === 'done') done++; }
      const dot = link.querySelector('.am-step-dot');
      if (dot) dot.textContent = state === 'todo' ? String(n) : '';
      const tip = state === 'na' ? game.i18n.localize('am.app.nav.nothing-here')
        : state === 'todo' ? game.i18n.format('am.app.nav.left', { n }) : '';
      if (tip) link.dataset.tooltip = tip; else delete link.dataset.tooltip;
    }
    const progress = form.querySelector('.am-progress');
    if (progress && steps) {
      progress.style.setProperty('--am-steps-done', String(Math.round(done / steps * 100)));
      const count = progress.querySelector('.am-progress-count');
      if (count) count.textContent = `${done} / ${steps}`;
    }
    form.querySelector('#character-name')?.classList.toggle('am-input-missing',
      seen.has('finalize') && !String(BuilderState.fields['character-name'] ?? '').trim());
  }
}
