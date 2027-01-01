import { AM } from '../am.js';
import { Elite } from './elite.js';
import { FallBack } from './fallBack.js';
import { MagicField } from './magicField.js';

/**
 * An elite's second turn in the round (asked 2026-12-30: "on its own initiative,
 * and in the middle, before its next one").
 *
 * It stands in the encounter as a second combatant of the same token, after half
 * of the heroes have acted since the first: every one of them sees it coming in
 * the order of turns. It is put there when the fight starts, or when a creature
 * is made elite in the middle of one, and goes when the elite falls. Its place
 * is found anew at the start of a round, never in the middle of one, so nobody's
 * turn is lost or taken twice; an initiative the GM has given it by hand stays.
 *
 * A legendary creature has none: it has other creatures' turns to act in, and uses
 * its abilities there.
 *
 * It is a turn and not a new round for the creature: a5e recharges what comes
 * back each round, and ends what lasts till its turn, on the first one.
 * The active GM's client does all of it.
 */
export class EliteTurns {

  static FLAG = 'second';
  static WAYS = ['acts', 'legendary', 'twice', 'half', 'double', ''];

  /** (first combatant) => what its second turn is called in the order of turns, or null; filled in by EliteActs */
  static called = null;
  /** (first combatant) => Promise, for every elite of a fight, each time the order of turns is looked over and before its second turn is made; filled in by EliteActs */
  static onElite = null;

  static install() {
    const proto = CONFIG.Combatant?.documentClass?.prototype;
    for (const name of ['onStartTurn', 'onEndTurn']) {
      const own = proto?.[name];
      if (typeof own !== 'function' || own.amSecond) continue;
      proto[name] = function (...args) { return EliteTurns.isSecond(this) ? undefined : own.apply(this, args); };
      proto[name].amSecond = true;
    }
    Hooks.on('updateCombat', (combat, changes) => { if ('round' in changes || 'active' in changes) this.keep(combat, { round: 'round' in changes }); });
    for (const hook of ['createCombatant', 'deleteCombatant']) Hooks.on(hook, (c) => this.keep(c.parent));
    Hooks.on('updateCombatant', (c, changes) => {
      if (['initiative', 'defeated', 'hidden', 'name'].some(k => k in changes)) this.keep(c.parent);
    });
    Hooks.on('updateActor', (actor, changes) => {
      if (actor.type !== 'npc' || !(changes.flags?.[AM.ID]?.[Elite.FLAG] !== undefined || changes.system?.details?.elite !== undefined
        || (changes.system?.attributes?.hp && actor.system.details?.elite))) return;
      this.#keepOf(actor);
    });
    /* One healed from nothing has its hit points back before the mark of the fallen is off it */
    for (const hook of ['createActiveEffect', 'deleteActiveEffect']) Hooks.on(hook, (effect) => {
      const actor = effect.parent;
      if (actor?.type === 'npc' && actor.system.details?.elite && effect.statuses?.has(CONFIG.specialStatusEffects.DEFEATED)) this.#keepOf(actor);
    });
    Hooks.on('updateSetting', (setting) => { if (setting.key === `${AM.ID}.eliteRule`) for (const combat of game.combats ?? []) this.keep(combat); });
    Hooks.once('ready', () => { for (const combat of game.combats ?? []) this.keep(combat); });
  }

  /* ── what a combatant is ─────────────────────────────────── */

  static isSecond(combatant) {
    return !!combatant?.flags?.[AM.ID]?.[this.FLAG];
  }

  static firstOf(second) {
    return second?.parent?.combatants.get(second.flags?.[AM.ID]?.[this.FLAG]?.of) ?? null;
  }

  static secondOf(first) {
    return first?.parent?.combatants.find(c => c.flags?.[AM.ID]?.[this.FLAG]?.of === first.id) ?? null;
  }

  /**
   * How an elite fights: 'acts', two turns and an ability of its kind on the
   * second; 'legendary', its abilities are legendary actions; 'twice', two ordinary
   * turns; 'half' and 'double', one with more damage (Elite.times); '', one as
   * printed. In the last four it may still use an ability in place of its attacks. A
   * blow chosen up to 2.99.17, when there were no two turns, counts as 'acts'; an
   * ability of the book's own as ''.
   */
  static way(actor) {
    const elite = Elite.of(actor), strike = elite?.strike;
    return strike === undefined || strike === null ? '' : this.WAYS.includes(strike) ? strike : elite.book ? '' : 'acts';
  }

