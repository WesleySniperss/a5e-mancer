import { AM } from '../am.js';
import { SpellConditions } from './spellConditions.js';
import { HouseRules } from './houseRules.js';

/**
 * Fall Back, the table's own rule (agreed with the user 2026-12-02).
 *
 * a5e's Fall Back answers Press the Attack only, and Press the Attack is
 * crooked: its "all attacks against you have advantage" stays when the target
 * falls back and takes its expertise die away. The table's rule:
 *   - Fall Back answers any melee attack (and still Press the Attack), before
 *     the roll: the creature moves back 5 feet; the attacker can follow 5 feet
 *     as part of its action; neither provokes opportunity attacks; against
 *     Press the Attack the attacker still gains no expertise die from it.
 *   - An attacker that follows is exposed: the next attack roll made against
 *     it, by anyone, before the start of its next turn, has advantage.
 *   - A raging creature can't Fall Back, as in a5e.
 *
 * How it runs: the players apply the rule (use Fall Back, move the token);
 * what follows is automatic.
 *   - The rule's text and trigger live in one item, "Fall Back" in the
 *     world's House Rules folder, made once per world. Every actor's Fall
 *     Back follows it (HouseRules): change it there and they all change.
 *   - A Fall Back card has a button, "Followed": it puts Exposed on the
 *     attacker (the creature whose turn it is, or the one targeted when no
 *     fight is on) until the start of its next turn. Exposed adds an
 *     advantage to the creature's incoming roll mode for every attack type,
 *     which an attacker's roll reads from its target, so a5e rolls the
 *     advantage itself ("Target - Exposed" in its roll).
 *   - The first attack made against an exposed creature spends it: the card
 *     of an attack keeps the creatures targeted as it was made, and the
 *     active GM's client takes the effect off them.
 * Setting fallBackRule; off, no master is made and no button drawn (a master
 * already made belongs to the House Rules folder: delete it there).
 */
const MARK = 1;
const TRIGGER = 'A creature makes a melee attack against you, or takes the Press the Attack bonus action against you';
const RAGE = '@UUID[Compendium.a5e.a5e-class-features.Item.htgvror5v9twusgs]{Rage}';
const TEXT = `<p>Whenever a creature makes a melee attack against you, or takes the Press the Attack bonus action against you, you can use your reaction to fall back before the attack is rolled. You move backwards 5 feet, and your attacker can move 5 feet towards you as part of its action. Neither of you provokes opportunity attacks from this movement. Against Press the Attack, your attacker also does not gain an expertise die from it.</p>`
  + `<p>If your attacker follows you, it is exposed: the next attack roll made against it, by anyone, before the start of its next turn, has advantage.</p>`
  + `<p>A creature using the ${RAGE} class feature can't choose to Fall Back.</p>`;

export class FallBack {

  static FLAG = 'fallBackExposed';
  static ATTACKED = 'attacked';
  static ASK = 'fallBackAsk';

  static get on() {
    try { return game.settings.get(AM.ID, 'fallBackRule') !== false; } catch { return true; }
  }

  static #esc(s) {
    const str = String(s ?? '');
    return foundry.utils?.escapeHTML?.(str) ?? str.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  static isFallBack(item) {
    return item?.type === 'interaction' && String(item?.name ?? '').trim().toLowerCase() === 'fall back';
  }

  /**
   * The master in the world's House Rules folder, made once per world (setting
   * fallBackSeeded) from a5e's own Fall Back with the table's text and trigger.
   * From then on it is the table's: edited there, every actor's Fall Back
   * follows (HouseRules); deleted, it is not made again.
   */
  static async seed() {
    if (!this.on || !game.user?.isActiveGM) return;
    let done = 0;
    try { done = Number(game.settings.get(AM.ID, 'fallBackSeeded')) || 0; } catch { return; }
    if (done >= MARK) return;
    const folder = await HouseRules.ensureFolder();
    if (!HouseRules.masterOf('Fall Back', 'interaction')) {
      const found = await this.#a5eFallBack();
      if (!found) { AM.log(2, 'Fall Back: a5e\'s own not found, the House Rules master not made'); return; }
      const data = foundry.utils.deepClone(found.source);
      delete data._id;
      delete data.ownership;
      if (data.flags?.[AM.ID]) delete data.flags[AM.ID];
      data.folder = folder.id;
      data._stats = found.uuid ? { compendiumSource: found.uuid } : {};
      data.system ??= {};
      data.system.description = TEXT;
      for (const action of Object.values(data.system.actions ?? {})) {
        if (action?.activation?.type === 'reaction') action.activation.reactionTrigger = TRIGGER;
      }
      await Item.create(data);
      AM.log(3, 'Fall Back: the table\'s rule made in House Rules');
    }
    await game.settings.set(AM.ID, 'fallBackSeeded', MARK);
  }

