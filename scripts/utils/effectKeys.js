import { AM } from '../am.js';

/**
 * Effect keys a5e writes and never reads, put on the keys it does read.
 *
 * a5e's own conditions say what they do in keys such as
 * "flags.a5e.effects.grants.rollMode.attack.all" (attacks against the creature
 * have advantage). Only the keys generateExpandedChanges knows, most of them
 * ending in ".all", are turned into the figures a roll reads. The rest land in
 * a flag nothing looks at. Measured on every condition with rules about rolls,
 * a5e 1.5.6, 2026-12-25 (1.5.4 has the same code); these did nothing:
 *   - attacks against a blinded, paralyzed, restrained, stunned or unconscious
 *     creature (advantage), and against an invisible one (disadvantage);
 *   - a restrained creature's Dexterity saves, Corruption's Constitution and
 *     Wisdom saves;
 *   - Fatigue's and Strife's ability checks, Hungover's Perception;
 *   - a prone creature's own melee attacks.
 * a5e's migration 0.23 also moved some items' keys to paths that do not exist
 * (system.rolls.attack.outgoing.<type>, system.skills.<skill>.check): the same.
 *
 * Nothing is written. While a5e applies an actor's effects, a change with such
 * a key is read as the same change on the working ones, so a condition put on
 * long ago works as well as a new one, and an a5e that mends this itself comes
 * to the same figures. They are added, not set, as Poisoned (which works) does:
 * an advantage and a disadvantage from two effects then cancel out.
 *
 * Left to the table: what depends on distance or on seeing (attacks against a
 * prone creature, Frightened, Dazzled), automatic failures and criticals, and
 * Rattled's expertise dice.
 */
const GRANTS = 'flags.a5e.effects.grants.rollMode.attack.all';

export class EffectKeys {

  /** key -> the working keys, or null for one to be left alone */
  static #known = new Map();

  static #work(key) {
    const { attackTypes = {}, abilities = {}, skills = {} } = CONFIG.A5E ?? {};
    const attack = (type, side) => (type === 'all' ? Object.keys(attackTypes) : [type].filter(t => t in attackTypes))
      .map(t => `system.rolls.attack.${t}.${side}.rollMode`);
    let m;
    if ((m = /^flags\.a5e\.effects\.grants\.rollMode\.attack\.(\w+)$/.exec(key))) return attack(m[1], 'incoming');
    if ((m = /^flags\.a5e\.effects\.rollMode\.attack\.(\w+)$/.exec(key))) {
      if (m[1] === 'all') return null; // a5e's own, and it works
      if (m[1] === 'meleeWeapon') return ['meleeWeaponAttack', 'meleeSpellAttack'].flatMap(t => attack(t, 'outgoing')); // Prone: "melee attack rolls"
      if (m[1] === 'rangedWeapon') return attack('rangedWeaponAttack', 'outgoing');
      return attack(m[1], 'outgoing');
    }
    if ((m = /^system\.rolls\.attack\.(outgoing|incoming)\.(\w+)\.rollMode$/.exec(key))) return attack(m[2], m[1]);
    if ((m = /^flags\.a5e\.effects\.rollMode\.ability(Check|Save)\.(\w+)$/.exec(key))) {
      return m[2] in abilities ? [`system.abilities.${m[2]}.${m[1].toLowerCase()}.rollMode`] : null;
    }
    if ((m = /^flags\.a5e\.effects\.rollMode\.skillCheck\.(\w+)$/.exec(key)) || (m = /^system\.skills\.(\w+)\.check\.rollMode$/.exec(key))) {
      return m[1] in skills ? [`system.skills.${m[1]}.rollMode`] : null;
    }
    if (key === 'system.attributes.concentration.roll.rollMode') return ['system.attributes.concentration.rollMode'];
    return null;
  }

  static working(key) {
    if (!this.#known.has(key)) {
      const keys = this.#work(String(key ?? ''));
      this.#known.set(key, keys?.length ? keys : null);
    }
    return this.#known.get(key);
  }

  /** An effect's changes with the dead keys on the working ones; null when it has none */
  static mended(effect) {
    const changes = effect?.system?.changes;
    if (!Array.isArray(changes) || !changes.some(c => this.working(c.key))) return null;
    return changes.flatMap(change => {
      const keys = this.working(change.key);
      if (!keys) return [change];
      let value = Number(change.value);
      /* Paralyzed effects made before A5eFixes.paralyzedAdvantage keep a5e's -1, against its own rules text */
      if (change.key === GRANTS && value === -1 && effect.statuses?.has?.('paralyzed')) value = 1;
      const mode = value === 1 || value === -1 ? { type: 'add', value } : {};
      return keys.map(key => ({ ...change, ...mode, key, phase: 'initial' }));
    });
  }

  /** At init, once a5e has set its actor class: before the world's actors are first prepared */
  static install() {
    const proto = CONFIG.Actor?.documentClass?.prototype;
    if (typeof proto?.applyActiveEffects !== 'function' || proto.applyActiveEffects.amEffectKeys) return;
    const original = proto.applyActiveEffects;
    let told = false;
    const wrapped = function applyActiveEffects(...args) {
      const back = [];
      try {
        for (const effect of this.allApplicableEffects()) {
          const mended = effect.active ? EffectKeys.mended(effect) : null;
          if (!mended) continue;
          back.push([effect, effect.system.changes]);
          effect.system.changes = mended;
        }
      } catch (err) {
        if (!told) { told = true; AM.log(1, `Effect keys of ${this?.name} left as a5e has them:`, err); }
      }
      try { return original.apply(this, args); }
      finally { for (const [effect, changes] of back) effect.system.changes = changes; }
    };
    wrapped.amEffectKeys = true;
    proto.applyActiveEffects = wrapped;
    AM.log(3, 'a5e fix: conditions change the rolls their rules say');
  }
}
