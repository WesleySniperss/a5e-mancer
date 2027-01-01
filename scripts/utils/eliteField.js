import { AM } from '../am.js';
import { EliteBlow } from './eliteBlow.js';
import { EliteTemper } from './eliteTemper.js';
import { EliteZone } from './eliteZone.js';
import { MagicField } from './magicField.js';

/**
 * The field as one elite has it before it: who stands where, whom it goes for,
 * and what ground an ability would cover. The abilities (eliteDeeds.js) say with
 * it who is under them; the map draws the same answer, and the second turn is
 * dealt by it, so what is seen is what comes.
 * `drawn`: the ground is laid from where the tokens are seen on their way, and
 * the hero it goes for is taken to be at `aim` (EliteMap swings it over).
 */
export class EliteField {

  #everyone = null;

  constructor(e, { drawn = false, aim = null } = {}) {
    this.e = e;
    this.me = e.token;
    this.scene = e.token.parent;
    this.drawn = drawn;
    this.aim = aim;
    this.act = e.combatant.flags?.[AM.ID]?.act ?? {};
    this.kept = e.kept;
    this.heroes = EliteTemper.heroes(e);
    this.target = EliteTemper.mark(e, this.heroes);
  }

  /** Everybody of the encounter on their feet here, whichever side they are on; not the elite itself */
  get everyone() {
    return this.#everyone ??= EliteTemper.there(this.e.combat)
      .filter(t => t && t !== this.me && t.parent === this.scene && !t.hidden && MagicField.standing(t.actor));
  }

  /** Its own people */
  get friends() {
    return this.everyone.filter(t => !this.heroes.includes(t) && t.disposition === this.me.disposition);
  }

  /** Those of its side that have fallen, in the encounter or not. One whose hit points nobody has touched stands: it is not built to be asked */
  get fallen() {
    return this.scene.tokens.filter(t => t !== this.me && !t.hidden && t.disposition === this.me.disposition
      && (t.actorLink || t._source.delta?.system?.attributes?.hp?.value !== undefined) && t.actor && !MagicField.standing(t.actor));
  }

  /** Whoever carries a light */
  get lit() {
    return this.scene.tokens.filter(t => t !== this.me && !t.hidden && ((t.light?.dim ?? 0) > 0 || (t.light?.bright ?? 0) > 0));
  }

  /** How far it goes in a turn, in feet */
  get speed() { return EliteBlow.speed(this.e.actor); }

  at(token) {
    if (this.aim && token === this.target) return this.aim;
    const o = this.drawn ? token.object : null;
    return o ? { x: o.x + o.w / 2, y: o.y + o.h / 2 } : EliteZone.centre(token);
  }

  feet(a, b) { return MagicField.feet(a, b); }

  /** Those of a list within so many feet of a creature, nearest first */
  near(feet, list = this.heroes, from = this.me) {
    return list.filter(t => t !== from).map(t => [t, MagicField.feet(from, t)]).filter(([, d]) => d <= feet).sort((a, b) => a[1] - b[1]).map(([t]) => t);
  }

  /** Can it come up to this creature on its own turn? */
  comes(token) {
    return MagicField.feet(this.me, token) <= this.speed + 5;
  }

  /** Does one stand on the other? */
  on(token, body) {
    return EliteField.#meet(EliteField.#box(token), EliteField.#box(body));
  }

  under(ground, list = this.heroes) {
    return EliteZone.under(ground, list, this.drawn);
  }

  /** So many feet round itself, or round another */
  around(feet, token = this.me) {
    return EliteZone.around(token, this.at(token), feet);
  }

  /** So many feet round a place */
  spot(point, feet) {
    return EliteZone.around(this.me, point, feet, { bare: true });
  }

  cone(to, feet) {
    return EliteZone.cone(this.me, this.at(this.me), this.at(to), feet);
  }

  line(to, feet, width) {
    return EliteZone.line(this.me, this.at(this.me), this.at(to), feet, width);
  }

