import { AM } from '../am.js';

/**
 * The dead lie under everyone (asked 2026-12-29: players stepped onto dead
 * enemies, and their tokens came out under them).
 *
 * Tokens at one height lie on each other by their `sort`, and a monster put on
 * the scene after the heroes has a higher one than they. Being selected decides
 * only between equals, so it does not help. A dead creature's token therefore
 * gets a `sort` below everybody's, and only in its prepared data: nothing is
 * written to the world, the picture, the icons and the clicks all follow it, and
 * raised again it is back where it was. The big skull goes under as well: a
 * token wipes out whatever icons lie beneath its picture (Foundry's voidMesh).
 *
 * Only tokens on the map in front of somebody are asked whether they are dead:
 * to ask one of another scene is to have its whole actor put together. And while
 * a token's actor is being put together nobody asks it: it tells of its death in
 * the middle of that, and whoever asks then has it put together once more, inside
 * the first time, and again inside that one, until the page gives up.
 */
export class DeadBelow {

  static UNDER = 1000000;

  static #laid = new WeakSet();   // the token documents that lie below now

  static get on() {
    try { return game.settings.get(AM.ID, 'deadBelow') !== false; } catch { return false; }
  }

  static install() {
    const proto = CONFIG.Token?.documentClass?.prototype, prepareDerivedData = proto?.prepareDerivedData;
    if (typeof prepareDerivedData !== 'function') return void AM.log(2, 'Dead below: Foundry prepares tokens in another way now, left as it is');
    /* Whatever changes on a token, a step included, its data is read from the world anew, the sort with it */
    proto.prepareDerivedData = function (...args) {
      prepareDerivedData.apply(this, args);
      if (this._object) DeadBelow.#lay(this);
    };
    /* "Send to back" counts from the lowest there is, and writes it down: it is to count without us */
    const layer = foundry.canvas.layers.TokenLayer.prototype, send = layer._sendToBackOrBringToFront;
    if (typeof send === 'function') layer._sendToBackOrBringToFront = function (...args) {
      const lying = [...(this.documentCollection ?? [])].filter(doc => DeadBelow.#laid.has(doc)), at = lying.map(doc => doc.sort);
      for (const doc of lying) doc.sort = doc._source.sort;
      try { return send.apply(this, args); }
      finally { lying.forEach((doc, i) => { doc.sort = at[i]; }); }
    };
    Hooks.on('drawToken', (token) => this.settle(token));
    Hooks.on('applyTokenStatusEffect', (token, status, active) => { if (status === CONFIG.specialStatusEffects.DEFEATED) this.settle(token, !!active); });
    for (const hook of ['createSetting', 'updateSetting']) Hooks.on(hook, (setting) => {
      if (setting.key === `${AM.ID}.deadBelow`) for (const token of canvas?.tokens?.placeables ?? []) this.settle(token);
    });
  }

  /** A token put where it belongs, and drawn there. `dead` when that is known already: its actor may not be ready to be asked */
  static settle(token, dead) {
    const doc = token?.document, was = doc?.sort;
    if (!doc || token.destroyed) return;
    this.#lay(doc, dead);
    if (doc.sort === was) return;
    token.renderFlags.set({ refreshState: true });
    if (canvas.tokens?.objects) canvas.tokens.objects.sortDirty = true;   // whom a click finds
  }

  static #lay(doc, dead) {
    const below = this.on && !doc._object?.isPreview && (dead ?? !!doc.actor?.statuses?.has(CONFIG.specialStatusEffects.DEFEATED));
    if (below) { doc.sort = doc._source.sort - this.UNDER; this.#laid.add(doc); }
    else if (this.#laid.delete(doc)) doc.sort = doc._source.sort;
  }
}
