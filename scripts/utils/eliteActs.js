import { AM } from '../am.js';
import { CardLook } from './cardLook.js';
import { ConditionAutomation } from './conditionAutomation.js';
import { Elite } from './elite.js';
import { EliteCard } from './eliteCard.js';
import { DEEDS } from './eliteDeeds.js';
import { EliteField } from './eliteField.js';
import { EliteItems } from './eliteItems.js';
import { EliteTemper } from './eliteTemper.js';
import { EliteTies } from './eliteTies.js';
import { EliteTurns } from './eliteTurns.js';
import { EliteZone } from './eliteZone.js';
import { FallBack } from './fallBack.js';
import { MagicField } from './magicField.js';

/**
 * When an elite's abilities are used, and which of them comes next.
 *
 * They are used where every attack is: on its sheet, the hotbar, a HUD. In a fight
 * that is the whole of it, whom it catches and what becomes of them (EliteCard);
 * outside of one a5e makes its own card of the same item.
 *
 * One is got ready beforehand: when the fight starts, and again at the end of each
 * second turn, or at the beginning of a legendary creature's own, once the last has
 * been used. By lot among those that would do something here and have not been done
 * yet, and when all have been, from the beginning. The table is told at once, so
 * everyone has a turn to answer it; the order of turns and the map say it too. On the
 * second turn the GM gets it one press away, and the others beside it. The GM may put
 * another in its place at any time before that.
 *
 * Kept on the first combatant, flag `act`: { id, used, spot, done, at }. `spot` is a
 * place marked beforehand (Eruption); `at` is whose turn it was when one without a
 * second turn used an ability: when that turn comes again, what it has left is over.
 * The active GM's client does all of it.
 */
export class EliteActs {

  static FLAG = 'act';
  static READY = 'eliteReady';
  static TURN = 'eliteTurn';