  /** Has it a wall right beside it to hold on to? */
  holds(token) {
    const c = this.at(token), r = EliteZone.half(token) + this.scene.grid.size * 0.55;
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([x, y]) => EliteZone.walled(token, c, { x: c.x + x * r, y: c.y + y * r }));
  }

  /* ── what a creature has ─────────────────────────────────── */

  static #held = (item) => item.type === 'object' && item.system.equippedState === (CONFIG.A5E?.EQUIPPED_STATES?.EQUIPPED ?? 2);

  /** A weapon in hand */
  armed(token) {
    return token.actor.items.some(i => EliteField.#held(i) && i.system.objectType === 'weapon');
  }

  /** Medium and heavy armor is of metal, but for what its name says is not */
  metal(token) {
    return token.actor.items.some(i => EliteField.#held(i) && i.system.objectType === 'armor' && ['medium', 'heavy'].includes(i.system.armorCategory) && !/hide|leather|bone|wood|scale of/i.test(i.name));
  }

  /* ── places ──────────────────────────────────────────────── */

  static #box(t, at = t._source ?? t) {
    const s = t.parent.grid.size;
    return { x: at.x, y: at.y, w: t.width * s, h: t.height * s };
  }

  static #meet(a, b) {
    return a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
  }

  static #within(token, box) {
    const { sceneX = 0, sceneY = 0, sceneWidth = Infinity, sceneHeight = Infinity } = token.parent.dimensions ?? {};
    return box.x > sceneX - 1 && box.y > sceneY - 1 && box.x + box.w < sceneX + sceneWidth + 1 && box.y + box.h < sceneY + sceneHeight + 1;
  }

  /** Can this token stand with its corner here: on the scene, and nobody else there. `taken`: [[token, corner], ...] of others on their way */
  static #free(token, at, without = [], taken = []) {
    const box = this.#box(token, at);
    if (!this.#within(token, box) || taken.some(([t, there]) => this.#meet(box, this.#box(t, there)))) return false;
    return !token.parent.tokens.some(t => t !== token && !without.includes(t) && !t.hidden && this.#meet(box, this.#box(t)) && t.actor && MagicField.standing(t.actor));
  }

  static #corner(token, centre) {
    const { x, y } = token.getSnappedPosition({ x: centre.x - token.width * token.parent.grid.size / 2, y: centre.y - token.height * token.parent.grid.size / 2, elevation: token.elevation });
    return { x, y };
  }

  static #middle(token, corner) {
    const s = token.parent.grid.size;
    return { x: corner.x + token.width * s / 2, y: corner.y + token.height * s / 2 };
  }

  /**
   * The free place for a token nearest to `near`, with no wall between that and
   * `by`; right beside a creature, when one is named. Null when there is none.
   * `without`: tokens that will not be where they are now; `taken`: places
   * others are on their way to.
   */
  static place(token, near, { beside = null, by = near, without = [], taken = [] } = {}) {
    const s = token.parent.grid.size, anchor = beside ? EliteZone.centre(beside) : near, seen = new Set(), found = [];
    const reach = 2 + Math.ceil((token.width + (beside?.width ?? 1)) / 2) + (beside ? 0 : 3);
    for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
      const corner = this.#corner(token, { x: anchor.x + i * s, y: anchor.y + j * s }), key = `${corner.x},${corner.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (beside && !this.#touches(token, corner, beside)) continue;
      const middle = this.#middle(token, corner);
      found.push([Math.hypot(middle.x - near.x, middle.y - near.y), corner, middle]);
    }
    found.sort((a, b) => a[0] - b[0]);
    const from = beside ? EliteZone.centre(beside) : by;
    return found.find(([, corner, middle]) => this.#free(token, corner, without, taken) && !EliteZone.walled(token, from, middle))?.[1] ?? null;
  }

  static #touches(token, corner, other) {
    const a = this.#box(token, corner), b = this.#box(other), s = token.parent.grid.size;
    const gap = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), a.y - (b.y + b.h), b.y - (a.y + a.h));
    return gap > -1 && gap < s * 0.5;
  }

  /** Moved so many feet away from a point, a square at a time, until a wall or a creature is in the way: { x, y, feet, wall } */
  static push(token, from, feet, { without = [] } = {}) {
    const grid = token.parent.grid, s = grid.size, unit = grid.distance || 5, c = EliteZone.centre(token);
    const d = Math.hypot(c.x - from.x, c.y - from.y), ux = d ? (c.x - from.x) / d : 1, uy = d ? (c.y - from.y) / d : 0;
    /* Along a diagonal a step is a square too, as squares are counted */
    const step = s / Math.max(Math.abs(ux), Math.abs(uy));
    let at = { x: token._source.x, y: token._source.y }, middle = c, wall = false, gone = 0;
    for (let i = 1; i <= Math.round(feet / unit); i++) {
      const next = this.#corner(token, { x: c.x + ux * step * i, y: c.y + uy * step * i }), there = this.#middle(token, next);
      if (!this.#within(token, this.#box(token, next)) || EliteZone.walled(token, middle, there)) { wall = true; break; }
      if (!this.#free(token, next, without)) break;
      at = next; middle = there; gone = i * unit;
    }
    return { ...at, feet: gone, wall };
  }

  /** Drawn so many feet towards a creature, up to it and no farther */
  static pull(token, to, feet = Infinity) {
    const c = EliteZone.centre(token), o = EliteZone.centre(to), far = MagicField.feet(token, to) - (token.parent.grid.distance || 5);
    return this.push(token, { x: 2 * c.x - o.x, y: 2 * c.y - o.y }, Math.max(0, Math.min(feet, far)));
  }

  /** The farthest free place for a token straight through a point and on, so many feet at most and no farther than a wall */
  static along(token, to, feet) {
    const c = EliteZone.centre(token), d = Math.hypot(to.x - c.x, to.y - c.y) || 1, px = EliteZone.px(token);
    for (let n = feet; n > 0; n -= token.parent.grid.distance || 5) {
      const corner = this.#corner(token, { x: c.x + (to.x - c.x) / d * n * px, y: c.y + (to.y - c.y) / d * n * px });
      if (this.#free(token, corner) && !EliteZone.walled(token, c, this.#middle(token, corner))) return corner;
    }
    return null;
  }

  /**
   * Tokens carried to other places, all at once and seen by everybody on the
   * way. Marked as forced: it is no movement of their own to an elite's memory
   * (EliteTemper), to Stay (MagicEffects) or to slippery ground. `own` are those
   * that go by themselves, as an elite that leaps or runs does: to Stay they move.
   */
  static async move(moves, { duration = 450, own = [] } = {}) {
    const list = moves.filter(([token, at]) => token && at && (at.x !== token._source.x || at.y !== token._source.y || (at.elevation !== undefined && at.elevation !== token._source.elevation)));
    if (!list.length) return;
    const scene = list[0][0].parent, movement = {};
    for (const [token, at] of list) {
      movement[token.id] = {
        waypoints: [{ x: at.x, y: at.y, elevation: at.elevation ?? token._source.elevation, ...(token._source.level === undefined ? {} : { level: token._source.level }), action: 'fly' }],
        autoRotate: false, showRuler: false, constrainOptions: { ignoreWalls: true, ignoreCost: true }
      };
    }
    await scene.updateEmbeddedDocuments('Token', list.map(([token]) => ({ _id: token.id })), { a5eMancer: { forced: true, own: own.map(t => t.id) }, animation: { duration }, movement });
  }
}
