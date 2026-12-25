import { AM } from '../am.js';
import { FallBack } from './fallBack.js';
import { SpellConditions } from './spellConditions.js';

/**
 * Press the Attack, run for the table (agreed with the user 2026-12-24; the
 * rule's words are in tableRules.js).
 *
 * a5e's own effect on this action changes nothing: it is a label, and the die
 * and the advantage were for the players to remember. Here:
 *   - A Press the Attack card made with one creature targeted puts two effects
 *     on the one pressing, until the start of its next turn: "Pressing", which
 *     remembers the creature, and Exposed (FallBack.expose), which the first
 *     attack against it spends.
 *   - The die: a5e's attack roll reads the attacker's own "outgoing" expertise
 *     die, whoever it attacks. On a creature that is pressing, that figure is
 *     one step higher exactly while the user rolling has the pressed creature
 *     as the one target, for melee attacks, and not when the roll would be at
 *     disadvantage. So a5e's window and formula show the die themselves
 *     ("Press the Attack" among its sources), and an attack on another
 *     creature has none.
 *   - Fall Back used by the pressed creature on that creature's turn ends the
 *     press: Pressing goes, and the Exposed that came with it. Followed, on
 *     the Fall Back card, then puts Exposed on as for any melee attack.
 * What a creature that presses is shown comes from effects, so nothing is
 * written on the target and any of them can be taken off by hand.
 * Off with the setting fallBackRule.
 */
const MELEE = ['meleeWeaponAttack', 'meleeSpellAttack'];

export class PressAttack {

  static FLAG = 'pressing';
  static PRESSED = 'pressed';

  static isPress(item) {
    return item?.type === 'interaction' && String(item?.name ?? '').trim().toLowerCase() === 'press the attack';
  }

  static install() {
    if (!FallBack.on) return;
    this.#wrapPrepare();
    Hooks.on('preCreateChatMessage', (message) => {
      try { this.#noteTarget(message); } catch (err) { AM.log(2, 'Press the Attack: its target was not noted:', err); }
    });
    Hooks.on('createChatMessage', (message) => {
      this.#onCreated(message).catch(err => AM.log(1, 'Press the Attack:', err));
    });
  }

  /* ── the die ─────────────────────────────────────────────── */

  /** The creature this one is pressing (an actor's uuid), or null */
  static targetOf(actor) {
    for (const effect of actor?.effects ?? []) {
      const uuid = effect.flags?.[AM.ID]?.[this.FLAG]?.target;
      if (uuid && !effect.disabled) return uuid;
    }
    return null;
  }

  static #wrapPrepare() {
    const proto = CONFIG.Actor?.documentClass?.prototype;
    if (!proto?.prepareData || proto.prepareData.amPressAttack) return;
    const original = proto.prepareData;
    const wrapped = function (...args) {
      const result = original.apply(this, args);
      try { PressAttack.#lendDie(this); } catch (err) { AM.log(2, `Press the Attack: no die for ${this?.name}:`, err); }
      return result;
    };
    wrapped.amPressAttack = true;
    proto.prepareData = wrapped;
  }

  /** The prepared figures are made anew at every preparation, so this never stacks */
  static #lendDie(actor) {
    const target = this.targetOf(actor);
    if (!target || actor.statuses?.has('rattled')) return; // a rattled creature cannot benefit from expertise dice
    for (const type of MELEE) {
      const outgoing = actor.system?.rolls?.attack?.[type]?.outgoing;
      if (!outgoing) continue;
      let dice = Number(outgoing.expertiseDice) || 0;
      let sources = outgoing.expertiseDieSources ?? { override: null, sources: [] };
      const now = () => PressAttack.#rollsAt(target, type, outgoing);
      Object.defineProperty(outgoing, 'expertiseDice', {
        configurable: true, enumerable: true,
        get: () => dice + (now() ? 1 : 0),
        set: (v) => { dice = Number(v) || 0; }
      });
      Object.defineProperty(outgoing, 'expertiseDieSources', {
        configurable: true, enumerable: true,
        get: () => (now() ? { ...sources, sources: [...(sources?.sources ?? []), 'Press the Attack'] } : sources),
        set: (v) => { sources = v; }
      });
    }
  }

