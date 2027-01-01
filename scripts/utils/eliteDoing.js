import { AM } from '../am.js';
import { EliteBlow } from './eliteBlow.js';
import { DEEDS } from './eliteDeeds.js';
import { EliteField } from './eliteField.js';
import { Elite } from './elite.js';
import { EliteItems } from './eliteItems.js';
import { EliteTies } from './eliteTies.js';
import { EliteTurns } from './eliteTurns.js';
import { EliteZone } from './eliteZone.js';
import { FallBack } from './fallBack.js';
import { MagicField } from './magicField.js';
import { SpellConditions } from './spellConditions.js';

const HELPLESS = ['paralyzed', 'petrified', 'stunned', 'unconscious'];
/* What a creature is by itself, or what the table reads off it: not something put on it */
const OWN = new Set(['bloodied', 'dead', 'defeated', 'concentration', 'encumbered', 'hidden', 'invisible', 'elite']);

/**
 * An ability of an elite being done: the hands and the words that eliteDeeds.js
 * calls for. It works on the state kept on the ability's card (EliteCard), and
 * on the GM's client, where everything it changes may be changed.
 *
 * state: { id, by, first, target, dc, save, parts: [{type, n}], rows, dealt, said, after, done }
 * row:   { token, name, mode, exact, share, near: [{uuid, name}], save: {total, passed}, answer, spared, got, tie }
 */
export class EliteDoing {

  constructor(e, state, field = new EliteField(e)) {
    this.e = e;
    this.first = e.combatant;
    this.me = e.token;
    this.actor = e.actor;
    this.state = state;
    this.field = field;
    this.deed = DEEDS[state.id];
  }

  get rows() { return this.state.rows; }
  set rows(rows) { this.state.rows = rows; }
  get target() { return MagicField.doc(this.state.target); }
  get dealt() { return this.state.dealt; }
  /** One hit of it, as rolled for this */
  get whole() { return this.state.parts.reduce((n, p) => n + p.n, 0); }
  get type() { return this.state.parts[0]?.type ?? EliteDoing.typeOf(this.actor, this.deed); }

  static typeOf(actor, deed) {
    return deed.type === 'element' ? EliteBlow.element(actor) : deed.type ?? null;
  }

  tokenOf(row) { return MagicField.doc(row.token); }

  /** Right beside the elite, or beside another */
  near(row, token = this.me) {
    const t = this.tokenOf(row);
    return !!t && !!token && MagicField.feet(t, token) <= 5;
  }

  /* ── words ───────────────────────────────────────────────── */

  did(key, what = '') {
    return key === 'pushed' && !what ? null : EliteTies.say(`did.${key}`, { what: typeof what === 'string' ? FallBack.esc(what) : what });
  }

  /* ── what it does itself ─────────────────────────────────── */

  move(moves, options) { return EliteField.move(moves, options); }

  /** A free place right beside a creature, the nearest there is; others may be on their way to one */
  beside(token, to, taken = []) {
    return EliteField.place(token, EliteZone.centre(token), { beside: to, taken });
  }

  /** Up to a creature, wherever that is */
  async leap(to) {
    const at = !to || this.near({ token: to.uuid }) ? null : this.beside(this.me, to);
    if (at) await this.move([[this.me, at]], { own: [this.me] });
  }

  /** Straight through a creature and on, to the far end */
  async dash(to, feet) {
    const at = to ? EliteField.along(this.me, EliteZone.centre(to), feet) : null;
    if (at) await this.move([[this.me, at]], { duration: 700, own: [this.me] });
  }

  /** The two of them change places; one that does not fit stands as near as it can */
  async swap(to) {
    const a = EliteZone.centre(this.me), b = EliteZone.centre(to), without = [this.me, to];
    const mine = EliteField.place(this.me, b, { without }), theirs = mine && EliteField.place(to, a, { without, taken: [[this.me, mine]] });
    if (theirs) await this.move([[this.me, mine], [to, theirs]]);
  }

  async rise(feet) {
    if (!EliteBlow.flies(this.actor)) return null;
    await this.move([[this.me, { x: this.me._source.x, y: this.me._source.y, elevation: (Number(this.me._source.elevation) || 0) + feet }]], { own: [this.me] });
    return this.did('up');
  }

  async heal(n) {
    const hp = this.actor.system.attributes.hp, more = Math.min(Math.floor(n), hp.max - hp.value);
    if (!(more > 0)) return null;
    await this.actor.applyHealing(more, 'healing');
    return this.did('healed', more);
  }

