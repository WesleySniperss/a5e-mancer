import { AM } from '../am.js';
import { MAGIC_MANEUVERS } from '../data/magicManeuversData.js';
import { ConditionAutomation } from './conditionAutomation.js';
import { ConditionSource } from './conditionSource.js';
import { MagicDamage } from './magicDamage.js';
import { MagicField } from './magicField.js';
import { ManeuverSaves } from './maneuverSaves.js';
import { SpellConditions } from './spellConditions.js';

/**
 * What each magic maneuver does, run for the table (asked 2026-12-27).
 *
 * MagicCast draws the buttons and posts a note when one is pressed; the note
 * carries `flags.a5e-mancer.magic`: { id, item, caster, card, on: [creatures] }.
 * The active GM's client (with none, the note's author) reads it here and does
 * the thing. Three kinds of doing:
 *   - a mark: an effect on the creature, named for the maneuver, with its time
 *     and flag `magicMark`. What spends it is heard of below: an attack card, a
 *     wound, a move, a turn.
 *   - buttons on the note: damage to press on, creature by creature (`hit`),
 *     because resistances and who is hostile are the GM's to say; or a save to
 *     roll (`saves`).
 *   - words to the one who asked: Insight, Premonition, Farsight, Bypass.
 * A few are only charged and named (Suggestion, Bend, Reflection, Seeking):
 * a5e holds nothing they could change.
 *
 * Reactions (Harvest, Ricochet, Riposte, Countercast) are offered when their
 * event is seen, in a card whispered to whoever plays the caster (`magicAsk`).
 */
const MARK = MagicDamage.MARK;
const SPELL_ATTACKS = ['meleeSpellAttack', 'rangedSpellAttack'];
const VENOM = ['1d4', '1d6', '1d8'];
/** Conditions Cleansing can shorten */
const AILMENTS = new Set(['blinded', 'charmed', 'confused', 'dazzled', 'deafened', 'disarmed', 'distracted', 'doomed', 'enervated', 'fixated',
  'frightened', 'grappled', 'incapacitated', 'paralyzed', 'petrified', 'poisoned', 'rattled', 'restrained', 'slowed', 'stunned', 'turned', 'unconscious']);
/** A spell slot in spell points, for casters who use them */
const POINTS = [0, 2, 3, 5, 6, 7, 9, 10, 11, 13];

const attackTypes = () => Object.keys(CONFIG.A5E?.attackTypes ?? { meleeWeaponAttack: 1, rangedWeaponAttack: 1, meleeSpellAttack: 1, rangedSpellAttack: 1 });
const half = (list) => list.map(h => ({ ...h, n: Math.floor(h.n / 2) })).filter(h => h.n > 0);

/**
 * who   'foe': one creature the spell was cast at; 'all': every one of them;
 *       'healed': one creature, friend first; null: nobody
 * fits  what the table must show for it to be offered at that creature
 * run   what is done; what it returns goes on the note (hit, saves)
 */
export const RIDERS = {
  ice:       { who: 'foe', run: async (c) => { await ManeuverSaves.give(c.item, 'ice', c.on[0].doc, c.card?.id); } },
  psychic:   { who: 'foe', run: async (c) => { await ManeuverSaves.give(c.item, 'psychic', c.on[0].doc); } },
  acid:      { who: 'foe', run: async (c) => { await MagicEffects.mark(c, { weak: 'slashing', attack: true }, 'yoursEnd'); } },
  force:     { who: 'foe', run: async (c) => { await MagicEffects.mark(c, { weak: 'piercing', attack: true }, 'yoursEnd'); } },
  necrotic:  { who: 'foe', run: async (c) => { await MagicEffects.mark(c, { attack: true }, 'yoursEnd'); } },
  radiant:   { who: 'foe', run: async (c) => { await MagicEffects.mark(c, {}, 'yoursEnd'); } },
  thunder:   { who: 'foe', run: async (c) => { await MagicEffects.mark(c, { dc: MagicEffects.dcOf(c) }, 'yoursEnd', { statuses: ['deafened'] }); } },
  fire:      { who: 'foe', fits: (c, actor) => MagicEffects.earlierFire(c, actor) > 0,
               run: (c) => ({ hit: MagicEffects.hits(c.on[0], [{ type: 'fire', n: MagicEffects.earlierFire(c, c.on[0].doc) }]) }) },
  lightning: { who: 'foe', fits: (c) => MagicEffects.around(c, 15).length > 0, run: (c) => ({ hit: MagicEffects.around(c, 15).flatMap(t => MagicEffects.hits(MagicField.creature(t), MagicDamage.fromCard(c.card, c.on[0].doc, 'lightning'))) }) },
  poison:    { who: 'foe', run: async (c) => {
    await MagicEffects.mark(c, { die: 0, dc: MagicEffects.dcOf(c), ability: MagicEffects.abilityOf(c) }, '1m', { changes: MagicEffects.venom(0) });
  } },
  pressure:  { who: 'foe', run: (c) => ({ hit: MagicEffects.hits(c.on[0], half(MagicDamage.ofCard(c.card))) }) },
  peak:      { who: null, run: async (c) => { await MagicEffects.highest(c.card, 'damage'); } },
  bypass:    { who: 'foe', anyone: true, run: async (c) => { await MagicEffects.bareArmor(c); } },
  resonance: { who: 'all', fits: (c, actor) => MagicEffects.echoes(c.card, actor),
               run: async (c) => { for (const x of c.on) await MagicEffects.hinder(x.doc, c.item, MagicEffects.abilityOf(c), 'resonance'); } },
  /* Without a save and at any distance it dragged whoever a cantrip hit into the middle of the party. 60 feet is the user's number (2027-01-02) */
  exchange:  { who: 'foe', reach: 60, save: 'con', run: (c) => {
    const { token, actor, name } = c.on[0];
    return { saves: [{ token, actor, name, what: 'exchange', ability: 'con', dc: MagicEffects.dcOf(c), by: c.caster.uuid, spot: token }] };
  } },
  'soul-link': { who: 'all', least: 2, run: async (c) => {
    const link = foundry.utils.randomID();
    for (const x of c.on) await MagicEffects.mark(c, { link, with: c.on.map(o => o.doc.uuid) }, 'yoursEnd', { target: x.doc });
  } },
  'generous-hand': { who: null, run: async (c) => { await MagicEffects.highest(c.card, 'healing'); } },
  cleansing: { who: 'healed', fits: (c, actor) => MagicEffects.ailments(actor).length > 0,
               run: async (c) => { await MagicEffects.shorten(c.on[0].doc, c.magic.ailment, c.magic.n); } },
  stay:      { who: 'foe', run: async (c) => { await MagicEffects.mark(c, {}, 'yours'); } },
  insight:   { who: 'foe', run: async (c) => { await MagicEffects.tellWards(c); } },
  premonition: { who: 'foe', run: async (c) => { await MagicEffects.tellWeakest(c); } },
  farsight:  { who: 'foe', run: async (c) => { await MagicEffects.askNextMove(c); } },
  forewarning: { who: 'foe', run: async (c) => {
    await MagicEffects.mark(c, {}, 'yours', { changes: attackTypes().map(t => ({ key: `system.rolls.attack.${t}.outgoing.rollMode`, type: 'add', value: -1, phase: 'initial' })) });
  } },
  countercast: { who: null, pay: (c) => MagicEffects.slotSpent(c.caster, Math.max(1, Math.floor((c.magic.level ?? 0) / 2)), c.magic.level > 0), run: async (c) => { await MagicEffects.contest(c); } },
  recall:    { who: null, pay: (c) => MagicEffects.slotBack(c.caster, Number(c.card?.system?.castingLevel) || 0) },
  steadfast: { who: null, run: async (c) => {
    await MagicEffects.mark(c, {}, 'yoursEnd', { target: c.caster, changes: [{ key: 'flags.a5e.effects.movement.allDistances', type: 'multiply', value: '0.5', phase: 'initial' }] });
  } },
  reflection: { who: null }, bend: { who: null }, seeking: { who: null }, suggestion: { who: null },
  harvest: { who: null }, ricochet: { who: null }, riposte: { who: null }, residue: { who: null }
};

