import { AM } from '../am.js';

/**
 * A small change makes little work (asked 2026-12-30: "why does Foundry write
 * everything anew when something small changes?").
 *
 * One hit point less, and Foundry builds the whole hero anew: every item, every
 * action of every item. That has to be so, because the system works its numbers
 * into the prepared data, and they would add up otherwise. But much of that time
 * goes into work whose outcome is known, and that is left out here:
 *   - the data of every item is validated once more. A document validates all of
 *     its data itself, its `system` with it, before it is built, and every change
 *     before it is taken in; then each model made out of that same data validates
 *     it again, and the models inside it once more. Foundry's own note on that
 *     place: "FIXME avoid reconstruction unless necessary";
 *   - every effect writes out how long it lasts, and makes a new formatter of the
 *     language's durations each time, though there are only two or three kinds;
 *   - a document that is made (at loading, a monster's token on a scene) is
 *     cleaned with everything inside it, then each item is cleaned on its own, and
 *     each effect of an item a third time. What has just been cleaned is made the
 *     way Foundry makes what it has cleaned itself: with `clean: false`;
 *   - a5e writes into the effects of each new item whose they are, in an update for
 *     every item. A monster new in the world gets 47 basic actions, so 17 updates,
 *     and at each one every client builds anew every token of that monster: five
 *     ogres put on the map held the page for ten seconds, on battery for 49. The
 *     items made at once are written in one update;
 *   - and among those tokens were the ones only made to be sent to the server.
 *
 * Every document still validates itself, so a broken one is found as before. The
 * outcome is the same to the last value: tools/checks/lesswork.mjs compares every
 * actor and every scene of a world. A hero of 160 items: 28 ms -> 11 for a change,
 * 79 -> 40 to be made; a world of 127 actors loads two seconds sooner.
 */
export class LessWork {

  static #on = true;
  static #inside = 0;             // models are being made out of data that is known to be good
  static #cleaned = new WeakSet();  // documents whose data has just been cleaned whole, not built yet
  static #making = null;          // such a document while it is being built
  static #born = null;            // the item that is being told it has been made
  static #addresses = new Map();  // actor -> its new items, whose effects have yet to learn whose they are
  static #spared = { validated: 0, cleaned: 0, written: 0 };
  static #formatters = new Map();

