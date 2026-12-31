import { AM } from '../am.js';
import { deedPicture } from '../data/eliteKinds.js';
import { CardLook } from './cardLook.js';
import { ConditionAutomation } from './conditionAutomation.js';
import { Elite } from './elite.js';
import { EliteCard } from './eliteCard.js';
import { DEEDS } from './eliteDeeds.js';
import { EliteField } from './eliteField.js';
import { EliteTemper } from './eliteTemper.js';
import { EliteTies } from './eliteTies.js';
import { EliteTurns } from './eliteTurns.js';
import { EliteZone } from './eliteZone.js';
import { FallBack } from './fallBack.js';
import { MagicField } from './magicField.js';

/**
 * Which of its three abilities an elite does next, and when.
 *
 * One is chosen when the fight starts and again at the end of each second turn:
 * by lot among those that would do something here and have not been done yet,
 * and when all three have been, from the beginning. The table is told at once,
 * so everyone has a turn to answer it; the order of turns and the map say it too.
 * On the second turn the GM gets it one press away, and the other two beside it.
 * The GM may put another in its place at any time before that.
 *
 * Kept on the first combatant, flag `act`: { id, used, spot, done }. `spot` is a
 * place marked beforehand (Eruption). The active GM's client does all of it.
 */
export class EliteActs {

  static FLAG = 'act';
  static READY = 'eliteReady';
  static TURN = 'eliteTurn';

