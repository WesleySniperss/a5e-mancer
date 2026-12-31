import { AM } from '../am.js';
import { ELITE_PICTURE, KINDS, kindOf } from '../data/eliteKinds.js';
import { CardLook } from './cardLook.js';
import { Elite } from './elite.js';
import { EliteBlow } from './eliteBlow.js';
import { EliteTurns } from './eliteTurns.js';
import { FallBack } from './fallBack.js';
import { MagicDamage } from './magicDamage.js';
import { MagicField } from './magicField.js';

/**
 * Whom an elite goes for: its temper (agreed with the user 2026-12-28).
 *
 * One rule to a creature, said aloud, and every one of them is something the
 * heroes themselves do: who hurt it last, who hurt it the most, who stands
 * alone, who moved the most. The ability it has got ready for its second turn
 * (EliteActs) hangs over that hero and swings to another as soon as the answer
 * changes. The creature bears no counter and no condition, and whom the rest of
 * its attacks are for is the GM's to say.
 *
 * What the rule needs to remember is kept on the creature's combatant, so it is
 * gone with the encounter. "Its last turn" is either of its two:
 *   last   the token that hurt it last
 *   hurt   [[token, damage]] since the end of its last turn
 *   ran    [[token, feet]] since the end of its last turn
 *   went   [[token, feet]] since the end of its last second turn (Motion Sense)
 *   own    [[token, feet]] each on their own last turn (Roots)
 *   first  who hurt it first in this round, in somebody else's turn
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
    Hooks.on('moveToken', (token, movement, operation) => {
      if (game.user.isActiveGM && !this.forced(movement, operation)) this.#moved(token, Number(movement?.passed?.distance) || 0);
    });
    Hooks.on('updateCombat', (combat, changes) => {
      if (game.user.isActiveGM && ('turn' in changes || 'round' in changes)) this.#turned(combat).catch(err => AM.log(1, 'Elite: the turn:', err));
    });
    Hooks.on('deleteCombat', () => { if (game.user.isActiveGM) this.#sweep(); });
    document.addEventListener('click', (event) => this.#onClick(event), true);
  }

  /** Thrown, dragged or teleported: no movement of its own */
  static forced(movement, operation) {
    return !!operation?.a5eMancer?.forced || movement?.passed?.waypoints?.at(-1)?.action === 'displace';
  }

  /* ── what an elite is ────────────────────────────────────── */

  /** Of the fifteen kinds, the one chosen for it, or the one its creature type says */
  static kind(actor) {
    const id = Elite.of(actor)?.kind;
    return KINDS[id] ? id : kindOf(actor);
  }

  static deeds(actor) {
    return KINDS[this.kind(actor)].deeds;
  }

  /** The ability it has got ready for its second turn, or null */
  static ready(first) {
    const { id, done } = first?.flags?.[AM.ID]?.act ?? {};
    return id && !done && EliteTurns.way(first.actor) === 'acts' && this.deeds(first.actor).includes(id) ? id : null;
  }

  /** Does anything of it hang on the heroes? */
  static #minds(actor) {
    return this.WHO.includes(Elite.of(actor)?.who) || EliteTurns.way(actor) === 'acts';
  }

  /** An elite of a running encounter that goes for somebody: { combat, combatant, token, actor, elite, kept }; null for anyone else, and for its second turn. `down`: also when it has fallen */
  static read(combatant, { down = false } = {}) {
    const actor = combatant?.actor, token = combatant?.token, combat = combatant?.combat ?? combatant?.parent;
    if (!token || !combat?.started || !actor?.system?.details?.elite || EliteTurns.isSecond(combatant) || !this.#minds(actor) || !(down || MagicField.standing(actor))) return null;
    return { combat, combatant, token, actor, elite: Elite.of(actor), kept: combatant.flags?.[AM.ID]?.[this.FLAG] ?? {} };
  }

  static elites(combats = game.combats) {
    const out = [];
    for (const combat of combats ?? []) if (combat.started) for (const combatant of combat.combatants) { const e = this.read(combatant); if (e) out.push(e); }
    return out;
  }

  /* ── who ─────────────────────────────────────────────────── */

  /** The tokens of an encounter, each once and in the order of turns: so a card names them */
  static there(combat) {
    return [...new Set(combat.combatants.contents.sort((a, b) => combat._sortCombatants(a, b)).map(c => c.token))];
  }

  /** The tokens it can go for: its enemies in the encounter, on their feet and on its scene */
  static heroes({ combat, token }) {
    const others = this.there(combat).filter(t => t && t !== token && t.parent === token.parent && !t.hidden && MagicField.standing(t.actor));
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
    return near();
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
    if (!hp || 'items' in changes || changes.system.details?.elite !== undefined || !actor.system.details?.elite || !this.#minds(actor)) return;
    const now = actor._source.system.attributes.hp, sum = (o) => (Number(o.value ?? now.value) || 0) + (Number(o.temp ?? now.temp) || 0);
    const n = sum(now) - sum(hp);
    if (n > 0) foundry.utils.setProperty(options, 'a5eMancer.hurt', { n, by: MagicDamage.clicked?.system?.actorId ?? null });
  }

  static #wounded(actor, { n, by }) {
    for (const combat of game.combats ?? []) {
      if (!combat.started) continue;
      for (const combatant of combat.getCombatantsByActor(actor)) if (!EliteTurns.isSecond(combatant)) this.#keep(combatant, (e) => {
        const turn = combat.combatant;
        const who = this.heroes(e).find(h => by ? h.actor?.uuid === by : h.id === turn?.tokenId);
        if (!who) return null;
        const next = { last: who.id, hurt: this.#add(e.kept.hurt, who.id, n) };
        if (!e.kept.first && turn?.token !== e.token) next.first = who.id;
        return next;
      });
    }
  }

  static #moved(token, feet) {
    if (!(feet > 0)) return;
    const n = Math.round(feet);
    for (const { combat, combatant, actor, elite } of this.elites()) {
      const deeds = EliteTurns.way(actor) === 'acts' ? this.deeds(actor) : [];
      const ran = elite.who === 'moved', went = deeds.includes('motion'), own = deeds.includes('roots') && combat.combatant?.tokenId === token.id;
      if (ran || went || own) this.#keep(combatant, (e) => this.heroes(e).includes(token) ? {
        ...(ran ? { ran: this.#add(e.kept.ran, token.id, n) } : {}),
        ...(went ? { went: this.#add(e.kept.went, token.id, n) } : {}),
        ...(own ? { own: this.#add(e.kept.own, token.id, n) } : {})
      } : null);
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
      } else if (EliteTurns.firstOf(before) === e.combatant) {
        await this.#keep(e.combatant, ({ kept }) => kept.hurt?.length || kept.ran?.length || kept.went?.length ? { hurt: [], ran: [], went: [] } : null);
      } else if (e.elite.answer) {
        /* In its place after the wounds still being written down */
        let hero = null;
        await this.#keep(e.combatant, (again) => { hero = this.answers(again); return hero ? { answered: true } : null; });
        if (hero) await this.#offer(this.read(e.combatant), hero);
      }
      if (now?.token && EliteTurns.way(e.actor) === 'acts' && this.deeds(e.actor).includes('roots')) {
        await this.#keep(e.combatant, (again) => this.heroes(again).includes(now.token) ? { own: [...new Map(again.kept.own ?? []).set(now.tokenId, 0)] } : null);
      }
    }
  }

  static #say(key, data) {
    return data ? game.i18n.format(`am.elite.${key}`, data) : game.i18n.localize(`am.elite.${key}`);
  }

  /** For the GM: the answer of a legendary one, its main attack one press away */
  static async #offer(e, hero) {
    if (!e) return;
    const esc = FallBack.esc, main = EliteBlow.mainAttack(e.actor);
    const button = main ? CardLook.press({ img: main.item.img, label: main.item.name, cls: 'am-elite-strike' }) : '';
    await ChatMessage.create({
      content: CardLook.body({ title: this.#say('answers-title'), text: this.#say('answers', { name: `<strong>${esc(e.token.name)}</strong>`, hero: `<strong>${esc(hero.name)}</strong>` }), more: button }),
      speaker: ChatMessage.getSpeaker({ actor: e.actor, alias: e.token.name }),
      whisper: game.users.filter(u => u.isGM).map(u => u.id),
      style: CONST.CHAT_MESSAGE_STYLES.OTHER,
      flags: { [AM.ID]: { [this.CARD]: { by: e.token.uuid, hero: hero.uuid } } }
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
    const by = MagicField.doc(kept.by), hero = MagicField.doc(kept.hero);
    if (by?.actor && hero) EliteBlow.attack(by.actor, hero).catch(err => { AM.log(1, 'Elite: its answer:', err); ui.notifications.error(`${AM.NAME}: ${err?.message ?? err}`); });
  }

  /* ── the rule, in words ──────────────────────────────────── */

  /** Whom an ability goes for, before there is a name to say */
  static goes(actor) {
    const who = Elite.of(actor)?.who;
    return this.#say(`goes.${this.WHO.includes(who) ? who : 'near'}`);
  }

  /** What the players are told: whom it goes for, and what its second turn is for */
  static rule(actor, name = actor?.token?.name ?? actor?.prototypeToken?.name ?? actor?.name ?? '') {
    const elite = Elite.of(actor), way = EliteTurns.way(actor), out = [];
    if (this.WHO.includes(elite?.who)) out.push(this.#say(`rule.${elite.who}`, { name }));
    if (way === 'acts') out.push(this.#say('rule.acts', { name, deeds: this.deeds(actor).map(id => game.i18n.localize(`am.deed.${id}.name`)).join(', ') }));
    if (way === 'twice') out.push(this.#say('rule.twice', { name }));
    if (elite?.answer) out.push(this.#say('rule.answer', { name }));
    return out.join(' ');
  }

  static async tell(actor) {
    const rule = this.rule(actor);
    if (!rule) return null;
    return ChatMessage.create({
      content: CardLook.body({ img: ELITE_PICTURE, title: this.#say('told'), text: FallBack.esc(rule) }),
      speaker: ChatMessage.getSpeaker({ actor }), style: CONST.CHAT_MESSAGE_STYLES.OTHER
    });
  }
}
