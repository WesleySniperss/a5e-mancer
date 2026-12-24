import { AM } from '../am.js';

/* ── Moving objects ─────────────────────────────────────────────────────────
   Into a container and out of it, and from one actor to another. The sheet's
   drop comes here for everything of type "object".

   Containers. a5e has kept them in two ways, and a table may be on either:
   - up to 1.5.4 the container lists its contents (system.items) and each of
     them names the container (system.containerId). ContainerManager's static
     updateContainer writes both sides;
   - from 1.5.5 on only system.containerId counts, the manager is built from
     it, and updateContainer is gone.
   The method was never on Item, where this module looked for it until 2.99.9,
   behind a `?.` that turned the mistake into a drop that did nothing.

   Between actors. a5e 1.5.5 made this a move with a question about how many;
   before that a drop copied. Here it is a move too, for whoever may take from
   the giver. A GM is asked, with a copy on offer, because gear is also dragged
   out of NPCs kept as templates, and a silent move would empty them. */

const CONTAINER = 'container';
const isContainer = (item) => item?.system?.objectType === CONTAINER;
const refersTo = (containerId, id) => typeof containerId === 'string' && containerId.endsWith(`Item.${id}`);

/** Does this a5e hand items over by itself? Its method is there earlier, but
    up to 1.5.4 it takes from the giver and gives nothing to the other side. */
const a5eCanTransfer = (actor) => typeof actor?.transferItemToActor === 'function'
  && foundry.utils.isNewerVersion(game.system.version, '1.5.4');

export class ItemMove {
  /** Everything inside a container on an actor, containers inside it included. */
  static contents(container) {
    const out = [];
    if (!isContainer(container) || !container.actor) return out;
    const seen = new Set([container.id]);
    const walk = (id) => {
      for (const item of container.actor.items) {
        if (seen.has(item.id) || !refersTo(item.system?.containerId, id)) continue;
        seen.add(item.id);
        out.push(item);
        if (isContainer(item)) walk(item.id);
      }
    };
    walk(container.id);
    return out;
  }

  /** An actor's own object into one of its containers, or out of any (''). */
  static async toContainer(item, uuid = '') {
    if (uuid === item.uuid || (item.system?.containerId ?? '') === uuid) return item;
    const target = uuid ? await fromUuid(uuid) : null;
    if (uuid && (!isContainer(target) || target.parent?.uuid !== item.parent?.uuid)) return item;
    /* A box inside itself, or inside something it holds, is on no list at all,
       and a5e counts its weight in a circle. */
    if (target && this.contents(item).some((i) => i.id === target.id)) {
      ui.notifications.warn(`${item.name} cannot go into ${target.name}, which is inside it.`);
      return item;
    }
    const old = item.system?.containerId ? await fromUuid(item.system.containerId).catch(() => null) : null;
    const Manager = (target ?? old)?.containerItems?.constructor;
    if (typeof Manager?.updateContainer === 'function') await Manager.updateContainer(item, uuid);
    else await item.update({ 'system.containerId': uuid });
    return item;
  }

  /** An object from somewhere else onto an actor. */
  static async drop(actor, item, containerUuid = '') {
    const giver = item.actor;
    if (!giver) {
      const data = item.toObject();
      this.#equip(actor, data);
      return this.#place(actor, data, containerUuid);
    }

    const mayTake = !giver.pack && giver.canUserModify(game.user, 'update');
    if (!mayTake) {
      /* Not the user's to take from: a5e's own rules say whether they may
         (a party's stash goes through the GM), and tell them if not. */
      if (!giver.pack && a5eCanTransfer(giver)) {
        return giver.transferItemToActor(actor, item, item.system.quantity ?? 1, containerUuid, !!containerUuid, false);
      }
      return this.#bring(actor, item, containerUuid);
    }

    const answer = await this.#ask(actor, item);
    if (!answer) return null;
    const made = await this.#bring(actor, item, containerUuid, answer);
    if (made && answer.move) await this.#take(item, answer.quantity);
    return made;
  }

  /* ── The parts ──────────────────────────────────────────────────────── */

  /** Move or copy, and how many. Only what is really open is asked. */
  static async #ask(actor, item) {
    const have = Math.max(1, Number(item.system?.quantity) || 1);
    const gm = game.user.isGM;
    if (!gm && have === 1) return { move: true, quantity: 1 };