  static install() {
    this.#read();
    for (const hook of ['createSetting', 'updateSetting']) Hooks.on(hook, (setting) => { if (setting.key === `${AM.ID}.lessWork`) this.#read(); });
    this.#validateOnce();
    this.#cleanOnce();
    this.#durations();
    this.#addressTogether();
    this.#standingOnly();
  }

  static #read() { try { this.#on = game.settings.get(AM.ID, 'lessWork') !== false; } catch { this.#on = true; } }

  /** Foundry does it in another way now: left as it is */
  static #strange(what) { AM.log(2, `Less work: ${what} is not what it was, left to Foundry`); }

  static #validateOnce() {
    const field = foundry.data.fields.TypeDataField?.prototype, model = foundry.abstract.DataModel?.prototype, Doc = foundry.abstract.Document;
    const initialize = field?.initialize, validate = model?.validate;
    if (typeof initialize !== 'function' || typeof validate !== 'function' || !Object.hasOwn(model, 'validate')) return this.#strange('validation');
    field.initialize = function (...args) {
      LessWork.#inside++;
      try { return initialize.apply(this, args); } finally { LessWork.#inside--; }
    };
    model.validate = function (options, ...rest) {
      /* A document, or a set of changes, is still looked at: only what is made out of a document's own data is not */
      if (LessWork.#inside && LessWork.#on && !options?.changes && !(this instanceof Doc)) { LessWork.#spared.validated++; return true; }
      return validate.call(this, options, ...rest);
    };
  }

  static #cleanOnce() {
    const { DataModel, Document: Doc, EmbeddedCollection, EmbeddedCollectionDelta } = foundry.abstract, model = DataModel?.prototype;
    const source = model?._initializeSource, initialize = model?._initialize;
    const collections = [EmbeddedCollection, EmbeddedCollectionDelta].filter(c => c && Object.hasOwn(c.prototype, 'initialize'));
    if (typeof source !== 'function' || typeof initialize !== 'function' || !collections.length) return this.#strange('cleaning');
    model._initializeSource = function (data, options = {}, ...rest) {
      const out = source.call(this, data, options, ...rest);
      if (LessWork.#on && LessWork.#whole(options.clean) && this instanceof Doc) LessWork.#cleaned.add(this);
      return out;
    };
    model._initialize = function (...args) {
      if (!LessWork.#cleaned.delete(this)) return initialize.apply(this, args);
      const before = LessWork.#making; LessWork.#making = this;
      try { return initialize.apply(this, args); } finally { LessWork.#making = before; }
    };
    for (const { prototype } of collections) {
      const fill = prototype.initialize;
      prototype.initialize = function (options = {}, ...rest) {
        if (LessWork.#making !== null && LessWork.#making === this.model && options.clean !== false) { LessWork.#spared.cleaned++; options = { ...options, clean: false }; }
        return fill.call(this, options, ...rest);
      };
    }
  }

  /**
   * Was this the usual cleaning, and not one with somebody's own wishes? At loading
   * Foundry asks for the usual one without dotted names, which the server does not send.
   */
  static #whole(clean) {
    if (clean === undefined || clean === true) return true;
    return !!clean && typeof clean === 'object' && Object.keys(clean).every(k => k === 'expand');
  }

  static #durations() {
    const Calendar = foundry.data.CalendarData, formatDuration = Calendar?.formatDuration;
    if (typeof formatDuration !== 'function') return this.#strange('durations');
    Calendar.formatDuration = function (calendar, components, options = {}, ...rest) {
      if (LessWork.#on && options && !options.formatter) options = { ...options, formatter: LessWork.#formatter(options) };
      return formatDuration.call(this, calendar, components, options, ...rest);
    };
  }

  /** One formatter for each way of writing a duration, made as Foundry makes it */
  static #formatter({ formatter, maxTerms, ...options }) {
    options.style ??= 'long';
    const key = game.i18n.lang + JSON.stringify(options);
    let made = this.#formatters.get(key);
    if (!made) { made = new Intl.DurationFormat(game.i18n.lang, options); this.#formatters.set(key, made); }
    return made;
  }

  static #addressTogether() {
    const proto = CONFIG.Item.documentClass?.prototype, { _onCreate, updateEmbeddedDocuments: write } = proto ?? {};
    if (typeof _onCreate !== 'function' || typeof write !== 'function') return this.#strange('the making of items');
    proto._onCreate = function (...args) {
      const before = LessWork.#born; LessWork.#born = this;
      try { return _onCreate.apply(this, args); } finally { LessWork.#born = before; }
    };
    proto.updateEmbeddedDocuments = function (name, updates, operation, ...rest) {
      const address = LessWork.#on && LessWork.#born === this && name === 'ActiveEffect' && !operation && this.parent?.documentName === 'Actor'
        && Array.isArray(updates) && updates.every(u => u._id && u.origin && Object.keys(u).length === 2);
      return address ? LessWork.#address(this, updates, write) : write.call(this, name, updates, operation, ...rest);
    };
  }

  /** The items made at once are all told of it before anything else runs, so by then the list is whole. One item alone is written as a5e does it */
  static #address(item, effects, write) {
    const actor = item.parent, wrong = effects.filter(e => item.effects.get(e._id)?.origin !== e.origin);
    if (!wrong.length) return Promise.resolve([]);
    let list = this.#addresses.get(actor);
    if (!list) {
      this.#addresses.set(actor, list = { rows: [] });
      list.done = Promise.resolve().then(() => {
        this.#addresses.delete(actor);
        if (list.rows.length === 1) return write.call(item, 'ActiveEffect', wrong);
        this.#spared.written += list.rows.length - 1;
        return actor.updateEmbeddedDocuments('Item', list.rows);
      });
    }
    list.rows.push({ _id: item.id, effects: wrong });
    return list.done;
  }

  /** Foundry's own note on the tokens that stand on no scene: leaving them out "will become the default in v15" */
  static #standingOnly() {
    const proto = CONFIG.Actor.documentClass?.prototype, { _updateDependentTokens: pass, getDependentTokens: tokens } = proto ?? {};
    if (typeof pass !== 'function' || typeof tokens !== 'function') return this.#strange('the tokens of a monster');
    let asked = false;
    proto._updateDependentTokens = function (...args) {
      asked = LessWork.#on && !this.pack;
      try { return pass.apply(this, args); } finally { asked = false; }
    };
    proto.getDependentTokens = function (options = {}, ...rest) {
      if (!asked) return tokens.call(this, options, ...rest);
      asked = false;
      return tokens.call(this, { concreteOnly: true, ...options }, ...rest);
    };
  }

  /** What was spared since the page was opened: validations, collections whose documents were not cleaned again, and updates of new items */
  static report() { return { on: this.#on, ...this.#spared }; }
}
