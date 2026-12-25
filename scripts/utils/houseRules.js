import { AM } from '../am.js';

/**
 * House rules: the world's own version of an a5e item, followed by every
 * actor's copy (asked for by the user 2026-12-02: "rewrite the ability itself,
 * and the actors' copies follow").
 *
 * Foundry gives every actor its own copy of an item, and a5e's compendia are
 * the system's files (locked, and rewritten by every a5e update), so neither
 * carries a change to the actors. Here a world Item folder, "House Rules"
 * (found by our flag, so it can be renamed), holds the masters. An actor's item
 * of the same name and type follows its master: picture, description, actions
 * (whole, so a removed roll goes too) and uses (all but how many are left).
 * Nothing the actor has of its own is touched.
 *
 *   - Made from now on: a5e's basic actions on a new character, an item dropped
 *     on a sheet, an actor imported with its items: the copy is made from the
 *     master already (preCreateItem, preCreateActor).
 *   - Already there: the active GM's client goes over the actors in play (the
 *     players', and those with a token on a scene) and the tokens with their
 *     own items, a few seconds after it loads and after a master is changed.
 *     An actor only in the sidebar follows when a token of it is put on a
 *     scene. A copy carries the master's mark (a hash of what it follows) and
 *     is written only when that mark is old, so a load with nothing changed
 *     writes nothing ("won't it eat performance, slow the load?" - the user).
 *   - Fill In does the same for one actor.
 *
 * A compendium shows the master's text and actions too ("replace it all in the
 * compendiums", the user 2026-12-24): put into the prepared data as the entry
 * is read, never written - a5e's packs are locked, and its next update would
 * write a5e's words back. So an a5e update cannot undo a house rule, and an
 * entry dragged out of a compendium is made from the master.
 * A master deleted: the copies keep what they had last, a compendium shows
 * a5e's own again.
 */
const SETTLE_MS = 4000;
const PACE_MS = 150;

export class HouseRules {

  static FOLDER_FLAG = 'houseRules';
  static ITEM_FLAG = 'houseRule';

  static #masters = null;
  static #timer = null;
  static #running = null;
  static #again = false;

  static key(name, type) {
    return `${type}|${String(name ?? '').trim().toLowerCase()}`;
  }

  /** The world's House Rules folder (by our flag) */
  static folder() {
    return game.folders?.find(f => f.type === 'Item' && f.flags?.[AM.ID]?.[this.FOLDER_FLAG]) ?? null;
  }

  /** The folder, made when the world has none */
  static async ensureFolder() {
    const have = this.folder();
    if (have) return have;
    return Folder.create({
      name: game.i18n.localize('am.houseRules.folder'),
      type: 'Item',
      color: '#7a4b1e',
      flags: { [AM.ID]: { [this.FOLDER_FLAG]: true } }
    });
  }

  static isMaster(item) {
    if (!item || item.parent || item.pack || item.documentName !== 'Item') return false;
    const house = this.folder();
    const f = item.folder;
    if (!house || !f) return false;
    return f.id === house.id || (f.ancestors ?? []).some(a => a?.id === house.id);
  }