  /** Is this user about to attack the pressed creature, and it alone, without disadvantage */
  static #rollsAt(target, type, outgoing) {
    const targets = game.user?.targets;
    if (targets?.size !== 1) return false;
    const actor = targets.first()?.actor;
    if (actor?.uuid !== target) return false;
    const modes = [outgoing.rollMode, actor.system?.rolls?.attack?.[type]?.incoming?.rollMode];
    return !modes.includes(-1) || modes.includes(1);
  }

  /* ── pressing, and its end ───────────────────────────────── */

  /** On the client pressing: whom */
  static #noteTarget(message) {
    if (message.type !== 'item' || !this.isPress(FallBack.itemOf(message))) return;
    const targets = [...(game.user?.targets ?? [])].map(t => t.document?.uuid).filter(Boolean);
    if (targets.length !== 1) {
      ui.notifications.warn(game.i18n.localize('am.press.no-target'));
      return;
    }
    message.updateSource({ [`flags.${AM.ID}.${this.PRESSED}`]: targets[0] });
  }

  static async #onCreated(message) {
    if (message.type !== 'item' || !FallBack.acts(message)) return;
    const item = FallBack.itemOf(message);
    if (this.isPress(item)) {
      const target = await FallBack.actorOf(message.flags?.[AM.ID]?.[this.PRESSED]);
      if (target) await this.press(item.actor, target, { whisper: message.whisper });
    } else if (FallBack.isFallBack(item) && item.actor) {
      await this.end(item.actor, { whisper: message.whisper });
    }
  }

  /** @returns {Promise<boolean>} */
  static async press(attacker, target, { whisper = [] } = {}) {
    if (!attacker || !target || attacker.uuid === target.uuid) return false;
    const names = { attacker: FallBack.esc(attacker.name), defender: FallBack.esc(target.name) };
    const other = this.#pressing(target.uuid).find(a => a.uuid !== attacker.uuid);
    if (other) {
      await FallBack.note(attacker, game.i18n.format('am.press.taken', { ...names, other: FallBack.esc(other.name) }), { whisper });
      return false;
    }
    const data = {
      name: game.i18n.format('am.press.pressing', { defender: target.name }),
      img: 'icons/skills/melee/hand-grip-staff-teal.webp',
      origin: target.uuid,
      description: `<p>${game.i18n.format('am.press.pressing-hint', names)}</p>`,
      showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON?.ALWAYS ?? 2,
      flags: { [AM.ID]: { [this.FLAG]: { target: target.uuid } } }
    };
    const time = SpellConditions.timing('nextStart', null, attacker);
    if (time) { data.duration = time.duration; data.start = time.start; }
    await FallBack.inTurn(attacker, async () => {
      await this.#takeOff(attacker);
      await attacker.createEmbeddedDocuments('ActiveEffect', [data]);
      /* Already exposed from having followed someone: that one stays, and stays when this press ends */
      if (!FallBack.exposedOf(attacker).length) await FallBack.expose(attacker, target, { press: true });
    });
    await FallBack.note(attacker, game.i18n.format('am.press.note', names), { whisper });
    return true;
  }

  /** The defender fell back: the press of the creature it fell back from ends */
  static async end(defender, { whisper = [] } = {}) {
    const combat = [game.combat, ...(game.combats ?? [])].find(c => c?.started && c.getCombatantsByActor?.(defender)?.length);
    const current = combat?.combatant?.actor?.uuid ?? null;
    for (const attacker of this.#pressing(defender.uuid)) {
      if (current && attacker.uuid !== current) continue; // it fell back from someone else
      await FallBack.inTurn(attacker, () => this.#takeOff(attacker));
      await FallBack.note(attacker, game.i18n.format('am.press.ended', {
        attacker: FallBack.esc(attacker.name), defender: FallBack.esc(defender.name)
      }), { whisper });
    }
  }

  static async #takeOff(attacker) {
    const ids = attacker.effects.filter(e => e.flags?.[AM.ID]?.[this.FLAG]).map(e => e.id);
    if (!ids.length) return;
    ids.push(...FallBack.exposedOf(attacker).filter(e => e.flags?.[AM.ID]?.[FallBack.FLAG]?.press).map(e => e.id));
    await FallBack.takeOff(attacker, ids);
  }

  /** The creatures pressing this one. Stored effects are read first: a token's own actor is built only for a hit */
  static #pressing(uuid) {
    const hit = (effects) => (effects ?? []).some(e => e.flags?.[AM.ID]?.[this.FLAG]?.target === uuid);
    const found = (game.actors?.contents ?? []).filter(a => hit(a._source.effects));
    for (const scene of game.scenes ?? []) {
      for (const token of scene.tokens ?? []) {
        if (!token._source.actorLink && hit(token._source.delta?.effects) && token.actor) found.push(token.actor);
      }
    }
    return found.filter(a => this.targetOf(a) === uuid);
  }
}
