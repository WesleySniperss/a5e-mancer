import { AM } from '../am.js';
import { EliteField } from './eliteField.js';
import { EliteTemper } from './eliteTemper.js';
import { EliteTurns } from './eliteTurns.js';
import { EliteZone } from './eliteZone.js';
import { FallBack } from './fallBack.js';
import { MagicDamage } from './magicDamage.js';
import { MagicField } from './magicField.js';
import { SpellConditions } from './spellConditions.js';

/**
 * What an elite's ability leaves behind it, until it is over:
 *   - on a creature, as an effect with the flag `tie`: { what, by: the elite's
 *     token, until: 'second' for its next second turn, or null, ... };
 *   - on the ground, on the elite's own combatant (flag `grounds`): burning,
 *     slippery, or empty of magic. EliteMap draws it.
 * The active GM's client watches turns and moves and deals what they bring: who
 * walks into the fire is burnt (but not the elite whose fire it is), a chain drawn out burns both, one swallowed is
 * eaten by the acid. An action that ends a thing is said at the start of the
 * creature's turn with a button, which anybody at the table may press.
 * With the elite down only what an action has to end stays; with the fight over,
 * nothing does.
 */
const ENDED_BY_ACTION = ['buried', 'rooted', 'acid', 'chain', 'dance', 'held', 'shield', 'voice'];
const STAYS = new Set(['buried', 'rooted', 'acid']);
const ICONS = {
  buried: 'icons/svg/mountain.svg', rooted: 'icons/svg/oak.svg', acid: 'icons/svg/acid.svg', chain: 'icons/svg/padlock.svg', dance: 'icons/svg/sound.svg',
  held: 'icons/svg/net.svg', shield: 'icons/svg/cowled.svg', voice: 'icons/svg/silenced.svg', swallow: 'icons/svg/whale.svg', spores: 'icons/svg/poison.svg',
  due: 'icons/svg/bones.svg', frozen: 'icons/svg/stoned.svg', away: 'icons/svg/blind.svg'
};

export class EliteTies {

  static FLAG = 'tie';
  static GROUNDS = 'grounds';
  static NOTE = 'tieNote';
  static SAYS = 'tieSays';

