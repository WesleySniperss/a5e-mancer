import { AM } from '../am.js';

/**
 * A wound to a monster's token without the hitch that came with it.
 *
 * A token that is not linked has an actor of its own, put together from its
 * monster and from what differs on the token. When the difference changes,
 * Foundry 14 writes the change onto that actor and then, as it takes the same
 * change into the token, puts the whole actor together from nothing once more:
 * every item built, checked and written over itself (ActorDelta#updateSource,
 * and ActorDeltaField#_updateCommit inside it). A monster in a5e has some fifty
 * items, so every hit held the page still for 0.15 to 0.45 seconds, on every
 * client at once, and longer on a phone (found 2026-12-29).
 *
 * The second time is left out for a plain change, one that only sets values in
 * `system` or `flags`: hit points, uses, what a module notes down. All the rest
 * goes Foundry's way as before: items and effects, a key taken away or put in
 * another's place, a name or a type, a change to the monster itself, a token
 * whose difference is written through the token.
 *
 * Nor is it taken on trust. The first change of each sort in a session is done
 * both ways and compared; if they are not the same to the last value, this
 * steps aside for the rest of the session and says so in the console.
 */
export class QuickTokens {

  static PLAIN = new Set(['_id', '_stats', 'system', 'flags']);

  static #under = null;         // the token's difference a plain change is being written to
  static #sorts = [];           // what sorts of change that is: "npc.system"
  static #sure = new Set();     // sorts that have been compared and were the same
  static #failed = false;
  static #own = null;           // Foundry's updateSyntheticActor

  static get on() {
    if (this.#failed) return false;
    try { return game.settings.get(AM.ID, 'quickTokens') !== false; } catch { return true; }
  }

  static install() {
    const proto = CONFIG.ActorDelta?.documentClass?.prototype, { updateSource, updateSyntheticActor } = proto ?? {};
    if (this.#own) return;
    if (typeof updateSource !== 'function' || typeof updateSyntheticActor !== 'function') return void AM.log(2, 'Quick tokens: Foundry keeps the actors of tokens in another way now, left as it is');
    this.#own = updateSyntheticActor;
    proto.updateSource = function (...args) {
      const was = QuickTokens.#under, sorts = QuickTokens.#sorts;
      QuickTokens.#sorts = QuickTokens.#plain(this, ...args);
      QuickTokens.#under = QuickTokens.#sorts.length ? this : null;
      try { return updateSource.apply(this, args); }
      finally { QuickTokens.#under = was; QuickTokens.#sorts = sorts; }
    };
    proto.updateSyntheticActor = function (...args) {
      return QuickTokens.#under === this ? QuickTokens.#again(this, args) : updateSyntheticActor.apply(this, args);
    };
  }

  /** The sorts of a plain change; none for one that is left to Foundry */
  static #plain(delta, changes, options) {
    const actor = delta.syntheticActor;
    if (!actor || !changes || options?.recursive === false || !this.on) return [];
    const parts = Object.keys(changes);
    if (!parts.every(k => this.PLAIN.has(k))) return [];
    const Operator = foundry.data?.operators?.DataFieldOperator;
    for (const [path, value] of Object.entries(foundry.utils.flattenObject(changes))) {
      if (/(^|\.)[-=]=/.test(path) || (Operator && value instanceof Operator)) return [];
    }
    return parts.filter(k => k === 'system' || k === 'flags').map(k => `${actor.type}.${k}`);
  }

  /** The actor has the change already. Until that is known for this sort of change, Foundry's way is gone too, and the two are held side by side */
  static #again(delta, args) {
    if (this.#sorts.every(s => this.#sure.has(s))) return;
    const quick = foundry.utils.deepClone(delta.syntheticActor._source);
    this.#own.apply(delta, args);
    const other = this.#differs(quick, delta.syntheticActor._source);
    if (other === null) return void this.#sorts.forEach(s => this.#sure.add(s));
    this.#failed = true;
    AM.log(1, `Quick tokens: ${delta.syntheticActor.name} came out another way than Foundry's at "${other}", so tokens are left to Foundry until the page is loaded again`);
  }

  /**
   * The path of the first value that is not the same in both; null when all of
   * them are. Items and effects are held together by their ids: one given to the
   * token stands last on its actor, and first when Foundry puts it together anew.
   */
  static #differs(a, b, at = '') {
    if (Object.is(a, b)) return null;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return at || '.';
    if (Array.isArray(a) && a.length && a.every(x => x?._id) && b.every(x => x?._id)) {
      const byId = (list) => Object.fromEntries(list.map(x => [x._id, x]));
      return a.length === b.length ? this.#differs(byId(a), byId(b), at) : at;
    }
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (key === '_stats') continue; // when it was changed, and by whom
      const here = this.#differs(a[key], b[key], at ? `${at}.${key}` : key);
      if (here !== null) return here;
    }
    return null;
  }

  /** For the check: what has been compared so far, and whether it stepped aside; `anew` forgets both */
  static report(anew = false) {
    if (anew) { this.#sure.clear(); this.#failed = false; }
    return { sure: [...this.#sure], failed: this.#failed };
  }
}