  static install() {
    EliteTurns.called = (first) => {
      const id = first.flags?.[AM.ID]?.[this.FLAG]?.id;
      return id && EliteTemper.deeds(first.actor).includes(id) ? EliteTies.say(`${id}.name`) : null;
    };
    EliteTurns.onNew = async (first) => {
      await Elite.takeBlow(first.actor);
      if (this.#acts(first) && !EliteTurns.called(first)) await this.#choose(first);
    };
    EliteCard.onPlayed = (first, id) => this.#played(first, id);
    const gm = (what, act) => (...args) => {
      if (game.user.isActiveGM) Promise.resolve(act(...args)).catch(err => AM.log(1, `Elite, ${what}:`, err));
    };
    Hooks.on('updateCombat', gm('its second turn', (combat, changes, options) => {
      if ('turn' in changes || 'round' in changes) return this.#turned(combat, options?.direction === -1);
    }));
    Hooks.on('deleteCombat', gm('the end of the fight', () => this.#sweep()));
    /* Another kind, another way to fight */
    Hooks.on('updateActor', gm('its choices', async (actor, changes) => {
      if (changes.flags?.[AM.ID]?.[Elite.FLAG] === undefined) return;
      for (const combat of game.combats ?? []) if (combat.started) for (const first of combat.getCombatantsByActor(actor)) {
        if (this.#acts(first) && EliteTurns.secondOf(first) && !EliteTurns.called(first)) { await this.#choose(first); await EliteTurns.keep(combat); }
      }
    }));
    /* What was said before is over: no buttons there any more; and the order of turns says the new one, whichever GM has chosen it */
    Hooks.on('updateCombatant', (c, changes) => {
      if (changes.flags?.[AM.ID]?.[this.FLAG] === undefined) return;
      this.#tidy();
      EliteTurns.keep(c.parent);
    });
    for (const hook of ['createChatMessage', 'deleteCombatant', 'deleteCombat']) Hooks.on(hook, () => this.#tidy());
    Hooks.on('renderChatMessageHTML', (message, html) => {
      try { this.#draw(message, html); } catch (err) { AM.log(1, 'Elite: its choices were not drawn:', err); }
    });
    document.addEventListener('click', (event) => this.#onClick(event), true);
  }

  static #say(key, data) { return EliteTies.say(`act.${key}`, data); }

  static #acts(first) {
    return !EliteTurns.isSecond(first) && EliteTurns.way(first?.actor) === 'acts';
  }

  /* ── chosen, and told ────────────────────────────────────── */

  static async #choose(first, id = null) {
    const e = EliteTemper.read(first);
    if (!e) return;
    const field = new EliteField(e), deeds = EliteTemper.deeds(e.actor), was = first.flags?.[AM.ID]?.[this.FLAG] ?? {};
    let used = (was.used ?? []).filter(d => deeds.includes(d));
    if (!id) {
      const can = deeds.filter(d => DEEDS[d].fits?.(field) ?? true);
      let pool = can.filter(d => !used.includes(d));
      if (!pool.length) { used = []; pool = can.filter(d => d !== was.id); }
      if (!pool.length) pool = can.length ? can : deeds;
      id = pool[Math.floor(Math.random() * pool.length)];
    }
    const spot = DEEDS[id].marks && field.target ? EliteZone.centre(field.target) : null;
    await first.update({ [`flags.${AM.ID}.${this.FLAG}`]: { id, used, spot, done: false } });
    const whom = DEEDS[id].marks ? FallBack.esc(field.target?.name ?? '') : EliteTemper.goes(e.actor);
    await ChatMessage.create({
      content: CardLook.body({ img: deedPicture(id), title: EliteTies.say(`${id}.name`), sub: this.#say('ready'), text: EliteCard.rule(id, whom) }),
      speaker: ChatMessage.getSpeaker({ actor: e.actor, alias: e.token.name }), style: CONST.CHAT_MESSAGE_STYLES.OTHER,
      ...(e.token.hidden ? { whisper: this.#gms() } : {}),
      flags: { [AM.ID]: { [this.READY]: { first: first.uuid, id } } }
    });
  }

  static #gms() { return game.users.filter(u => u.isGM).map(u => u.id); }

  /** Another in its place: the table is told anew, and what it was told before is taken back */
  static async #instead(message, first, id) {
    if (!this.#now(message)) return this.#tidy();
    await this.#choose(first, id);
    await EliteTurns.keep(first.parent);
    if (game.messages.has(message.id)) await message.delete();
  }

  static async #played(first, id) {
    const { used = [], ...act } = first.flags?.[AM.ID]?.[this.FLAG] ?? {};
    await first.update({ [`flags.${AM.ID}.${this.FLAG}`]: { ...act, id, used: [...new Set([...used, id])], done: true } });
    await this.#sweep();
    await EliteTurns.keep(first.parent);
  }

  /* ── its second turn ─────────────────────────────────────── */

  static async #turned(combat, back) {
    await this.#sweep();
    const before = combat.combatants.get(combat.previous?.combatantId), now = combat.combatant;
    if (!combat.started || back || before === now) return;
    if (EliteTurns.isSecond(before)) {
      const first = EliteTurns.firstOf(before);
      if (first && this.#acts(first) && first.flags?.[AM.ID]?.[this.FLAG]?.done) { await this.#choose(first); await EliteTurns.keep(combat); }
    }
    if (!EliteTurns.isSecond(now)) return;
    const first = EliteTurns.firstOf(now);
    if (!first) return;
    await EliteTies.over(first);
    if (this.#acts(first)) await this.#offer(first);
  }

  static async #offer(first) {
    const e = EliteTemper.read(first);
    if (!e) return;
    const esc = FallBack.esc, id = EliteTemper.ready(first), deeds = EliteTemper.deeds(e.actor), hero = EliteTemper.mark(e), name = `<strong>${esc(e.token.name)}</strong>`;
    const lost = [...ConditionAutomation.INCAPACITATING].some(s => e.actor.statuses.has(s));
    /* The one the table has heard of first, then the other two */
    const buttons = [...(id ? [id] : []), ...deeds.filter(d => d !== id)].map(d => CardLook.press({
      img: deedPicture(d), label: EliteTies.say(`${d}.name`), sub: d === id ? this.#say('announced') : '', tip: EliteCard.rule(d, esc(hero?.name ?? '')), attrs: ` data-am-act="${d}"`
    })).join('');
    await ChatMessage.create({
      content: CardLook.body({ title: this.#say('title'), text: this.#say(lost ? 'lost' : hero ? 'turn' : 'turn-nobody', { name, hero: `<strong>${esc(hero?.name ?? '')}</strong>` }), more: lost ? '' : `<div class="prompts">${buttons}</div>` }),
      speaker: ChatMessage.getSpeaker({ actor: e.actor, alias: e.token.name }), whisper: this.#gms(), style: CONST.CHAT_MESSAGE_STYLES.OTHER,
      flags: { [AM.ID]: { [this.TURN]: { first: first.uuid } } }
    });
  }

  static async #sweep() {
    const old = game.messages.contents.slice(-60).filter(m => m.flags?.[AM.ID]?.[this.TURN]).map(m => m.id);
    if (old.length) await ChatMessage.deleteDocuments(old);
  }

  /* ── the GM's part of what the table is told ─────────────── */

  static #draw(message, html) {
    const ready = message.flags?.[AM.ID]?.[this.READY], at = ready && game.user.isGM && html.querySelector('.am-chat-card');
    if (!at) return;
    at.querySelector('.am-elite-gm')?.remove();
    if (!this.#now(message)) return;
    const first = MagicField.doc(ready.first);
    const box = document.createElement('div');
    box.className = 'am-elite-gm';
    box.innerHTML = `<p class="am-deed-line">${this.#say('answer', { text: EliteTies.say(`${ready.id}.answer`) })}</p><div class="am-spell-conditions"><span class="am-spell-conditions__label">${this.#say('instead')}</span>`
      + `${EliteTemper.deeds(first.actor).filter(d => d !== ready.id).map(d => `<button type="button" class="am-spell-condition" data-am-act="${d}" data-tooltip="${FallBack.esc(EliteCard.rule(d, EliteTemper.goes(first.actor)))}"><img src="${deedPicture(d)}" alt=""><span>${EliteTies.say(`${d}.name`)}</span></button>`).join('')}</div>`;
    at.append(box);
  }

  /** Whether a message still says what is coming: the last word on it, and not done yet */
  static #now(message) {
    const ready = message?.flags?.[AM.ID]?.[this.READY], first = ready && MagicField.doc(ready.first);
    return !!first && EliteTemper.ready(first) === ready.id && game.messages.contents.findLast(m => m.flags?.[AM.ID]?.[this.READY]?.first === ready.first) === message;
  }

  static #tidy() {
    if (game.user.isGM) for (const box of document.querySelectorAll('.am-elite-gm')) {
      if (!this.#now(game.messages.get(box.closest('[data-message-id]')?.dataset.messageId))) box.remove();
    }
  }

  static #onClick(event) {
    const button = event.target instanceof Element ? event.target.closest('[data-am-act]') : null;
    const message = button && game.messages.get(button.closest('[data-message-id]')?.dataset.messageId), flags = message?.flags?.[AM.ID] ?? {};
    const kept = flags[this.TURN] ?? flags[this.READY], first = kept && MagicField.doc(kept.first), id = button?.dataset.amAct;
    if (!first || !game.user.isGM || !DEEDS[id]) return;
    event.preventDefault();
    event.stopPropagation();
    if (button.disabled) return;
    button.disabled = true;
    Promise.resolve(flags[this.TURN] ? EliteCard.play(first, id) : this.#instead(message, first, id)).catch(err => {
      AM.log(1, 'Elite: an ability:', err);
      ui.notifications.error(`${AM.NAME}: ${err?.message ?? err}`);
    }).finally(() => { button.disabled = false; });
  }
}
