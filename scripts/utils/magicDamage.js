import { AM } from '../am.js';
import { MagicField } from './magicField.js';

/**
 * Damage, as the magic maneuvers need to know of it.
 *
 * a5e's card buttons call Actor#applyDamage with a number and a type, and
 * nothing else: not which card it came from, nor what the creature was open to.
 * So the click is remembered while its own event runs, and applyDamage is
 * wrapped:
 *   - before: an attack that came with a mark (Ice, Acid, Force) counts double
 *     for that type of damage. Not when the button pressed was a5e's own
 *     "Double": the GM had counted it already.
 *   - with the hit points, in the same update: what was taken, from which card
 *     and at whose turn (flag `took`; Fire, Stay and Lightning read it). In an
 *     encounter only, and the last few entries.
 *   - after: whoever listens (MagicEffects) is told.
 * In a world where nobody knows a magic maneuver, applyDamage is a5e's alone.
 */
export class MagicDamage {

  static MARK = 'magicMark';
  static CAST = 'cast';
  static TOOK = 'took';
  static WARD = 'ward';

  /** (plan) => void, once damage has been dealt */
  static onDealt = null;

  static #click = null;
  static #ours = null;
  static #notes = new Map();
  static #wards = new Map();
  static #wanted = null;

  /** The card whose button is being pressed at this moment, if any: whose blow the damage is (EliteTemper) */
  static get clicked() { return this.#ours?.card ?? this.#click?.card ?? null; }

  /** Does anyone in this world know a magic maneuver? Asked at every wound, counted once */
  static get wanted() {
    this.#wanted ??= (game.actors?.contents ?? []).some(a => a.items.some(i => i.flags?.[AM.ID]?.maneuverId))
      || (game.scenes?.contents ?? []).some(s => s.tokens.some(t => !t.actorLink && (t._source.delta?.items ?? []).some(i => i.flags?.[AM.ID]?.maneuverId)));
    return this.#wanted;
  }

  static install() {
    const proto = CONFIG.Actor?.documentClass?.prototype;
    if (typeof proto?.applyDamage !== 'function' || proto.applyDamage.amMagic) return;
    const deal = proto.applyDamage;
    const wrapped = function (amount, type = null, ...rest) {
      let plan = null;
      try { plan = MagicDamage.#before(this, amount, type); } catch (err) { AM.log(1, 'Magic maneuvers: a wound was not read:', err); }
      const done = deal.call(this, plan?.n ?? amount, type, ...rest);
      if (plan) Promise.resolve(done).then(() => MagicDamage.onDealt?.(plan)).catch(err => AM.log(1, 'Magic maneuvers, after damage:', err));
      return done;
    };
    wrapped.amMagic = true;
    proto.applyDamage = wrapped;

    const heal = proto.applyHealing;
    if (typeof heal === 'function') {
      proto.applyHealing = function (amount, type, ...rest) {
        /* Temporary hit points from a spell are its caster's ward (Riposte) */
        const card = type === 'temporaryHealing' ? MagicDamage.#click?.card : null;
        if (card && MagicDamage.wanted && MagicField.spellOf(card)) MagicDamage.#wards.set(this.uuid, card.system.actorId);
        return heal.call(this, amount, type, ...rest);
      };
    }

    Hooks.on('preUpdateActor', (actor, changes) => this.#write(actor, changes));
    for (const hook of ['createItem', 'deleteItem', 'createActor', 'createToken']) Hooks.on(hook, () => { this.#wanted = null; });
    document.addEventListener('click', (event) => this.#onClick(event), true);
  }

  /** The card a click is on, for as long as its event runs: a5e deals the damage within it */
  static #onClick(event) {
    const el = event.target instanceof Element ? event.target.closest('[data-message-id]') : null;
    const card = el ? game.messages?.get(el.dataset.messageId) : null;
    if (!card) return;
    const button = event.target.closest('.damage-buttons__item');
    const double = !!button && [...button.parentElement.children].indexOf(button) === 2; // a5e's order: temporary, healing, double, quarter, half, full
    this.#click = { card, double };
    setTimeout(() => { this.#click = null; }, 0);
  }

  /** Damage dealt by us, for a card, and not passed on when it came through a link */
  static deal(actor, n, type, { card = null, through = false } = {}) {
    const was = this.#ours;
    this.#ours = { card, through };
    try { return actor.applyDamage(n, type); } finally { this.#ours = was; }
  }

  static #before(actor, amount, type) {
    if (!this.wanted) return null;
    const { card = null, double = false, through = false } = this.#ours ?? this.#click ?? {};
    const cast = card?.flags?.[AM.ID]?.[this.CAST] ?? {};
    const own = !!this.#ours;                      // a button of ours: no attack, so no mark goes with it
    let marks = own ? [] : (cast.marks ?? []).filter(m => m.actor === actor.uuid);
    /* An attack made at nobody in particular: the creature it is dealt to was its target */
    const loose = !own && !cast.at?.length && this.isAttack(card) ? this.carried(actor, card.id) : [];
    if (loose.length) marks = loose;
    const weak = own || double ? null : marks.find(m => m.weak && m.weak === type) ?? null;
    const n = Math.max(0, Math.floor((Number(amount) || 0) * (weak ? 2 : 1)));
    const hp = actor.system?.attributes?.hp ?? {}, value = Number(hp.value) || 0, temp = Number(hp.temp) || 0;
    const combat = MagicField.fight(actor);
    if (combat && n) this.#notes.set(actor.uuid, { t: type, n, c: card?.id ?? null, k: combat.id, r: combat.round, u: combat.turn ?? 0 });
    return { actor, type, n, was: Math.floor(Number(amount) || 0), weak, marks, loose, card, own, through, absorbed: Math.min(temp, n), stood: value > 0, over: n - temp - value };
  }

  /** With the hit points, not in an update of its own */
  static #write(actor, changes) {
    if (!foundry.utils.hasProperty(changes, 'system.attributes.hp')) return;
    const note = this.#notes.get(actor.uuid);
    if (note) {
      this.#notes.delete(actor.uuid);
      const kept = (actor.flags?.[AM.ID]?.[this.TOOK] ?? []).filter(e => e.k === note.k && e.r >= note.r - 1).slice(-7);
      foundry.utils.setProperty(changes, `flags.${AM.ID}.${this.TOOK}`, [...kept, note]);
    }
    const ward = this.#wards.get(actor.uuid);
    if (ward) {
      this.#wards.delete(actor.uuid);
      foundry.utils.setProperty(changes, `flags.${AM.ID}.${this.WARD}`, ward);
    }
  }

  /* ── cards ───────────────────────────────────────────────── */

  static isAttack(card) {
    return card?.type === 'item' && (card.system?.rollData ?? []).some(r => r?.type === 'attack');
  }

  /** What a spell's damage on its card comes to, by type; as a critical hit when the card shows one */
  static ofCard(card) {
    const data = card?.system?.rollData ?? [], cantrip = MagicField.cantripTypes(card);
    const crit = card?.flags?.a5e?.isCrit ?? data.some(r => r?.type === 'attack' && r.isCrit);
    return data.map((r, i) => {
      if (r?.type !== 'damage' || (cantrip && !cantrip.has(r.damageType))) return null;
      const n = crit && r.canCrit ? Number(r.critRoll?.total) : Number(card.rolls?.[i]?.total);
      return { type: r.damageType ?? null, n: Math.floor(n) || 0 };
    }).filter(Boolean);
  }

  /** What a creature took from this card, by type; with nothing dealt yet, what the card's dice say */
  static fromCard(card, actor, type = null) {
    const cantrip = MagicField.cantripTypes(card);
    const took = (actor?.flags?.[AM.ID]?.[this.TOOK] ?? []).filter(e => e.c === card?.id && (!cantrip || cantrip.has(e.t))).map(e => ({ type: e.t, n: e.n }));
    const list = (took.length ? took : this.ofCard(card)).filter(e => type === null || e.type === type);
    const sum = new Map();
    for (const e of list) sum.set(e.type, (sum.get(e.type) ?? 0) + e.n);
    return [...sum].map(([t, n]) => ({ type: t, n }));
  }

  /** Damage of a type a creature took since a turn began, other than from this card */
  static since(actor, type, { combat, start, not = null }) {
    return (actor?.flags?.[AM.ID]?.[this.TOOK] ?? [])
      .filter(e => e.t === type && e.k === combat?.id && e.c !== not && MagicField.later(e, start))
      .reduce((n, e) => n + e.n, 0);
  }

  /* ── marks an attack takes with it ───────────────────────── */

  /** The marks on a creature that the next attack against it uses up, as its card keeps them. Not one this very card left */
  static carried(actor, card = null) {
    const out = [];
    for (const effect of actor?.effects ?? []) {
      const mark = effect.flags?.[AM.ID]?.[this.MARK];
      if (!mark?.attack || effect.disabled || (card && mark.card === card)) continue;
      out.push({ id: mark.id, weak: mark.weak ?? null, caster: mark.caster ?? null, item: effect.origin ?? null, name: effect.name, actor: actor.uuid, effect: effect.uuid });
    }
    return out;
  }
}
