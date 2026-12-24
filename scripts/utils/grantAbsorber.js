import { AM } from '../am.js';
import { applyItemIcon } from '../data/a5eIcons.js';
import { PackFilter } from './packFilter.js';
import { FeatureAutomation } from './featureAutomation.js';
import { SiteText } from './siteText.js';
import { GrantPools } from './grantPools.js';

/**
 * Lets the builder ask for an item's grant choices itself, so a5e does not have to
 * open its own window for them.
 *
 * The apply step deliberately does NOT reimplement a5e's writes. Every grant object
 * exposes `getApplyData(actor, selection)`, which returns exactly the update a5e
 * would perform — including the `system.grants.<id>` bookkeeping record that makes
 * the grant removable later. We only supply the selection and skip the dialog by
 * creating the item with `{ noGrant: true }`.
 *
 * Coverage comes from two more methods on the same objects: `requiresConfig()`
 * says whether a grant has anything to ask, and `getSelectionComponentProps()`
 * returns { base, choices, count } in one shape for every grant type — the same
 * shape a5e's dialog renders from. So a grant either asks nothing and is applied
 * straight out, or asks something we can list. Anything that fails both tests
 * hands the whole item back to a5e — see #isSupported and canAbsorb.
 */
export class GrantAbsorber {

  /* ── a5e 1.4 ──────────────────────────────────────────────
     a5e 1.4.0 rewrote grants. What changed for this file:
       – `type` and `name` replace `grantType` and `label` (the old fields
         are kept, deprecated, on migrated data - not on grants made since);
       – a grant's choices live in `config`, and a proficiency's options are
         groups of { count, candidates } with every key prefixed by its kind -
         "skill:dec", "weapon:longbow";
       – getApplyData is async and returns { appliedData, updateData,
         documents }: the actor update, the record of what was applied - now
         kept on the ITEM, at system.grants.<id>.applied - and the documents to
         create. In 1.3 it returned the actor update with the record inside.
     Reported 2026-10-06 as a pile of symptoms with one cause: cultures adding
     no languages or skills, heritages no darkvision, a5e's own windows
     opening during the build. The 1.3 reading found no options in a 1.4
     proficiency choice, so the item was handed to a5e; and what it did apply
     went to the actor as { appliedData, updateData }, which a5e ignored. */