  /** Every condition put on it goes over to a creature, with what is left of its time */
  async passOn(to) {
    const list = this.actor.effects.filter(e => !e.disabled && e.statuses.size && ![...e.statuses].some(s => OWN.has(s)) && !e.flags?.[AM.ID]?.[EliteTies.FLAG]);
    if (!list.length) return null;
    const has = to.actor.statuses, over = list.filter(e => ![...e.statuses].every(s => has.has(s))).map(e => { const data = e.toObject(); delete data._id; return data; });
    if (over.length) await to.actor.createEmbeddedDocuments('ActiveEffect', over);
    await FallBack.takeOff(this.actor, list.map(e => e.id));
    return this.did('passed-on', [...new Set(list.flatMap(e => [...e.statuses]))].map(s => SpellConditions.label(s)).join(', '));
  }

  /** What is on the ground after it: half a hit to whoever goes in, when it burns */
  async lay(what, polygon, until) {
    if (polygon) await EliteTies.lay(this.first, { what, polygon, until, name: EliteItems.name(this.actor, this.state.id), ...(what === 'fire' ? { type: this.type, n: Math.max(1, Math.floor(this.whole / 2)) } : {}) });
  }

  /** The second half of it: an ordinary creature beside its target, with half of what hit points are left */
  async divide(to) {
    const hp = this.actor.system.attributes.hp, half = Math.floor(hp.value / 2), at = EliteField.place(this.me, EliteZone.centre(to), { beside: to });
    if (!at || half < 1) return this.did('no-room');
    const data = this.me.toObject();
    delete data._id;
    const base = Math.max(1, Math.round((this.actor._source.system.attributes.hp.baseMax || hp.max) / 2));
    data.delta = foundry.utils.mergeObject(data.actorLink ? {} : data.delta ?? {}, {
      system: { attributes: { hp: { value: half, baseMax: base, temp: 0 } }, details: { elite: false } },
      flags: { a5e: { disableRandomizedHP: true }, [AM.ID]: { elite: null } }
    }, { inplace: false });
    delete data.delta._id;
    const [made] = await this.me.parent.createEmbeddedDocuments('Token', [{ ...data, x: at.x, y: at.y, actorLink: false }]);
    await Elite.takeItems(made.actor);
    await this.actor.update({ 'system.attributes.hp.value': hp.value - half });
    await this.first.parent.createEmbeddedDocuments('Combatant', [{ tokenId: made.id, sceneId: made.parent.id, actorId: made.actorId, hidden: made.hidden, initiative: this.first.initiative - 0.01 }]);
    return this.did('divided', half);
  }

  /** One of its fallen stands up with half of its hit points, and into the encounter */
  async raise(body) {
    if (!body?.actor) return null;
    const down = CONFIG.specialStatusEffects?.DEFEATED, actor = body.actor, half = Math.max(1, Math.floor(actor.system.attributes.hp.max / 2));
    await actor.update({ 'system.attributes.hp.value': half });
    for (let i = 0; i < 8 && actor.statuses.has(down); i++) await new Promise(r => setTimeout(r, 200)); // a5e takes its own mark off
    if (actor.statuses.has(down)) await actor.toggleStatusEffect(down, { active: false });
    const combat = this.first.parent, there = combat.combatants.filter(c => c.token === body && !EliteTurns.isSecond(c));
    for (const c of there) if (c.defeated) await c.update({ defeated: false });
    if (!there.length) await combat.createEmbeddedDocuments('Combatant', [{ tokenId: body.id, sceneId: body.parent.id, actorId: body.actorId, initiative: this.first.initiative - 0.01 }]);
    return this.did('risen', body.name);
  }

  /** The lamps on the map go out till it falls or the fight is over (EliteTies) */
  async darken(feet) {
    const scene = this.me.parent, ground = this.field.around(feet), ids = scene.lights.filter(l => !l.hidden && ground.contains(l.x, l.y)).map(l => l.id);
    if (!ids.length) return null;
    const before = this.first.flags?.[AM.ID]?.lights ?? [];
    await this.first.update({ [`flags.${AM.ID}.lights`]: [...new Set([...before, ...ids])] });
    await scene.updateEmbeddedDocuments('AmbientLight', ids.map(_id => ({ _id, hidden: true })));
    return null;
  }

  /* ── what it does to a creature ──────────────────────────── */

