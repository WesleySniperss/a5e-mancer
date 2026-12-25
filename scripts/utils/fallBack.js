import { AM } from '../am.js';
import { SpellConditions } from './spellConditions.js';
import { TableRules } from './tableRules.js';

/**
 * Fall Back, the table's own rule (agreed with the user 2026-12-02, and with
 * Press the Attack made one pair 2026-12-24). Its words are in tableRules.js;
 * Press the Attack itself is run in pressAttack.js.
 *
 * How it runs: the players apply the rule (use Fall Back, move the token);
 * what follows is automatic.
 *   - The rule's text and trigger live in one item, "Fall Back" in the
 *     world's House Rules folder. Every actor's Fall Back, and what a
 *     compendium shows, follows it (HouseRules): change it there and they all
 *     change.
 *   - A Fall Back card has a button, "Followed": it puts Exposed on the
 *     attacker (the creature whose turn it is, or the one targeted when no
 *     fight is on) until the start of its next turn. Exposed adds an
 *     advantage to the creature's incoming roll mode for every attack type,
 *     which an attacker's roll reads from its target, so a5e rolls the
 *     advantage itself ("Target - Exposed" in its roll).
 *   - Exposed is a status like a5e's own: in the token's menu and among the
 *     sheet's conditions, to be put on or taken off by hand (the user,
 *     2026-12-25). Put on any way at all - by hand, by an item's effect - it is
 *     completed as it is made: the advantage, and the end of its time.
 *   - The first attack made against an exposed creature spends it: the card
 *     of an attack keeps the creatures targeted as it was made, and the
 *     active GM's client takes the effect off them.
 * Setting fallBackRule; off, no master is made and no button drawn (a master
 * already made belongs to the House Rules folder: delete it there).
 */
export class FallBack {

  static FLAG = 'fallBackExposed';
  static STATUS = 'exposed';
  static ICON = 'modules/a5e-mancer/assets/icons/exposed.svg';
  static ATTACKED = 'attacked';
  static ASK = 'fallBackAsk';

  static get on() {
    return TableRules.on;
  }