  static install() {
    Hooks.on('preUpdateActor', (actor, changes, options) => {
      try { this.#before(actor, changes, options); } catch (err) { AM.log(2, 'Elite: hit points were not looked at:', err); }
    });
    const gm = (what, act) => (...args) => {
      if (game.user.isActiveGM) Promise.resolve(act(...args)).catch(err => AM.log(1, `Elite, ${what}:`, err));
    };
    Hooks.on('updateActor', gm('a wound', (actor, changes, options) => this.#hurt(actor, changes, options?.a5eMancer ?? {})));
    Hooks.on('moveToken', gm('a move', (token, movement, operation) => this.#moved(token, movement, EliteTemper.forced(movement, operation))));
    Hooks.on('updateCombat', gm('a turn', (combat, changes, options) => {
      if (('turn' in changes || 'round' in changes) && options?.direction !== -1) return this.#turned(combat);
    }));
    Hooks.on('deleteActiveEffect', gm('an end', (effect) => this.#ended(effect)));
    Hooks.on('deleteCombat', gm('the end of the fight', (combat) => this.#cleared(combat)));
    Hooks.on('deleteCombatant', gm('out of the fight', (combatant) => this.#out(combatant)));
    Hooks.on('createChatMessage', gm('a card', (message) => this.#heard(message)));
    document.addEventListener('click', (event) => this.#onClick(event), true);
    this.#wrapPrepare();
  }

  static say(key, data) {
    return data ? game.i18n.format(`am.deed.${key}`, data) : game.i18n.localize(`am.deed.${key}`);
  }

  /* ── on creatures ────────────────────────────────────────── */

  /** What hangs on the creatures of the running encounters: [{ effect, actor, token, tie }] */
  static ties(what = null) {
    const out = [], seen = new Set();
    for (const combat of game.combats ?? []) for (const { actor, token } of combat.combatants) {
      if (!actor || !token || seen.has(token)) continue;
      seen.add(token);
      out.push(...this.on(actor, what).map(effect => ({ effect, actor, token, tie: effect.flags[AM.ID][this.FLAG] })));
    }
    return out;
  }

  static on(actor, what = null) {
    return (actor?.effects ?? []).filter(e => { const tie = e.flags?.[AM.ID]?.[this.FLAG]; return tie && !e.disabled && (!what || tie.what === what); });
  }

  /** One of a kind from one elite: put on again, it begins anew. `lasts` as SpellConditions.timing has it */
  static async put(actor, by, what, { statuses = [], changes = [], lasts = null, until = null, ...more } = {}) {
    const old = this.on(actor, what).filter(e => e.flags[AM.ID][this.FLAG].by === by.uuid).map(e => e.id);
    const Effect = CONFIG.ActiveEffect.documentClass, own = [];
    /* What a5e's condition does goes with it, under our name */
    for (const status of statuses) own.push(...((await Effect.fromStatusEffect(status)).toObject().system?.changes ?? []));
    const data = {
      name: `${this.say(`tie.${what}`)} (${by.name})`, img: ICONS[what], origin: by.actor?.uuid ?? null, statuses,
      system: { effectType: 'condition', changes: [...own, ...changes] }, showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON?.ALWAYS ?? 2,
      flags: { [AM.ID]: { [this.FLAG]: { what, by: by.uuid, until, ...more } } }
    };
    const time = lasts ? SpellConditions.timing(lasts, null, actor) : null;
    if (time) Object.assign(data, { duration: time.duration, start: time.start });
    if (old.length) await FallBack.takeOff(actor, old);
    const [made] = await actor.createEmbeddedDocuments('ActiveEffect', [data]);
    return made ?? null;
  }

  static async #off(list) {
    const by = new Map();
    for (const { actor, effect } of list) by.set(actor, [...(by.get(actor) ?? []), effect.id]);
    for (const [actor, ids] of by) await FallBack.takeOff(actor, ids);
  }

  /* ── on the ground ───────────────────────────────────────── */

  static #list(first) { return first?.flags?.[AM.ID]?.[this.GROUNDS] ?? []; }

  /** [{ first, ...ground }] of the running encounters */
  static grounds(what = null) {
    const out = [];
    for (const combat of game.combats ?? []) if (combat.started) for (const first of combat.combatants) {
      for (const g of this.#list(first)) if (!what || g.what === what) out.push({ first, ...g });
    }
    return out;
  }

  static polygon(ground) { return new PIXI.Polygon(ground.points); }

  static async lay(first, ground) {
    const points = ground.polygon.points.map(p => Math.round(p)), { polygon, ...rest } = ground;
    await FallBack.inTurn(first, () => first.update({ [`flags.${AM.ID}.${this.GROUNDS}`]: [...this.#list(first), { id: foundry.utils.randomID(8), points, ...rest }] }));
  }

  /* ── when it is over ─────────────────────────────────────── */

  /** Its next second turn has come */
  static async over(first) {
    const by = first.token?.uuid;
    await this.#off(this.ties().filter(({ tie }) => tie.by === by && tie.until === 'second'));
    const left = this.#list(first).filter(g => g.until !== 'second');
    if (left.length !== this.#list(first).length) await FallBack.inTurn(first, () => first.update({ [`flags.${AM.ID}.${this.GROUNDS}`]: left }));
  }

  /** The elite is down: what it held lets go, what burns to the end of the fight burns on */
  static async #fallen(first) {
    await this.over(first);
    await this.#off(this.ties().filter(({ tie }) => tie.by === first.token?.uuid && !STAYS.has(tie.what)));
    await this.#relight(first);
  }

  /** Taken out of the encounter and not beaten: as if it had fallen, for nobody could undo it later. Its second turn alone gone: what lasts till the next is over */
  static async #out(combatant) {
    const first = EliteTurns.firstOf(combatant);
    if (first) return this.over(first);
    if (EliteTurns.isSecond(combatant)) return;
    const by = `Scene.${combatant.sceneId}.Token.${combatant.tokenId}`; // the token itself may be gone
    await this.#off(this.ties().filter(({ tie }) => tie.by === by && !STAYS.has(tie.what)));
    await this.#relight(combatant, true);
  }

  static async #cleared(combat) {
    const list = [];
    for (const { actor } of combat.combatants) for (const effect of this.on(actor)) list.push({ actor, effect });
    await this.#off(list);
    for (const first of combat.combatants) await this.#relight(first, true);
    await this.#sweep();
  }

  /** Lights it has put out burn again */
  static async #relight(first, gone = false) {
    const ids = first.flags?.[AM.ID]?.lights ?? [], scene = game.scenes.get(first.sceneId) ?? first.token?.parent;
    const there = ids.filter(id => scene?.lights.has(id));
    if (there.length) await scene.updateEmbeddedDocuments('AmbientLight', there.map(_id => ({ _id, hidden: false })));
    if (ids.length && !gone) await first.update({ [`flags.${AM.ID}.lights`]: [] });
  }

  static async #ended(effect) {
    const actor = effect.parent, tie = effect.flags?.[AM.ID]?.[this.FLAG];
    if (!tie || actor?.documentName !== 'Actor') return;
    if (tie.what === 'chain') await this.#off(this.ties('chain').filter(t => t.tie.by === tie.by));
    if (tie.what === 'swallow') {
      const token = MagicField.doc(tie.token), by = MagicField.doc(tie.by);
      if (!token) return;
      const at = by?.parent === token.parent ? EliteField.place(token, EliteZone.centre(by), { beside: by }) : EliteField.place(token, EliteZone.centre(token));
      await EliteField.move([[token, at]]);
      await FallBack.note(actor, this.say('spat', { name: FallBack.esc(token.name) }));
    }
  }

  /* ── damage ──────────────────────────────────────────────── */

  /** Damage by what a creature resists; the numbers it took, by type */
  static async deal(actor, parts) {
    const has = (key, type) => [...(actor.system.traits?.[key] ?? [])].includes(type), out = [];
    for (const { n, type } of parts) {
      const times = has('damageImmunities', type) ? 0 : (has('damageResistances', type) ? 0.5 : 1) * (has('damageVulnerabilities', type) ? 2 : 1);
      out.push({ type, n: Math.floor(n * times), times });
    }
    const dealt = out.filter(p => p.n > 0);
    /* All of it in one update: one blow, one card of concentration */
    if (dealt.length > 1 && typeof actor.applyBulkDamage === 'function') await actor.applyBulkDamage(dealt.map(p => [p.n, p.type]));
    else for (const p of dealt) await MagicDamage.deal(actor, p.n, p.type);
    return out;
  }

  /** "9 fire", "4 cold (resisted)" */
  static tells(parts) {
    const types = CONFIG.A5E?.damageTypes ?? {};
    return parts.map(({ n, type, times }) => `${n} ${game.i18n.localize(types[type] ?? type ?? '').toLowerCase()}`.trim()
      + (times === 0 ? ` (${this.say('immune')})` : times < 1 ? ` (${this.say('resisted')})` : times > 1 ? ` (${this.say('vulnerable')})` : '')).join(', ');
  }

  static async #burn(token, ground, key) {
    const dealt = await this.deal(token.actor, [{ n: ground.n, type: ground.type }]);
    await FallBack.note(token.actor, this.say(key, { name: FallBack.esc(token.name), n: this.tells(dealt), what: FallBack.esc(ground.name ?? '') }));
  }

  /* ── hit points ──────────────────────────────────────────── */

  static #tokenIs(actor, uuid) {
    const token = MagicField.doc(uuid);
    return !!token && (token.actor === actor || token.actor?.uuid === actor.uuid);
  }

  /** On the client that writes them: healing that is owed, and a blow that a living shield takes half of */
  static #before(actor, changes, options) {
    const to = changes?.system?.attributes?.hp?.value;
    if (to === undefined || 'items' in changes || changes.system.details?.elite !== undefined || !game.combats?.some(c => c.started)) return;
    const n = Number(to) - Number(actor._source.system.attributes.hp.value);
    if (n > 0) {
      const due = this.on(actor, 'due')[0];
      if (!due || !MagicField.standing(MagicField.doc(due.flags[AM.ID][this.FLAG].by)?.actor)) return;
      changes.system.attributes.hp.value = actor._source.system.attributes.hp.value;
      const by = MagicField.doc(due.flags[AM.ID][this.FLAG].by);
      FallBack.note(actor, this.say('due-paid', { name: FallBack.esc(actor.name), n, by: FallBack.esc(by.name) }), { flags: { [AM.ID]: { [this.SAYS]: { due: due.uuid, n } } } });
    } else if (n < 0) {
      const shield = this.ties('shield').find(({ tie }) => this.#tokenIs(actor, tie.by)), half = shield ? Math.floor(-n / 2) : 0;
      foundry.utils.setProperty(options, 'a5eMancer.drop', -n);
      if (!half) return;
      changes.system.attributes.hp.value = Number(to) + half;
      foundry.utils.setProperty(options, 'a5eMancer.shield', { token: shield.token.uuid, n: half });
    }
  }

  static #blow = new Map(); // elite's actor => { at, n }: two types of damage of one hit are two updates

  static async #hurt(actor, changes, { drop = 0, shield = null }) {
    if (!changes.system?.attributes?.hp) return;
    if (shield) {
      const token = MagicField.doc(shield.token);
      if (token?.actor) {
        await this.deal(token.actor, [{ n: shield.n, type: null }]);
        await FallBack.note(token.actor, this.say('shielded', { name: FallBack.esc(token.name), n: shield.n, by: FallBack.esc(actor.token?.name ?? actor.name) }));
      }
    }
    if (drop > 0) {
      const was = this.#blow.get(actor.uuid), now = Date.now(), n = drop + (was && now - was.at < 2500 ? was.n : 0);
      this.#blow.set(actor.uuid, { at: now, n });
      await this.#off(this.ties('swallow').filter(({ tie }) => this.#tokenIs(actor, tie.by) && n >= tie.hard));
    }
    if (actor.type !== 'npc' || MagicField.standing(actor)) return;
    for (const combat of game.combats ?? []) if (combat.started) for (const first of combat.getCombatantsByActor(actor)) if (!EliteTurns.isSecond(first)) await this.#fallen(first);
  }

  /* ── turns and moves ─────────────────────────────────────── */

  static #done = { when: '', what: new Map() };

  /** Whether this has not been so yet in this turn; numbers are summed up over it */
  static #once(combat, key, add = 1) {
    const when = `${combat.id}|${combat.round}|${combat.turn}`;
    if (this.#done.when !== when) this.#done = { when, what: new Map() };
    const n = (this.#done.what.get(key) ?? 0) + add;
    this.#done.what.set(key, n);
    return n;
  }

  static async #turned(combat) {
    await this.#sweep();
    const now = combat.combatant, token = now?.token, actor = now?.actor;
    if (!combat.started || !token || EliteTurns.isSecond(now) || combat.previous?.combatantId === now.id || !MagicField.standing(actor)) return;
    for (const g of this.grounds('fire')) {
      if (g.first.token !== token && g.first.sceneId === token.parent.id && EliteZone.under(this.polygon(g), [token]).length && this.#once(combat, `${g.id}|${token.id}`) === 1) await this.#burn(token, g, 'burnt');
    }
    for (const { token: carrier, tie } of this.ties('spores')) {
      if (carrier.parent !== token.parent || !(carrier === token || (MagicField.feet(carrier, token) <= 10 && MagicField.foes(MagicField.doc(tie.by), token)))) continue;
      if (await SpellConditions.give(actor, null, 'poisoned', 'nextStart')) await FallBack.note(actor, this.say('poisoned', { name: FallBack.esc(token.name) }));
    }
    for (const effect of this.on(actor, 'swallow')) {
      const { n, by } = effect.flags[AM.ID][this.FLAG];
      await this.#burn(token, { n, type: 'acid', name: MagicField.doc(by)?.name }, 'inside');
    }
    for (const effect of this.on(actor)) if (this.byAction(effect)) await this.#remind(actor, token, effect);
  }

  static async #moved(token, movement, forced) {
    const combat = MagicField.fight(token.actor), way = [movement.origin, ...(movement.passed?.waypoints ?? [])];
    if (!combat || way.length < 2) return;
    const s = token.parent.grid.size, inside = (polygon, at) => EliteZone.under(polygon, [{ x: at.x, y: at.y, width: token.width, height: token.height, parent: token.parent }], true).length > 0;
    for (const g of this.grounds()) {
      if (g.first.sceneId !== token.parent.id || g.what === 'null') continue;
      const polygon = this.polygon(g), on = way.map(at => inside(polygon, at));
      if (g.what === 'fire') {
        if (g.first.token !== token && on.some((v, i) => i && v && !on[i - 1]) && this.#once(combat, `${g.id}|${token.id}`) === 1) await this.#burn(token, g, 'burnt');
      } else if (!forced && MagicField.foes(g.first.token, token)) {
        const steps = way.reduce((n, at, i) => n + (i && on[i] ? Math.max(Math.abs(at.x - way[i - 1].x), Math.abs(at.y - way[i - 1].y)) / s : 0), 0) * (token.parent.grid.distance || 5);
        const half = (Number(token.actor?.system.attributes?.movement?.walk?.distance) || 30) / 2;
        if (steps && this.#once(combat, `${g.id}|${token.id}`, steps) > half + 0.1 && await SpellConditions.give(token.actor, null, 'prone', null)) {
          await FallBack.note(token.actor, this.say('slipped', { name: FallBack.esc(token.name) }));
        }
      }
    }
    for (const { token: a, tie, effect } of this.ties('chain')) {
      const b = MagicField.doc(tie.to);
      if ((token !== a && token !== b) || !b || a.parent !== b.parent || MagicField.feet(a, b) <= 10 || !a.actor.effects.has(effect.id)) continue;
      await this.#off([{ actor: a.actor, effect }]);
      for (const t of [a, b]) await this.#burn(t, { n: tie.n, type: 'fire' }, 'chain-burnt');
      break; // the other end has gone with it
    }
    await this.#off(this.ties('shield').filter(({ token: hero, tie }) => {
      const by = MagicField.doc(tie.by);
      return (token === hero || token === by) && (!by || MagicField.feet(hero, by) > 5);
    }));
    const eaten = this.ties('swallow').filter(({ tie }) => tie.by === token.uuid).map(t => t.token);
    if (eaten.length) { const c = EliteZone.centre(token); await EliteField.move(eaten.map(t => [t, { x: c.x - t.width * s / 2, y: c.y - t.height * s / 2 }]), { duration: 200 }); }
  }

  /* ── what an action ends ─────────────────────────────────── */

  static async #remind(actor, token, effect) {
    const { what, by } = effect.flags[AM.ID][this.FLAG], names = { name: FallBack.esc(token.name), by: FallBack.esc(MagicField.doc(by)?.name ?? '') };
    await ChatMessage.create({
      content: `<p class="am-condition-note">${this.say(`tie.${what}-still`, names)}</p><div class="am-spell-conditions">${this.chip(effect)}</div>`,
      speaker: ChatMessage.getSpeaker({ token: token.object ?? null, actor }), style: CONST.CHAT_MESSAGE_STYLES.OTHER,
      flags: { [AM.ID]: { [this.NOTE]: effect.uuid } }
    });
  }

  /** Is it somebody's action that ends this? */
  static byAction(effect) {
    return ENDED_BY_ACTION.includes(effect?.flags?.[AM.ID]?.[this.FLAG]?.what);
  }

  static chip(effect) {
    const { what } = effect.flags[AM.ID][this.FLAG];
    return `<button type="button" class="am-spell-condition" data-am-tie="${effect.uuid}"><i class="fa-solid fa-check"></i><span>${FallBack.esc(this.say(`tie.${what}-off`))}</span></button>`;
  }

  static async #sweep() {
    const old = game.messages.contents.slice(-60).filter(m => m.flags?.[AM.ID]?.[this.NOTE]).map(m => m.id);
    if (old.length) await ChatMessage.deleteDocuments(old);
  }

  static #onClick(event) {
    const button = event.target instanceof Element ? event.target.closest('[data-am-tie]') : null;
    if (!button || button.disabled) return;
    event.preventDefault();
    event.stopPropagation();
    button.disabled = true;
    this.free(button.dataset.amTie).catch(err => { AM.log(1, 'Elite, setting free:', err); ui.notifications.error(`${AM.NAME}: ${err?.message ?? err}`); });
  }

  /** Ended by somebody's action. Said by whoever did it, and done by the GM's client where he may not */
  static async free(uuid) {
    const effect = MagicField.doc(uuid), actor = effect?.parent;
    if (!effect) return ui.notifications.info(this.say('already-over'));
    const mine = actor.isOwner, { what } = effect.flags[AM.ID][this.FLAG];
    await FallBack.note(game.user.character ?? actor, this.say(`tie.${what}-freed`, { name: FallBack.esc(actor.token?.name ?? actor.name) }), mine ? {} : { flags: { [AM.ID]: { [this.SAYS]: { free: uuid } } } });
    if (mine) await FallBack.takeOff(actor, [effect.id]);
  }

  static async #heard(message) {
    const says = message.flags?.[AM.ID]?.[this.SAYS];
    if (says?.free) {
      const effect = MagicField.doc(says.free);
      if (effect?.flags?.[AM.ID]?.[this.FLAG]) await FallBack.takeOff(effect.parent, [effect.id]);
    } else if (says?.due) {
      const due = MagicField.doc(says.due), by = MagicField.doc(due?.flags?.[AM.ID]?.[this.FLAG]?.by);
      if (due) await FallBack.takeOff(due.parent, [due.id]);
      if (by?.actor) await by.actor.applyHealing(says.n, 'healing');
    }
    /* A spell where no magic works, or with words from one who has no voice */
    const spell = message.type === 'item' ? MagicField.spellOf(message) : null, actor = spell && MagicField.doc(message.system.actorId);
    if (!actor?.effects) return;
    const token = MagicField.tokenOf(actor), empty = token && this.grounds('null').find(g => g.first.sceneId === token.parent.id && EliteZone.under(this.polygon(g), [token]).length);
    if (empty) return FallBack.note(actor, this.say('no-magic', { name: FallBack.esc(token.name) }));
    if (this.on(actor, 'voice').length && spell.system.components?.vocalized) await FallBack.note(actor, this.say('no-voice', { name: FallBack.esc(actor.name), spell: FallBack.esc(spell.name) }));
  }

  /* ── whoever has looked away from it ─────────────────────── */

  static #wrapPrepare() {
    const proto = CONFIG.Actor?.documentClass?.prototype;
    if (!proto?.prepareData || proto.prepareData.amElite) return;
    const original = proto.prepareData;
    const wrapped = function (...args) {
      const result = original.apply(this, args);
      try { for (const e of EliteTies.on(this, 'away')) EliteTies.#blind(this, e); } catch (err) { AM.log(2, `Elite: ${this?.name} looked away for nothing:`, err); }
      return result;
    };
    wrapped.amElite = true;
    proto.prepareData = wrapped;
  }

  /** Attacks against that elite, and it alone, have disadvantage: a5e reads the attacker's own figure, whomever it attacks (as Press the Attack lends its die) */
  static #blind(actor, effect) {
    const { by } = effect.flags[AM.ID][this.FLAG], now = () => game.user?.targets?.size === 1 && game.user.targets.first()?.document?.uuid === by;
    for (const { outgoing } of Object.values(actor.system?.rolls?.attack ?? {})) {
      if (!outgoing) continue;
      let mode = Number(outgoing.rollMode) || 0, counts = outgoing.rollModeCounts;
      Object.defineProperty(outgoing, 'rollMode', { configurable: true, enumerable: true, get: () => (now() ? Math.max(-1, mode - 1) : mode), set: (v) => { mode = Number(v) || 0; } });
      Object.defineProperty(outgoing, 'rollModeCounts', {
        configurable: true, enumerable: true, set: (v) => { counts = v; },
        get: () => {
          if (!counts || !now()) return counts;
          const d = counts.disadvantages ?? {};
          return { ...counts, disadvantages: { ...d, count: (d.count ?? 0) + 1, sources: [...(d.sources ?? []), effect.name] } };
        }
      });
    }
  }
}