    const esc = foundry.utils.escapeHTML ?? ((s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]));
    const inside = this.contents(item).length;
    const read = (move) => (_event, button) => {
      const n = Math.floor(Number(button.form?.elements?.quantity?.value ?? have));
      return { move, quantity: Math.min(have, Math.max(1, Number.isFinite(n) ? n : have)) };
    };
    const copyFirst = giverIsTemplate(item.actor);
    const buttons = [{ action: 'move', label: 'Move', icon: 'fa-solid fa-right-left', default: !gm || !copyFirst, callback: read(true) }];
    if (gm) buttons.push({ action: 'copy', label: 'Copy', icon: 'fa-solid fa-copy', default: copyFirst, callback: read(false) });

    const answer = await foundry.applications.api.DialogV2.wait({
      window: { title: item.name },
      content: `<p>From <strong>${esc(item.actor.name)}</strong> to <strong>${esc(actor.name)}</strong>`
        + `${inside ? `, with ${inside} ${inside === 1 ? 'item' : 'items'} inside` : ''}.</p>`
        + (have > 1 ? `<div class="form-group"><label>Quantity (of ${have})</label>
             <input type="number" name="quantity" value="${have}" min="1" max="${have}" step="1" autofocus></div>` : ''),
      buttons,
      rejectClose: false
    }).catch(() => null);
    return answer && typeof answer === 'object' ? answer : null;
  }

  /** The item, and what it holds, made on the other actor. */
  static async #bring(actor, item, containerUuid, { quantity = null, move = false } = {}) {
    const ready = (doc) => {
      const data = doc.toObject();
      if (move) {
        /* Handed over, not worn: the giver's armour does not arrive on the
           other's back, nor bonded to them. */
        const { EQUIPPED, CARRIED } = CONFIG.A5E.EQUIPPED_STATES;
        if (data.system.equippedState === EQUIPPED) data.system.equippedState = CARRIED;
        if (data.system.attuned) data.system.attuned = false;
      }
      return data;
    };

    if (!isContainer(item)) {
      const data = ready(item);
      if (quantity) data.system.quantity = quantity;
      return this.#place(actor, data, containerUuid);
    }

    /* A container with its contents, all in one go, each naming its new home.
       system.items goes in empty: a5e reads it on creation as a list of things
       to make copies of, and one written by 1.5.4 still points at the giver's. */
    const all = [item, ...this.contents(item)];
    const ids = new Map(all.map((i) => [i.id, foundry.utils.randomID()]));
    const uuidOf = (id) => `${actor.uuid}.Item.${ids.get(id)}`;
    const rows = all.map((i) => {
      const data = ready(i);
      data._id = ids.get(i.id);
      if (isContainer(i)) Object.assign(data.system, { items: {}, contentsOnly: false });
      const home = i === item ? null : all.find((c) => refersTo(i.system.containerId, c.id));
      data.system.containerId = home ? uuidOf(home.id) : '';
      return data;
    });
    const made = await actor.createEmbeddedDocuments('Item', rows, { keepId: true });
    if (made.length !== rows.length) {
      ui.notifications.error(`${item.name} did not arrive whole on ${actor.name}; nothing was taken from ${item.actor.name}.`);
      return null;
    }
    /* Up to 1.5.4 a container has to be told what it holds. */
    for (const box of all.filter(isContainer)) {
      const mine = actor.items.get(ids.get(box.id));
      const held = all.filter((i) => i !== item && refersTo(i.system.containerId, box.id)).map((i) => uuidOf(i.id));
      if (held.length) await mine?.containerItems?.addMulti?.(held);
    }
    const top = actor.items.get(ids.get(item.id));
    if (top && containerUuid) await this.toContainer(top, containerUuid);
    return top ?? null;
  }

  /** One object made on an actor, on top of a like one if a5e says they stack. */
  static async #place(actor, data, containerUuid) {
    data.system.containerId = '';
    if (data.system.objectType !== CONTAINER) {
      try {
        const like = actor.inventory?.findStackableItem?.(new Item.implementation(data), { containerId: containerUuid || null });
        if (like) {
          await like.update({ 'system.quantity': (Number(like.system.quantity) || 0) + (Number(data.system.quantity) || 1) });
          return like;
        }
      } catch (err) {
        AM.log(1, 'Looking for a stack to add to failed; the item is added on its own.', err);
      }
    }
    const made = (await actor.createEmbeddedDocuments('Item', [data]))?.[0];
    /* A "contents only" pack unpacks itself and is gone already. */
    if (made && containerUuid && actor.items.has(made.id)) await this.toContainer(made, containerUuid);
    return made ?? null;
  }

  /** What was handed over leaves the giver. */
  static async #take(item, quantity) {
    const left = (Number(item.system?.quantity) || 1) - (quantity ?? 1);
    if (left > 0 && !isContainer(item)) return item.update({ 'system.quantity': left });

    const giver = item.actor;
    const inside = this.contents(item);
    const home = item.system?.containerId ? await fromUuid(item.system.containerId).catch(() => null) : null;
    /* The lists of 1.5.4: cleared first, or a5e warns about deleted items. */
    await home?.containerItems?.remove?.(item.uuid);
    if (isContainer(item) && Object.keys(item.system.items ?? {}).length) await item.containerItems?.removeAll?.();
    /* The contents before the box, and an inner box before an outer one: a5e
       tips a deleted box out onto the actor, and looks for what was in it. */
    const things = inside.filter((i) => !isContainer(i)).map((i) => i.id);
    if (things.length) await giver.deleteEmbeddedDocuments('Item', things);
    for (const box of inside.filter(isContainer).reverse()) await giver.deleteEmbeddedDocuments('Item', [box.id]);
    return giver.deleteEmbeddedDocuments('Item', [item.id]);
  }

  /** a5e's setting for how a dropped object arrives, and its rule that a second
      suit of armour, or a third shield, arrives carried. */
  static #equip(actor, data) {
    const { NOT_CARRIED, CARRIED, EQUIPPED } = CONFIG.A5E.EQUIPPED_STATES;
    let wanted;
    try { wanted = game.settings.get('a5e', 'droppedObjectEquippedState'); } catch { /* an a5e without it */ }
    const state = { notCarried: NOT_CARRIED, carried: CARRIED, equipped: EQUIPPED }[wanted];
    if (state !== undefined) data.system.equippedState = state;
    if (data.system.equippedState !== EQUIPPED) return;

    const worn = (type) => actor.items.filter((i) => i.system?.objectType === type && i.system.equippedState === EQUIPPED);
    const under = (system) => !![...(system?.materialProperties ?? [])].includes('underarmor');
    const taken = data.system.objectType === 'armor' ? worn('armor').some((i) => under(i.system) === under(data.system))
      : data.system.objectType === 'shield' ? worn('shield').length >= 2 : false;
    if (taken) data.system.equippedState = CARRIED;
  }
}

/** An NPC in the sidebar whose tokens are copies of it is a template. */
function giverIsTemplate(actor) {
  return !actor.isToken && actor.type === 'npc' && !actor.prototypeToken?.actorLink;
}