  static esc(s) {
    const str = String(s ?? '');
    return foundry.utils?.escapeHTML?.(str) ?? str.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  static isFallBack(item) {
    return item?.type === 'interaction' && String(item?.name ?? '').trim().toLowerCase() === 'fall back';
  }

  static install() {
    if (!this.on) return;
    Hooks.on('preCreateChatMessage', (message) => {
      try { this.#noteTargets(message); } catch (err) { AM.log(2, 'Fall Back: an attack card was not noted:', err); }
    });
    Hooks.on('preCreateActiveEffect', (effect) => {
      try { this.#onMade(effect); } catch (err) { AM.log(1, 'Exposed put on without its advantage:', err); }
    });
    Hooks.on('createChatMessage', (message) => {
      this.#onCreated(message).catch(err => AM.log(1, 'Fall Back:', err));
    });
    Hooks.on('renderChatMessageHTML', (message, html) => {
      try { this.#drawRow(message, html); } catch (err) { AM.log(2, 'Fall Back: the card row was not drawn:', err); }
    });
    document.addEventListener('click', (event) => this.#onClick(event), true);
    Hooks.once('ready', () => { TableRules.seed().catch(err => AM.log(1, 'House Rules, the masters:', err)); });
  }

  static itemOf(message) {
    if (message?.type !== 'item') return null;
    const uuid = message.system?.itemId;
    if (!uuid) return null;
    try { return fromUuidSync(uuid) ?? null; } catch { return null; }
  }

  static acts(message) {
    if (game.users.activeGM) return game.user.isActiveGM;
    return message.author?.id === game.user.id;
  }

  /* ── exposed: put on, and spent by the first attack ─────── */

  /** On the attacking client: the creatures an attack card is made against */
  static #noteTargets(message) {
    if (message.type !== 'item' || !(message.system?.rollData ?? []).some(r => r?.type === 'attack')) return;
    const targets = [...(game.user?.targets ?? [])].map(t => t.document?.uuid).filter(Boolean);
    if (targets.length) message.updateSource({ [`flags.${AM.ID}.${this.ATTACKED}`]: targets });
  }

  static async actorOf(uuid) {
    const doc = await fromUuid(uuid).catch(() => null);
    return doc?.documentName === 'Actor' ? doc : doc?.actor ?? null;
  }

  static async #onCreated(message) {
    const ask = message.flags?.[AM.ID]?.[this.ASK];
    if (ask) return this.#onAsked(ask);
    const attacked = message.flags?.[AM.ID]?.[this.ATTACKED];
    if (!Array.isArray(attacked) || !attacked.length || !this.acts(message)) return;
    for (const uuid of attacked) {
      const actor = await this.actorOf(uuid);
      const spent = this.exposedOf(actor);
      if (!spent.length) continue;
      await this.inTurn(actor, () => this.takeOff(actor, spent.map(e => e.id)));
      await this.note(actor, `${this.esc(actor.name)} was attacked while exposed: <strong>Exposed</strong> spent.`);
    }
  }

  static #turns = new WeakMap();

  /**
   * What is done to one creature, one thing after another: Followed clicked at
   * once after Fall Back came while the press was still being taken off, both
   * took the same Exposed, and the new one was never put on.
   */
  static inTurn(actor, act) {
    const run = (this.#turns.get(actor) ?? Promise.resolve()).then(act);
    this.#turns.set(actor, run.catch(() => {}));
    return run;
  }

  /** Effects taken off; one that is gone already (another client was first) is no failure */
  static async takeOff(actor, ids) {
    const there = ids.filter(id => actor.effects.has(id));
    if (!there.length) return;
    try { await actor.deleteEmbeddedDocuments('ActiveEffect', there); }
    catch (err) {
      for (const id of there.filter(i => actor.effects.has(i))) {
        try { await actor.deleteEmbeddedDocuments('ActiveEffect', [id]); }
        catch (again) { if (!/does not exist/i.test(String(again?.message ?? again))) throw again; }
      }
      if (!/does not exist/i.test(String(err?.message ?? err))) throw err;
    }
  }

  /** The Exposed effects on a creature (one, unless put on by hand) */
  static exposedOf(actor) {
    return actor?.effects?.filter(e => e.flags?.[AM.ID]?.[this.FLAG] || (e.statuses?.size === 1 && e.statuses.has(this.STATUS))) ?? [];
  }

  /** The status, for CONFIG.statusEffects. No linked statuses: a5e would switch it on itself a second time */
  static status() {
    // In words, not keys: a5e's own names are in words by now, and other modules show them as they stand
    const say = (key) => game.i18n.localize(key);
    return this.on ? { id: this.STATUS, name: say('am.fallBack.exposed'), img: this.ICON, description: say('am.fallBack.exposed-hint'), statuses: [] } : null;
  }

  /** What makes an effect Exposed: advantage to whoever attacks it, until the start of its next turn */
  static #complete(actor, { by = null, press = false } = {}) {
    /* a5e's "grants" key gives nothing (see effectKeys.js); the attacker's roll reads the target's incoming roll mode */
    const data = {
      system: { effectType: 'condition', changes: Object.keys(CONFIG.A5E?.attackTypes ?? { meleeWeaponAttack: 1, rangedWeaponAttack: 1, meleeSpellAttack: 1, rangedSpellAttack: 1 })
        .map(type => ({ key: `system.rolls.attack.${type}.incoming.rollMode`, type: 'add', value: 1, phase: 'initial' })) },
      flags: { [AM.ID]: { [this.FLAG]: { by, press } } }
    };
    const time = SpellConditions.timing('nextStart', null, actor);
    if (time) { data.duration = time.duration; data.start = time.start; }
    return data;
  }

  /** Exposed made some other way than by the rule: the token's menu, the sheet, an item's effect */
  static #onMade(effect) {
    if (!(effect.parent instanceof Actor) || !effect.statuses?.has(this.STATUS) || effect.flags?.[AM.ID]?.[this.FLAG]) return;
    const { duration, start, ...rest } = this.#complete(effect.parent);
    /* One effect that is Exposed and something else besides lasts as its item says: an attack must not take the rest off with it */
    const alone = effect.statuses.size === 1;
    if (!alone) delete rest.flags;
    if (effect.system?.changes?.length) rest.system.changes.unshift(...effect.toObject().system.changes.filter(c => !/\.incoming\.rollMode$/.test(c.key)));
    if (alone && duration && !effect._source.duration?.value) Object.assign(rest, { duration, start });
    effect.updateSource(rest);
  }

  /** @param {{press?: boolean}} [how] press: it came with Press the Attack, and ends with it */
  static async expose(attacker, by = null, { press = false } = {}) {
    if (!attacker) return false;
    const old = this.exposedOf(attacker);
    await this.takeOff(attacker, old.map(e => e.id));
    const data = {
      name: game.i18n.localize('am.fallBack.exposed'),
      img: this.ICON,
      origin: by?.uuid ?? null,
      statuses: [this.STATUS],
      description: `<p>${this.esc(game.i18n.localize('am.fallBack.exposed-hint'))}</p>`,
      showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON?.ALWAYS ?? 2,
      ...this.#complete(attacker, { by: by?.uuid ?? null, press })
    };
    await attacker.createEmbeddedDocuments('ActiveEffect', [data]);
    return true;
  }

  static async note(actor, html, extra = {}) {
    return ChatMessage.create({
      content: `<p class="am-condition-note">${html}</p>`,
      speaker: ChatMessage.getSpeaker({ actor }),
      style: CONST.CHAT_MESSAGE_STYLES.OTHER,
      ...extra
    });
  }

  /* ── the Fall Back card ──────────────────────────────────── */

  static #drawRow(message, html) {
    if (!this.on || !(html instanceof HTMLElement)) return;
    const item = this.itemOf(message);
    if (!this.isFallBack(item)) return;
    html.querySelector(':scope .am-fallback')?.remove();
    const row = document.createElement('div');
    row.className = 'am-spell-conditions am-fallback';
    row.innerHTML = `<button type="button" class="am-spell-condition am-fallback-followed" data-tooltip="${this.esc(game.i18n.localize('am.fallBack.followed-hint'))}">`
      + `<i class="fa-solid fa-person-running"></i><span>${this.esc(game.i18n.localize('am.fallBack.followed'))}</span></button>`;
    const body = html.querySelector('.a5e-chat-card__body');
    if (body?.parentElement) body.after(row);
    else (html.querySelector('.message-content') ?? html).append(row);
  }

  /** The creature that followed: whose turn it is, else the one targeted, else the one selected */
  static #attacker(defender) {
    const combat = [game.combat, ...(game.combats ?? [])].find(c => c?.started && defender && c.getCombatantsByActor?.(defender)?.length);
    const current = combat?.combatant?.actor ?? null;
    if (current && current !== defender && current.uuid !== defender?.uuid) return current;
    const pick = (tokens) => tokens.map(t => t.document?.actor ?? t.actor).find(a => a && a.uuid !== defender?.uuid) ?? null;
    return pick([...(game.user?.targets ?? [])]) ?? pick(canvas?.tokens?.controlled ?? []);
  }

