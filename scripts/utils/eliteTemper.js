import { AM } from '../am.js';
import { Elite } from './elite.js';
import { EliteBlow } from './eliteBlow.js';
import { EliteZone } from './eliteZone.js';
import { FallBack } from './fallBack.js';
import { MagicDamage } from './magicDamage.js';
import { MagicField } from './magicField.js';

/**
 * Whom an elite goes for: its temper (agreed with the user 2026-12-28).
 *
 * One rule to a creature, said aloud, and every one of them is something the
 * heroes themselves do: who hurt it last, who hurt it the most, who stands
 * alone, who moved the most. Its blow (EliteBlow) hangs over that hero and
 * swings to another as soon as the answer changes. The creature bears no
 * counter and no condition, and the GM decides when it strikes and whom the
 * rest of its attacks are for.
 *
 * What the rule needs to remember is kept on the creature's combatant, so it is
 * gone with the encounter:
 *   last   the token that hurt it last
 *   hurt   [[token, damage]] since the end of its last turn
 *   ran    [[token, feet]] since the end of its last turn
 *   first  who hurt it first since then, in somebody else's turn
 *   answered  whether that has been offered an answer
 * The active GM's client writes it. Who dealt the damage goes with the hit
 * points, in the update's options: the card whose button was pressed knows, and
 * hit points typed by hand are put down to whoever's turn it is.
 */
export class EliteTemper {

  static WHO = ['last', 'most', 'alone', 'moved'];
  static FLAG = 'temper';
  static CARD = 'eliteStrike';

  static install() {
    Hooks.on('preUpdateActor', (actor, changes, options) => {
      try { this.#beforeWound(actor, changes, options); } catch (err) { AM.log(2, 'Elite: a wound was not read:', err); }
    });
    Hooks.on('updateActor', (actor, changes, options) => {
      const hurt = options?.a5eMancer?.hurt;
      if (hurt && game.user.isActiveGM) this.#wounded(actor, hurt);
    });
    Hooks.on('moveToken', (token, movement) => {
      if (game.user.isActiveGM) this.#moved(token, Number(movement?.passed?.distance) || 0);
    });
    Hooks.on('updateCombat', (combat, changes) => {
      if (game.user.isActiveGM && ('turn' in changes || 'round' in changes)) this.#turned(combat).catch(err => AM.log(1, 'Elite: the turn:', err));
    });
    Hooks.on('deleteCombat', () => { if (game.user.isActiveGM) this.#sweep(); });
    document.addEventListener('click', (event) => this.#onClick(event), true);
    EliteBlow.bearers = (actor) => this.#bearers(actor);
  }

  /* ── who ─────────────────────────────────────────────────── */

  /** An elite of a running encounter that goes for somebody: { combat, combatant, token, actor, elite, kept }; null for anyone else */
  static read(combatant) {
    const actor = combatant?.actor, token = combatant?.token, combat = combatant?.combat ?? combatant?.parent;
    const elite = Elite.of(actor);
    if (!token || !combat?.started || !this.WHO.includes(elite?.who) || !MagicField.standing(actor)) return null;
    return { combat, combatant, token, actor, elite, kept: combatant.flags?.[AM.ID]?.[this.FLAG] ?? {} };
  }

  static elites(combats = game.combats) {
    const out = [];
    for (const combat of combats ?? []) if (combat.started) for (const combatant of combat.combatants) { const e = this.read(combatant); if (e) out.push(e); }
    return out;
  }

  /** The tokens it can go for: its enemies in the encounter, on their feet and on its scene */
  static heroes({ combat, token }) {
    const others = [...new Set(combat.combatants.map(c => c.token))].filter(t => t && t !== token && t.parent === token.parent && !t.hidden && MagicField.standing(t.actor));
    const foes = others.filter(t => MagicField.foes(token, t));
    return foes.length ? foes : others.filter(t => t.actor?.hasPlayerOwner);
  }

  /** The hero it goes for now. Until somebody has given it cause, the nearest */
  static mark(e, heroes = this.heroes(e)) {
    if (!heroes.length) return null;
    const near = () => heroes.reduce((a, b) => MagicField.feet(e.token, b) < MagicField.feet(e.token, a) ? b : a);
    const top = (list) => {
      const n = new Map(list ?? []), best = heroes.reduce((a, b) => (n.get(b.id) ?? 0) > (n.get(a.id) ?? 0) ? b : a);
      return n.get(best.id) > 0 ? best : null;
    };
    switch (e.elite.who) {
      case 'last': return heroes.find(h => h.id === e.kept.last) ?? near();
      case 'most': return top(e.kept.hurt) ?? near();
      case 'moved': return top(e.kept.ran) ?? near();
      case 'alone': {
        const apart = new Map(heroes.map(h => [h, Math.min(Infinity, ...heroes.filter(o => o !== h).map(o => MagicField.feet(h, o)))]));
        return heroes.reduce((a, b) => apart.get(b) > apart.get(a) || (apart.get(b) === apart.get(a) && MagicField.feet(e.token, b) < MagicField.feet(e.token, a)) ? b : a);
      }
    }
    return null;
  }

  /** The hero its next answer is for, while the turn he hurt it in is still going */
  static answers(e) {
    return e.elite.answer && e.kept.first && !e.kept.answered ? this.heroes(e).find(h => h.id === e.kept.first) ?? null : null;
  }

  /* ── what it remembers ───────────────────────────────────── */

  /** One change after another: the two types of damage of one card come at once */
  static #keep(combatant, change) {
    return FallBack.inTurn(combatant, async () => {
      const e = this.read(combatant), next = e && change(e);
      if (next) await combatant.update({ [`flags.${AM.ID}.${this.FLAG}`]: next });
    }).catch(err => AM.log(1, `Elite: ${combatant?.name}:`, err));
  }

  static #beforeWound(actor, changes, options) {
    const hp = changes?.system?.attributes?.hp;
    if (!hp || 'items' in changes || changes.system.details?.elite !== undefined || !this.WHO.includes(Elite.of(actor)?.who)) return;
    const now = actor._source.system.attributes.hp, sum = (o) => (Number(o.value ?? now.value) || 0) + (Number(o.temp ?? now.temp) || 0);
    const n = sum(now) - sum(hp);
    if (n > 0) foundry.utils.setProperty(options, 'a5eMancer.hurt', { n, by: MagicDamage.clicked?.system?.actorId ?? null });
  }

  static #wounded(actor, { n, by }) {
    for (const combat of game.combats ?? []) {
      if (!combat.started) continue;
      for (const combatant of combat.getCombatantsByActor(actor)) this.#keep(combatant, (e) => {
        const turn = combat.combatant;
        const who = this.heroes(e).find(h => by ? h.actor?.uuid === by : h.id === turn?.tokenId);
        if (!who) return null;
        const next = { last: who.id, hurt: this.#add(e.kept.hurt, who.id, n) };
        if (!e.kept.first && turn !== combatant) next.first = who.id;
        return next;
      });
    }
  }