export class MagicEffects {

  static get offers() {
    try { return game.settings.get(AM.ID, 'magicOffers') !== false; } catch { return true; }
  }

  static esc(s) {
    const str = String(s ?? '');
    return foundry.utils?.escapeHTML?.(str) ?? str.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /** Whether this client does what everyone's client heard about */
  static acts(message) {
    if (game.users.activeGM) return game.user.isActiveGM;
    return message ? message.author?.id === game.user.id : false;
  }

  static idOf(item) {
    return item?.type === 'maneuver' ? item.flags?.[AM.ID]?.maneuverId ?? null : null;
  }

  static known(actor, id) {
    return actor?.items?.find?.(i => this.idOf(i) === id) ?? null;
  }

  static exertion(actor) {
    return Number(actor?.system?.attributes?.exertion?.current) || 0;
  }

  /** Residue's exertion is its spell's level */
  static cost(id, card = null) {
    const def = MAGIC_MANEUVERS.find(m => m.id === id);
    return def?.costPerSpellLevel ? Number(card?.system?.castingLevel) || 0 : Number(def?.cost) || 0;
  }

  /* ── a use of one ────────────────────────────────────────── */

  static context(magic) {
    const item = MagicField.doc(magic.item);
    return {
      id: magic.id, magic, item,
      caster: item?.actor ?? MagicField.doc(magic.caster),
      card: game.messages.get(magic.card) ?? null,
      on: (magic.on ?? []).map(x => ({ ...x, doc: MagicField.actorOf(x) })).filter(x => x.doc)
    };
  }

  static saveOf(card) {
    return (card?.system?.prompts ?? []).find(p => p?.type === 'savingThrow' && p.ability) ?? null;
  }

  /** The caster's spell save DC: the card's own when the spell asks for a save */
  static dcOf({ card, caster }) {
    return Number(this.saveOf(card)?.dc) || Number(caster?.system?.attributes?.spellDC) || 10;
  }

  /** The ability its spell calls a save of; Constitution when it calls for none */
  static abilityOf({ card }) {
    return this.saveOf(card)?.ability ?? 'con';
  }

  static ability(key) {
    return game.i18n.localize(CONFIG.A5E?.abilities?.[key] ?? key);
  }

  static type(key) {
    return key ? game.i18n.localize(CONFIG.A5E?.damageTypes?.[key] ?? key).toLowerCase() : 'damage';
  }

  /** What a maneuver did, in one line */
  static say(c, more = {}) {
    const data = {
      who: c.on.map(x => x.name).join(', '), by: c.caster?.name ?? '', spell: c.card?.system?.actorName ?? '',
      dc: this.dcOf(c), ability: this.ability(RIDERS[c.id]?.save ?? this.abilityOf(c)), ...more
    };
    return game.i18n.format(`am.magic.did.${c.id}`, Object.fromEntries(Object.entries(data).map(([k, v]) => [k, this.esc(v)])));
  }

  static async note(actor, html, extra = {}) {
    return ChatMessage.create({
      content: `<p class="am-condition-note">${html}</p>`,
      speaker: ChatMessage.getSpeaker({ actor }),
      style: CONST.CHAT_MESSAGE_STYLES.OTHER,
      ...extra
    });
  }

  static #line(name, html) {
    return `<strong>${this.esc(name)}</strong>: ${html}`;
  }

  /** The players of a character; for one nobody plays, the GMs */
  static ears(actor) {
    const players = game.users.filter(u => !u.isGM && u.active && actor?.testUserPermission?.(u, 'OWNER')).map(u => u.id);
    return players.length ? players : game.users.filter(u => u.isGM).map(u => u.id);
  }