  static #onClick(event) {
    const button = event.target instanceof Element ? event.target.closest('.am-fallback-followed') : null;
    if (!button || !this.on) return;
    const message = game.messages.get(button.closest('[data-message-id]')?.dataset.messageId);
    const item = this.itemOf(message);
    if (!this.isFallBack(item)) return;
    event.preventDefault();
    event.stopPropagation();
    this.#followed(item).catch(err => {
      AM.log(1, 'Fall Back: Exposed not put on:', err);
      ui.notifications.error(`${AM.NAME}: ${err?.message ?? err}`);
    });
  }

  static async #followed(item) {
    const defender = item.actor ?? null;
    const attacker = this.#attacker(defender);
    if (!attacker) {
      ui.notifications.warn(game.i18n.localize('am.fallBack.no-attacker'));
      return;
    }
    const text = game.i18n.format('am.fallBack.note', { attacker: this.esc(attacker.name), defender: this.esc(defender?.name ?? '') });
    if (attacker.isOwner) {
      await this.inTurn(attacker, () => this.expose(attacker, defender));
      await this.note(attacker, text);
      return;
    }
    if (!game.users.activeGM) {
      ui.notifications.warn(game.i18n.format('am.spellConditions.noGM', { names: attacker.name }));
      return;
    }
    await this.note(attacker, text, { flags: { [AM.ID]: { [this.ASK]: { attacker: attacker.uuid, by: defender?.uuid ?? null } } } });
  }

  /** On the active GM's client: a player's "Followed" for a creature not theirs */
  static async #onAsked(ask) {
    if (!game.user.isActiveGM) return;
    const attacker = await this.actorOf(ask.attacker);
    const by = ask.by ? await this.actorOf(ask.by) : null;
    if (attacker) await this.inTurn(attacker, () => this.expose(attacker, by));
  }
}
