import { AM } from '../am.js';
import { MagicManeuvers } from '../data/magicManeuvers.js';
import { ConditionAutomation } from './conditionAutomation.js';
import { MagicDamage } from './magicDamage.js';
import { MagicEffects, RIDERS } from './magicEffects.js';
import { MagicField } from './magicField.js';

/**
 * Magic maneuvers come to the spell instead of being remembered (asked
 * 2026-12-27; off with the setting magicOffers).
 *
 *   - A spell's card has a row of the maneuvers its caster knows, that fit this
 *     spell and that the exertion left can pay. Whoever plays the caster sees
 *     it, on the caster's latest spell only, for ten minutes; one to a spell.
 *     Pressed: the exertion is spent, a one-line note says what happened, and
 *     MagicEffects does it. Struck several creatures: the row asks which.
 *   - A reaction (Harvest, Ricochet, Riposte, Countercast) comes as a card of
 *     its own at its event, whispered to whoever can use it.
 *   - Used from the sheet, a maneuver does the same thing: a5e's own card
 *     stands in for the note and asks which creature when it cannot tell.
 *
 * Every spell's card, and every attack's, keeps whom it was made at and at whose
 * turn (flag `cast`): a5e reads the user's targets for the roll and forgets
 * them. Where nobody knows a magic maneuver nothing is kept and nothing drawn.
 */
const LOOK_BACK = 10 * 60 * 1000;
/** Reading an ally tells nothing worth exertion, and nobody spoils a friend's blow */
const ENEMIES_ONLY = new Set(['insight', 'premonition', 'forewarning', 'farsight']);
/** Ice and Psychic, used from the sheet, have their own row (ManeuverSaves) */
const OWN_ROW = new Set(['ice', 'psychic']);

export class MagicCast {

  static #choosing = new Map();   // card id -> { id, on } while the row asks which creature, or which ailment
  static #busy = new Set();       // cards with a press under way