  static get #v14() {
    try { return foundry.utils.isNewerVersion(game.system?.version ?? '0', '1.3.99'); }
    catch { return false; }
  }

  /** The grant's type, 1.4's field or 1.3's. */
  static #type(grant) { return grant?.type || grant?.grantType || ''; }

  /** Its name, likewise. */
  static #name(grant) {
    const name = grant?.name || grant?.label || '';
    return /^default asi$/i.test(name) ? '' : name;   // a5e's working title on every background; ours says what it is
  }

  /**
   * The grant types that hand out documents: a5e 1.4's getApplyData returns
   * them in `documents`, for the caller to create. Shown as cards with names
   * and pictures (describeFeatures), not as a row of keys.
   */
  static #DOCUMENT_TYPES = new Set(['feature', 'item', 'spell', 'maneuver']);

  /**
   * A proficiency grant's kind - skill, tool, weapon - read off its keys in 1.4.
   *
   * The kind of its CHOICE first. A grant made in 1.4 can mix kinds: the
   * Marshal (Revised) (a5e 1.4.10) has one grant with 85 armor, weapon and
   * saving throw keys and a choice of two skills. Read off its first key it
   * was an armor grant, and the skills were offered as armor.
   */
  static #profType(grant) {
    if (this.#type(grant) !== 'proficiency') return '';
    const options = (grant?.config?.keys?.options ?? []).flatMap(o => [...(o?.candidates ?? [])]);
    return this.#keyPrefix(options) || this.#keyPrefix([...(grant?.config?.keys?.base ?? [])])
        || grant?.proficiencyType || '';
  }

  /** A trait grant's kind - languages, size, damageResistances. */
  static #traitType(grant) {
    return grant?.config?.traits?.traitType || grant?.traits?.traitType || '';
  }

  /** The shared "kind:" of 1.4 proficiency keys, or '' for bare 1.3 keys. */
  static #keyPrefix(keys) {
    for (const k of keys ?? []) {
      const i = String(k).indexOf(':');
      if (i > 0) return String(k).slice(0, i);
    }
    return '';
  }

  /**
   * a5e's writer for one grant, its answer in one shape whichever a5e this is:
   * { actor: update, items: [applied records], documents: [data] }.
   */
  static async #applyData(actor, grant, input) {
    const res = await grant.getApplyData(actor, input);
    if (!res || typeof res !== 'object') return { actor: {}, items: [], documents: [] };
    if ('appliedData' in res || 'updateData' in res || 'documents' in res) {
      return { actor: res.updateData ?? {}, items: res.appliedData ? [res.appliedData] : [],
               documents: res.documents ?? [] };
    }
    return { actor: res, items: [], documents: [] };
  }

  /**
   * Merge one grant's actor update into the running one. Lists are unioned, as
   * a5e's own prepareGrantsApplyData does: two grants each compute the
   * languages from what the actor has now, and a plain merge would keep only
   * the last grant's. A trait grant hands back a Set.
   */
  static #mergeActorUpdate(into, update) {
    for (const [key, value] of Object.entries(update ?? {})) {
      const list = value instanceof Set ? [...value] : value;
      if (Array.isArray(list) && Array.isArray(into[key])) into[key] = [...new Set([...into[key], ...list])];
      else into[key] = list;
    }
    return into;
  }

  /* ── for GrantRepair ── */
  static typeOf(grant) { return this.#type(grant); }
  static nameOf(grant) { return this.#name(grant); }
  static isAppliedGrant(grant) { return this.#isApplied(grant); }
  static appliesAt(grant, lv) { return this.#appliesAtLevel(grant, lv); }
  static ownedElsewhere(grant, ownerType, owner = null) { return this.#isOwnedElsewhere(grant, ownerType, owner); }
  static needsChoice(grant) { return this.#needsConfig(grant); }
  static specOf(grant) { return this.#specOf(grant); }
  /** Read the pools of these documents' grants, so specOf can answer for them. */
  static async primePools(docs) {
    await GrantPools.prime((docs ?? []).flatMap(d => this.#preparedGrants(d).map(([, g]) => g)));
  }

  /** Has a5e (1.4) recorded this grant as applied? 1.3 kept no such mark on the grant. */
  static #isApplied(grant) {
    const a = grant?.applied;
    return !!(a && typeof a === 'object' && a.isApplied);
  }

  /** Applied records, one update per item, as a5e merges them. */
  static #mergeItemUpdates(list) {
    const byId = {};
    for (const u of list ?? []) {
      if (!u?._id) continue;
      const { _id, ...rest } = u;
      byId[_id] = foundry.utils.mergeObject(byId[_id] ?? {}, rest, { inplace: false });
    }
    return Object.entries(byId).map(([_id, u]) => ({ _id, ...u }));
  }

  /* ── reading ──────────────────────────────────────────── */

  /**
   * Build a UI model for one item's configurable grants.
   * @param {object} doc  compendium item (background, culture, …)
   * @returns {Array<{id, type, label, total, options: Array<{key,label}>, base: string[]}>}
   */
  static describe(doc, lv = {}) {
    // Prepared objects, so requiresConfig/getSelectionComponentProps are available
    const prepared = this.#preparedGrants(doc);
    if (!prepared.length) return [];

    const out = [];
    for (const [id, grant] of prepared) {
      // Features, items, spells and maneuvers are described separately, as cards
      const type = this.#type(grant);
      if (this.#DOCUMENT_TYPES.has(type)) continue;
      if (!this.#isSupported(grant, lv, doc?.type, doc)) continue;
      if (!this.#needsConfig(grant)) continue;       // applied without asking

      const spec    = this.#specOf(grant);
      if (!spec) continue;
      /* An ability increase's choice is "one OTHER ability score" - the wording
         of every a5e background that states it. 22 of the 72 background grants
         still list their fixed ability among the options, and picking it gained
         nothing: base and pick are one set, so +1 Charisma and +1 Charisma came
         out as a single +1, and the point was gone. a5e's own window shows the
         fixed one as already taken; so does this. */
      const offered = type === 'ability'
        ? spec.options.filter(key => !spec.base.includes(key))
        : spec.options;
      const options = offered.map(key => ({ key, label: this.#labelFor(grant, key) }));
      if (!options.length) continue;   // nothing to choose — a5e applies the base set

      out.push({
        id,
        grant,                       // kept so the level can be re-checked later
        type,
        // What kind of proficiency or trait this is. Two grants can only collide
        // when these match, so the duplicate check needs them on the model.
        proficiencyType: this.#profType(grant),
        traitType:       this.#traitType(grant),
        label:   this.#name(grant) || this.#defaultLabel(grant),
        total:   Math.min(spec.total, options.length),   // no more than can be picked
        base:    spec.base,
        baseLabels: spec.base.map(key => this.#labelFor(grant, key)),
        options
      });
    }
    return out;
  }

  /**
   * Ability increases with nothing to choose - "+1 Constitution" on a feat.
   *
   * describe() leaves them out because there is no question to ask, and a5e
   * applies them as they are. But the builder has to know them to show the
   * scores the character will actually have: 29 feats and five class features
   * give their increase this way.
   */
  static describeFixedAbilities(doc, lv = {}) {
    const out = [];
    for (const [id, grant] of this.#preparedGrants(doc)) {
      if (this.#type(grant) !== 'ability') continue;
      if (!this.#isSupported(grant, lv, doc?.type) || this.#needsConfig(grant)) continue;
      const base = this.#specOf(grant)?.base ?? [];
      if (!base.length) continue;
      out.push({ id, grant, type: 'ability', label: this.#name(grant) || this.#defaultLabel(grant), base });
    }
    return out;
  }

  /**
   * Proficiencies and traits given with nothing to choose - Keen Senses'
   * Perception, a class's armor, Stonestrider's Terran.
   *
   * describe() leaves these out too, and nothing else told the builder of them:
   * the languages of a background still offered Terran to a character whose
   * archetype gives it, and the pick bought nothing (2026-12-24). One record a
   * kind, because a 1.4 grant can mix them (a Marshal's armor, weapons and
   * saving throws are one grant). Of a grant that also asks, only the kinds
   * other than the choice's: its own base is on its model already.
   * @returns {{id, grant, type, proficiencyType, traitType, base: string[], baseLabels: string[]}[]}
   */
  static describeFixed(doc, lv = {}) {
    const out = [];
    for (const [id, grant] of this.#preparedGrants(doc)) {
      const type = this.#type(grant);
      if ((type !== 'proficiency' && type !== 'trait') || grant.optional) continue;
      if (!this.#isSupported(grant, lv, doc?.type, doc)) continue;
      const spec = this.#specOf(grant);
      if (!spec?.base?.length) continue;
      const main = type === 'trait' ? this.#traitType(grant) : (spec.prefix || this.#profType(grant));
      const asks = this.#needsConfig(grant) && spec.options.length > 0;
      const kinds = new Map();
      for (const key of spec.base) {
        const at = type === 'proficiency' ? String(key).indexOf(':') : -1;
        const kind = at > 0 ? String(key).slice(0, at) : main;
        if (asks && kind === main) continue;
        if (!kinds.has(kind)) kinds.set(kind, { keys: [], labels: [] });
        kinds.get(kind).keys.push(at > 0 ? String(key).slice(at + 1) : key);
        kinds.get(kind).labels.push(this.#labelFor(grant, key));
      }
      for (const [kind, { keys, labels }] of kinds) {
        out.push({ id, grant, type, base: keys, baseLabels: labels,
                   proficiencyType: type === 'proficiency' ? kind : '', traitType: type === 'trait' ? kind : '' });
      }
    }
    return out;
  }

  /**
   * What the ability increases in a described tree come to, per ability.
   *
   * Only increases to the score itself count - a5e's `base` context; one that
   * adds to checks or saves changes no score. And only a plain number: a
   * formula like "@con.mod" has no value until there is a character.
   *
   * @param {object[]} models   grant models (describe) and fixed ones (describeFixedAbilities)
   * @param {object} choices    picks by model id
   * @returns {Object<string, {bonus: number, sources: string[]}>}
   */
  static abilityIncreases(models, choices = {}) {
    const out = {};
    for (const m of models ?? []) {
      // Every one counts: at creation all of a tree is applied, whatever level it names
      if (m?.type !== 'ability') continue;
      // 1.4 keeps both under config; 1.3 on the grant itself
      const types = (m.grant?.config?.context ?? m.grant?.context)?.types;
      if (Array.isArray(types) && types.length && !types.includes('base')) continue;
      const bonus = Number(String(m.grant?.config?.bonus || m.grant?.bonus || '').trim());
      if (!Number.isInteger(bonus) || bonus === 0) continue;
      const picked = (choices?.[m.id] ?? []).filter(k => !(m.base ?? []).includes(k));
      for (const key of new Set([...(m.base ?? []), ...picked])) {
        out[key] ??= { bonus: 0, sources: [] };
        out[key].bonus += bonus;
        out[key].sources.push(m.source ? `${m.source}: ${m.label}` : m.label);
      }
    }
    return out;
  }

  /**
   * Prepared grants as [id, grant] pairs, falling back to the raw entries if the
   * document is unprepared.
   *
   * The id is the RECORD KEY, never `grant._id`, and that distinction is the
   * whole point. Across the a5e packs 785 grants carry no `_id` at all and
   * another 275 share one with a sibling grant on the same item — the archetype
   * feature rows are copies of each other, `_id` included. Keying the pickers on
   * `_id` therefore gave several rows one shared bucket of choices, so picking in
   * one row filled another's allowance, and the ones with no `_id` produced an
   * empty `data-grant-id` that the click handler rejected outright: the row
   * simply did not respond.
   *
   * `apply` has always read the record key — it is the path a5e itself updates
   * (`system.grants.<key>`) — so describing by `_id` also meant the choices were
   * filed under an id the apply step never looked up.
   */
  static #preparedGrants(doc) {
    if (doc?.grants && typeof doc.grants.entries === 'function') return [...doc.grants.entries()];
    if (doc?.grants && typeof doc.grants.values === 'function') {
      return [...doc.grants.values()].map(g => [g?._id ?? '', g]);
    }
    return Object.entries(doc?.system?.grants ?? {});
  }

  /**
   * Grants the builder owns elsewhere, so they must not appear as pickers here
   * and are stripped from the item data before creation:
   *   – `item`  → the Equipment tab
   *   – combat tradition traits → the Maneuvers tab claims one as you pick from it
   * See ActorCreationService#stripBuilderOwnedGrants, which must stay in step.
   */
  static #isOwnedElsewhere(grant, ownerType = '', owner = null) {
    // The Equipment tab covers the starting gear a class and a background hand
    // out — and nothing else. Stripping every item grant meant the four heritage
    // features that grant an item lost it silently: removed here, and offered
    // nowhere, because no tab claims them.
    const type = this.#type(grant);
    if (type === 'item') return ownerType === 'class' || ownerType === 'background';
    /* So is the starting gold. A class made in a5e 1.4 gives it as a grant -
       the Marshal (Revised)'s "Starting Currency", 200 gp, beside the same 200
       as its wealth - and the Equipment tab sets the gold from the wealth:
       applied as well, the gold of a package bought with it stayed. */
    if (type === 'currency') return ownerType === 'class' || ownerType === 'background';

    /* A class's first maneuvers, where its table counts them. The Marshal
       (Revised)'s Combat Maneuvers (a5e 1.4.10) grants "two maneuvers of your
       choice" from a pool, and the Maneuvers Known column of its table counts
       those two - the Maneuvers step asks for what the table gives, so offered
       here as well, a 2nd-level marshal learned four. Told apart by the
       feature: the one that gives the exertion pool and points at the table.
       Combat Directives' maneuver "does not count against" the number known,
       and stays a grant. */
    if (type === 'maneuver') return this.#isTableManeuverFeature(owner);

    // Likewise the Maneuvers tab claims a tradition only from the class table -
    // a trait in a5e 1.3, a "tradition:" proficiency in 1.4. Unclaimed, the
    // 1.4 one was offered as a plain choice of every tradition, past the
    // class's own list ("classes can learn any maneuvers", 2026-10-07).
    if (ownerType !== 'class') return false;
    return (type === 'trait' && this.#traitType(grant) === 'maneuverTraditions')
        || (type === 'proficiency' && this.#profType(grant) === 'tradition');
  }

  /** The feature that gives a class its exertion pool and leaves its maneuvers to the table. */
  static #isTableManeuverFeature(owner) {
    if (!owner || owner.type !== 'feature') return false;
    const grants = this.#preparedGrants(owner).map(([, g]) => g);
    if (!grants.some(g => this.#type(g) === 'exertion')) return false;
    return /maneuvers\s+known/i.test(String(owner.system?.description ?? '').replace(/<[^>]+>/g, ' '));
  }

  /**
   * Does this grant belong to the level being applied?
   *
   * a5e checks `level` against the CHARACTER level for `levelType: 'character'`
   * and against the CLASS level otherwise, and skips anything above it. Ignoring
   * that handed out every level's grants at once — the heritage traits meant for
   * later levels all arrived at 1st.
   *
   * @param {object} lv  { charLevel, clsLevel }
   */
  static #appliesAtLevel(grant, { charLevel = 1, clsLevel = 1 } = {}) {
    const level = Number(grant?.level ?? 0) || 0;
    if (level <= 0) return true;                       // ungated
    const ceiling = grant.levelType === 'character' ? charLevel : clsLevel;
    return level <= ceiling;
  }

  /** Only the grants introduced *at* this level — what a level-up must ask for. */
  static #isExactlyAtLevel(grant, { charLevel = 1, clsLevel = 1 } = {}) {
    const level = Number(grant?.level ?? 0) || 0;
    if (level <= 0) return charLevel <= 1 && clsLevel <= 1;
    return level === (grant.levelType === 'character' ? charLevel : clsLevel);
  }

  /** Does this grant have anything to ask the player? a5e's own test. */
  static #needsConfig(grant) {
    try { return !!grant.requiresConfig?.(); }
    catch { return false; }
  }

  /**
   * A grant is absorbable when it either asks nothing — in which case
   * getApplyData writes it straight out, exactly as a5e does when it decides its
   * dialog is unnecessary — or asks something we can list as options.
   */
  static #isSupported(grant, lv = {}, ownerType = '', owner = null) {
    if (!this.#type(grant)) return false;
    if (this.#isOwnedElsewhere(grant, ownerType, owner)) return false;
    if (!this.#appliesAtLevel(grant, lv)) return false;
    if (!this.#needsConfig(grant)) return true;
    return !!this.#specOf(grant)?.options.length;
  }

  /**
   * Normalise a grant's choices into { base, options, total }.
   *
   * getSelectionComponentProps is a5e's own uniform shape — the one its dialog
   * renders from — so it covers every grant type rather than the handful whose
   * field names we happened to know. The per-type buckets remain as a fallback.
   * Feature and item grants list { uuid } objects; the rest list string keys.
   */
  static #specOf(grant) {
    const flatten = (list) => (Array.isArray(list) ? list : [])
      .map(v => (v && typeof v === 'object') ? (v.uuid ?? '') : v)
      .filter(Boolean);

    const type = this.#type(grant);

    /* A pool: its options are what its filters find (GrantPools), read
       beforehand by the walks that come here - canAbsorb, describeTree,
       describeFeatures, apply. Not read, or filters the module cannot judge:
       null, so the grant is a5e's to ask - never one taken over with nothing
       in it, which is what a feature pool was. */
    if (GrantPools.isPool(grant)) {
      const list = GrantPools.cached(grant);
      if (!list) return null;
      const base = flatten(grant.config?.[`${type}s`]?.base);
      return { base, options: list.map(e => e.uuid).filter(u => !base.includes(u)),
               prefix: '', total: GrantPools.countOf(grant, base.length), pool: true };
    }

    try {
      const props = grant.getSelectionComponentProps?.({});
      if (props) {
        let choices = Array.isArray(props.choices) ? props.choices : [];
        let count = props.count;
        /* a5e's feature and item grants pick their count with
           `this.selectionType`, which is no field of theirs (it lives in
           config), so every limited one reports its pool's count - 1 - as
           what may be picked. "Two exploration knacks", "two minor Metamagic
           options", "two Practiced Techniques" came out as one, in a5e's
           window and here: 49 grants in a5e 1.4.10's packs give more than one.
           The grant's own total is what its text says. */
        const own = this.#DOCUMENT_TYPES.has(type) ? Number(grant.config?.[`${type}s`]?.total) : NaN;
        if (Number.isFinite(own) && own > 0) count = own;
        /* a5e 1.4: a proficiency's options are groups, { count, candidates }.
           One group a grant across a5e's packs (455 of 1121 proficiency grants
           have one, none more); several would add up. Read as plain keys they
           came out as nothing, and an item with nothing to list went to a5e. */
        if (choices.some(c => c && typeof c === 'object' && 'candidates' in c)) {
          count   = choices.reduce((n, c) => n + (Number(c?.count) || 0), 0);
          choices = choices.flatMap(c => [...(c?.candidates ?? [])]);
        }
        let base = flatten(props.base ? [...props.base] : []);
        let options = flatten(choices);
        /* 1.4 prefixes each proficiency key with its kind. The pickers, the
           labels and the duplicate check all speak in plain keys, so the prefix
           comes off here and goes back on when the pick is applied (#wire).
           The choice's kind: in a grant that mixes kinds (see #profType) the
           keys of the other kinds keep theirs, and go back as they came. */
        const prefix = type === 'proficiency' ? (this.#keyPrefix(options) || this.#keyPrefix(base)) : '';
        if (prefix) {
          const strip = (k) => (String(k).startsWith(prefix + ':') ? String(k).slice(prefix.length + 1) : k);
          base = base.map(strip);
          options = options.map(strip);
        }
        /* A 1.4 grant whose data is still in 1.3's shape (content made before
           the migration, or by a module) reads empty here; its deprecated
           fields still hold the choice, below. */
        if (base.length || options.length || !this.#v14) {
          return { base, options, prefix, total: this.#allowance(count, options.length) };
        }
      }
    } catch { /* fall through to the raw shapes */ }

    // Feature grants keep their own shape. #applyFeatureGrant and the origin
    // spell reader both go straight to grant.features, so the describer has to
    // reach it too — otherwise a grant whose selection component is missing
    // would show an empty picker and still hand out its base set on apply.
    const bucket = type === 'feature'     ? grant.features
                 : type === 'item'        ? grant.items
                 : type === 'ability'     ? grant.abilities
                 : type === 'proficiency' ? grant.keys
                 : type === 'trait'       ? grant.traits
                 : type === 'skill'       ? grant.skills
                 : type === 'skillSpecialty' ? grant.keys
                 : null;
    if (!bucket) return null;
    const options = flatten(bucket.options);
    return {
      base:    flatten(bucket.base),
      options,
      prefix:  '',
      total:   this.#allowance(bucket.total, options.length)
    };
  }

  /**
   * The selection a grant's writer takes, from plain keys: 1.4 wants each
   * proficiency key with its kind in front again, and documents by uuid.
   */
  static #wire(grant, spec, keys) {
    const type = this.#type(grant);
    if (['feature', 'item', 'spell', 'maneuver'].includes(type)) return { uuids: keys };
    if (!this.#v14 || type !== 'proficiency') return { selected: keys };
    const prefix = spec?.prefix || this.#profType(grant);
    return { selected: keys.map(k => (prefix && !String(k).includes(':') ? `${prefix}:${k}` : k)) };
  }

  /**
   * How many of a grant's options may be picked.
   *
   * Taken at face value this is just the grant's `total`, but 34 grants across
   * the a5e packs offer options and state no usable total — Battle Master lists
   * three abilities with `total: 0`, Beach Raider lists 27 languages with
   * `total: -1`. Read literally that is an allowance of none: the row renders,
   * refuses every click, and reports a limit of zero.
   *
   * One is the reading that matches the text in every one of those cases ("choose
   * a language", "+1 to one of three"), and it is the floor a5e's own rules
   * assume whenever a grant bothers to offer a choice at all. It is also the safe
   * direction to be wrong in: too few picks can be topped up by hand, whereas
   * handing out all 27 languages cannot be taken back without noticing.
   */
  static #allowance(total, optionCount) {
    const n = Number(total);
    if (Number.isFinite(n) && n > 0) return n;
    return optionCount > 0 ? 1 : 0;
  }

  /** Every skill or tool there is, as options of a picker. */
  static proficiencyOptions(kind) {
    const A5E = CONFIG?.A5E ?? {};
    const keys = kind === 'skill' ? Object.keys(A5E.skills ?? {})
      : Object.entries(A5E.tools ?? {}).flatMap(([k, v]) => v && typeof v === 'object' && !v.label ? Object.keys(v) : [k]);
    return [...new Set(keys)].map(key => ({ key, label: this.#labelFor({ type: 'proficiency', proficiencyType: kind }, `${kind}:${key}`) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  /** Human label for one option key, from the matching CONFIG.A5E table. */
  static #labelFor(grant, key) {
    const A5E = CONFIG?.A5E ?? {};
    const tables = {
      ability:     A5E.abilities,
      skill:       A5E.skills,
      skillSpecialty: A5E.skillSpecialties,
    };

    // Tools, weapons and armour are grouped by category in CONFIG; one level flat
    const flat = (groups) => Object.values(groups ?? {})
      .reduce((acc, g) => (g && typeof g === 'object' && !g.label ? Object.assign(acc, g) : acc), { ...(groups ?? {}) });
    const type = this.#type(grant);
    let table = tables[type];
    if (type === 'proficiency') {
      // A key that kept its kind - one of another kind than the choice - is read by its own
      let kind = this.#profType(grant);
      const at = String(key).indexOf(':');
      if (at > 0) { kind = String(key).slice(0, at); key = String(key).slice(at + 1); }
      table = {
        skill: A5E.skills, tool: flat(A5E.tools), language: A5E.languages,
        armor: flat(A5E.armor), weapon: flat(A5E.weapons), savingThrow: A5E.abilities,
        tradition: A5E.maneuverTraditions
      }[kind] ?? null;
    }
    if (type === 'trait') {
      table = {
        maneuverTraditions: A5E.maneuverTraditions,
        conditionImmunities: A5E.conditions,
        damageImmunities: A5E.damageTypes,
        damageResistances: A5E.damageTypes,
        damageVulnerabilities: A5E.damageTypes,
        languages: A5E.languages,
        size: A5E.actorSizes
      }[this.#traitType(grant)] ?? null;
    }

    const raw = table?.[key];
    if (typeof raw === 'string') {
      const localized = game.i18n.localize(raw);
      // CONFIG tables hold either an i18n key or the label itself
      return localized === raw && !raw.includes('.') ? raw : localized;
    }
    if (raw && typeof raw === 'object' && raw.label) return game.i18n.localize(raw.label);
    // A document by its uuid: its name, from the index of its pack
    if (String(key).startsWith('Compendium.')) {
      try { const name = fromUuidSync(key)?.name; if (name) return name; } catch { /* not indexed */ }
    }
    // Fall back to a readable form of the key
    return String(key).replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase());
  }

  /**
   * Does this feature tell the player to choose something that no grant records?
   *
   * 93 of the 1031 origin features in the a5e packs do exactly that. The
   * Tyrannized culture is the plain case: "All Hail the Tyrant" says *you gain
   * proficiency in either Deception or Intimidation* and carries no grant at
   * all, so nothing — not a5e, not this builder — ever asks. The choice simply
   * goes unmade unless the player notices the sentence.
   *
   * The prose cannot be turned into a picker: two thirds of them are free-form
   * ("choose either scars or scourge, then one of the following damage types"),
   * and guessing would apply the wrong thing some of the time. Flagging is what
   * can be done honestly — the row then says there is a decision here, with the
   * text one right-click away.
   */
  static #asksInProse(doc, html = '') {
    if (this.#preparedGrants(doc).length) return false;   // a grant records it

    const text = String(html).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
    return /\b(?:choose (?:one|either|two|a |an |from)|gain proficiency (?:in|with) either|of your choice)\b/i
      .test(text);
  }

  static #defaultLabel(grant) {
    const type = this.#type(grant);
    if (type === 'ability')     return game.i18n.localize('am.grants.type-ability');
    if (type === 'proficiency') return game.i18n.localize('am.grants.type-proficiency');
    if (type === 'trait')       return game.i18n.localize('am.grants.type-trait');
    return game.i18n.localize('am.grants.type-generic');
  }

  /**
   * The separator between a granted feature's source uuid and a grant key inside
   * it. Nested choices are filed under `<feature uuid>|<grant key>` so they can be
   * handed back to the right document when that feature is created.
   */
  static NEST = '|';

  /**
   * Every grant on an item AND inside the features it grants, flattened.
   *
   * This is the fix for the thing that made whole class features disappear.
   * `canAbsorb` has always walked the full tree to decide whether the builder can
   * take an item over, but `describe` only ever looked at the top level — so the
   * builder promised to handle everything and then asked about a fraction of it.
   * A5e nests the interesting choices one level down: a class grants "1st Level
   * Class Features", that feature is "Soldiering Knacks", and the knacks are
   * feature grants on IT. Nothing asked, so every one of them silently took its
   * base set, which is empty. That is why knacks did not exist.
   *
   * @returns {Promise<{grants: object[], features: object[]}>} models whose ids
   *   are paths — `key` at the top, `<uuid>|key` one level down,
   *   `<uuid>|<uuid>|key` below that. The whole chain, because `apply` peels one
   *   uuid off per level on the way down; an id carrying only the nearest uuid
   *   matched at the first level and was dropped at the second.
   */
  static async describeTree(doc, lv = {}, opts = {}) {
    // The third argument is an options bag, but it is easy to hand the choices
    // map straight in — and doing so loses every pick silently, which is the
    // one failure this walk must never have. Accept either.
    const bag = ['depth', 'prefix', 'seen', 'choices', 'fresh'].some(k => k in (opts ?? {}))
              ? opts : { choices: opts ?? {} };
    const { depth = 0, prefix = '', seen = new Set(), choices = {}, fresh = false } = bag;

    const out = { grants: [], features: [], fixedAbilities: [], fixed: [] };
    if (!doc || depth > this.#MAX_DEPTH) return out;
    await GrantPools.prime(this.#preparedGrants(doc).map(([, g]) => g));

    /* Whether a grant fires at this level, which is what a level-up has to ask.
       Not simply "names this level": a feature created at this level brings
       every grant it holds that the level allows — a5e applies them the moment
       the item is made — and a5e writes most of those as level 1. Steely Mien
       arrives at 2nd with its choice marked 1st, and a test on the level alone
       never showed it. So inside a fresh feature everything fires; inside one
       the character already had, only what names exactly this level does. */
    const firesNow = (g) => fresh || this.#isExactlyAtLevel(g.grant, lv);
    const tag = (g) => ({ ...g, id: `${prefix}${g.id}`, source: doc.name ?? '', firesNow: firesNow(g) });
    out.grants.push(...this.describe(doc, lv).map(tag));
    out.fixedAbilities.push(...this.describeFixedAbilities(doc, lv).map(tag));
    out.fixed.push(...this.describeFixed(doc, lv).map(tag));

    const features = (await this.describeFeatures(doc, lv)).map(tag);
    out.features.push(...features);

    // A base feature is granted outright, so its own contents belong in the tree
    // from the start. An OPTION does not: walking into every option meant the
    // Constrictor gift's Scales and Constrict were listed as always granted
    // before the gift had been chosen — and stayed listed after a different gift
    // was taken. An option is walked only once it is actually selected, because
    // until then its contents are not the character's and its own sub-choices
    // are not questions anyone can answer.
    for (const model of features) {
      const picked = choices[model.id] ?? [];
      const uuids = [
        ...(model.baseUuids ?? []),
        ...model.options.map(o => o.key).filter(k => picked.includes(k))
      ];
      for (const uuid of uuids) {
        if (seen.has(uuid)) continue;               // already walked (or cycling)
        seen.add(uuid);
        try {
          const child = await fromUuid(uuid);
          if (!child) continue;
          const nested = await this.describeTree(child, lv, {
            depth: depth + 1,
            // The chain so far, not just this uuid — see the id format above.
            // Dread Thaumaturge → Highest Arcanum is two levels down, and its
            // pick was asked for and then never reached the feature.
            prefix: `${prefix}${uuid}${this.NEST}`,
            seen,
            choices,
            fresh: model.firesNow        // a feature granted now is new, and so is all it holds
          });
          out.grants.push(...nested.grants);
          out.features.push(...nested.features);
          out.fixedAbilities.push(...nested.fixedAbilities);
          out.fixed.push(...nested.fixed);
        } catch (err) {
          AM.log(2, `Could not read nested grants of ${uuid}:`, err);
        }
      }
    }
    return out;
  }

  /** describeTree, keeping only what this level introduces. */
  static async describeTreeForLevel(doc, lv = {}, choices = {}) {
    const all = await this.describeTree(doc, lv, { choices });
    const now = (model) => !!model.firesNow;
    return { grants: all.grants.filter(now), features: all.features.filter(now) };
  }

  /**
   * Split a flat choices object into the part belonging to this document and the
   * parts belonging to the features it grants.
   */
  static #choicesFor(choices, uuid) {
    const pre = `${uuid}${this.NEST}`;
    const out = {};
    for (const [id, picked] of Object.entries(choices ?? {})) {
      if (id.startsWith(pre)) out[id.slice(pre.length)] = picked;
    }
    return out;
  }

  /* ── applying ─────────────────────────────────────────── */

  /**
   * Apply the collected choices for an item that was created with `noGrant: true`.
   *
   * @param {Actor} actor
   * @param {Item}  item       the embedded item, whose `.grants` we drive
   * @param {object} choices   { [grantId]: string[] }
   * @param {object} [opts]
   * @param {Set<string>} [opts.skip]  grant ids to leave unapplied — how taking a
   *   feat instead of an ability score increase is expressed, since a5e has no
   *   grant for that choice and simply carries the two ability points.
   */
  static async apply(actor, item, choices = {}, lv = {}, depth = 0,
                     { skip, exactOnly = false, visited = new Set(), only = null, walkOwned = true, redo = null } = {}) {
    if (!actor || !item) return;
    if (depth > this.#MAX_DEPTH) {
      AM.log(2, `Grant nesting too deep at ${item.name}; leaving the rest to a5e`);
      return;
    }

    const grantMap = item.grants;
    if (!grantMap) { AM.log(2, 'Item has no prepared grants collection:', item.name); return; }
    await GrantPools.prime([...(grantMap.values?.() ?? [])]);

    let update = {};
    const itemUpdates = [];   // 1.4: the records of what was applied, on the items
    let applied = 0;
    const documentIds = {};   // grantId → created feature item ids
    const spawned = [];       // features created here, whose own grants come next
    const owned   = [];       // features the character already had — see below

    for (const [id, grant] of grantMap.entries?.() ?? []) {
      // a5e's grant routines skip anything above the level being applied;
      // without the same guard a class's 5th-level feature landed at creation,
      // and a heritage handed out every level's traits at once.
      if (!this.#appliesAtLevel(grant, lv)) continue;
      if (this.#isOwnedElsewhere(grant, item?.type, item)) continue;

      // Inside a feature the character already had, only what names this level
      // fires; the rest was applied when the feature arrived. A grant passed
      // over either way still has its features walked — what they hold may
      // name this level even when the grant that gave them does not.
      const earlier = exactOnly && !this.#isExactlyAtLevel(grant, lv);
      const type = this.#type(grant);
      /* Applied already - a5e 1.4 records it on the grant. A level-up walks
         every grant of the class up to the new level, and applying one again
         added its bonus again under a new id (a 4th-level ability increase
         counted once more at every level after: "ability scores grow by
         themselves", 2026-10-07) and overwrote what was picked at its own
         level with nothing. Its features are still walked, as below.
         GrantRepair names in `redo` the applied ones it puts right - see
         GrantRepair.plan. */
      const done = this.#isApplied(grant) && !redo?.has(id);
      // GrantRepair names the grants it means; the rest of the item is not its business
      if (only && !only.has(id)) continue;
      if (earlier || done || skip?.has(id)) {
        if (!earlier && !done) AM.log(3, `Grant ${id} skipped by choice`);
        if (type === 'feature') owned.push(...this.#ownedFrom(actor, grant));
        continue;
      }

      if (type === 'feature') {
        try {
          const { update: u, records, ids, items, had } = await this.#applyFeatureGrant(actor, grant, choices[id]);
          this.#mergeActorUpdate(update, u);
          itemUpdates.push(...records);
          if (ids.length) documentIds[id] = ids;
          spawned.push(...items);
          owned.push(...had);
          applied++;
        } catch (err) {
          AM.log(2, `Feature grant ${id} on ${item.name} failed:`, err);
        }
        continue;
      }

      /* An item grant creates documents, which getApplyData does not do. a5e
         splits the two: getApplyData writes the grant's record, and the items
         themselves come from a separate list its routine creates afterwards.
         This branch used to fall through to the generic path below, so the
         record was written and nothing was made - every maneuver a class feature,
         feat, culture feature or paragon gift hands out this way was lost, and
         so was a heritage's granted weapon. 40 grants across a5e's packs.
         a5e 1.4's spell and maneuver grants are the same kind of grant, and
         went the same way until 1.4.10's feats made it show: Innate Arcanist's
         spell was recorded as given, and never made. */
      if (type === 'item' || type === 'spell' || type === 'maneuver') {
        if (!this.#isSupported(grant, lv, item?.type, item)) continue;
        try {
          const { update: u, records, ids } = type === 'item'
            ? await this.#applyItemGrant(actor, grant, choices[id])
            : await this.#applyDocumentGrant(actor, grant, choices[id]);
          this.#mergeActorUpdate(update, u);
          itemUpdates.push(...records);
          if (ids.length) documentIds[id] = ids;
          applied++;
        } catch (err) {
          AM.log(2, `${type} grant ${id} on ${item.name} failed:`, err);
        }
        continue;
      }

      if (!this.#isSupported(grant, lv, item?.type, item)) continue;
      const spec = this.#specOf(grant) ?? { base: [], options: [], total: 0 };

      // Chosen keys, capped at what the grant allows; base is always included.
      // An ability pick of the fixed ability is not a pick - see describe().
      const picked = (choices[id] ?? [])
        .filter(k => spec.options.includes(k))
        .filter(k => type !== 'ability' || !spec.base.includes(k))
        .slice(0, spec.total);
      const selected = [...new Set([...spec.base, ...picked])];

      try {
        // a5e's own writer — we never construct the update paths ourselves.
        // Grants with nothing to choose get the same call with just their base,
        // which is what a5e passes when it skips its dialog.
        const res = await this.#applyData(actor, grant, this.#wire(grant, spec, selected));
        /* A grant of a type to come that hands out documents too: made, as
           a5e makes them after its writer, rather than recorded and lost. */
        const made = res.documents.length ? await this.#createDocuments(actor, grant, res.documents) : [];
        if (Object.keys(res.actor).length || res.items.length || made.length) {
          this.#mergeActorUpdate(update, res.actor);
          itemUpdates.push(...this.#withDocumentIds(res.items, grant, made));
          applied++;
        }
      } catch (err) {
        AM.log(2, `getApplyData failed for grant ${id} on ${item.name}:`, err);
      }
    }

    // a5e records which items a feature grant produced; without this the grant
    // cannot be undone later. 1.4 keeps the record on the item (the feature
    // and item branches write it there); 1.3 on the actor.
    if (!this.#v14) {
      for (const [id, ids] of Object.entries(documentIds)) {
        update[`system.grants.${id}.documentIds`] = ids;
      }
    }

    if (Object.keys(update).length) {
      await actor.update(update);
      AM.log(3, `Applied ${applied} absorbed grant(s) from ${item.name}`);
    }
    /* The records tell a5e the grant is applied: without them its next
       level-up walk finds the grant unapplied and offers it again, and
       removing the item cannot undo it. */
    const records = this.#mergeItemUpdates(itemUpdates).filter(u => actor.items.get(u._id));
    if (records.length) {
      try { await actor.updateEmbeddedDocuments('Item', records); }
      catch (err) { AM.log(2, `Grant records for ${item.name} could not be written:`, err); }
    }

    // The features we just created were made with noGrant, so their own grants
    // did not fire — a5e resolves this chain recursively and so must we.
    //
    // Each one gets the slice of the choices filed under its own uuid. Passing
    // the whole object down was the other half of the missing-knacks bug: the
    // nested grant looked for its record key, the dialog had stored it under
    // `<uuid>|<key>`, nothing matched, and the choice was dropped.
    for (const feature of spawned) {
      visited.add(feature.id);
      const uuid = feature._stats?.compendiumSource ?? '';
      const sub  = uuid ? this.#choicesFor(choices, uuid) : {};
      await this.apply(actor, feature, sub, lv, depth + 1, { skip, visited });
    }

    /* And the features the character already had. a5e walks every item at a
       level-up and fires what names the new level: Soldiering Knacks is a
       1st-level feature whose knacks arrive at 5th, 9th, 13th and 17th. With
       that routine suppressed, only the features created at this level were
       ever walked — so the dialog asked for the 5th-level knack and nothing
       applied it. Only grants naming exactly this level, so nothing that
       already fired fires again. Pointless at 1st: an item that exists there
       received its 1st-level grants when it was made. */
    if (walkOwned && ((lv.charLevel ?? 1) > 1 || (lv.clsLevel ?? 1) > 1)) {
      for (const { item: feature, uuid } of owned) {
        if (!feature || visited.has(feature.id)) continue;
        visited.add(feature.id);
        await this.apply(actor, feature, this.#choicesFor(choices, uuid), lv, depth + 1,
                         { skip, exactOnly: true, visited });
      }
    }
  }

  /**
   * The items a feature grant produced that the character still has, with the
   * uuid each came from — read off the actor, with no compendium reads, for a
   * grant that is not being applied this time.
   */
  static #ownedFrom(actor, grant) {
    const spec = this.#specOf(grant);
    const uuids = [...(spec?.base ?? []), ...(spec?.options ?? [])]
      .filter(u => typeof u === 'string' && u);
    const out = [];
    for (const uuid of uuids) {
      // Features keep their compendium id; the source is the fallback for one
      // that had to be created without it.
      const item = actor.items.get(uuid.split('.').pop())
                ?? actor.items.find(i => i._stats?.compendiumSource === uuid);
      if (item) out.push({ item, uuid });
    }
    return out;
  }

  /* ── level changes ────────────────────────────────────── */

  /**
   * Raise a class's level without a5e opening its grant window, then apply the
   * new level's grants from the builder's own choices.
   *
   * Item creation has `noGrant`, but a level change has no equivalent: the class
   * item's `_preUpdate` calls `actor.grants.createLeveledGrants(...)`
   * unconditionally, and cancels the update if it returns falsy. The only way in
   * is to neutralise that one method for the duration of the update.
   *
   * This is the one place the module patches the system. It is a public method on
   * a reachable prototype (not one of the private #-methods), the patch is
   * removed in a finally, and it returns true so the update is never cancelled.
   * It is also the piece most likely to need checking after an a5e update.
   *
   * @returns {boolean} whether the level actually changed
   */
  static async levelUpWithoutDialog(actor, classItem, newLevel, choices = {},
                                    { hpValue = 0, charLevel = 0, lv = null, skip = null,
                                      archetypeChoices = null } = {}) {
    if (!actor || !classItem) return false;

    const manager = actor.grants;
    const proto   = manager && Object.getPrototypeOf(manager);
    const original = proto?.createLeveledGrants;

    if (typeof original !== 'function') {
      AM.log(2, 'createLeveledGrants not found — letting a5e handle the level up');
      return false;
    }

    const path = classItem.system?.classLevels !== undefined ? 'system.classLevels'
               : classItem.system?.levels     !== undefined ? 'system.levels'
               : 'system.level';

    try {
      // Returning true keeps _preUpdate happy; the grants are ours to apply.
      proto.createLeveledGrants = async () => true;

      // If the assignment did not take (a frozen or redefined prototype), a5e's
      // routine is still live. Applying ours too would double everything, so
      // hand the whole level back instead.
      if (proto.createLeveledGrants === original) {
        AM.log(2, 'createLeveledGrants could not be suppressed — a5e will handle this level');
        return false;
      }

      const update = { [path]: newLevel };
      // a5e's routine also writes the level's hit points. Suppressing it means
      // writing them here, or the character gains a level with no hit points.
      // hp.levels is a schema of keys 1–20, so anything outside that is skipped.
      if (hpValue > 0 && charLevel >= 1 && charLevel <= 20) {
        update[`system.hp.levels.${charLevel}`] = hpValue;
      }
      await classItem.update(update);
    } catch (err) {
      AM.log(1, 'Level update failed:', err);
      return false;
    } finally {
      proto.createLeveledGrants = original;
    }

    // The level is committed at this point. A failure here would leave the
    // character levelled with none of the level's grants and a5e's routine
    // already skipped, so it is reported rather than thrown.
    const atLevel = lv ?? { charLevel: charLevel || newLevel, clsLevel: newLevel };

    try {
      const fresh = actor.items.get(classItem.id) ?? classItem;
      await this.apply(actor, fresh, choices, atLevel, 0, { skip });
      await this.applyArchetypeGrants(actor, fresh, atLevel, archetypeChoices);
    } catch (err) {
      AM.log(1, `Applying the level ${newLevel} grants failed:`, err);
      ui.notifications.error(
        `${AM.NAME}: the level was gained but its features could not be applied — see the console.`
      );
    }
    return true;
  }

  /**
   * The archetype's grants for this level.
   *
   * a5e's own routine walks every grant-bearing item on the actor, the archetype
   * included. Suppressing it means the class is no longer the whole story: from
   * the archetype level onwards a subclass hands out a feature every few levels,
   * and without this they simply never arrive.
   *
   * Safe to run at every level: `apply` takes grants at or below the level, and
   * granted features keep their compendium id, so ones the character already has
   * are recognised rather than duplicated.
   *
   * Grants that ask something take their answers from the level-up dialog,
   * which asks for this level's. Without answers — the dialog could not list
   * them — they are skipped rather than applied with their default.
   *
   * @param {object|null} choices  the archetype's half of the dialog's answers,
   *   prefix already stripped; null when the dialog did not ask
   */
  static async applyArchetypeGrants(actor, classItem, lv = {}, choices = null) {
    const archetype = this.archetypeOf(actor, classItem);
    if (!archetype) return false;

    const answered = !!choices && typeof choices === 'object';
    const skip = new Set();
    for (const [id, grant] of archetype.grants?.entries?.() ?? []) {
      if (!this.#appliesAtLevel(grant, lv)) continue;
      if (!this.#needsConfig(grant)) continue;
      const now = this.#isExactlyAtLevel(grant, lv);
      // This level's questions, answered, go through. An earlier level's were
      // answered at that level: applying one again with no answer would take
      // its base set and overwrite the record of what was picked.
      if (answered && now) continue;
      skip.add(id);
      if (now) AM.log(2, `${archetype.name}: grant "${this.#name(grant) || id}" needs a choice nobody was asked for`);
    }

    await this.apply(actor, archetype, answered ? choices : {}, lv, 0, { skip });
    AM.log(3, `Archetype grants applied: ${archetype.name}`);
    return true;
  }

  /**
   * The archetype a character has for this class, if any.
   *
   * `||`, not `??` — see the same chain in LevelUpService.getArchetypesForClass.
   * a5e leaves `system.slug` as an empty string on several classes, and `??`
   * treats that as a value, so the archetype lookup matched on "" instead.
   */
  static archetypeOf(actor, classItem) {
    const slug = classItem?.slug
      || classItem?.system?.slug
      || String(classItem?.name ?? '').slugify?.({ strict: true })
      || '';
    if (!slug || !actor) return null;
    return actor.items.find(i => i.type === 'archetype' && i.system?.class === slug) ?? null;
  }

  /** Grants that belong to exactly this level — what a level-up has to ask for. */
  static describeForLevel(doc, lv = {}) {
    return this.describe(doc, lv).filter(g => {
      const grant = doc?.grants?.get?.(g.id);
      return grant && this.#isExactlyAtLevel(grant, lv);
    });
  }

  /** Feature grants introduced at exactly this level. */
  static async describeFeaturesForLevel(doc, lv = {}) {
    const all = await this.describeFeatures(doc, lv);
    return all.filter(f => {
      const grant = doc?.grants?.get?.(f.id);
      return grant && this.#isExactlyAtLevel(grant, lv);
    });
  }

  /**
   * Create one feature-ish item on the actor with its own grants taken over.
   *
   * The same three steps a feat, an archetype and a mixed-heritage gift all
   * need: read the document, create it with `noGrant` when the builder can
   * account for its grants, then apply the choices through a5e's own writers.
   *
   * @returns {Item|null} the created item, or null if it could not be added
   */
  /**
   * The heritage grant that hands out the gift.
   *
   * a5e labels it "Gifts" at 1st level and "Paragon Gifts" at 10th, both feature
   * grants with options; the level filter already separates them, so the label
   * is what distinguishes the gift from the traits that come alongside it.
   */
  static isGiftGrant(model) {
    return model?.type === 'feature'
        && /^gifts?$/i.test(String(model.label ?? '').trim())
        && (model.options ?? []).length > 0;
  }

  static async addFeatureItem(actor, uuid, choices = {}, lv = {}, label = 'item') {
    if (!actor || !uuid) return null;
    try {
      const doc = await fromUuid(uuid);
      if (!doc) { AM.log(1, `${label} not found:`, uuid); return null; }

      const data = doc.toObject();
      data._stats = data._stats || {};
      data._stats.compendiumSource = uuid;
      applyItemIcon(data);
      FeatureAutomation.apply(data);       // the bonuses a5e left in the text

      const absorb = await this.canAbsorb(doc, lv);
      const [created] = await actor.createEmbeddedDocuments('Item', [data],
                                                            absorb ? { noGrant: true } : {});
      if (created && absorb) await this.apply(actor, created, choices, lv);
      AM.log(3, `${label} added: ${doc.name}${absorb ? '' : ' (a5e handled its grants)'}`);
      return created ?? null;
    } catch (err) {
      AM.log(1, `${label} could not be added:`, err);
      ui.notifications.error(`${AM.NAME}: the ${label} could not be added — see the console.`);
      return null;
    }
  }

  /**
   * Add the archetype chosen for a class, with its own grants applied here.
   *
   * a5e creates it at the end of its grant routine and then sets its spellcasting
   * ability. Because that routine is suppressed, skipping this would mean the
   * archetype level passes and no archetype is ever gained.
   */
  static async applyArchetype(actor, uuid, lv = {}, choices = {}) {
    if (!actor || !uuid) return false;
    try {
      const doc = await fromUuid(uuid);
      if (!doc) { AM.log(1, 'Archetype not found:', uuid); return false; }

      const data = doc.toObject();
      data._stats = data._stats || {};
      data._stats.compendiumSource = uuid;

      const [created] = await actor.createEmbeddedDocuments('Item', [data], { noGrant: true });
      if (!created) return false;

      await this.apply(actor, created, choices, lv);

      // Archetypes can carry their own spellcasting ability, same as a class
      const options = created.system?.spellcasting?.ability?.options ?? [];
      const ability = options[0] ?? created.system?.spellcasting?.ability?.base ?? '';
      if (ability && ability !== 'none') {
        await created.update({ 'system.spellcasting.ability.value': ability });
      }

      AM.log(3, `Archetype added: ${created.name}`);
      return true;
    } catch (err) {
      AM.log(1, 'Archetype could not be applied:', err);
      ui.notifications.error(
        `${AM.NAME}: the archetype could not be applied — see the console.`
      );
      return false;
    }
  }

  /* ── class tail ───────────────────────────────────────── */

  /**
   * Everything a5e does for a CLASS item after its grants are applied.
   *
   * Its grant routine ends with three writes that are not grants at all, which is
   * why the class window could not simply be skipped:
   *   – the level's hit points, on the class item at system.hp.levels.<level>
   *   – the spellcasting ability, at system.spellcasting.ability.value
   *   – a spell book, configured for the class's casting resource
   * This mirrors that tail for a 1st-level class. Archetypes are not handled —
   * they are chosen at the class's archetypeLevel, never at creation.
   *
   * @param {object} opts
   * @param {number} opts.hpValue      hit points for level 1 (before CON)
   * @param {string} [opts.ability]    chosen spellcasting ability
   * @param {number} [opts.charLevel]  character level this class entry is for
   */
  static async applyClassTail(actor, classItem, { hpValue, ability, charLevel = 1 } = {}) {
    if (!actor || !classItem) return;
    const sys = classItem.system ?? {};

    const spellcasting = sys.spellcasting ?? {};
    const chosen = ability
      || spellcasting.ability?.options?.[0]
      || spellcasting.ability?.base
      || 'none';

    const clsUpdate = {};
    if (Number.isFinite(hpValue) && hpValue > 0) {
      clsUpdate[`system.hp.levels.${charLevel}`] = hpValue;
    }
    if (chosen) clsUpdate['system.spellcasting.ability.value'] = chosen;
    if (Object.keys(clsUpdate).length) {
      try { await classItem.update(clsUpdate); }
      catch (err) { AM.log(1, 'Class hit points / spellcasting ability failed:', err); }
    }

    if (!chosen || chosen === 'none') return;

    // Mark the actor's casting ability when this is the starting class
    try {
      if (actor.system?.classes?.startingClass === classItem.slug) {
        await actor.update({ 'system.attributes.spellcasting': chosen });
      }
    } catch (err) { AM.log(2, 'Could not set the actor spellcasting ability:', err); }

    await this.#ensureSpellBook(actor, classItem, chosen);
  }

  /** Create or configure the class's spell book, matching its casting resource. */
  static async #ensureSpellBook(actor, classItem, ability) {
    const book = {
      ability,
      name: `${classItem.name} Spell Book`,
      showSpellSlots: false
    };
    const resource = classItem.casting?.resource || 'slots';
    if      (resource === 'points')          book.showSpellPoints     = true;
    else if (resource === 'inventions')      book.showSpellInventions = true;
    else if (resource === 'artifactCharges') book.showArtifactCharges = true;
    else                                     book.showSpellSlots      = true;

    try {
      // More than one class means an additional book; otherwise configure the
      // one every character starts with, exactly as a5e does.
      if (Object.keys(actor.classes ?? {}).length > 1) {
        await actor.spellBooks.add(book);
      } else {
        const id = actor.spellBooks?.first()?._id;
        if (id) await actor.update({ [`system.spellBooks.${id}`]: book });
        else    await actor.spellBooks.add(book);
      }
      AM.log(3, `Spell book ready for ${classItem.name} (${resource}, ${ability})`);
    } catch (err) {
      AM.log(1, 'Spell book setup failed:', err);
    }
  }

  /**
   * Grants on this item that we are NOT taking over, so the caller can decide
   * whether a5e still needs to be involved.
   */
  static unsupported(doc) {
    const grants = doc?.system?.grants;
    if (!grants || typeof grants !== 'object') return [];
    return Object.entries(grants)
      .filter(([, g]) => this.#type(g) && this.#type(g) !== 'item'
                         && this.#type(g) !== 'feature' && !this.#isSupported(g))
      .map(([id, g]) => ({ id, type: this.#type(g), label: this.#name(g) || this.#type(g) }));
  }

  /* ── feature grants ───────────────────────────────────── */

  /** Guard against a feature that grants itself, directly or in a loop. */
  static #MAX_DEPTH = 6;

  /**
   * Can the builder own this item's whole grant set?
   *
   * `noGrant` is all-or-nothing per item: suppressing a5e's window also suppresses
   * every grant on it. So we only take over when nothing would be silently lost —
   * which means walking into the features a grant hands out, because those carry
   * grants of their own and a5e resolves them recursively.
   */
  static async canAbsorb(doc, lv = {}, depth = 0, seen = new Set()) {
    const prepared = this.#preparedGrants(doc);
    /* Nothing to model is nothing the builder cannot model. This returned
       false for an item with no grants at all unless it was nested, which sent
       it to a5e - harmless when a5e has nothing to ask, but the level-up now
       checks the character's archetype before taking a level over, and an
       archetype with no grants (an imported Oath of Redemption) handed every
       level after it to a5e's own window. */
    if (!prepared.length) return true;

    if (depth > this.#MAX_DEPTH) return false;
    await GrantPools.prime(prepared.map(([, g]) => g));

    for (const [, grant] of prepared) {
      const type = this.#type(grant);
      if (!type) continue;
      if (this.#isOwnedElsewhere(grant, doc?.type, doc)) continue;   // stripped before creation
      // A grant for a later level does not block absorption at this one
      if (!this.#appliesAtLevel(grant, lv)) continue;
      if (type === 'feature') {
        /* A choice with nothing the module can list - a pool whose filters it
           cannot judge - is a5e's to ask. Walked as a grant of no features,
           it was taken over and granted nothing. */
        if (this.#needsConfig(grant) && !this.#specOf(grant)?.options.length) {
          AM.log(2, `Absorption declined: feature grant "${this.#name(grant)}" on ${doc?.name} `
                  + `asks for something with no listable options`);
          return false;
        }
        if (await this.#featuresAbsorbable(grant, lv, depth, seen)) continue;
        AM.log(2, `Absorption declined: feature grant "${this.#name(grant) || type}" `
                + `on ${doc?.name} has something the builder cannot model`);
        return false;
      }
      if (this.#isSupported(grant, lv, doc?.type, doc)) continue;
      // Name the culprit — otherwise "a5e's window appeared" has no explanation
      AM.log(2, `Absorption declined: ${type} grant "${this.#name(grant)}" on ${doc?.name} `
              + `asks for something with no listable options`);
      return false;
    }
    return true;
  }

  /**
   * The documents a level's grant tree names, read a tier at a time: every
   * feature the items' grants at this level hand out (options included, as
   * canAbsorb walks them), then every feature those hand out, and so on.
   * The walks after it - canAbsorb, describeTree - read one branch at a time
   * and each read of a5e's class-features pack costs the server about a
   * second however few documents it asks for (it scans the 4055 entries;
   * measured 2026-10-02). Read by tier, a level's tree is two or three
   * requests instead of one per branch.
   */
  static async prefetchTree(docs, lv = {}, { deepOptions = true } = {}) {
    let tier = (docs ?? []).filter(Boolean);
    const seen = new Set();
    for (let depth = 0; tier.length && depth <= this.#MAX_DEPTH; depth++) {
      const uuids = [];
      const walk = [];          // the next tier: every document read, or only the granted-outright ones
      await GrantPools.prime(tier.flatMap(doc => this.#preparedGrants(doc).map(([, g]) => g)));
      for (const doc of tier) {
        for (const [, grant] of this.#preparedGrants(doc)) {
          const type = this.#type(grant);
          if (!this.#DOCUMENT_TYPES.has(type)) continue;
          if (!this.#appliesAtLevel(grant, lv)) continue;
          const spec = this.#specOf(grant);
          // A spell or a maneuver is read for its card; it grants nothing to walk into
          const nests = type === 'feature' || type === 'item';
          for (const [uuid, isBase] of [...(spec?.base ?? []).map(u => [u, true]), ...(spec?.options ?? []).map(u => [u, false])]) {
            if (seen.has(uuid)) continue;
            seen.add(uuid);
            uuids.push(uuid);
            if (nests && (isBase || deepOptions)) walk.push(uuid);
          }
        }
      }
      if (!uuids.length) break;
      await PackFilter.prefetch(uuids);
      // An option is read for its name and picture; what it holds only matters once picked (describeTree)
      tier = (await Promise.all(walk.map(u => fromUuid(u).catch(() => null)))).filter(Boolean);
    }
  }

  /** Every feature this grant can hand out must itself be absorbable. */
  static async #featuresAbsorbable(grant, lv, depth, seen) {
    const props = this.#specOf(grant);
    const uuids = [...(props?.base ?? []), ...(props?.options ?? [])];
    await PackFilter.prefetch(uuids.filter(u => !seen.has(u)));

    for (const uuid of uuids) {
      if (seen.has(uuid)) continue;                  // already cleared (or cycling)
      seen.add(uuid);
      /* A feature that cannot be read is left out, not the whole item. a5e's
         own packs link to features that do not exist - one trait each on the
         Carven, Mountain Dwarf, Deep Gnome, Deep Dwarf and Forsaken cultures, a
         3rd-level feature on the Revoker herald - and declining over it sent
         those five cultures to a5e's window at creation and the Revoker to it
         on every level-up. a5e cannot grant a missing feature either; the rest
         of the item is still the builder's to ask about. */
      let doc = null;
      try { doc = await fromUuid(uuid); } catch { doc = null; }
      if (!doc) {
        AM.log(2, `Grant on ${this.#name(grant) || 'a feature grant'} links a feature that cannot be read, skipped: ${uuid}`);
        continue;
      }
      if (!this.#preparedGrants(doc).length) continue;     // flat feature
      if (!await this.canAbsorb(doc, lv, depth + 1, seen)) return false;
    }
    return true;
  }

  /**
   * Feature grants on this item, as a UI model (base always granted).
   *
   * Each feature carries its own description. They are what the player is
   * actually being asked about — a heritage gift, a background feature, an
   * elective study — and a bare name says nothing about what it does. The
   * document is already being read for the name, so the text costs no extra
   * lookup.
   */
  static async describeFeatures(doc, lv = {}) {
    const out = [];

    // The document has to be read for the name anyway, so its description is
    // banked for the panel at the same time. Right-clicking a row then shows
    // text we already hold instead of resolving the uuid a second time.
    // null for a link that cannot be read - such an entry is dropped below, not drawn as its uuid
    /* The description is not enriched here. Enriching resolves every @UUID
       link in it - more documents read - for text only a right-click shows,
       and the panel reads and enriches it then (ItemDescPanel.#load). The
       prose check needs only the words, which the raw text has. */
    const entryFor = async (uuid) => {
      try {
        const d = await fromUuid(uuid);
        if (!d) return null;
        const raw = SiteText.stored(d);
        return {
          key: uuid,
          label: d.name ?? uuid,
          img:   d.img ?? '',            // the cards show it
          asksInProse: this.#asksInProse(d, raw)
        };
      } catch {
        return null;
      }
    };
    const readable = async (uuids) => (await Promise.all(uuids.map(entryFor))).filter(Boolean);

    // The options of its pools, then every document the grants below name, in one request a pack
    await GrantPools.prime(this.#preparedGrants(doc).map(([, g]) => g));
    await PackFilter.prefetch(this.#preparedGrants(doc)
      .filter(([, g]) => this.#DOCUMENT_TYPES.has(this.#type(g)))
      .flatMap(([, g]) => { const sp = this.#specOf(g); return [...(sp?.base ?? []), ...(sp?.options ?? [])]; }));

    for (const [id, grant] of this.#preparedGrants(doc)) {
      /* Item grants too: they hand out documents the same way - a maneuver from
         a class feature or a culture's Charging Leap, a heritage's needle gun -
         and a choice among them wants cards with names, not a row of uuids.
         So do a5e 1.4's spell and maneuver grants. Starting equipment on a
         class or background stays with the Equipment tab, and a class's first
         maneuvers with the Maneuvers step. */
      const type = this.#type(grant);
      if (!this.#DOCUMENT_TYPES.has(type)) continue;
      if (type !== 'feature' && this.#isOwnedElsewhere(grant, doc?.type, doc)) continue;
      if (!this.#appliesAtLevel(grant, lv)) continue;   // a later level's feature

      const spec = this.#specOf(grant) ?? { base: [], options: [], total: 0 };
      const baseEntries = await readable(spec.base);
      const options = await readable(spec.options);
      out.push({
        id,
        grant,                       // kept so the level can be re-checked later
        type:  'feature',
        label: this.#name(grant) || game.i18n.localize('am.grants.type-feature'),
        /* Nothing to choose, nothing to count. a5e 1.4.9 gives every grant a
           total of 1 by default, options or not, so a feature granted outright
           read "0/1" and stood as unfinished (reported 2026-10-26: "don't put
           these numbers on things with no choice"); and no more can be picked
           than there are options. */
        total: options.length ? Math.min(spec.total, options.length) : 0,
        base:      spec.base,
        baseUuids: spec.base,        // describeTree walks these for nested grants
        baseLabels: baseEntries.map(e => e.label),
        // Granted outright, but still the thing the player wants to read about
        baseEntries,
        options
      });
    }
    return out;
  }

  /**
   * Create the features a feature-grant hands out and record them the way a5e
   * does, so the grant can still be removed cleanly later.
   */
  /**
   * Create the items an item grant hands out, the way a5e does after its own
   * getApplyData: base items and the picked options, with the grant's quantity
   * override. Anything the character already has from the same compendium entry
   * is counted rather than created twice.
   */
  static async #applyItemGrant(actor, grant, chosenUuids) {
    if (this.#v14) return this.#applyItemGrant14(actor, grant, chosenUuids);
    const baseList = grant.items?.base ?? [];
    const options  = grant.items?.options ?? [];
    const total  = this.#allowance(grant.items?.total, options.length);
    const picked = (chosenUuids ?? [])
      .filter(u => options.some(o => o.uuid === u))
      .slice(0, total);
    const uuids = [...new Set([...baseList.map(o => o.uuid).filter(Boolean), ...picked])];
    const update = grant.getApplyData(actor, { uuids }) ?? {};
    if (!uuids.length) return { update, records: [], ids: [] };

    const quantityOf = new Map([...baseList, ...options].map(o => [o.uuid, o.quantityOverride]));
    const datas = [];
    for (const uuid of uuids) {
      try {
        const doc = await fromUuid(uuid);
        if (!doc) continue;
        const data = doc.toObject();
        data._stats = data._stats || {};
        data._stats.compendiumSource = uuid;
        const qty = Number(quantityOf.get(uuid));
        if (Number.isFinite(qty) && qty > 0 && data.system) data.system.quantity = qty;
        datas.push(data);
      } catch (err) { AM.log(2, `Item ${uuid} could not be read:`, err); }
    }

    const owned = datas.map(d => d._id).filter(id => id && actor.items.get(id));
    const fresh = datas.filter(d => !owned.includes(d._id));
    let ids = [...owned];
    if (fresh.length) {
      try {
        const created = await actor.createEmbeddedDocuments('Item', fresh, { keepId: true });
        ids = [...ids, ...created.map(i => i.id)];
      } catch (err) {
        AM.log(2, 'Item creation with keepId failed; retrying without it:', err);
        const created = await actor.createEmbeddedDocuments('Item', fresh);
        ids = [...ids, ...created.map(i => i.id)];
      }
    }
    return { update, records: [], ids };
  }

  /**
   * 1.4: a5e's writer reads the documents itself - quantity override and all -
   * and hands back the record; the items are made here, as a5e does after it,
   * and the record is told their ids.
   */
  static async #applyItemGrant14(actor, grant, chosenUuids) {
    return this.#applyDocumentGrant(actor, grant, chosenUuids);
  }

  /**
   * A grant that hands out documents - items, spells, maneuvers: a5e's writer
   * reads them itself (quantity override, exertion cost, uses and all) and
   * hands back the record; the documents are made here, as a5e makes them
   * after it, and the record is told their ids.
   */
  static async #applyDocumentGrant(actor, grant, chosenUuids) {
    const spec = this.#specOf(grant) ?? { base: [], options: [], total: 0 };
    const picked = (chosenUuids ?? []).filter(u => spec.options.includes(u)).slice(0, spec.total);
    const uuids = [...new Set([...spec.base, ...picked])];
    await PackFilter.prefetch(uuids);
    const res = await this.#applyData(actor, grant, { uuids });
    const ids = await this.#createDocuments(actor, grant, res.documents, uuids);
    return { update: res.actor, records: this.#withDocumentIds(res.items, grant, ids), ids };
  }

  /**
   * Make what a grant's writer handed back. Each carries the entry it came
   * from, matched by name and type to the uuids asked for, so the module's
   * pickers know it as held (ManeuverService.getActorManeuverKeys) and the
   * repairs can find it. @returns {Promise<string[]>} the ids made
   */
  static async #createDocuments(actor, grant, documents, uuids = []) {
    if (!documents?.length) return [];
    const sources = [];
    for (const uuid of uuids) {
      try { const d = fromUuidSync(uuid); if (d?.name) sources.push({ uuid, name: d.name, type: d.type }); } catch { /* unindexed */ }
    }
    const docs = documents.map(d => {
      const data = foundry.utils.deepClone(d);
      applyItemIcon(data);
      const from = sources.find(s => s.name === data.name && (!s.type || s.type === data.type));
      if (from && !data._stats?.compendiumSource) {
        data._stats = { ...(data._stats ?? {}), compendiumSource: from.uuid };
      }
      return data;
    });
    try { return (await actor.createEmbeddedDocuments('Item', docs)).map(i => i.id); }
    catch (err) {
      AM.log(2, `What the grant "${this.#name(grant)}" hands out could not be created:`, err);
      return [];
    }
  }

  /** The applied record of a document grant, told the ids of what was made. */
  static #withDocumentIds(records, grant, ids) {
    const key = `system.grants.${grant?.id}.applied`;
    return (records ?? []).map(r => {
      const applied = r?.[key];
      if (!applied || typeof applied !== 'object') return r;
      return { ...r, [key]: { ...applied, documentIds: [...ids] } };
    });
  }

  static async #applyFeatureGrant(actor, grant, chosenUuids) {
    // The grant's own reading, 1.4's config or 1.3's fields - see #specOf
    const spec    = this.#specOf(grant) ?? { base: [], options: [], total: 0 };
    const base    = spec.base;
    const options = spec.options;
    // Same allowance rule the picker was drawn with, or a choice the player was
    // shown and made would be silently dropped here.
    const total = spec.total;
    const picked = (chosenUuids ?? [])
      .filter(u => options.includes(u))
      .slice(0, total);

    const uuids = [...new Set([...base, ...picked])];
    if (!uuids.length) {
      const res = await this.#applyData(actor, grant, { uuids });
      return { update: res.actor, records: this.#withDocumentIds(res.items, grant, []), ids: [], items: [], had: [] };
    }
    // 1.4 lets a grant change what it hands out (config.changes); a5e merges it in
    const changes = (this.#v14 && grant.config?.changes && typeof grant.config.changes === 'object')
      ? grant.config.changes : null;

    const datas = [];
    for (const uuid of uuids) {
      try {
        const doc = await fromUuid(uuid);
        if (!doc) continue;
        const data = doc.toObject();
        if (changes) foundry.utils.mergeObject(data, changes);
        FeatureAutomation.apply(data);     // the bonuses a5e left in the text
        data._stats = data._stats || {};
        data._stats.compendiumSource = uuid;
        datas.push(data);
      } catch (err) { AM.log(2, `Feature ${uuid} could not be read:`, err); }
    }

    // Features keep their compendium _id, so anything the actor already has would
    // collide and make createEmbeddedDocuments throw — which is what stopped a
    // level-up dead. a5e filters the same way and counts the existing ones as
    // part of the grant's documentIds.
    // The one already there is found by its id, its recorded source, or - with
    // no source of another entry recorded - its name: a5e's own window makes
    // features under new ids, and matched by id alone, Fill In recording such a
    // grant made every one of them a second time.
    const ownedFor = (d) => {
      const uuid = d._stats?.compendiumSource;
      const sourceOf = (i) => i._stats?.compendiumSource ?? i.flags?.core?.sourceId ?? '';
      return (d._id && actor.items.get(d._id))
        ?? actor.items.find(i => uuid && sourceOf(i) === uuid)
        ?? actor.items.find(i => i.type === d.type && i.name === d.name && (!sourceOf(i) || sourceOf(i) === uuid))
        ?? null;
    };
    const owners = new Map(datas.map(d => [d, ownedFor(d)]));
    const alreadyOwned = datas.filter(d => owners.get(d)).map(d => owners.get(d).id);
    const fresh = datas.filter(d => !owners.get(d));
    // Returned so apply can walk them for grants that name this level.
    const had = datas
      .filter(d => owners.get(d))
      .map(d => ({ item: owners.get(d), uuid: d._stats.compendiumSource }));

    let ids = [...alreadyOwned], items = [];
    if (fresh.length) {
      try {
        const created = await actor.createEmbeddedDocuments('Item', fresh, { noGrant: true, keepId: true });
        ids = [...ids, ...created.map(i => i.id)];
        items = [...created];
      } catch (err) {
        // Retry without keepId rather than abandoning the level: a duplicate id
        // is worth working around, a lost feature is not.
        AM.log(2, 'Feature creation with keepId failed; retrying without it:', err);
        const created = await actor.createEmbeddedDocuments('Item', fresh, { noGrant: true });
        ids = [...ids, ...created.map(i => i.id)];
        items = [...created];
      }
    }
    /* a5e's writer for the record. In 1.4 it also returns the documents to
       make; they are made above instead, from the same reads, so that each
       carries the uuid its own nested choices are filed under. */
    const res = await this.#applyData(actor, grant, { uuids });
    return { update: res.actor, records: this.#withDocumentIds(res.items, grant, ids), ids, items, had };
  }
}