  static tell(c, html) {
    return this.note(c.caster, this.#line(c.item.name, html), { whisper: this.ears(c.caster) });
  }

  /** On the acting client: a note's maneuver carried out */
  static async run(message) {
    const magic = message.flags?.[AM.ID]?.magic;
    const rider = RIDERS[magic?.id];
    if (!rider?.run || !this.acts(message)) return;
    const c = this.context(magic);
    if (!c.item || !c.caster || (rider.who && !c.on.length)) return;
    const patch = await rider.run(c);
    if (patch) await message.update({ [`flags.${AM.ID}.magic`]: { ...magic, ...patch } });
  }

  /* ── marks ───────────────────────────────────────────────── */

  static marksOf(actor, id = null) {
    return (actor?.effects?.contents ?? []).filter(e => {
      const mark = e.flags?.[AM.ID]?.[MARK];
      return !!mark && !e.disabled && (!id || mark.id === id);
    });
  }

  static async unmark(actor, effects) {
    const ids = effects.map(e => e.id).filter(id => actor.effects.has(id));
    if (!ids.length) return;
    try { await actor.deleteEmbeddedDocuments('ActiveEffect', ids, { amMagic: true }); }
    catch (err) { if (!/does not exist/i.test(String(err?.message ?? err))) throw err; }
  }

  static async mark(c, data, lasts, { target = c.on[0]?.doc, statuses = [], changes = [] } = {}) {
    if (!target) return;
    if (!target.isOwner) {
      ui.notifications.warn(game.i18n.format('am.spellConditions.noGM', { names: target.name }));
      return;
    }
    await this.unmark(target, this.marksOf(target, c.id));
    const effect = {
      name: c.item.name, img: c.item.img, origin: c.item.uuid,
      description: `<p>${this.say({ ...c, on: c.on.filter(x => x.doc === target).length ? c.on.filter(x => x.doc === target) : c.on })}</p>`,
      showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON?.ALWAYS ?? 2,
      statuses, system: { changes },
      flags: { [AM.ID]: { [MARK]: { id: c.id, caster: c.caster.uuid, card: c.card?.id ?? null, ...data } } }
    };
    const time = SpellConditions.timing(lasts, c.item, target);
    if (time) { effect.duration = time.duration; effect.start = time.start; }
    await target.createEmbeddedDocuments('ActiveEffect', [effect]);
  }

  /** Marks an attack took with it: off the creature. Ice's effect stays while its save half is unspent */
  static async taken(marks) {
    for (const m of marks) {
      const effect = MagicField.doc(m.effect);
      if (!effect?.parent?.isOwner) continue;
      if (effect.flags?.[AM.ID]?.[ManeuverSaves.FLAG]) await effect.update({ [`flags.${AM.ID}.-=${MARK}`]: null });
      else await this.unmark(effect.parent, [effect]);
    }
  }

  /** Disadvantage on a creature's next save of one ability; ManeuverSaves takes it off when that is rolled */
  static async hinder(actor, item, ability, id) {
    if (!actor?.isOwner || !ability) return;
    const time = SpellConditions.timing('yoursEnd', item, actor);
    await actor.createEmbeddedDocuments('ActiveEffect', [{
      name: item.name, img: item.img, origin: item.uuid,
      description: `<p>${this.esc(game.i18n.format('am.magic.hindered', { ability: this.ability(ability) }))}</p>`,
      showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON?.ALWAYS ?? 2,
      system: { changes: [{ key: `system.abilities.${ability}.save.rollMode`, type: 'add', value: -1, phase: 'initial' }] },
      flags: { [AM.ID]: { [ManeuverSaves.FLAG]: { id, abilities: [ability], caster: item.actor?.uuid ?? null } } },
      ...(time ? { duration: time.duration, start: time.start } : {})
    }]);
  }

  /** Poison's die on everything a d20 is rolled for, with the keys a5e's own Bane uses */
  static venom(step) {
    const formula = `-${VENOM[step]}`, label = game.i18n.localize('am.magic.venom');
    const abilities = Object.keys(CONFIG.A5E?.abilities ?? { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 });
    const change = (key, value) => ({ key: `flags.a5e.effects.bonuses.${key}`, type: 'custom', phase: 'initial', value: { formula, label, default: true, ...value } });
    return [
      change('abilities', { context: { abilities, types: ['save', 'check'], requiresProficiency: false } }),
      ...attackTypes().map(type => change('attacks', { context: { attackTypes: [type] }, img: 'icons/svg/downgrade.svg' }))
    ];
  }

  /* ── damage to press on ──────────────────────────────────── */

  static hits(creature, list) {
    return list.filter(h => h.n > 0).map(h => ({ token: creature.token, actor: creature.actor, name: creature.name, n: h.n, type: h.type }));
  }

  /** Whether a creature is that near its caster; one with no token on the scene is the table's to judge */
  static within(caster, creature, feet) {
    const b = MagicField.doc(creature.token) ?? MagicField.tokenOf(creature.doc ?? MagicField.actorOf(creature));
    const a = MagicField.tokenOf(caster, b?.parent);
    return !a || !b || a.parent !== b.parent || MagicField.feet(a, b) <= feet;
  }

  /** The caster's enemies near the creature this was used on */
  static around(c, feet) {
    const near = MagicField.doc(c.on[0]?.token) ?? MagicField.tokenOf(c.on[0]?.doc);
    const caster = MagicField.side(c.caster, near?.parent);
    return near && caster ? MagicField.foesNear(caster, near, feet) : [];
  }

  /** Fire a creature took since the caster's previous turn began, before this spell */
  static earlierFire({ caster, card }, actor) {
    const combat = MagicField.fight(caster, actor);
    const start = combat ? MagicField.previousTurn(combat, caster) : null;
    return start ? MagicDamage.since(actor, 'fire', { combat, start, not: card?.id ?? null }) : 0;
  }

  /** Was a spell of this card's school cast at this creature earlier this round? */
  static echoes(card, actor) {
    const cast = card?.flags?.[AM.ID]?.[MagicDamage.CAST], school = MagicField.spellOf(card)?.system?.schools?.primary;
    if (!cast?.k || !school) return false;
    return game.messages.contents.slice(-120).some(m => {
      const other = m.flags?.[AM.ID]?.[MagicDamage.CAST];
      if (m === card || m.timestamp > card.timestamp || other?.k !== cast.k || other.r !== cast.r) return false;
      if (!(other.at ?? []).some(x => x.actor === actor.uuid)) return false;
      return MagicField.spellOf(m)?.system?.schools?.primary === school;
    });
  }

  /* ── one-off deeds ───────────────────────────────────────── */

  /** Every die of the card's damage (or healing) counts as its highest number */
  static async highest(card, kind) {
    if (!card) return;
    const data = foundry.utils.deepClone(card.system.rollData ?? []), cantrip = MagicField.cantripTypes(card);
    const counts = (d) => d?.type === kind && (!cantrip || cantrip.has(d.damageType));
    const best = (json, Cls) => {
      let was = 0, now = 0;
      const walk = (terms) => {
        for (const t of terms ?? []) {
          for (const r of t.faces ? t.results ?? [] : []) {
            if (r.active === false || r.discarded) continue;
            was += r.result; now += t.faces; r.result = t.faces;
          }
          if (t.roll?.terms) walk(t.roll.terms);
          for (const inner of t.rolls ?? []) walk(inner.terms);
        }
      };
      walk(json.terms);
      /* What a critical hit adds is the same dice once more, as a number */
      for (const t of json.terms ?? []) if (t.class === 'NumericTerm' && /crit/i.test(t.options?.flavor ?? '') && was) t.number = Math.round(t.number / was * now);
      const roll = Cls.fromData(json);
      roll._total = roll._evaluateTotal();
      return roll;
    };
    const rolls = card.rolls.map((roll, i) => (counts(data[i]) ? best(foundry.utils.deepClone(roll.toJSON()), roll.constructor) : roll));
    for (const d of data) if (counts(d) && d.critRoll) d.critRoll = best(d.critRoll, CONFIG.Dice.DamageRoll ?? Roll).toJSON();
    await card.update({ rolls, 'system.rollData': data });
  }

  /** Exchange: the two stand in each other's place. True when they do */
  static async swap(c) {
    const b = MagicField.doc(c.on[0].token) ?? MagicField.tokenOf(c.on[0].doc);
    const a = MagicField.tokenOf(c.caster, b?.parent);
    if (!a || !b || a === b || a.parent !== b.parent) {
      ui.notifications.warn(game.i18n.localize('am.magic.no-tokens'));
      return false;
    }
    if (!a.isOwner || !b.isOwner) {
      ui.notifications.warn(game.i18n.format('am.spellConditions.noGM', { names: b.name }));
      return false;
    }
    const spot = (t) => ({ x: t.x, y: t.y, elevation: t.elevation, ...(t.level === undefined ? {} : { level: t.level }), action: 'displace' });
    await a.parent.updateEmbeddedDocuments('Token', [{ _id: a.id }, { _id: b.id }],
      { movement: { [a.id]: { waypoints: [spot(b)] }, [b.id]: { waypoints: [spot(a)] } } });
    return true;
  }

  /** Bypass: the armor class without the shield, for the GM */
  static async bareArmor(c) {
    const target = c.on[0]?.doc, ac = target?.system?.attributes?.ac;
    const shield = (ac?.changes?.bonuses?.components ?? []).find(x => MagicField.doc(x.id)?.system?.objectType === 'shield');
    const n = Number(shield?.value) || 0;
    await this.note(c.caster, this.#line(c.item.name, this.esc(game.i18n.format(n ? 'am.magic.bare' : 'am.magic.no-shield', { who: c.on[0].name, ac: ac?.value ?? '?', bare: (Number(ac?.value) || 0) - n }))),
      { whisper: game.users.filter(u => u.isGM).map(u => u.id) });
  }

  static async tellWards(c) {
    const traits = c.on[0].doc.system?.traits ?? {};
    const list = (key) => [...(traits[key] ?? [])].map(t => this.type(t)).join(', ');
    const resist = list('damageResistances'), immune = list('damageImmunities');
    await this.tell(c, this.esc(game.i18n.format('am.magic.wards', {
      who: c.on[0].name, resist: resist || game.i18n.localize('am.magic.nothing'), immune: immune || game.i18n.localize('am.magic.nothing')
    })));
  }

  static async tellWeakest(c) {
    const saves = Object.entries(c.on[0].doc.system?.abilities ?? {}).map(([key, a]) => [key, Number(a?.save?.deterministicBonus ?? a?.save?.mod)]).filter(([, n]) => Number.isFinite(n));
    if (!saves.length) return;
    const least = Math.min(...saves.map(([, n]) => n));
    await this.tell(c, this.esc(game.i18n.format('am.magic.weakest', { who: c.on[0].name, saves: saves.filter(([, n]) => n === least).map(([k]) => this.ability(k)).join(', ') })));
  }

  /** Farsight: the GM picks from what the creature can do, the caster hears it */
  static async askNextMove(c) {
    const actor = c.on[0].doc, seen = new Set();
    const rank = (i) => (i.type === 'object' ? 0 : i.type === 'spell' ? 2 : 1);
    const can = actor.items.contents.filter(i => {
      if (i.type === 'interaction') return ['Dash', 'Disengage', 'Dodge', 'Hide'].includes(i.name);
      if (i.type === 'object' && (i.system.objectType !== 'weapon' || i.system.equippedState === 0)) return false;
      return [...(i.actions?.values?.() ?? [])].some(a => /action/i.test(a.activation?.type ?? ''));
    }).sort((a, b) => rank(a) - rank(b) || (a.type === 'interaction') - (b.type === 'interaction')).map(i => i.name)
      .filter(n => !seen.has(n) && seen.add(n)).slice(0, 18);
    await this.note(c.caster, this.#line(c.item.name, this.esc(game.i18n.format('am.magic.next-move', { who: c.on[0].name }))), {
      whisper: game.users.filter(u => u.isGM).map(u => u.id),
      flags: { [AM.ID]: { magicAsk: { id: 'farsight', item: c.item.uuid, caster: c.caster.uuid, name: c.on[0].name, moves: can } } }
    });
  }

