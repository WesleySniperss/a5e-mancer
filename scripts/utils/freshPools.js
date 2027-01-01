import { AM } from '../am.js';

/**
 * What a hero has only just been given is there to be used.
 *
 * a5e keeps what is left of a pool apart from its size, and what is left begins
 * at nothing: a wizard fresh from the builder read 0/2 spell slots and a fighter
 * 0/4 exertion until they had slept. The worst of it was the magic maneuvers. A
 * caster's first one brings the exertion pool with it, that pool came as 0/6,
 * and a spell's card offers only what can be paid for - so right after learning
 * them a hero saw none of them (found 2027-01-02).
 *
 * Only a pool that was not there before is filled. One that was keeps what is
 * left in it: it may have been spent, and a new level is not a night's rest.
 */
export class FreshPools {

  /** How large each pool is now; taken before a change, it says which are new after it. */
  static of(actor) {
    const s = actor?.system ?? {}, size = (v) => Math.max(0, Number(v) || 0);
    return {
      exertion: size(s.attributes?.exertion?.max),
      points:   size(s.spellResources?.points?.max),
      slots:    Object.values(s.spellResources?.slots ?? {}).reduce((n, slot) => n + size(slot?.max), 0)
    };
  }

  /** What fills the pools that were not there before. */
  static update(actor, before = {}) {
    const now = this.of(actor), update = {};
    if (now.exertion && !before.exertion) update['system.attributes.exertion.current'] = now.exertion;
    if (now.points && !before.points) update['system.spellResources.points.current'] = now.points;
    if (now.slots && !before.slots) {
      for (const [level, slot] of Object.entries(actor.system.spellResources.slots)) {
        if (Number(slot?.max) > 0) update[`system.spellResources.slots.${level}.current`] = Number(slot.max);
      }
    }
    // Filled up to, never down: more than that was put there by somebody's hand
    for (const [path, value] of Object.entries(update)) {
      if (Number(foundry.utils.getProperty(actor, path)) >= value) delete update[path];
    }
    return update;
  }

  static async fill(actor, before = {}) {
    try {
      const update = this.update(actor, before);
      if (Object.keys(update).length) await actor.update(update);
    } catch (err) { AM.log(2, `${actor?.name}: a new pool could not be filled:`, err); }
  }
}