  /** Does it get an ability ready that the table hears of beforehand? */
  static tells(actor) {
    return ['acts', 'legendary'].includes(this.way(actor));
  }

  static #wants(first) {
    return !!first.token && !first.isDefeated && Number.isNumeric(first.initiative) && ['acts', 'twice'].includes(this.way(first.actor)) && MagicField.standing(first.actor);
  }

  /* ── its place ───────────────────────────────────────────── */

  /** The initiative that comes after half of the heroes, counted from the first turn round to the next */
  static place(first) {
    const combat = first.parent, order = combat.combatants.filter(c => !this.isSecond(c) && Number.isNumeric(c.initiative)).sort((a, b) => combat._sortCombatants(a, b));
    const i = order.indexOf(first), after = [...order.slice(i + 1), ...order.slice(0, i)];
    const heroes = after.filter(c => !c.isDefeated && c.token && (MagicField.foes(first.token, c.token) || c.actor?.hasPlayerOwner));
    if (!heroes.length) return first.initiative - 0.5;
    const at = heroes[Math.ceil(heroes.length / 2) - 1].initiative;
    const next = order.find(c => c.initiative < at); // behind everybody who shares that number
    return next ? (at + next.initiative) / 2 : at - 1;
  }

  /** Every elite's second turn there and in its place, nobody else's; one call after another */
  static keep(combat, { round = false } = {}) {
    if (!game.user.isActiveGM || !combat?.started) return null;
    return FallBack.inTurn(combat, () => this.#keep(combat, round)).catch(err => AM.log(1, 'Elite: the second turn:', err));
  }

  static #keepOf(actor) {
    for (const combat of game.combats ?? []) if (combat.started && combat.getCombatantsByActor(actor).length) this.keep(combat);
  }

  static async #keep(combat, round) {
    if (!game.combats.has(combat.id)) return;
    for (const c of [...combat.combatants]) if (!this.isSecond(c) && c.token && c.actor?.type === 'npc' && c.actor.system.details?.elite) {
      try { await this.onElite?.(c); } catch (err) { AM.log(1, `Elite: ${c.name} is not ready:`, err); }
    }
    if (!game.combats.has(combat.id)) return;
    const had = new Set(), gone = [], made = [], set = [];
    for (const second of combat.combatants.filter(c => this.isSecond(c))) {
      const first = this.firstOf(second);
      if (!first || had.has(first) || !this.#wants(first)) { gone.push(second.id); continue; }
      had.add(first);
      const { at } = second.flags[AM.ID][this.FLAG], to = this.place(first), changes = {};
      /* Its own number still, and a new round has begun; or its number was taken away */
      if (second.initiative === null || (round && second.initiative === at && to !== at)) Object.assign(changes, { initiative: to, [`flags.${AM.ID}.${this.FLAG}.at`]: to });
      const name = this.#name(first);
      if (second._source.name !== name) changes.name = name;
      if (second.hidden !== first.hidden) changes.hidden = first.hidden;
      if (Object.keys(changes).length) set.push({ _id: second.id, ...changes });
    }
    for (const first of combat.combatants.filter(c => !this.isSecond(c) && !had.has(c) && this.#wants(c))) {
      const at = this.place(first);
      made.push({
        tokenId: first.tokenId, sceneId: first.sceneId, actorId: first.actorId, hidden: first.hidden, img: first._source.img ?? null,
        name: this.#name(first), initiative: at, flags: { [AM.ID]: { [this.FLAG]: { of: first.id, at } } }
      });
    }
    if (gone.length) await combat.deleteEmbeddedDocuments('Combatant', gone);
    if (set.length) await combat.updateEmbeddedDocuments('Combatant', set);
    if (made.length) await combat.createEmbeddedDocuments('Combatant', made);
  }

  static #name(first) {
    const what = this.way(first.actor) === 'acts' ? this.called?.(first) : null;
    return what ? `${first.name}: ${what}` : game.i18n.format('am.elite.second', { name: first.name });
  }
}