  static #moved(token, feet) {
    if (!(feet > 0)) return;
    for (const { combatant, elite } of this.elites()) {
      if (elite.who === 'moved') this.#keep(combatant, (e) => this.heroes(e).includes(token) ? { ran: this.#add(e.kept.ran, token.id, Math.round(feet)) } : null);
    }
  }

  static #add(list, id, n) {
    const sums = new Map(list ?? []);
    sums.set(id, (sums.get(id) ?? 0) + n);
    return [...sums];
  }

  /* ── turns ───────────────────────────────────────────────── */

  static async #turned(combat) {
    await this.#sweep();
    const before = combat.combatants.get(combat.previous?.combatantId), now = combat.combatant;
    if (!combat.started || before === now) return;
    for (const e of this.elites([combat])) {
      if (e.combatant === before) {
        await this.#keep(before, ({ kept }) => kept.hurt?.length || kept.ran?.length || kept.first ? { hurt: [], ran: [], first: null, answered: false } : null);
      } else if (e.elite.answer) {
        /* In its place after the wounds still being written down */
        let hero = null;
        await this.#keep(e.combatant, (again) => { hero = this.answers(again); return hero ? { answered: true } : null; });
        if (hero) await this.#offer(this.read(e.combatant), hero);
      }
      if (e.combatant === now) await this.#offer(this.read(now));
    }
  }

  static #say(key, data) {
    return data ? game.i18n.format(`am.elite.${key}`, data) : game.i18n.localize(`am.elite.${key}`);
  }

  /** For the GM: the blow one press away. In its own turn, or at the hero it answers */
  static async #offer(e, hero = null) {
    if (!e) return;
    const blow = EliteBlow.ready(e.actor), heroes = this.heroes(e), at = hero ?? this.mark(e, heroes);
    if (!at || (!blow && !hero)) return;
    const esc = FallBack.esc, names = { name: `<strong>${esc(e.token.name)}</strong>`, hero: `<strong>${esc(at.name)}</strong>` };
    const under = blow ? EliteZone.under(EliteZone.lay(e.token, at, blow), heroes) : [];
    const text = [this.#say(hero ? (blow ? 'card.answers' : 'card.answers-plain') : 'card.turn', { ...names, blow: esc(blow?.item.name) })];
    if (blow && under.length) text.push(this.#say('card.under', { names: under.map(t => esc(t.name)).join(', ') }));
    const button = blow ? `<div class="am-spell-conditions"><button type="button" class="am-spell-condition am-elite-strike" data-tooltip="${esc(this.#say('card.strike-hint'))}">`
      + `<i class="fa-solid fa-skull"></i><span>${esc(blow.item.name)}</span></button></div>` : '';
    await ChatMessage.create({
      content: `<p class="am-condition-note">${text.join(' ')}</p>${button}`,
      speaker: ChatMessage.getSpeaker({ actor: e.actor, alias: e.token.name }),
      whisper: game.users.filter(u => u.isGM).map(u => u.id),
      style: CONST.CHAT_MESSAGE_STYLES.OTHER,
      flags: { [AM.ID]: { [this.CARD]: { combatant: e.combatant.uuid, hero: hero?.id ?? null } } }
    });
  }

  /** A card whose moment has passed is of no use to anybody */
  static async #sweep() {
    const old = game.messages.contents.slice(-60).filter(m => m.flags?.[AM.ID]?.[this.CARD]).map(m => m.id);
    if (old.length) await ChatMessage.deleteDocuments(old);
  }

  static #onClick(event) {
    const button = event.target instanceof Element ? event.target.closest('.am-elite-strike') : null;
    const message = button && game.messages.get(button.closest('[data-message-id]')?.dataset.messageId);
    const kept = message?.flags?.[AM.ID]?.[this.CARD];
    if (!kept || !game.user.isGM) return;
    event.preventDefault();
    event.stopPropagation();
    if (button.disabled) return;
    button.disabled = true;
    this.strike(MagicField.doc(kept.combatant), kept.hero)
      .then(async done => { if (done && game.messages.has(message.id)) await message.delete(); })
      .catch(err => { AM.log(1, 'Elite: the blow:', err); ui.notifications.error(`${AM.NAME}: ${err?.message ?? err}`); })
      .finally(() => { button.disabled = false; });
  }

  static #bearing = null;

  static #bearers(actor) {
    if (this.#bearing?.actor === actor.uuid) return this.#bearing.n;
    const e = this.elites().find(x => x.actor === actor || x.actor.uuid === actor.uuid);
    const blow = e && EliteBlow.of(actor), at = blow && this.mark(e);
    return at ? EliteZone.under(EliteZone.lay(e.token, at, blow), this.heroes(e)).length : null;
  }

  /** The blow, dealt from where the creature stands: everyone under it is targeted, and the ability used */
  static async strike(combatant, heroId = null) {
    const e = this.read(combatant), blow = e && EliteBlow.of(e.actor);
    if (!blow) { ui.notifications.warn(this.#say('no-blow')); return false; }
    const heroes = this.heroes(e), at = heroes.find(h => h.id === heroId) ?? this.mark(e, heroes);
    if (!at) return false;
    const laid = EliteZone.lay(e.token, at, blow, { stand: false }), under = EliteZone.under(laid, heroes);
    if (laid.short || !under.length) { ui.notifications.warn(this.#say('too-far', { name: e.token.name, hero: at.name })); return false; }
    if (canvas?.scene === e.token.parent) canvas.tokens.setTargets(under.map(t => t.id));
    this.#bearing = { actor: e.actor.uuid, n: under.length };
    try { await blow.item.activate(blow.actionId, { skipRollDialog: true }); } finally { this.#bearing = null; }
    return true;
  }

  /* ── the rule, in words ──────────────────────────────────── */

  /** What the players are told: whom it goes for, and what is under its blow then */
  static rule(actor, name = actor?.token?.name ?? actor?.prototypeToken?.name ?? actor?.name ?? '') {
    const elite = Elite.of(actor);
    if (!this.WHO.includes(elite?.who)) return '';
    const out = [this.#say(`rule.${elite.who}`, { name })], blow = EliteBlow.of(actor);
    if (blow) {
      const key = blow.kind === 'share' ? 'share' : blow.area.shape;
      const text = this.#say(`rule.${key}`, { blow: blow.item.name, n: blow.area.feet });
      const blood = blow.item.system.requiresBloodied && elite.from !== 'start';
      out.push(blood ? this.#say('rule.once-bloodied', { text }) : text.charAt(0).toUpperCase() + text.slice(1));
    }
    if (elite.answer) out.push(this.#say('rule.answer'));
    return out.join(' ');
  }

  static async tell(actor) {
    const rule = this.rule(actor);
    if (!rule) return null;
    return ChatMessage.create({
      content: `<p class="am-condition-note am-elite-rule"><i class="fa-solid fa-skull"></i> ${FallBack.esc(rule)}</p>`,
      speaker: ChatMessage.getSpeaker({ actor }), style: CONST.CHAT_MESSAGE_STYLES.OTHER
    });
  }
}