  static async #a5eFallBack() {
    const pack = game.packs.get('a5e.a5e-interactions');
    const entry = pack?.index.find(e => String(e.name).trim().toLowerCase() === 'fall back');
    if (entry) {
      const doc = await pack.getDocument(entry._id);
      if (doc) return { source: doc.toObject(), uuid: doc.uuid };
    }
    for (const actor of game.actors ?? []) {
      const item = actor.items.find(i => this.isFallBack(i));
      if (item) return { source: item.toObject(), uuid: item._stats?.compendiumSource ?? null };
    }
    return null;
  }

  static install() {
    if (!this.on) return;
    Hooks.on('preCreateChatMessage', (message) => {
      try { this.#noteTargets(message); } catch (err) { AM.log(2, 'Fall Back: an attack card was not noted:', err); }
    });
    Hooks.on('createChatMessage', (message) => {
      this.#onCreated(message).catch(err => AM.log(1, 'Fall Back:', err));
    });
    Hooks.on('renderChatMessageHTML', (message, html) => {
      try { this.#drawRow(message, html); } catch (err) { AM.log(2, 'Fall Back: the card row was not drawn:', err); }
    });
    document.addEventListener('click', (event) => this.#onClick(event), true);
    Hooks.once('ready', () => { this.seed().catch(err => AM.log(1, 'Fall Back, the House Rules master:', err)); });
  }

  static #itemOf(message) {
    if (message?.type !== 'item') return null;
    const uuid = message.system?.itemId;
    if (!uuid) return null;
    try { return fromUuidSync(uuid) ?? null; } catch { return null; }
  }

  static #acts(message) {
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

  static async #actorOf(uuid) {
    const doc = await fromUuid(uuid).catch(() => null);
    return doc?.documentName === 'Actor' ? doc : doc?.actor ?? null;
  }

  static async #onCreated(message) {
    const ask = message.flags?.[AM.ID]?.[this.ASK];
    if (ask) return this.#onAsked(ask);
    const attacked = message.flags?.[AM.ID]?.[this.ATTACKED];
    if (!Array.isArray(attacked) || !attacked.length || !this.#acts(message)) return;
    for (const uuid of attacked) {
      const actor = await this.#actorOf(uuid);
      const spent = actor?.effects?.filter(e => e.flags?.[AM.ID]?.[this.FLAG]) ?? [];
      if (!spent.length) continue;
      await actor.deleteEmbeddedDocuments('ActiveEffect', spent.map(e => e.id));
      await this.#note(actor, `${this.#esc(actor.name)} was attacked while exposed: <strong>Exposed</strong> spent.`);
    }
  }

  static async expose(attacker, by = null) {
    if (!attacker) return false;
    const old = attacker.effects.filter(e => e.flags?.[AM.ID]?.[this.FLAG]);
    if (old.length) await attacker.deleteEmbeddedDocuments('ActiveEffect', old.map(e => e.id));
    const data = {
      name: game.i18n.localize('am.fallBack.exposed'),
      img: 'icons/svg/downgrade.svg',
      origin: by?.uuid ?? null,
      description: `<p>${this.#esc(game.i18n.localize('am.fallBack.exposed-hint'))}</p>`,
      showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON?.ALWAYS ?? 2,
      /* a5e 1.5.1's "grants" key (flags.a5e.effects.grants.rollMode.attack.all) is listed but never
         expanded, so it gives nothing; the attacker's roll reads the target's incoming roll mode */
      system: { changes: Object.keys(CONFIG.A5E?.attackTypes ?? { meleeWeaponAttack: 1, rangedWeaponAttack: 1, meleeSpellAttack: 1, rangedSpellAttack: 1 })
        .map(type => ({ key: `system.rolls.attack.${type}.incoming.rollMode`, type: 'add', value: 1, phase: 'initial' })) },
      flags: { [AM.ID]: { [this.FLAG]: { by: by?.uuid ?? null } } }
    };
    const time = SpellConditions.timing('nextStart', null, attacker);
    if (time) { data.duration = time.duration; data.start = time.start; }
    await attacker.createEmbeddedDocuments('ActiveEffect', [data]);
    return true;
  }

  static async #note(actor, html, extra = {}) {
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
    const item = this.#itemOf(message);
    if (!this.isFallBack(item)) return;
    html.querySelector(':scope .am-fallback')?.remove();
    const row = document.createElement('div');
    row.className = 'am-spell-conditions am-fallback';
    row.innerHTML = `<button type="button" class="am-spell-condition am-fallback-followed" data-tooltip="${this.#esc(game.i18n.localize('am.fallBack.followed-hint'))}">`
      + `<i class="fa-solid fa-person-running"></i><span>${this.#esc(game.i18n.localize('am.fallBack.followed'))}</span></button>`;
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
    const item = this.#itemOf(message);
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
    const text = game.i18n.format('am.fallBack.note', { attacker: this.#esc(attacker.name), defender: this.#esc(defender?.name ?? '') });
    if (attacker.isOwner) {
      await this.expose(attacker, defender);
      await this.#note(attacker, text);
      return;
    }
    if (!game.users.activeGM) {
      ui.notifications.warn(game.i18n.format('am.spellConditions.noGM', { names: attacker.name }));
      return;
    }
    await this.#note(attacker, text, { flags: { [AM.ID]: { [this.ASK]: { attacker: attacker.uuid, by: defender?.uuid ?? null } } } });
  }

  /** On the active GM's client: a player's "Followed" for a creature not theirs */
  static async #onAsked(ask) {
    if (!game.user.isActiveGM) return;
    const attacker = await this.#actorOf(ask.attacker);
    const by = ask.by ? await this.#actorOf(ask.by) : null;
    if (attacker) await this.expose(attacker, by);
  }
}