  static install() {
    MagicDamage.install();
    MagicEffects.install();
    Hooks.on('preCreateChatMessage', (message) => {
      try { this.#keep(message); } catch (err) { AM.log(1, 'Magic maneuvers: a card was not noted:', err); }
    });
    Hooks.on('createChatMessage', (message) => this.#redrawFor(message));
    Hooks.on('deleteChatMessage', (message) => this.#redrawFor(message));
    Hooks.on('renderChatMessageHTML', (message, html) => {
      try { this.#draw(message, html); } catch (err) { AM.log(1, 'Magic maneuvers: a row was not drawn:', err); }
    });
    Hooks.on('updateActor', (actor, changes) => {
      if (actor.isOwner && foundry.utils.hasProperty(changes, 'system.attributes.exertion')) this.#redraw(this.#latest(actor)?.id);
    });
    /* A spell's area, placed after its card: now it is known whom it caught */
    Hooks.on('createRegion', (region) => {
      const actor = game.actors?.get(region.flags?.a5e?.actorId);
      if (actor?.isOwner) setTimeout(() => this.#redraw(this.#latest(actor)?.id), 250);
    });
    document.addEventListener('click', (event) => this.#onClick(event), true);
  }

  /** The setting, turned on or off: the rows on view follow it */
  static refresh() {
    for (const message of game.messages?.contents.slice(-80) ?? []) {
      if (message.type === 'item' || message.flags?.[AM.ID]?.magicAsk) this.#redraw(message.id);
    }
  }

  /* ── what a card keeps ───────────────────────────────────── */

  static #targets() {
    return [...(game.user?.targets ?? [])].map(t => MagicField.creature(t.document)).filter(Boolean);
  }

  /** On the client that posts it */
  static #keep(message) {
    if (message.type !== 'item' || !MagicDamage.wanted) return;
    const item = MagicField.doc(message.system?.itemId);
    if (!item) return;
    const spell = item.type === 'spell', attack = MagicDamage.isAttack(message), actor = item.actor;
    const ready = item.type === 'interaction' && item.name.trim().toLowerCase() === 'ready';
    if (spell || attack || ready) {
      const at = ready ? [] : this.#targets();
      const combat = MagicField.fight(actor, ...at.map(x => MagicField.actorOf(x)));
      const marks = attack ? at.flatMap(x => MagicDamage.carried(MagicField.actorOf(x))) : [];
      /* The caster's own Radiant is for its next spell at that creature */
      for (const x of spell ? at : []) {
        for (const effect of MagicEffects.marksOf(MagicField.actorOf(x), 'radiant')) {
          if (effect.flags[AM.ID][MagicDamage.MARK].caster !== actor?.uuid) continue;
          marks.push({ id: 'radiant', caster: actor.uuid, item: effect.origin, name: effect.name, actor: x.actor, effect: effect.uuid });
        }
      }
      message.updateSource({ [`flags.${AM.ID}.${MagicDamage.CAST}`]: {
        at, ...(ready ? { ready } : {}), ...(combat ? { k: combat.id, r: combat.round, u: combat.turn ?? 0 } : {}), ...(marks.length ? { marks } : {})
      } });
    }
    const id = MagicEffects.idOf(item);
    if (id && RIDERS[id] && !OWN_ROW.has(id)) message.updateSource({ [`flags.${AM.ID}.magic`]: this.#byHand(item, id) });
  }

  /** A maneuver used from the sheet: for the caster's last spell, at whom that was cast */
  static #byHand(item, id) {
    const card = this.#latest(item.actor);
    const magic = { id, item: item.uuid, caster: item.actor?.uuid ?? null, card: card?.id ?? null, sheet: true, on: [] };
    const rider = RIDERS[id];
    if (!rider.run || !rider.who) return magic;
    const at = card ? this.#at(card, item.actor) : this.#targets();
    const c = { id, item, caster: item.actor, card, on: [] };
    const list = this.#candidates(c, at.length ? at : this.#targets());
    if (rider.who === 'all') return { ...magic, on: list.map(x => this.#bare(x)) };
    if (rider.who === 'healed') return { ...magic, pick: list.map(x => this.#bare(x)) };
    return list.length === 1 ? { ...magic, on: [this.#bare(list[0])] } : { ...magic, pick: list.map(x => this.#bare(x)) };
  }

  static #bare({ token, actor, name }) {
    return { token, actor, name };
  }

  /* ── what fits ───────────────────────────────────────────── */

  /** This caster's latest spell card */
  static #latest(actor) {
    const list = game.messages?.contents ?? [], now = Date.now();
    for (let i = list.length - 1, seen = 0; i >= 0 && seen < 80; i--, seen++) {
      const m = list[i];
      if (now - m.timestamp > LOOK_BACK) return null;
      if (m.type === 'item' && m.system?.actorId === actor?.uuid && MagicField.spellOf(m)) return m;
    }
    return null;
  }

  /** The note of the maneuver used on this card, if one was */
  static #usedOn(card) {
    return game.messages.contents.slice(-80).find(m => {
      const magic = m.flags?.[AM.ID]?.magic;
      return magic?.card === card.id && !magic.reaction;
    }) ?? null;
  }

  /** Whom a spell was cast at: the targets its card kept, else whoever its area caught */
  static #at(card, actor) {
    const at = card.flags?.[AM.ID]?.[MagicDamage.CAST]?.at ?? [];
    return at.length ? at : MagicField.inArea(actor, card.system?.actorName).map(t => MagicField.creature(t));
  }

  static #candidates(c, at) {
    const rider = RIDERS[c.id], from = MagicField.side(c.caster);
    const token = (x) => MagicField.doc(x.token) ?? MagicField.tokenOf(x.doc);
    let list = at.map(x => ({ ...x, doc: MagicField.actorOf(x) })).filter(x => x.doc && MagicField.standing(x.doc));
    if (rider.who !== 'healed') {
      list = list.filter(x => x.doc.uuid !== c.caster?.uuid);
      const foes = from ? list.filter(x => MagicField.foes(from, token(x))) : list;
      if (foes.length || ENEMIES_ONLY.has(c.id)) list = foes;
    }
    if (rider.reach) list = list.filter(x => MagicEffects.within(c.caster, x, rider.reach));
    return rider.fits ? list.filter(x => rider.fits({ ...c, on: [x] }, x.doc)) : list;
  }

  /** A spell as MagicManeuvers.matchesSpell asks of it */
  static #shape(card, item, caster, at) {
    const cantrip = MagicField.cantripTypes(card), data = (card.system.rollData ?? []).filter(r => !cantrip || r?.type !== 'damage' || cantrip.has(r.damageType));
    const action = item.system.actions?.[card.system.actionId] ?? {}, save = MagicEffects.saveOf(card);
    const words = `${item.name} ${String(item.system.description ?? '').replace(/<[^>]+>/g, ' ')}`;
    return {
      damageTypes: [...new Set(data.filter(r => r?.type === 'damage').map(r => r.damageType).filter(Boolean))],
      dealsDamage: data.some(r => r?.type === 'damage'),
      heals: data.some(r => r?.type === 'healing' && r.healingType !== 'temporaryHealing'),
      isAttack: data.some(r => r?.type === 'attack' && /SpellAttack$/.test(r.attackType ?? 'SpellAttack')), canMiss: data.some(r => r?.type === 'attack'),
      forcesSave: !!save, halfOnSave: /half|halves/i.test(save?.onSave ?? ''),
      range: Object.values(action.ranges ?? {}).some(r => r?.range === 'touch') ? 'touch' : '',
      shape: action.area?.shape === 'line' || /\b(rays?|beams?)\b/i.test(words) ? 'line' : action.area?.shape ?? '',
      school: item.system.schools?.primary ?? '', level: Number(card.system.castingLevel) || 0, targets: at.length,
      unseen: !!caster.statuses?.has('blinded') || at.some(x => MagicField.actorOf(x)?.statuses?.has('invisible') || MagicField.doc(x.token)?.hidden),
      readied: this.#readied(caster, card)
    };
  }

  /** Was the Ready action used for this spell: its card in the same turn, before or after. With no turns, within two minutes */
  static #readied(caster, card) {
    const cast = card.flags?.[AM.ID]?.[MagicDamage.CAST] ?? {};
    return game.messages.contents.slice(-60).some(m => {
      const other = m.flags?.[AM.ID]?.[MagicDamage.CAST];
      if (!other?.ready || m.system?.actorId !== caster.uuid || other.k !== cast.k) return false;
      return cast.k ? other.r === cast.r && other.u === cast.u : Math.abs(m.timestamp - card.timestamp) < 120000;
    });
  }

  /** What this card can offer this user: { caster, left, list: [{ id, item, cost, on }] }, or null */
  static #offers(card) {
    if (!MagicEffects.offers || Date.now() - card.timestamp > LOOK_BACK) return null;
    const item = MagicField.spellOf(card), caster = item?.actor ?? null;
    if (!caster?.isOwner || (game.user.isGM && !card.isAuthor)) return null;
    const known = caster.items.filter(i => MagicEffects.idOf(i));
    if (!known.length || this.#latest(caster)?.id !== card.id || this.#usedOn(card)) return null;
    const at = this.#at(card, caster), spell = this.#shape(card, item, caster, at), left = MagicEffects.exertion(caster);
    const aimed = spell.isAttack || spell.forcesSave || spell.dealsDamage;
    const list = [];
    for (const m of known) {
      const id = MagicEffects.idOf(m), def = MagicManeuvers.byId(id), rider = RIDERS[id];
      if (!rider || !def || def.activation === 'reaction' || !MagicManeuvers.matchesSpell(def, spell)) continue;
      const cost = MagicEffects.cost(id, card);
      if (cost > left) continue;
      const c = { id, item: m, caster, card, on: [] };
      const healed = rider.who === 'healed' && !at.length ? [MagicField.creature(MagicField.tokenOf(caster)) ?? { token: null, actor: caster.uuid, name: caster.name }] : at;
      const on = rider.who ? this.#candidates(c, healed) : [];
      if (rider.who && !on.length && (rider.fits || at.length || rider.who === 'all' || !aimed) && !rider.anyone) continue;
      if (on.length < (rider.least ?? 0)) continue;
      list.push({ id, item: m, def, cost, on });
    }
    /* First what this spell's own damage calls for, last what any spell would do */
    const rank = ({ def }) => (def.trigger === 'damageType' && def.damageType !== 'any' ? 0 : def.trigger === 'any' ? 2 : 1);
    list.sort((a, b) => rank(a) - rank(b) || a.cost - b.cost || a.item.name.localeCompare(b.item.name));
    return list.length ? { caster, left, list } : null;
  }

  /* ── rows ────────────────────────────────────────────────── */

  static #chip(what, label, { i = null, id = null, img = null, icon = null, cost = null, tip = '', cls = '' } = {}) {
    const esc = (s) => MagicEffects.esc(s);
    return `<button type="button" class="am-spell-condition am-magic-chip ${cls}" data-am-magic="${what}"${i === null ? '' : ` data-i="${i}"`}${id ? ` data-id="${esc(id)}"` : ''}`
      + `${tip ? ` data-tooltip="${esc(tip)}"` : ''}>${img ? `<img src="${esc(img)}" alt="">` : icon ? `<i class="${icon}"></i>` : ''}`
      + `<span>${esc(label)}</span>${cost === null ? '' : `<span class="am-magic-cost">${cost}</span>`}</button>`;
  }

  static #row(label, chips) {
    const row = document.createElement('div');
    row.className = 'am-spell-conditions am-magic-row';
    row.innerHTML = `${label ? `<span class="am-spell-conditions__label">${MagicEffects.esc(label)}</span>` : ''}${chips.join('')}`;
    return row;
  }

  static #draw(message, html) {
    if (!(html instanceof HTMLElement)) return;
    const flags = message.flags?.[AM.ID] ?? {};
    if (message.type !== 'item' && !flags.magic && !flags.magicAsk) return;
    for (const old of html.querySelectorAll('.am-magic-row')) old.remove();
    const row = flags.magic ? this.#noteRow(message, flags.magic) : flags.magicAsk ? this.#askRow(flags.magicAsk, message) : this.#offerRow(message);
    if (!row) return;
    const rows = html.querySelectorAll('.am-spell-conditions'), body = rows[rows.length - 1] ?? html.querySelector('.a5e-chat-card__body');
    if (body?.parentElement) body.after(row);
    else (html.querySelector('.message-content') ?? html).append(row);
  }

  static #offerRow(card) {
    const offers = this.#offers(card);
    if (!offers) { this.#choosing.delete(card.id); return null; }
    const say = (key, data) => game.i18n.format(`am.magic.${key}`, data);
    const back = this.#chip('back', say('back', {}), { icon: 'fa-solid fa-arrow-left', cls: 'am-magic-back' });
    const now = this.#choosing.get(card.id), offer = now ? offers.list.find(o => o.id === now.id) : null;
    if (offer && now.on) {
      const ailments = MagicEffects.ailments(MagicField.actorOf(now.on));
      return this.#row(say('which-ailment', { name: offer.item.name, who: now.on.name }),
        [...ailments.map((a, i) => this.#chip('ailment', say('rounds', { name: a.name, n: a.rounds }), { i })), back]);
    }
    if (offer) return this.#row(say('on-whom', { name: offer.item.name }), [...offer.on.map((x, i) => this.#chip('on', x.name, { i })), back]);
    return this.#row(say('row', { n: offers.left }), offers.list.map(o => this.#chip('use', o.item.name, {
      id: o.id, img: o.item.img, cost: o.cost, tip: `${o.def.effect} (${say(o.cost === 1 ? 'cost-one' : 'cost', { n: o.cost })})`
    })));
  }

  /** A reaction's card */
  static #askRow(ask, message) {
    const caster = MagicField.doc(ask.caster);
    if (!caster) return null;
    const say = (key, data = {}) => game.i18n.format(`am.magic.${key}`, data);
    if (ask.id === 'farsight') return game.user.isGM && !ask.told ? this.#row('', (ask.moves ?? []).map((name, i) => this.#chip('move', name, { i }))) : null;
    if (!MagicEffects.offers || !caster.isOwner || Date.now() - message.timestamp > LOOK_BACK) return null;
    const item = MagicField.doc(ask.item), cost = MagicEffects.cost(ask.id), img = item?.img;
    if (!item) return null;
    if (ask.id === 'steadfast') {
      if (!caster.statuses?.has('concentration') || this.#answered(message)) return null;
      return this.#row('', [this.#chip('ask', say('hold-on'), { img, cost }), this.#chip('let-go', say('let-it-go'), { icon: 'fa-solid fa-xmark' })]);
    }
    if (ask.id === 'countercast') return this.#row('', [this.#chip('ask', item.name, { img, cost })]);
    return this.#row(say('react-on'), (ask.on ?? []).map((x, i) => this.#chip('ask', x.name, { i, img, cost })));
  }

  /** Whether a card that asked has had its answer */
  static #answered(message) {
    return game.messages.contents.slice(-80).some(m => m.flags?.[AM.ID]?.magic?.ask === message.id);
  }

  /** On a note, or a maneuver's own card: damage to press on, saves to roll, a creature to choose */
  static #noteRow(message, magic) {
    const chips = [], say = (key, data = {}) => game.i18n.format(`am.magic.${key}`, data);
    let label = '';
    const mayTouch = (x) => game.user.isGM || !!MagicField.actorOf(x)?.isOwner;
    (magic.hit ?? []).forEach((h, i) => {
      if (h.done !== undefined) { chips.push(`<span class="am-magic-done"><i class="fa-solid fa-check"></i> ${MagicEffects.esc(say('took', { who: h.name, n: h.done, type: MagicEffects.type(h.type) }))}</span>`); return; }
      if (!mayTouch(h)) return;
      const what = say('hit', { who: h.name, n: h.n, type: MagicEffects.type(h.type) });
      chips.push(`<span class="am-magic-pair">${this.#chip('hit', what, { i, icon: 'fa-solid fa-heart-crack', tip: say('hit-tip') })}${this.#chip('half', '½', { i, tip: say('half-tip', { n: Math.floor(h.n / 2) }), cls: 'am-magic-half' })}</span>`);
    });
    (magic.saves ?? []).forEach((s, i) => {
      if (s.done !== undefined) chips.push(`<span class="am-magic-done"><i class="fa-solid fa-check"></i> ${MagicEffects.esc(say('saved', { who: s.name, n: s.done, dc: s.dc }))}</span>`);
      else if (mayTouch(s)) chips.push(this.#chip('save', say('save', { who: s.name, ability: MagicEffects.ability(s.ability), dc: s.dc }), { i, icon: 'fa-solid fa-dice-d20' }));
    });
    const caster = MagicField.doc(magic.caster);
    if (magic.pick && !magic.on?.length && caster?.isOwner && !this.#usedOnSheet(message)) {
      label = say('on-whom', { name: MagicField.doc(magic.item)?.name ?? '' });
      const now = this.#choosing.get(message.id);
      if (now?.on) MagicEffects.ailments(MagicField.actorOf(now.on)).forEach((a, i) => chips.push(this.#chip('ailment', say('rounds', { name: a.name, n: a.rounds }), { i })));
      else if (magic.pick.length) magic.pick.forEach((x, i) => chips.push(this.#chip('pick', x.name, { i })));
      else chips.push(this.#chip('pick', game.i18n.localize('am.maneuverSaves.targets'), { i: -1 }));
    }
    return chips.length ? this.#row(label, chips) : null;
  }

  /** The note a maneuver's own card already led to */
  static #usedOnSheet(message) {
    return game.messages.contents.slice(-80).some(m => m.flags?.[AM.ID]?.magic?.for === message.id);
  }

  /** The rows on view, drawn again: a card shows what holds now */
  static #redraw(id) {
    const message = id ? game.messages?.get(id) : null;
    if (!message) return;
    for (const html of document.querySelectorAll(`[data-message-id="${CSS.escape(id)}"]`)) {
      try { this.#draw(message, html); } catch (err) { AM.log(1, 'Magic maneuvers: a row was not drawn again:', err); }
    }
  }

  static #redrawFor(message) {
    const magic = message.flags?.[AM.ID]?.magic;
    if (magic) { for (const id of new Set([magic.card, magic.for, magic.ask])) this.#redraw(id); return; }
    if (message.type !== 'item' || !MagicEffects.offers) return;
    const uuid = message.system?.actorId;
    for (const el of document.querySelectorAll('.am-magic-row')) {
      const other = game.messages.get(el.closest('[data-message-id]')?.dataset.messageId);
      if (other && other !== message && other.system?.actorId === uuid) this.#redraw(other.id);
    }
    /* Ready used after the spell brings Recall to its card */
    const latest = MagicField.doc(uuid)?.isOwner ? this.#latest(MagicField.doc(uuid)) : null;
    if (latest && latest !== message) this.#redraw(latest.id);
  }

  /* ── presses ─────────────────────────────────────────────── */

  static #onClick(event) {
    const button = event.target instanceof Element ? event.target.closest('[data-am-magic]') : null;
    if (!button) return;
    const message = game.messages.get(button.closest('[data-message-id]')?.dataset.messageId);
    if (!message) return;
    event.preventDefault();
    event.stopPropagation();
    if (this.#busy.has(message.id)) return;
    this.#busy.add(message.id);
    const { amMagic: what, i, id } = button.dataset;
    Promise.resolve(this.#pressed(message, what, Number(i ?? 0), id)).catch(err => {
      AM.log(1, 'Magic maneuvers: a press was not carried out:', err);
      ui.notifications.error(`${AM.NAME}: ${err?.message ?? err}`);
    }).finally(() => this.#busy.delete(message.id));
  }

  static async #pressed(message, what, i, id) {
    const flags = message.flags?.[AM.ID] ?? {};
    switch (what) {
      case 'use': return this.#press(message, id);
      case 'on': return this.#pressOn(message, i);
      case 'ailment': return this.#pressAilment(message, i);
      case 'back': this.#choosing.delete(message.id); return this.#redraw(message.id);
      case 'hit': return this.#deal(message, flags.magic, i, false);
      case 'half': return this.#deal(message, flags.magic, i, true);
      case 'save': return this.#save(flags.magic.saves[i], { note: message.id, i });
      case 'pick': return this.#pick(message, flags.magic, i);
      case 'ask': return this.#answer(message, flags.magicAsk, i);
      case 'let-go': return this.#letGo(message, flags.magicAsk);
      case 'move': return this.#tellMove(message, flags.magicAsk, i);
    }
  }

  static #offered(card, id) {
    return this.#offers(card)?.list.find(o => o.id === id) ?? null;
  }

  /** A maneuver on the spell's row */
  static async #press(card, id) {
    const offer = this.#offered(card, id);
    if (!offer) return this.#redraw(card.id);
    const rider = RIDERS[id], c = { id, item: offer.item, caster: offer.item.actor, card, on: [] };
    if (id === 'residue') {   // an attack of its own: a5e's card, with its roll window
      return offer.item.activate(offer.item.actions?.default?.id ?? Object.keys(offer.item.system.actions ?? {})[0]);
    }
    if (rider.who === 'all') return this.#use({ ...c, on: offer.on });
    if (!rider.who) return this.#use(c);
    const on = offer.on.length ? offer.on : this.#candidates(c, this.#targets());
    if (!on.length && !rider.anyone) {
      const at = this.#targets(), far = rider.reach && at.length && at.every(x => !MagicEffects.within(c.caster, x, rider.reach));
      ui.notifications.warn(far ? game.i18n.format('am.magic.too-far', { n: rider.reach }) : game.i18n.localize('am.magic.target-first'));
      return;
    }
    if (on.length > 1 && offer.on.length) { this.#choosing.set(card.id, { id }); return this.#redraw(card.id); }
    return this.#onto(c, on[0] ?? null);
  }

  static async #pressOn(card, i) {
    const offer = this.#offered(card, this.#choosing.get(card.id)?.id);
    if (!offer?.on[i]) { this.#choosing.delete(card.id); return this.#redraw(card.id); }
    return this.#onto({ id: offer.id, item: offer.item, caster: offer.item.actor, card, on: [] }, offer.on[i]);
  }

  /** On one creature. Cleansing asks which of its ailments, when there are several */
  static async #onto(c, creature, extra = {}) {
    const key = extra.for ?? c.card?.id;
    if (c.id === 'cleansing') {
      const ailments = MagicEffects.ailments(MagicField.actorOf(creature));
      if (!ailments.length) { ui.notifications.warn(game.i18n.format('am.magic.no-ailment', { who: creature.name })); return; }
      if (ailments.length > 1) { this.#choosing.set(key, { id: c.id, on: this.#bare(creature) }); return this.#redraw(key); }
      return this.#cleanse(c, creature, ailments[0], extra);
    }
    this.#choosing.delete(key);
    return this.#use({ ...c, on: creature ? [creature] : [] }, extra);
  }

  static async #pressAilment(message, i) {
    const now = this.#choosing.get(message.id), ailment = now ? MagicEffects.ailments(MagicField.actorOf(now.on))[i] : null;
    this.#choosing.delete(message.id);
    if (!ailment) return this.#redraw(message.id);
    const magic = message.flags?.[AM.ID]?.magic;
    if (magic) {
      const item = MagicField.doc(magic.item);
      return this.#cleanse({ id: 'cleansing', item, caster: item.actor, card: game.messages.get(magic.card) ?? null }, now.on, ailment, { for: message.id });
    }
    const offer = this.#offered(message, 'cleansing');
    return offer ? this.#cleanse({ id: 'cleansing', item: offer.item, caster: offer.item.actor, card: message }, now.on, ailment) : this.#redraw(message.id);
  }

  static #cleanse(c, creature, ailment, extra = {}) {
    const n = Math.max(1, MagicEffects.healingDice(c.card)), ends = n >= ailment.rounds;
    const words = { condition: ailment.name, n: ends ? ailment.rounds : n, left: ailment.rounds - n };
    return this.#use({ ...c, on: [creature] }, { ...extra, ailment, n, say: ends ? 'cleansing-over' : 'cleansing', words });
  }

  /** Paid for, said in the chat, and so carried out (MagicEffects.run hears the note) */
  static async #use(c, { say = null, words = {}, ...extra } = {}) {
    const paid = !!extra.for, cost = paid ? 0 : MagicEffects.cost(c.id, c.card), have = MagicEffects.exertion(c.caster);
    if (cost > have) { ui.notifications.warn(game.i18n.format('am.mm.short-exertion', { name: c.item.name, n: cost, have })); return; }
    const magic = {
      id: c.id, item: c.item.uuid, caster: c.caster.uuid, card: c.card?.id ?? null, on: c.on.map(x => this.#bare(x)), ...extra
    };
    const update = paid ? {} : RIDERS[c.id].pay?.({ ...c, magic }) ?? (RIDERS[c.id].pay ? null : {});
    if (!update) return;
    if (cost) update['system.attributes.exertion.current'] = have - cost;
    if (Object.keys(update).length) await c.caster.update(update);
    const line = MagicEffects.say({ ...c, id: say ?? c.id, magic }, words);
    const price = cost ? ` <span class="am-magic-price">(${MagicEffects.esc(game.i18n.format(cost === 1 ? 'am.magic.cost-one' : 'am.magic.cost', { n: cost }))})</span>` : '';
    this.#choosing.delete(c.card?.id);
    await MagicEffects.note(c.caster, `<strong>${MagicEffects.esc(c.item.name)}</strong>${price}: ${line}`, { flags: { [AM.ID]: { magic } } });
  }

  /** On the maneuver's own card, used from the sheet: which creature (none noted: whoever is targeted) */
  static async #pick(message, magic, i) {
    const item = MagicField.doc(magic.item), card = game.messages.get(magic.card) ?? null;
    if (!item) return;
    const c = { id: magic.id, item, caster: item.actor, card, on: [] };
    const creature = i >= 0 ? magic.pick[i] : this.#targets()[0];
    if (!creature) { ui.notifications.warn(game.i18n.localize('am.magic.target-first')); return; }
    return this.#onto(c, creature, { for: message.id });
  }

  /** Damage on a note, onto its creature */
  static async #deal(message, magic, i, half) {
    const hit = magic?.hit?.[i], actor = MagicField.actorOf(hit);
    if (!actor || hit.done !== undefined) return;
    if (!actor.isOwner) { ui.notifications.warn(game.i18n.format('am.spellConditions.noGM', { names: hit.name })); return; }
    const n = half ? Math.floor(hit.n / 2) : hit.n;
    await MagicDamage.deal(actor, n, hit.type, { card: game.messages.get(magic.card ?? magic.from) ?? null });
    if (message.canUserModify(game.user, 'update')) {
      await message.update({ [`flags.${AM.ID}.magic.hit`]: magic.hit.map((h, k) => (k === i ? { ...h, done: n } : h)) });
    }
  }

  static async #save(save, from = {}) {
    if (save.done !== undefined) return;
    const actor = MagicField.actorOf(save) ?? MagicField.doc(save.actor);
    if (!actor?.isOwner) return;
    const { token, name, ...context } = save;
    ConditionAutomation.expectSave(actor, save.ability, { ...context, ...from, kind: save.kind ?? 'magic' });
    await actor.rollSavingThrow(save.ability, { dc: save.dc });
  }

  /** A reaction taken */
  static async #answer(message, ask, i) {
    const item = MagicField.doc(ask.item);
    if (!item?.actor?.isOwner) return;
    const c = { id: ask.id, item, caster: item.actor, card: game.messages.get(ask.card) ?? null, on: ask.on?.[i] ? [ask.on[i]] : [] };
    if (this.#answered(message)) return this.#redraw(message.id);
    const extra = { ask: message.id, reaction: true, from: ask.card };
    if (ask.id === 'harvest' || ask.id === 'riposte') extra.hit = MagicEffects.hits(c.on[0], [{ n: ask.n, type: ask.type }]);
    if (ask.id === 'ricochet') extra.saves = [{ ...c.on[0], ...ask.save, kind: 'prompt', messageId: ask.card, bounced: true }];
    if (ask.id === 'countercast') Object.assign(extra, { foe: ask.foe, spell: ask.spell, level: ask.level });
    await this.#use(c, { ...extra, words: { n: ask.n ?? '', type: MagicEffects.type(ask.type), ...(ask.foe ? { who: ask.foe.name, spell: ask.spell } : {}) } });
  }

  static async #letGo(message, ask) {
    const caster = MagicField.doc(ask.caster);
    if (!caster?.isOwner) return;
    await MagicEffects.letGo(caster);
    this.#redraw(message.id);
  }

  /** Farsight: the GM's answer, to whoever plays the caster */
  static async #tellMove(message, ask, i) {
    const name = ask.moves?.[i], item = MagicField.doc(ask.item);
    if (!name || !item) return;
    await MagicEffects.tell({ item, caster: item.actor }, MagicEffects.esc(game.i18n.format('am.magic.will-use', { who: ask.name, move: name })));
    await message.update({ [`flags.${AM.ID}.magicAsk.told`]: name });
  }
}