  /* ── spell slots ─────────────────────────────────────────── */

  /** What gives a slot (or its points) back, for one update with the exertion */
  static slotBack(actor, level) {
    const res = actor?.system?.spellResources ?? {}, slot = res.slots?.[level];
    if (!level) return {};
    const most = (r) => Math.max(Number(r?.max) || 0, Number(r?.override) || 0);
    const back = (r, n) => Math.max(Number(r.current) || 0, Math.min(most(r), (Number(r.current) || 0) + n));
    if (most(slot)) return { [`system.spellResources.slots.${level}.current`]: back(slot, 1) };
    if (most(res.points)) return { 'system.spellResources.points.current': back(res.points, POINTS[Math.min(level, 9)]) };
    return {};
  }

  /** What spends the lowest slot of at least this level; null when there is none */
  static slotSpent(actor, level, needed = true) {
    if (!needed) return {};
    const res = actor?.system?.spellResources ?? {};
    for (let l = level; l <= 9; l++) {
      const n = Number(res.slots?.[l]?.current) || 0;
      if (n > 0) return { [`system.spellResources.slots.${l}.current`]: n - 1 };
    }
    const points = Number(res.points?.current) || 0;
    if (points >= POINTS[level]) return { 'system.spellResources.points.current': points - POINTS[level] };
    ui.notifications.warn(game.i18n.format('am.magic.no-slot', { n: level }));
    return null;
  }