  /** What a copy takes from its master */
  static #data(source) {
    const s = source.system ?? {};
    const system = {
      description: s.description ?? '',
      actions: foundry.utils.deepClone(s.actions ?? {})
    };
    if (s.uses && typeof s.uses === 'object') {
      const { value, ...rest } = s.uses;
      system.uses = foundry.utils.deepClone(rest);
    }
    return { img: source.img ?? null, system };
  }

  static #hash(text) {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
    return `${h.toString(36)}.${text.length.toString(36)}`;
  }

  /** @returns {Map<string, {item, data, hash}>} */
  static masters() {
    if (this.#masters) return this.#masters;
    const map = new Map();
    const house = this.folder();
    if (house) {
      for (const item of game.items ?? []) {
        if (!this.isMaster(item)) continue;
        const k = this.key(item.name, item.type);
        if (map.has(k)) { AM.log(2, `House Rules: two masters named "${item.name}" (${item.type}); the first one counts`); continue; }
        const data = this.#data(item._source);
        map.set(k, { item, data, hash: this.#hash(JSON.stringify(data)) });
      }
    }
    return (this.#masters = map);
  }

  static masterOf(name, type) {
    return this.masters().get(this.key(name, type)) ?? null;
  }

  /** The change that makes an item's source its master's (null: it is already) */
  static #change(source) {
    const m = this.masterOf(source?.name, source?.type);
    if (!m || source?.flags?.[AM.ID]?.[this.ITEM_FLAG] === m.hash) return null;
    const R = foundry.data?.operators?.ForcedReplacement;
    const actions = foundry.utils.deepClone(m.data.system.actions);
    const system = { description: m.data.system.description, actions: R ? R.create(actions) : actions };
    if (!R) for (const id of Object.keys(source.system?.actions ?? {})) if (!(id in actions)) actions[`-=${id}`] = null;
    if (m.data.system.uses) system.uses = foundry.utils.deepClone(m.data.system.uses);
    const change = { system, flags: { [AM.ID]: { [this.ITEM_FLAG]: m.hash } } };
    if (m.data.img) change.img = m.data.img;
    return change;
  }

  /** One actor's copies made their masters'. @returns {Promise<string[]>} the names, for Fill In to say */
  static async apply(actor) {
    if (!actor?.isOwner || !this.masters().size) return [];
    const updates = [];
    for (const item of actor.items ?? []) {
      const change = this.#change(item._source);
      if (change) updates.push({ _id: item.id, ...change });
    }
    if (!updates.length) return [];
    await actor.updateEmbeddedDocuments('Item', updates, { [AM.ID]: { houseRule: true } });
    return updates.map(u => `${actor.items.get(u._id)?.name ?? '?'}: the House Rules version`);
  }

  static #stale(sources) {
    return (sources ?? []).some(s => this.#change(s));
  }

  /**
   * On the active GM's client: the actors in play - the players', and those
   * with a token on some scene - and the tokens with items of their own. An
   * actor only in the sidebar is brought up to date when a token of it is put
   * on a scene (createToken) or by Fill In: a master changed costs the writes
   * of the actors in play, not of every monster the world keeps. Paced, one
   * actor at a time, so no client feels it at once.
   */
  static async sweep() {
    if (!game.user?.isActiveGM || !this.masters().size) return 0;
    if (this.#running) { this.#again = true; return this.#running; }
    this.#running = (async () => {
      let n = 0;
      const pace = () => new Promise(r => setTimeout(r, PACE_MS));
      const placed = new Set();
      for (const scene of game.scenes ?? []) for (const token of scene.tokens ?? []) if (token._source.actorId) placed.add(token._source.actorId);
      for (const actor of game.actors ?? []) {
        if (!(actor.type === 'character' || actor.hasPlayerOwner || placed.has(actor.id))) continue;
        if (!this.#stale(actor._source.items)) continue;
        try { n += (await this.apply(actor)).length; await pace(); }
        catch (err) { AM.log(2, `House Rules: ${actor.name} not brought up to date:`, err); }
      }
      /* Unlinked tokens: only those whose own items hold a stale copy (read from the source, no actor built) */
      for (const scene of game.scenes ?? []) {
        for (const token of scene.tokens ?? []) {
          if (token._source.actorLink || !this.#stale(token._source.delta?.items)) continue;
          try { n += (await this.apply(token.actor)).length; await pace(); }
          catch (err) { AM.log(2, `House Rules: the token ${token.name} not brought up to date:`, err); }
        }
      }
      if (n) AM.log(3, `House Rules: ${n} item(s) brought up to their masters`);
      return n;
    })();
    try { return await this.#running; }
    finally {
      this.#running = null;
      if (this.#again) { this.#again = false; this.#later(); }
    }
  }

  static #later() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.sweep().catch(err => AM.log(1, 'House Rules:', err)), SETTLE_MS);
  }

  /* ── what a compendium shows ─────────────────────────────── */

  /** Entries of these keys shown as their masters last time: to show a5e's own once a master is gone */
  static #shown = new Set();

  /**
   * A compendium's entry, and an item of a creature in a compendium, prepared
   * with its master's words and actions. Done as Foundry's Item prepares its
   * base data: a5e builds the item's actions right after, from system.actions,
   * whose entries are a5e's own objects - made here by the field that makes
   * them. The source is not touched.
   */
  static #show(item) {
    if (!game.ready || !item?.pack || !item.system) return;
    const master = this.masterOf(item.name, item.type);
    if (!master) return;
    item.system.description = master.data.system.description;
    const field = item.system.schema?.fields?.actions;
    if (field) {
      const made = field.initialize(foundry.utils.deepClone(master.data.system.actions), item.system, {});
      item.system.actions = typeof made === 'function' ? made.call(item.system) : made;
    }
    this.#shown.add(this.key(item.name, item.type));
  }

  /** Entries already read, prepared again. Only those in memory: nothing is asked of the server */
  static #refreshPacks() {
    const keys = new Set([...this.#shown, ...this.masters().keys()]);
    if (!keys.size) return;
    const again = (item) => {
      if (!keys.has(this.key(item.name, item.type))) return;
      try { item.reset(); if (item.sheet?.rendered) item.render(false); }
      catch (err) { AM.log(2, `House Rules: ${item.name} in ${item.pack} shows its old text:`, err); }
    };
    for (const pack of game.packs ?? []) {
      if (pack.documentName === 'Item') for (const item of pack.contents ?? []) again(item);
      else if (pack.documentName === 'Actor') for (const actor of pack.contents ?? []) for (const item of actor.items ?? []) again(item);
    }
  }

  static #wrapPrepare() {
    const proto = foundry.documents.Item?.prototype;
    if (!proto?.prepareBaseData || proto.prepareBaseData.amHouseRules) return;
    const original = proto.prepareBaseData;
    const wrapped = function (...args) {
      const result = original.apply(this, args);
      if (this.pack) {
        try { HouseRules.#show(this); } catch (err) { AM.log(2, `House Rules: ${this?.name} in a compendium keeps its own text:`, err); }
      }
      return result;
    };
    wrapped.amHouseRules = true;
    proto.prepareBaseData = wrapped;
  }

  static #changed(item, ...wasIn) {
    const touches = this.isMaster(item) || wasIn.some(Boolean);
    this.#masters = null;
    if (touches) this.#refreshPacks();
    if (touches && game.user?.isActiveGM) this.#later();
  }

  static install() {
    this.#wrapPrepare();
    /* A copy made from now on is the master's from the start: on an actor, or
       brought from a compendium into the world's items */
    Hooks.on('preCreateItem', (item) => {
      try {
        if (item.pack || (item.parent && !(item.parent instanceof Actor)) || this.isMaster(item)) return;
        const change = this.#change(item._source);
        if (change) item.updateSource(change);
      } catch (err) { AM.log(2, 'House Rules: a new item kept its own text:', err); }
    });
    Hooks.on('preCreateActor', (actor) => {
      try {
        if (!this.masters().size) return;
        for (const item of actor.items ?? []) {
          const change = this.#change(item._source);
          if (change) item.updateSource(change);
        }
      } catch (err) { AM.log(2, 'House Rules: a new actor kept its items\' own text:', err); }
    });
    /* An actor put on a scene: its copies, and the token's own, brought up to date */
    Hooks.on('createToken', (token) => {
      if (!game.user?.isActiveGM || !this.masters().size) return;
      (async () => {
        const base = game.actors?.get(token.actorId);
        if (base && this.#stale(base._source.items)) await this.apply(base);
        if (!token.actorLink && this.#stale(token._source.delta?.items)) await this.apply(token.actor);
      })().catch(err => AM.log(2, 'House Rules: a token put on a scene kept old copies:', err));
    });
    /* A master changed, made, moved in or out, deleted */
    Hooks.on('createItem', (item) => { if (!item.parent) this.#changed(item); });
    Hooks.on('updateItem', (item, change) => { if (!item.parent) this.#changed(item, 'folder' in (change ?? {})); });
    Hooks.on('deleteItem', (item) => { if (!item.parent && !item.pack) { this.#masters = null; this.#refreshPacks(); } });
    for (const hook of ['createFolder', 'updateFolder', 'deleteFolder']) {
      Hooks.on(hook, (folder) => { if (folder?.type === 'Item') this.#changed(null, true); });
    }
    Hooks.once('ready', () => {
      /* Entries read before the world's items were there */
      try { this.#refreshPacks(); } catch (err) { AM.log(2, 'House Rules, the compendiums:', err); }
      if (!game.user?.isActiveGM) return;
      /* After the load has settled; masters seeded first (FallBack.seed) */
      setTimeout(() => this.sweep().catch(err => AM.log(1, 'House Rules:', err)), SETTLE_MS);
    });
  }
}