  /** Its part of the damage: whole or halved by its save, shared among all who bear it, or just so much */
  #part(row) {
    const half = row.save?.passed ? 0.5 : 1;
    if (row.exact !== undefined) return [{ type: this.type, n: Math.floor(row.exact * half) }];
    const among = row.share ? Math.max(1, this.rows.filter(r => r.share && !r.spared).length) : 1;
    return this.state.parts.map(p => ({ type: p.type, n: Math.floor(p.n * half / among) }));
  }

  async hurt(row) {
    const actor = this.tokenOf(row)?.actor;
    if (!actor) return null;
    const dealt = await EliteTies.deal(actor, this.#part(row));
    this.state.dealt += dealt.reduce((n, p) => n + p.n, 0);
    return EliteTies.tells(dealt);
  }

  async status(row, status, lasts = null) {
    const given = await SpellConditions.give(this.tokenOf(row)?.actor, null, status, lasts);
    return given ? SpellConditions.label(status).toLowerCase() : null;
  }

  async tie(row, what, options = {}) {
    const actor = this.tokenOf(row)?.actor, made = actor && await EliteTies.put(actor, this.me, what, options);
    if (made) row.tie = made.uuid;
    return made ? EliteTies.say(`tie.${what}`).toLowerCase() : null;
  }

  async unfocus(row) {
    const actor = this.tokenOf(row)?.actor;
    if (!actor?.statuses.has('concentration')) return null;
    await actor.toggleStatusEffect('concentration', { active: false });
    return this.did('unfocused');
  }

  /** Away from it, up to a wall or a creature: { feet, wall } */
  async push(row, feet) {
    const token = this.tokenOf(row), to = EliteField.push(token, EliteZone.centre(this.me), feet);
    await this.move([[token, to]]);
    return to;
  }

  async pull(row, to, feet = Infinity) {
    const token = this.tokenOf(row), at = EliteField.pull(token, to, feet);
    if (!at.feet) return null;
    await this.move([[token, at]]);
    return this.did('pulled', at.feet);
  }

  /** In its teeth: away from where the others stand, and it goes with them */
  async drag(row, feet) {
    const token = this.tokenOf(row), others = this.field.heroes.filter(h => h !== token).map(h => EliteZone.centre(h));
    const from = others.length ? { x: others.reduce((n, p) => n + p.x, 0) / others.length, y: others.reduce((n, p) => n + p.y, 0) / others.length } : EliteZone.centre(this.me);
    const to = EliteField.push(token, from, feet, { without: [this.me] });
    if (!to.feet) return null;
    await this.move([[token, to]], { duration: 700 });
    await this.leap(token);
    return this.did('dragged', to.feet);
  }

  /** Swept along to where it has stopped */
  async carry(row) {
    const token = this.tokenOf(row), at = this.near(row) ? null : this.beside(token, this.me);
    if (!at) return null;
    await this.move([[token, at]], { duration: 700 });
    return this.did('carried');
  }

  async swallow(row) {
    const token = this.tokenOf(row), hard = Math.max(10, Math.ceil((Number(this.actor.system.attributes.hp.max) || 0) / 10)), s = token.parent.grid.size, c = EliteZone.centre(this.me);
    await this.tie(row, 'swallow', { statuses: ['blinded', 'restrained'], token: token.uuid, n: Math.max(1, Math.floor(this.whole / 2)), hard });
    await this.move([[token, { x: c.x - token.width * s / 2, y: c.y - token.height * s / 2 }]]);
    return this.did('swallowed', hard);
  }

  /* ── all of them ─────────────────────────────────────────── */

  /** A save nobody has rolled, without a dialog and without a message of its own */
  async #save(actor, row) {
    const { save: ability, dc } = this.state;
    if (['str', 'dex'].includes(ability) && HELPLESS.some(s => actor.statuses.has(s))) return { total: null, passed: false };
    const { rollFormula } = actor.getDefaultSavingThrowData(ability, { rollMode: row.mode ?? 0 });
    const roll = await new Roll(rollFormula, actor.getRollData()).evaluate();
    return { total: roll.total, passed: roll.total >= dc };
  }

  async #deal(row) {
    const actor = this.tokenOf(row)?.actor, { deed } = this;
    if (!actor) return;
    if (this.state.save && !row.save) row.save = await this.#save(actor, row);
    const words = deed.bare ? [] : [await this.hurt(row)];
    /* Whoever it brought down is not held, thrown or frightened as well */
    if (MagicField.standing(actor)) words.push(await (row.save?.passed ? deed.pass : deed.fail)?.(this, row), await deed.always?.(this, row));
    row.got = words.flat(3).filter(Boolean).join(', ');
  }

  /** Everybody it caught gets what is coming to them, one after another */
  async finish() {
    await this.deed.before?.(this);
    for (const row of this.rows) if (!row.spared) await this.#deal(row);
    this.state.after = await this.deed.done?.(this) ?? null;
    this.state.done = true;
  }
}
