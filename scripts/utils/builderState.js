import { AM } from '../am.js';
import { BuilderEquipment } from './builderEquipment.js';
import { GrantAbsorber } from './grantAbsorber.js';
import { ManeuverService } from './maneuverService.js';
import { ProficiencyLedger } from './proficiencyLedger.js';

/**
 * What the character builder holds, in one place: the order of its steps, what
 * is still to be chosen, and the draft it keeps.
 *
 * Each of these used to be worked out where it was needed, from whatever the
 * page happened to show. So a step was green with its skills unpicked and its
 * archetype not chosen, the Next button aimed at a step that was not there, the
 * review said nothing of either, and "save for later" kept the ten form fields
 * and lost every choice (all found 2026-12-24).
 */
export class BuilderState {

  static GROUP = 'a5e-mancer-tabs';

  static ORIGINS = ['heritage', 'culture', 'background', 'destiny', 'class'];

  static ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

  static #ORDER = ['start', 'heritage', 'heritageGift', 'culture', 'background', 'destiny', 'class',
                   'abilities', 'maneuvers', 'spells', 'equipment', 'biography', 'finalize'];

  /* ── the steps ────────────────────────────────────────── */

  /**
   * The steps on the list. The gift has a step of its own only when a5e asks
   * for the heritage's grants: otherwise the Heritage step asks for the gift.
   */
  static steps() {
    const gift = !!AM.SELECTED.heritage?.uuid && !AM.itemGrants?.heritage?.absorb;
    return this.#ORDER.filter(id => id !== 'heritageGift' || gift);
  }

  /** Has this step anything in it for the character so far? */
  static applies(step) {
    if (!AM.SELECTED.class?.uuid) return true;            // not known yet
    if (step === 'maneuvers') return !!ManeuverService.creationInfo(AM.SELECTED.class.name ?? '');
    if (step === 'spells')    return !!this.quota() || (AM.builderSpellChoices?.length ?? 0) > 0;
    return true;
  }

  /** The step before or after, over the ones with nothing in them. */
  static neighbour(step, by) {
    const list = this.steps();
    let i = list.indexOf(step);
    if (i < 0) return null;
    do { i += by; } while (list[i] && !this.applies(list[i]));
    return list[i] ?? null;
  }

  static quota() {
    try { return AM.app?.constructor?.spellQuota?.(AM.SELECTED.class?.name ?? '') ?? null; }
    catch { return null; }
  }

  /* ── the typed fields ─────────────────────────────────── */

  /**
   * Everything typed or set in the window, by field name. A step is redrawn
   * whenever a choice touches it, and a redrawn step is a new page with empty
   * fields: changing the destiny used to wipe the whole biography.
   */
  static get fields() { return (AM.builderFields ??= {}); }

  static remember(el) {
    // Bought scores live in hidden fields: the one kind of hidden field that is an answer
    if (!el?.name || el.type === 'file' || (el.type === 'hidden' && !el.name.startsWith('abilities['))) return;
    this.fields[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }

  /** Put the remembered values into a step just drawn. */
  static refill(root) {
    for (const el of root?.querySelectorAll?.('[name]') ?? []) {
      if (el.type === 'hidden' || !(el.name in this.fields)) continue;
      const value = this.fields[el.name];
      if (el.type === 'checkbox') el.checked = !!value;
      else if (el.tagName === 'SELECT') {
        if (value === '' || [...el.options].some(o => o.value === String(value))) el.value = value;
      } else el.value = value;
    }
  }

  /** The scores, null where none is set yet. */
  static scores() {
    const out = {};
    for (const key of this.ABILITIES) {
      const el = AM.app?.element?.querySelector?.(`[name="abilities[${key}]"]`);
      const n = parseInt(el?.value ?? this.fields[`abilities[${key}]`], 10);
      out[key] = Number.isFinite(n) ? n : null;
    }
    return out;
  }

  /** What creation reads: the fields, and the scores as they stand on the page. */
  static formData() {
    const fd = { ...this.fields };
    for (const el of AM.app?.element?.querySelectorAll?.('[name]') ?? []) {
      if (el.type === 'checkbox') fd[el.name] = el.checked;
      else if (el.value !== '' || !(el.name in fd)) fd[el.name] = el.value;
    }
    return fd;
  }

  /* ── what is still to choose ──────────────────────────── */

  /** How many picks a grant still waits for: never more than there is to gain. */
  static owed(type, model, choices) {
    if (!model?.total || !(model.options?.length) || model.grant?.optional) return 0;
    const picked = choices?.[model.id] ?? [];
    const held = ProficiencyLedger.held(null, model, { type, id: model.id });
    const open = model.options.filter(o => !picked.includes(o.key) && !held.has(o.key)).length;
    return Math.max(0, Math.min(model.total - picked.length, open));
  }

  /**
   * Everything not chosen yet, by step, in the order of the steps.
   * @returns {{tab: string, text: string, n: number}[]}
   */
  static pending() {
    const out = [];
    const L = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
    const add = (tab, text, n = 1) => { if (n > 0) out.push({ tab, text, n }); };

    if (!String(this.fields['character-name'] ?? '').trim()) add('start', L('am.todo.name'));

    const mix = AM.mixedHeritage;
    const grants = (type, tab) => {
      const store = AM.itemGrants?.[type];
      if (!store?.absorb) return;
      const elsewhere = type === 'class' ? this.traditionGrant()?.id : null;                 // asked on the Maneuvers step
      for (const g of [...(store.grants ?? []), ...(store.features ?? [])]) {
        if (g.id === elsewhere) continue;
        if (type === 'heritage' && mix?.enabled && GrantAbsorber.isGiftGrant(g)) continue;   // the gift comes from elsewhere
        const n = this.owed(type, g, store.choices);
        /* The feature that asks, beside the label: half of a5e's grants are
           called "Skill Proficiencies", and three of those say nothing apart. */
        const from = g.source && g.source !== AM.SELECTED[type]?.name && g.source !== g.label ? `${g.source}: ${g.label}` : g.label;
        add(tab, L('am.todo.grant', { n, label: from }), n);
      }
    };

    grants('twice', 'background');
    for (const type of this.ORIGINS) {
      if (!AM.SELECTED[type]?.uuid) { add(type, L(`am.todo.${type}`)); continue; }
      grants(type, type);
      if (type === 'heritage') {
        if (AM.itemGrants?.heritage?.absorb) {
          if (mix?.enabled && !mix.giftUuid) add('heritage', L('am.todo.gift'));
        } else if (AM.heritageGifts?.length && !AM.SELECTED.heritageGift?.uuid) add('heritageGift', L('am.todo.gift'));
      }
      if (type === 'class') {
        if (AM.archetypes?.level === 1 && AM.archetypes.options.length) {
          if (!AM.archetypes.uuid) add('class', L('am.todo.archetype'));
          else grants('archetype', 'class');
        }
        if (AM.hpChoice?.method === 'roll' && !AM.hpChoice.value) add('class', L('am.todo.hp'));
      }
    }

    const scores = Object.values(this.scores());
    const unset = scores.filter(v => v === null).length;
    add('abilities', L('am.todo.scores', { n: unset }), unset);
    if (!unset) {
      const left = this.pointsLeft(scores);
      add('abilities', L('am.todo.points', { n: left }), left > 0 ? 1 : 0);
    }

    if (AM.SELECTED.class?.uuid) {
      const info = ManeuverService.creationInfo(AM.SELECTED.class.name ?? '');
      if (info) {
        const n = (info.maneuversKnown ?? 0) - (AM.creationManeuvers?.uuids?.length ?? 0);
        add('maneuvers', L('am.todo.maneuvers', { n }), n);
        const t = (info.traditions ?? 0) - (AM.creationManeuvers?.traditions?.length ?? 0);
        add('maneuvers', L('am.todo.traditions', { n: t }), t);
      }
      const quota = this.quota();
      if (quota) {
        const c = (quota.cantrips ?? 0) - (AM.creationSpells?.cantrips?.length ?? 0);
        add('spells', L('am.todo.cantrips', { n: c }), c);
        const s = Math.max(0, quota.spellsKnown ?? 0) - (AM.creationSpells?.spells?.length ?? 0);
        add('spells', L('am.todo.spells', { n: s }), s);
        // Fewer can be prepared since: the score they came from was changed after they were picked
        if ((quota.spellsKnown ?? 0) > 0) add('spells', L('am.todo.spells-over', { n: -s }), -s);
      }
    }
    for (const c of AM.builderSpellChoices ?? []) {
      const n = c.count - (AM.creationBonusSpells?.[c.key]?.length ?? 0);
      add('spells', L('am.todo.grant', { n, label: c.source }), n);
    }

    add('equipment', L('am.todo.class-set'), BuilderEquipment.pending('class'));
    const bg = BuilderEquipment.pending('background');
    add('equipment', L('am.todo.background-gear', { n: bg }), bg);
    const budget = BuilderEquipment.budget();
    if (budget.dice && budget.start === null && BuilderEquipment.picks.gold === null) add('equipment', L('am.todo.gold'));
    return out;
  }

  /** Points not spent, when the scores are bought. */
  static pointsLeft(scores = Object.values(this.scores())) {
    const roller = AM.app?.constructor?.roller;
    if (!roller || roller.getDiceRollingMethod() !== 'pointBuy') return 0;
    return roller.getTotalPoints() - roller.calculateTotalPointsSpent(scores.map(v => v ?? AM.ABILITY_SCORES.MIN));
  }

  /* ── combat traditions ───────────────────────────────── */

  /**
   * The class's own grant of combat traditions, when the Maneuvers step asks
   * for them. a5e keeps it in the feature that brings the maneuvers, so it was
   * asked on the Class step and again beside the maneuvers, and whatever the
   * two answers were, the fighter got both: four traditions where the class
   * gives two (2026-12-24). The Maneuvers step asks; this is where it is written.
   */
  static traditionGrant() {
    const store = AM.itemGrants?.class;
    if (!store?.absorb || !(ManeuverService.creationInfo(AM.SELECTED.class?.name ?? '')?.traditions > 0)) return null;
    return [...(store.grants ?? [])].find(g => g.options?.length
      && ['proficiency:tradition', 'trait:maneuverTraditions'].includes(ProficiencyLedger.kindOf(g))) ?? null;
  }

  static syncTraditions() {
    const model = this.traditionGrant();
    if (!model) return;
    const open = new Set(model.options.map(o => o.key));
    AM.itemGrants.class.choices[model.id] = (AM.creationManeuvers?.traditions ?? []).filter(t => open.has(t)).slice(0, model.total);
  }

  /* ── the same proficiency from two sides ─────────────── */

  /**
   * a5e: "If your character would gain the same proficiency from multiple areas,
   * such as a heritage or cultural trait or class feature, they may instead
   * choose a new proficiency of the same type (skill or tool)." Neither a5e nor
   * the builder said so, and the second one was simply gone.
   *
   * Kept as one more source of grants, so its picks are drawn, counted, compared
   * and saved as all the others are. Only what comes unasked is counted: a pick
   * of something given is taken back by dropRedundant.
   */
  static syncTwice() {
    this.syncTraditions();
    const was = AM.itemGrants?.twice?.choices ?? {};
    const nameOf = (t) => t === 'archetype' ? AM.archetypes?.options?.find(a => a.uuid === AM.archetypes.uuid)?.name
      : t === 'mixedGift' ? AM.mixedHeritage?.sourceName : AM.SELECTED[t]?.name;
    const grants = [], choices = {};
    for (const kind of ['skill', 'tool']) {
      const from = new Map();
      for (const [t, store] of Object.entries(AM.itemGrants ?? {})) {
        if (!store?.absorb || t === 'twice') continue;
        for (const g of [...(store.grants ?? []), ...(store.fixed ?? [])]) {
          if (ProficiencyLedger.kindOf(g) !== `proficiency:${kind}` || ProficiencyLedger.upgrades(g)) continue;
          (g.base ?? []).forEach((key, i) => {
            if (!from.has(key)) from.set(key, { label: g.baseLabels?.[i] ?? key, areas: new Set() });
            from.get(key).areas.add(nameOf(t) || t);
          });
        }
      }
      const twice = [...from.values()].filter(f => f.areas.size > 1);
      const total = twice.reduce((n, f) => n + f.areas.size - 1, 0);
      if (!total) continue;
      const id = `twice:${kind}`;
      grants.push({
        id, type: 'proficiency', proficiencyType: kind, grant: { type: 'proficiency', optional: false }, source: '',
        label: game.i18n.format(`am.grants.twice-${kind}`, { list: twice.map(f => `${f.label} (${[...f.areas].join(', ')})`).join('; ') }),
        total, base: [], baseLabels: [], options: GrantAbsorber.proficiencyOptions(kind)
      });
      if (was[id]?.length) choices[id] = was[id].slice(0, total);
    }
    if (grants.length) AM.itemGrants.twice = { absorb: true, grants, features: [], fixed: [], fixedAbilities: [], choices };
    else delete AM.itemGrants.twice;
  }

  /** The picks made for the doubled ones, written the way a5e writes a proficiency. */
  static twiceUpdate(actor) {
    const out = {}, picks = AM.itemGrants?.twice?.choices ?? {};
    for (const key of picks['twice:skill'] ?? []) out[`system.skills.${key}.proficient`] = 1;
    const tools = picks['twice:tool'] ?? [];
    if (tools.length) out['system.proficiencies.tools'] = [...new Set([...(actor.system?.proficiencies?.tools ?? []), ...tools])];
    return out;
  }

  /* ── picks another choice has made pointless ──────────── */

  /**
   * Take back the picks something else now gives for good. Pick Religion from
   * the heritage and take the Acolyte background after it, and the pick bought
   * nothing: the skill comes with the background. The ledger stops that only in
   * the other order.
   * @returns {string[]} what was taken back, for the notice
   */
  static dropRedundant() {
    this.syncTwice();
    const gone = [];
    for (const [type, store] of Object.entries(AM.itemGrants ?? {})) {
      if (!store?.absorb) continue;
      for (const g of [...(store.grants ?? []), ...(store.features ?? [])]) {
        const picked = store.choices?.[g.id];
        if (!picked?.length) continue;
        const given = ProficiencyLedger.given(g, { type, id: g.id });
        const keep = picked.filter(key => !given.has(key));
        if (keep.length === picked.length) continue;
        for (const key of picked) if (given.has(key)) gone.push(g.options?.find(o => o.key === key)?.label ?? key);
        store.choices[g.id] = keep;
      }
    }
    if (gone.length) ui.notifications.info(game.i18n.format('am.todo.now-given', { list: gone.join(', ') }));
    return gone;
  }

  /* ── the draft ────────────────────────────────────────── */

  /** Is there anything here worth keeping? */
  static get touched() {
    return this.ORIGINS.some(t => AM.SELECTED[t]?.uuid)
      || Object.entries(this.fields).some(([k, v]) => k !== 'player' && typeof v === 'string' && v.trim() !== '');
  }

  static snapshot() {
    const pick = (o, keys) => Object.fromEntries(keys.filter(k => o?.[k]).map(k => [k, o[k]]));
    const selected = {}, choices = {};
    for (const type of this.ORIGINS) {
      if (!AM.SELECTED[type]?.uuid) continue;
      selected[type] = pick(AM.SELECTED[type], ['uuid', 'name']);
    }
    for (const [type, store] of Object.entries(AM.itemGrants ?? {})) {
      if (store?.absorb) choices[type] = { picks: store.choices ?? {}, casting: store.spellcastingAbility ?? '' };
    }
    return foundry.utils.deepClone({
      version: 2, selected, choices, fields: this.fields,
      gift: pick(AM.SELECTED.heritageGift, ['uuid', 'name']),
      archetype: AM.archetypes?.uuid ?? null,
      mixed: pick(AM.mixedHeritage, ['enabled', 'sourceUuid', 'giftUuid']),
      maneuvers: AM.creationManeuvers, spells: AM.creationSpells, bonusSpells: AM.creationBonusSpells ?? {},
      hp: AM.hpChoice, equipment: AM.equipmentPicks ?? null, pool: AM.rolledPool, lore: AM.loreRolls ?? {}
    });
  }

  /** An empty builder. */
  static reset() {
    for (const type of this.ORIGINS) AM.SELECTED[type] = { value: '', id: '', uuid: '' };
    AM.SELECTED.heritageGift = { name: '', uuid: '' };
    AM.builderFields       = {};
    AM.builderSpellChoices = [];
    AM.heritageGifts       = [];
    AM.heritageSize        = '';
    AM.equipmentData       = null;
    AM.equipmentPicks      = null;
    AM.creationManeuvers   = null;
    AM.creationSpells      = null;
    AM.creationBonusSpells = {};
    AM.archetypeManeuverInfo = null;
    AM.allManeuversData    = null;
    AM.allSpellsData       = null;
    AM.maneuverFilter      = { tradition: null };
    AM.spellFilter         = { level: null, school: null };
    AM.hpChoice            = { method: 'max', value: 0 };
    AM.rolledPool          = null;
    AM.itemGrants          = {};
    AM.mixedHeritage       = { enabled: false, sourceUuid: '', sourceName: '', giftUuid: '', options: [] };
    AM.archetypes          = { level: 0, options: [], uuid: null };
    AM.loreTables          = {};
    AM.loreRolls           = {};
  }
}