  static install() {
    EliteTurns.called = (first) => {
      const { id } = this.#act(first);
      return id && EliteTemper.deeds(first.actor).includes(id) ? EliteItems.name(first.actor, id) : null;
    };
    EliteTurns.onElite = async (first) => {
      /* Its skull has just been pressed: what it is given is still on its way to its sheet */
      for (const actor of new Set([first.actor, first.token?.baseActor])) if (actor) await FallBack.inTurn(actor, () => null);
      await EliteItems.ensure(first.actor);
      if (!EliteTurns.called(first)) await this.#choose(first);
    };
    EliteCard.onPlayed = (first, id) => this.#played(first, id);
    const gm = (what, act) => (...args) => {
      if (game.user.isActiveGM) Promise.resolve(act(...args)).catch(err => AM.log(1, `Elite, ${what}:`, err));
    };
    Hooks.on('updateCombat', gm('its turn', (combat, changes, options) => {
      if ('turn' in changes || 'round' in changes) return this.#turned(combat, options?.direction === -1);
    }));
    Hooks.on('deleteCombat', gm('the end of the fight', () => this.#sweep()));
    /* Deleted from its sheet, renamed there, another put in its place: the one it has got ready may be gone (onElite), and the order of turns says its name */
    for (const hook of ['createItem', 'updateItem', 'deleteItem']) Hooks.on(hook, (item) => {
      if (!item.flags?.[AM.ID]?.deed || !Elite.of(item.actor)) return;
      for (const combat of game.combats ?? []) if (combat.started && this.#firsts(combat, item.actor).length) EliteTurns.keep(combat);
    });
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
    this.#wrapActivate();
  }

  static #say(key, data) { return EliteTies.say(`act.${key}`, data); }

  static #act(first) { return first?.flags?.[AM.ID]?.[this.FLAG] ?? {}; }

  /** Its own places in the order of turns; of a monster in the sidebar, those of all its tokens */
  static #firsts(combat, actor) {
    return combat.combatants.filter(c => !EliteTurns.isSecond(c) && c.token && c.actor && (c.actor.uuid === actor.uuid || (!actor.isToken && c.actorId === actor.id)));
  }

  /* ── used from the sheet ─────────────────────────────────── */

  static #busy = new Set();

  static #wrapActivate() {
    const proto = CONFIG.Item?.documentClass?.prototype, own = proto?.activate;
    if (typeof own !== 'function' || own.amElite) {
      if (!own) AM.log(1, 'Elite: a5e uses its items in another way now, the abilities on the sheet are ordinary ones');
      return;
    }
    proto.activate = function (...args) {
      const first = game.user.isGM && this.flags?.[AM.ID]?.deed ? EliteActs.#placeOf(this.actor) : null;
      return first ? EliteActs.#use(first, this.flags[AM.ID].deed) : own.apply(this, args);
    };
    proto.activate.amElite = true;
  }

  /** Where this creature stands in a running fight, when there is no doubt which of its tokens is meant: the one alone, the one whose turn it is, the one controlled */
  static #placeOf(actor) {
    if (!Elite.of(actor)) return null;
    const all = [...(game.combats ?? [])].filter(c => c.started).flatMap(c => this.#firsts(c, actor)).filter(c => EliteTemper.read(c));
    if (all.length < 2) return all[0] ?? null;
    const turn = all.filter(c => [c.parent.combatant, EliteTurns.firstOf(c.parent.combatant)].includes(c)), held = all.filter(c => c.token.object?.controlled);
    return turn[0] ?? (held.length === 1 ? held[0] : null);
  }

  /** A second press while the first is still at work is none */
  static async #use(first, id) {
    if (this.#busy.has(first) || !DEEDS[id]) return null;
    this.#busy.add(first);
    try { return await EliteCard.play(first, id); } catch (err) {
      AM.log(1, 'Elite: an ability:', err);
      ui.notifications.error(`${AM.NAME}: ${err?.message ?? err}`);
      return null;
    } finally { this.#busy.delete(first); }
  }

  /* ── chosen, and told ────────────────────────────────────── */

  /** One is chosen, unless there is one still to come: asked for from more sides than one, so each looks when it is its turn */
  static #choose(first, id = null) {
    return FallBack.inTurn(first, async () => {
      const e = EliteTurns.isSecond(first) || !EliteTurns.tells(first.actor) ? null : EliteTemper.read(first), deeds = e ? EliteTemper.deeds(e.actor) : [], was = this.#act(first);
      if (!deeds.length || (id ? !deeds.includes(id) : EliteTurns.called(first) && !was.done)) return;
      const field = new EliteField(e), whens = EliteTurns.way(e.actor);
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
        content: CardLook.body({ img: EliteItems.picture(e.actor, id), title: EliteItems.name(e.actor, id), sub: this.#say(whens === 'legendary' ? 'ready-legendary' : 'ready'), text: EliteItems.rule(e.actor, id, whom) }),
        speaker: ChatMessage.getSpeaker({ actor: e.actor, alias: e.token.name }), style: CONST.CHAT_MESSAGE_STYLES.OTHER,
        ...(e.token.hidden ? { whisper: this.#gms() } : {}),
        flags: { [AM.ID]: { [this.READY]: { first: first.uuid, id } } }
      });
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

  /** On its second turn any of them is what that turn was for. At another time the one the table was told of is still to come, unless it was that one */
  static async #played(first, id) {
    const { used = [], ...act } = this.#act(first), now = first.parent.combatant, over = EliteTurns.firstOf(now) === first || id === act.id;
    await first.update({ [`flags.${AM.ID}.${this.FLAG}`]: { ...act, used: [...new Set([...used, id])], ...(over ? { id, done: true } : {}), ...(EliteTurns.way(first.actor) === 'acts' ? {} : { at: now?.id ?? null }) } });
    await this.#sweep();
    await EliteTurns.keep(first.parent);
  }

  /* ── its turns ───────────────────────────────────────────── */

  static async #turned(combat, back) {
    await this.#sweep();
    const before = combat.combatants.get(combat.previous?.combatantId), now = combat.combatant;
    if (!combat.started || back || before === now) return;
    for (const c of [...combat.combatants]) {
      const { at } = this.#act(c), then = combat.combatants.get(at);
      if (!at || !(at === now?.id || (c === now && (!then || then.isDefeated)))) continue;
      await c.update({ [`flags.${AM.ID}.${this.FLAG}.at`]: null });
      await EliteTies.over(c);
    }
    const was = EliteTurns.isSecond(before) ? EliteTurns.firstOf(before) : null;
    if (was && this.#act(was).done) { await this.#choose(was); await EliteTurns.keep(combat); }
    if (!EliteTurns.isSecond(now)) {
      if (now && EliteTurns.way(now.actor) === 'legendary') await this.#choose(now);
      return;
    }
    const first = EliteTurns.firstOf(now);
    if (!first) return;
    await EliteTies.over(first);
    if (EliteTurns.way(first.actor) === 'acts') await this.#offer(first);
  }

  static async #offer(first) {
    const e = EliteTemper.read(first);
    if (!e) return;
    const esc = FallBack.esc, id = EliteTemper.ready(first), deeds = EliteTemper.deeds(e.actor), hero = EliteTemper.mark(e), name = `<strong>${esc(e.token.name)}</strong>`;
    const lost = [...ConditionAutomation.INCAPACITATING].some(s => e.actor.statuses.has(s));
    /* The one the table has heard of first, then the others */
    const buttons = [...(id ? [id] : []), ...deeds.filter(d => d !== id)].map(d => CardLook.press({
      img: EliteItems.picture(e.actor, d), label: EliteItems.name(e.actor, d), sub: d === id ? this.#say('announced') : '', tip: EliteItems.rule(e.actor, d, esc(hero?.name ?? '')), attrs: ` data-am-act="${d}"`
    })).join('');
    await ChatMessage.create({
      content: CardLook.body({ title: this.#say('title'), text: this.#say(lost ? 'lost' : hero ? 'turn' : 'turn-nobody', { name, hero: `<strong>${esc(hero?.name ?? '')}</strong>` }), more: lost || !buttons ? '' : `<div class="prompts">${buttons}</div>` }),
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
    const { actor } = MagicField.doc(ready.first), esc = FallBack.esc, others = EliteTemper.deeds(actor).filter(d => d !== ready.id);
    const box = document.createElement('div');
    box.className = 'am-elite-gm';
    /* A legendary one has no turn of its own for it that would ask */
    const now = EliteTurns.way(actor) === 'legendary' ? `<button type="button" class="am-spell-condition" data-am-act="${ready.id}" data-am-now data-tooltip="${esc(this.#say('now-hint'))}"><i class="fa-solid fa-burst" inert></i><span>${this.#say('now')}</span></button>` : '';
    box.innerHTML = `<p class="am-deed-line">${this.#say('answer', { text: EliteTies.say(`${ready.id}.answer`) })}</p><div class="am-spell-conditions">${now}${others.length ? `<span class="am-spell-conditions__label">${this.#say('instead')}</span>` : ''}`
      + `${others.map(d => `<button type="button" class="am-spell-condition" data-am-act="${d}" data-tooltip="${esc(EliteItems.rule(actor, d, EliteTemper.goes(actor)))}"><img src="${esc(EliteItems.picture(actor, d))}" alt=""><span>${esc(EliteItems.name(actor, d))}</span></button>`).join('')}</div>`;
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
    const use = flags[this.TURN] || 'amNow' in button.dataset;
    Promise.resolve(use ? this.#use(first, id) : this.#instead(message, first, id)).catch(err => {
      AM.log(1, 'Elite: an ability:', err);
      ui.notifications.error(`${AM.NAME}: ${err?.message ?? err}`);
    }).finally(() => { button.disabled = false; });
  }
}