  /** Countercast: the two spellcasters' checks against each other */
  static async contest(c) {
    const foe = MagicField.actorOf(c.magic.foe);
    if (!foe) return;
    const roll = async (actor) => {
      const key = actor.system?.attributes?.spellcasting || 'int';
      const formula = actor.getDefaultAbilityCheckData?.(key, {})?.rollFormula || `1d20 + ${Number(actor.system?.abilities?.[key]?.check?.mod) || 0}`;
      return new Roll(formula, actor.getRollData()).evaluate();
    };
    const mine = await roll(c.caster), theirs = await roll(foe);
    const won = mine.total > theirs.total;
    await this.note(c.caster, this.#line(c.item.name, game.i18n.format(won ? 'am.magic.turned' : 'am.magic.not-turned', {
      by: this.esc(c.caster.name), foe: this.esc(c.magic.foe.name), n: mine.total, m: theirs.total, spell: this.esc(c.magic.spell)
    })), { rolls: [mine, theirs], sound: CONFIG.sounds?.dice });
  }

  /* ── Cleansing ───────────────────────────────────────────── */

  /** The healing dice on a card */
  static healingDice(card) {
    const data = card?.system?.rollData ?? [];
    return (card?.rolls ?? []).reduce((n, roll, i) => (data[i]?.type === 'healing' && data[i].healingType !== 'temporaryHealing'
      ? n + (roll.dice ?? []).reduce((k, d) => k + (Number(d.number) || 0), 0) : n), 0);
  }

  /** What ails a creature and runs out: [{ id, status, name, rounds }] */
  static ailments(actor) {
    const out = [];
    for (const effect of actor?.effects ?? []) {
      if (effect.disabled || ConditionSource.isForeign?.(effect)) continue;
      const status = [...(effect.statuses ?? [])].find(s => AILMENTS.has(s)) ?? null;
      const mark = effect.flags?.[AM.ID]?.[MARK];
      const given = MagicField.doc(effect.origin);
      const giver = given?.documentName === 'Actor' ? given : given?.actor;
      const hostile = giver && giver !== actor && giver.uuid !== actor.uuid && MagicField.foes(MagicField.tokenOf(actor), MagicField.tokenOf(giver));
      if (!status && !(hostile && mark?.id !== 'steadfast')) continue;
      const rounds = this.#roundsLeft(actor, effect, status);
      if (rounds > 0) out.push({ id: effect.id, status, name: effect.name, rounds });
    }
    return out;
  }

  static #roundsLeft(actor, effect, status) {
    const byHand = status ? Number(actor.flags?.[AM.ID]?.durations?.[status]) || 0 : 0;
    if (byHand) return byHand;
    const d = effect.updateDuration?.() ?? effect.duration ?? {}, round = CONFIG.time?.roundTime || 6;
    if (!Number.isFinite(d.value)) {
      /* No time of its own: what its spell's action says it lasts */
      const n = Number(ConditionAutomation.effectRounds?.(effect));
      return Number.isFinite(n) ? n : 0;
    }
    if (d.units === 'turns') return 1;
    if (d.units === 'rounds') return Math.max(1, Number.isFinite(d.remaining) ? d.remaining : d.value);
    if (Number.isFinite(d.secondsRemaining)) return Math.ceil(d.secondsRemaining / round);
    return Math.ceil(d.value * ({ seconds: 1, minutes: 60, hours: 3600, days: 86400 }[d.units] ?? round) / round);
  }

  /** So many rounds off one ailment; at none left it is over */
  static async shorten(actor, ailment, n) {
    const effect = actor.effects.get(ailment?.id);
    if (!effect || !actor.isOwner) return;
    const { status } = ailment, left = this.#roundsLeft(actor, effect, status) - n;
    const byHand = status && Number(actor.flags?.[AM.ID]?.durations?.[status]) > 0;
    if (left <= 0) {
      await this.unmark(actor, [effect]);
      if (byHand) await ConditionAutomation.clearRounds(actor, [status]);
      return;
    }
    if (byHand) { await ConditionAutomation.setRounds(actor, status, left); return; }
    const d = effect.duration, round = CONFIG.time?.roundTime || 6;
    if (!Number.isFinite(d.value)) {
      const Effect = CONFIG.ActiveEffect.documentClass, combat = MagicField.fight(actor);
      await effect.update({ duration: { value: left, units: 'rounds', expiry: 'turnStart' }, start: (combat ? Effect.getEffectStart?.(combat) : Effect.getEffectStart?.()) ?? effect.start });
    } else if (d.units === 'rounds') await effect.update({ 'duration.value': d.value - n });
    else await effect.update({ 'duration.units': 'seconds', 'duration.value': Math.round(d.value * ({ seconds: 1, minutes: 60, hours: 3600, days: 86400 }[d.units] ?? round)) - n * round });
  }

  /* ── what is heard ───────────────────────────────────────── */

  static install() {
    MagicDamage.onDealt = (plan) => this.#dealt(plan);
    this.#wrapPrepare();
    const heard = (what, act) => (...args) => { act(...args)?.catch?.(err => AM.log(1, `Magic maneuvers, ${what}:`, err)); };
    Hooks.on('createChatMessage', heard('a card', (message) => this.#onCard(message)));
    Hooks.on('combatTurnChange', heard('a turn', (combat, previous, current) => this.#onTurn(combat, current)));
    Hooks.on('moveToken', heard('a move', (token, movement, { a5eMancer: how } = {}) => (how?.forced && !how.own?.includes(token.id) ? null : this.#onMove(token, movement))));
    Hooks.on('deleteActiveEffect', heard('an effect ending', (effect, options) => (options?.amMagic ? null : this.#onEffectGone(effect))));
  }

  static async #onCard(message) {
    const flags = message.flags?.[AM.ID] ?? {};
    if (flags.magic) {
      /* The card that asked: a whispered one has done its work, Steadfast's says what happened and stays */
      const asked = game.messages.get(flags.magic.ask);
      if (asked?.whisper.length && this.acts(message)) await asked.delete();
      return this.run(message);
    }
    if (flags.save && message.system?.rollType === 'savingThrow') return this.#onSave(message, flags.save);
    if (message.type !== 'item' || !this.acts(message)) return;
    const cast = flags[MagicDamage.CAST];
    const spell = MagicField.spellOf(message), item = spell ?? MagicField.doc(message.system?.itemId), actor = item?.actor ?? MagicField.doc(message.system?.actorId);
    if (cast?.marks?.length) {
      await this.taken(cast.marks);
      const save = this.saveOf(message);
      for (const m of cast.marks.filter(x => x.id === 'radiant' && save)) await this.hinder(MagicField.doc(m.actor), MagicField.doc(m.item) ?? item, save.ability, 'radiant');
    }
    if (!actor) return;
    if (MagicDamage.isAttack(message)) await this.unmark(actor, this.marksOf(actor, 'forewarning'));
    if (!spell) return;
    const deaf = spell.system?.components?.vocalized ? this.marksOf(actor, 'thunder')[0]?.flags[AM.ID][MARK] : null;
    if (deaf) {
      await this.#askSave(actor, { what: 'thunder', ability: 'con', dc: deaf.dc, spell: item.name },
        game.i18n.format('am.magic.deaf-cast', { who: this.esc(actor.name), spell: this.esc(item.name), dc: deaf.dc }));
    }
    if (this.offers && MagicDamage.wanted) await this.#countercasters(message, item, actor);
  }

  /** A card with a save to roll. What it is for goes with the roll (ConditionAutomation.expectSave) */
  static async #askSave(actor, save, html, extra = {}) {
    const creature = MagicField.creature(actor.token ?? MagicField.tokenOf(actor)) ?? { token: null, actor: actor.uuid, name: actor.name };
    return this.note(actor, html, { flags: { [AM.ID]: { magic: { id: 'save', saves: [{ ...creature, actor: actor.uuid, ...save }] } } }, ...extra });
  }

  static async #onSave(message, save) {
    if (!this.acts(message)) return;
    const total = Number(message.rolls?.[0]?.total), actor = await fromUuid(message.system?.actorId).catch(() => null);
    if (!actor || !Number.isFinite(total) || !save.dc) return;
    const passed = total >= save.dc, words = { who: this.esc(actor.name), n: total, dc: save.dc, spell: this.esc(save.spell ?? '') };
    if (save.kind === 'magic' && save.what === 'thunder') {
      await this.note(actor, game.i18n.format(passed ? 'am.magic.deaf-held' : 'am.magic.deaf-failed', words));
    } else if (save.kind === 'magic' && save.what === 'poison') {
      const effect = this.marksOf(actor, 'poison')[0];
      if (!effect) return;
      const mark = effect.flags[AM.ID][MARK], step = Math.min(mark.die + 1, VENOM.length - 1);
      if (passed) await this.unmark(actor, [effect]);
      else if (step !== mark.die) await effect.update({ 'system.changes': this.venom(step), [`flags.${AM.ID}.${MARK}.die`]: step });
      await this.note(actor, this.#line(effect.name, game.i18n.format(passed ? 'am.magic.venom-out' : 'am.magic.venom-in', { ...words, die: VENOM[step] })));
    } else if (save.kind === 'magic' && save.what === 'exchange') {
      /* One save for one use: a second failure would put the two back */
      const note = game.messages.get(save.note), saves = note?.flags?.[AM.ID]?.magic?.saves ?? [], caster = MagicField.doc(save.by);
      if (!caster || saves[save.i]?.done !== undefined) return;
      if (note) await note.update({ [`flags.${AM.ID}.magic.saves`]: saves.map((s, k) => (k === save.i ? { ...s, done: total } : s)) });
      if (!passed && !(await this.swap({ caster, on: [{ token: save.spot, doc: actor }] }))) return;
      await this.note(caster, this.#line(this.known(caster, 'exchange')?.name ?? 'Exchange',
        game.i18n.format(passed ? 'am.magic.stays' : 'am.magic.traded', { ...words, by: this.esc(caster.name) })));
    } else if (save.kind === 'prompt' && passed && save.messageId && !save.bounced) {
      await this.#ricochet(actor, save);
    }
  }

  /** After damage, on the client that dealt it */
  static async #dealt(plan) {
    const { actor, card, n, type } = plan;
    if (plan.loose.length) await this.taken(plan.loose);
    if (plan.weak) {
      await this.note(actor, this.#line(plan.weak.name, game.i18n.format('am.magic.doubled', { who: this.esc(actor.name), n: plan.was, m: n, type: this.type(type) })));
    }
    if (!n) return;
    for (const m of plan.marks) {
      if (m.id === 'necrotic') await this.#drain(m, actor, n);
      if (m.id === 'radiant' && type === 'radiant') await this.#burst(m, actor, n, card);
    }
    const link = this.marksOf(actor, 'soul-link')[0];
    if (link && !plan.through) await this.#passOn(link, actor, n, type, card);
    if (link && !MagicField.standing(actor) && actor.isOwner) await this.unmark(actor, [link]);
    if (plan.stood && plan.over > 0) await this.#harvest(plan);
    if (plan.absorbed > 0 && !plan.own) await this.#riposte(plan);
  }

  /** Necrotic: the caster regains half of what the marked creature was dealt */
  static async #drain(m, actor, n) {
    const caster = MagicField.doc(m.caster), gain = Math.floor(n / 2);
    if (!caster?.isOwner || !gain || !MagicField.standing(caster) || caster.statuses?.has('unconscious')) return;
    const a = MagicField.tokenOf(caster, (actor.token ?? null)?.parent), b = MagicField.tokenOf(actor, a?.parent);
    if (a && b && MagicField.feet(a, b) > 30) return;
    await caster.applyHealing(gain, 'healing');
    await this.note(caster, this.#line(m.name, game.i18n.format('am.magic.drained', { by: this.esc(caster.name), n: gain })));
  }

  /** Radiant: half of it to each other enemy beside the creature */
  static async #burst(m, actor, n, card) {
    const caster = MagicField.doc(m.caster), near = actor.token ?? MagicField.tokenOf(actor);
    const from = MagicField.side(caster, near?.parent);
    const hit = near && from ? MagicField.foesNear(from, near, 5).flatMap(t => this.hits(MagicField.creature(t), [{ type: 'radiant', n: Math.floor(n / 2) }])) : [];
    if (hit.length) {
      await this.note(caster, this.#line(m.name, game.i18n.format('am.magic.burst', { who: this.esc(actor.name) })),
        { flags: { [AM.ID]: { magic: { id: 'burst', caster: caster.uuid, card: null, from: card?.id ?? null, hit } } } });
    }
  }

  /** Soul Link: each of the others takes half, and it goes no further */
  static async #passOn(link, actor, n, type, card) {
    const mark = link.flags[AM.ID][MARK], share = Math.floor(n / 2), felt = [];
    for (const uuid of share ? mark.with ?? [] : []) {
      const other = uuid === actor.uuid ? null : MagicField.doc(uuid);
      if (!other?.isOwner || !this.marksOf(other, 'soul-link').some(e => e.flags[AM.ID][MARK].link === mark.link)) continue;
      await MagicDamage.deal(other, share, type, { card, through: true });
      felt.push(other.name);
    }
    if (felt.length) await this.note(actor, this.#line(link.name, game.i18n.format('am.magic.linked', { who: this.esc(felt.join(', ')), n: share, type: this.type(type) })));
  }

  /* ── reactions, offered at their event ───────────────────── */

  /** A card for whoever plays the caster: the reaction, and on whom. Once for a spell */
  static async #ask(caster, id, { card = null, text, ...more }) {
    const item = this.offers ? this.known(caster, id) : null;
    if (!item || this.exertion(caster) < this.cost(id)) return;
    if (card && game.messages.contents.slice(-60).some(m => { const f = m.flags?.[AM.ID]; return (f?.magicAsk?.id === id && f.magicAsk.card === card.id) || (f?.magic?.id === id && f.magic.from === card.id); })) return;
    await this.note(caster, this.#line(item.name, text), {
      whisper: this.ears(caster),
      flags: { [AM.ID]: { magicAsk: { id, item: item.uuid, caster: caster.uuid, card: card?.id ?? null, ...more } } }
    });
  }

  static #casterOf(card) {
    const spell = MagicField.spellOf(card);
    return spell ? spell.actor ?? MagicField.doc(card.system.actorId) : null;
  }

  static async #harvest({ actor, card, over, type }) {
    const caster = this.#casterOf(card), near = actor.token ?? MagicField.tokenOf(actor);
    const from = MagicField.tokenOf(caster, near?.parent);
    if (!this.known(caster, 'harvest') || !near || !MagicField.foes(from, near)) return;
    const on = MagicField.foesNear(from, near, 15).map(t => MagicField.creature(t));
    if (!on.length) return;
    await this.#ask(caster, 'harvest', { card, on, n: over, type, text: game.i18n.format('am.magic.harvest-ask', { who: this.esc(actor.name), n: over, type: this.type(type) }) });
  }

  static async #riposte({ actor, card, absorbed, type }) {
    const attack = (card?.system?.rollData ?? []).find(r => r?.type === 'attack');
    if (!/^melee/.test(attack?.attackType ?? '')) return;
    const foe = MagicField.doc(card.system.actorId), n = Math.floor(absorbed / 2);
    const caster = [MagicField.doc(actor.flags?.[AM.ID]?.[MagicDamage.WARD]), actor].find(a => this.known(a, 'riposte'));
    if (!foe || !caster || !n || foe.uuid === caster.uuid) return;
    const at = MagicField.creature(foe.token ?? MagicField.tokenOf(foe)) ?? { token: null, actor: foe.uuid, name: foe.name };
    await this.#ask(caster, 'riposte', { card, on: [at], n, type, text: game.i18n.format('am.magic.riposte-ask', { who: this.esc(actor.name), n: absorbed, foe: this.esc(at.name) }) });
  }

  static async #ricochet(actor, save) {
    const card = game.messages.get(save.messageId), caster = this.#casterOf(card);
    const near = actor.token ?? MagicField.tokenOf(actor), from = MagicField.tokenOf(caster, near?.parent);
    if (!this.known(caster, 'ricochet') || !near || !from) return;
    const met = new Set([...(card.flags?.[AM.ID]?.[MagicDamage.CAST]?.at ?? []).map(x => x.actor), ...MagicField.inArea(caster, card.system.actorName).map(t => t.actor.uuid)]);
    const next = MagicField.foesNear(from, near, 20).filter(t => !met.has(t.actor.uuid));
    if (!next.length) return;
    const least = MagicField.feet(near, next[0]);
    const { kind, messageId, ...rest } = save;
    await this.#ask(caster, 'ricochet', { card, on: next.filter(t => MagicField.feet(near, t) === least).map(t => MagicField.creature(t)), save: rest,
      text: game.i18n.format('am.magic.ricochet-ask', { who: this.esc(actor.name), spell: this.esc(card.system.actorName) }) });
  }

  /** Whoever can turn this spell back: an enemy of its caster within 30 feet who has the same spell */
  static async #countercasters(card, item, actor) {
    const from = actor.token ?? MagicField.tokenOf(actor);
    if (!from) return;
    const name = item.name.trim().toLowerCase(), level = Number(card.system.castingLevel) || 0;
    for (const token of from.parent.tokens) {
      const other = token.actor;
      if (!other || !MagicField.foes(from, token) || !this.known(other, 'countercast') || !MagicField.standing(other)) continue;
      if (MagicField.feet(from, token) > 30 || !other.items.some(i => i.type === 'spell' && i.name.trim().toLowerCase() === name)) continue;
      await this.#ask(other, 'countercast', { card, foe: MagicField.creature(from), spell: item.name, level,
        text: game.i18n.format('am.magic.countercast-ask', { who: this.esc(from.name), spell: this.esc(item.name) }) });
    }
  }

  /* ── turns, moves, endings ───────────────────────────────── */

  static async #onTurn(combat, current) {
    if (!game.user.isActiveGM) return;
    /* Reactions nobody took: their moment has passed */
    const stale = game.messages.contents.slice(-60).filter(m => m.flags?.[AM.ID]?.magicAsk && m.whisper.length && m.flags[AM.ID].magicAsk.id !== 'farsight' && Date.now() - m.timestamp > 60000);
    if (stale.length) await ChatMessage.deleteDocuments(stale.map(m => m.id));
    const now = combat.combatants.get(current?.combatantId), actor = now?.actor;
    const venom = now?.flags?.[AM.ID]?.second ? null : this.marksOf(actor, 'poison')[0]; // an elite's second turn (EliteTurns)
    if (!venom) return;
    const { dc, ability, die } = venom.flags[AM.ID][MARK];
    await this.#askSave(actor, { what: 'poison', ability, dc }, this.#line(venom.name, game.i18n.format('am.magic.venom-turn', {
      who: this.esc(actor.name), ability: this.esc(this.ability(ability)), dc, die: VENOM[die], next: VENOM[Math.min(die + 1, VENOM.length - 1)]
    })));
  }

  /** Stay: the first move of its own the creature makes. Displaced (a teleport, Exchange, an undo) is not one */
  static async #onMove(token, movement) {
    if (!this.acts(null) || movement?.passed?.waypoints?.at(-1)?.action === 'displace') return;
    const effect = this.marksOf(token.actor, 'stay')[0];
    if (!effect) return;
    const mark = effect.flags[AM.ID][MARK], card = game.messages.get(mark.card);
    const hit = this.hits(MagicField.creature(token), half(MagicDamage.fromCard(card, token.actor)));
    await this.unmark(token.actor, [effect]);
    if (hit.length) {
      await this.note(MagicField.doc(mark.caster), this.#line(effect.name, game.i18n.format('am.magic.moved', { who: this.esc(token.name) })),
        { flags: { [AM.ID]: { magic: { id: 'moved', caster: mark.caster, card: null, hit } } } });
    }
  }

  static async #onEffectGone(effect) {
    const actor = effect.parent;
    if (!(actor instanceof Actor) || !this.acts(null)) return;
    if (effect.statuses?.has?.('concentration') && !actor.statuses?.has('concentration')) return this.unmark(actor, this.marksOf(actor, 'steadfast'));
    if (effect.flags?.[AM.ID]?.[MARK]?.id !== 'steadfast' || !actor.statuses?.has('concentration')) return;
    /* Its time is up: held for another round, or let go */
    const item = this.known(actor, 'steadfast');
    if (item && this.exertion(actor) >= this.cost('steadfast')) {
      const byHand = this.offers ? '' : ' ' + game.i18n.localize('am.steadfast.by-hand');
      await this.note(actor, this.#line(item.name, game.i18n.format('am.magic.steadfast-again', { who: this.esc(actor.name), n: this.cost('steadfast') }) + byHand),
        { flags: { [AM.ID]: { magicAsk: { id: 'steadfast', item: item.uuid, caster: actor.uuid } } } });
    } else await this.letGo(actor);
  }

  static async letGo(actor) {
    if (!actor?.statuses?.has('concentration')) return;
    await actor.toggleStatusEffect('concentration', { active: false });
    await this.note(actor, game.i18n.format('am.magic.let-go', { who: this.esc(actor.name) }));
  }

  /* ── Radiant's advantage ─────────────────────────────────── */

  static #wrapPrepare() {
    const proto = CONFIG.Actor?.documentClass?.prototype;
    if (!proto?.prepareData || proto.prepareData.amRadiant) return;
    const original = proto.prepareData;
    const wrapped = function (...args) {
      const result = original.apply(this, args);
      try { if (MagicEffects.known(this, 'radiant')) MagicEffects.#lendAdvantage(this); }
      catch (err) { AM.log(2, `Radiant: no advantage for ${this?.name}:`, err); }
      return result;
    };
    wrapped.amRadiant = true;
    proto.prepareData = wrapped;
  }

  /**
   * a5e reads the caster's own roll mode for a spell attack, whomever it is made
   * at. While the user rolling has the marked creature as the one target, that
   * figure is an advantage. As Press the Attack lends its die.
   */
  static #lendAdvantage(actor) {
    const now = () => {
      const targets = game.user?.targets;
      return targets?.size === 1 && this.marksOf(targets.first()?.actor, 'radiant').some(e => e.flags[AM.ID][MARK].caster === actor.uuid);
    };
    for (const type of SPELL_ATTACKS) {
      const outgoing = actor.system?.rolls?.attack?.[type]?.outgoing;
      if (!outgoing) continue;
      let mode = Number(outgoing.rollMode) || 0, counts = outgoing.rollModeCounts;
      Object.defineProperty(outgoing, 'rollMode', {
        configurable: true, enumerable: true,
        get: () => (now() ? Math.min(1, mode + 1) : mode),
        set: (v) => { mode = Number(v) || 0; }
      });
      Object.defineProperty(outgoing, 'rollModeCounts', {
        configurable: true, enumerable: true,
        get: () => {
          if (!counts || !now()) return counts;
          const a = counts.advantages ?? {};
          return { ...counts, advantages: { ...a, count: (a.count ?? 0) + 1, sources: [...(a.sources ?? []), 'Radiant'] } };
        },
        set: (v) => { counts = v; }
      });
    }
  }
}
