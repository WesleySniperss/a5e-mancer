import { AM } from '../am.js';
import { DEEDS } from './eliteDeeds.js';
import { Elite } from './elite.js';
import { EliteField } from './eliteField.js';
import { EliteTemper } from './eliteTemper.js';
import { EliteTies } from './eliteTies.js';
import { EliteTurns } from './eliteTurns.js';
import { EliteZone } from './eliteZone.js';

/**
 * An elite on the map: a line from the creature to the hero it goes for and a
 * ring round that hero; the ground the ability it has got ready would cover, and
 * a thin ring on everyone who would be caught; and what an ability has left
 * lying there. The first two swing over to another hero as soon as the creature
 * minds them more.
 *
 * Every client draws it for itself out of what the documents say, by the same
 * reckoning the ability is dealt with (EliteField), and only when one of those
 * has changed or one of the tokens is moving; with no elite in a running
 * encounter there is nothing here at all. Players see it for a creature they
 * see: the rule is there to be found out and played by. The colour is not the
 * only sign: the ring has points turned in at the hero, and lies outside
 * Foundry's own turn marker.
 */
export class EliteMap {

  static COLOURS = [0xF44336, 0xFFA000, 0xE040FB];
  static LEFT = { fire: 0xFF6D00, slick: 0x9CCC65, null: 0x9575CD };
  static SWING = 380;

  static #g = null;
  static #ids = new Set();
  static #aims = new Map();
  static #labels = new Map(); // what lies on the ground => its name, written there
  static #due = false;

  static install() {
    const look = () => this.look();
    for (const hook of ['canvasReady', 'updateCombat', 'deleteCombat', 'createCombatant', 'updateCombatant', 'deleteCombatant',
      'updateActor', 'updateItem', 'createItem', 'deleteItem', 'createToken', 'updateToken', 'deleteToken']) Hooks.on(hook, look);
    for (const hook of ['createSetting', 'updateSetting']) Hooks.on(hook, (setting) => { if (setting.key === `${AM.ID}.eliteRule`) this.look(); });
    for (const hook of ['createActiveEffect', 'deleteActiveEffect']) Hooks.on(hook, () => { if (this.#ids.size) this.look(); });
    Hooks.on('sightRefresh', () => { if (this.#ids.size) this.look(); });
    Hooks.on('refreshToken', (token) => { if (this.#ids.has(token.id)) this.look(); });
    Hooks.on('canvasTearDown', () => { this.#g = null; this.#ids.clear(); this.#aims.clear(); this.#labels.clear(); });
  }

  /** Token id => its colour, for the elites that fight on this scene: the fallen too, so that nobody's changes when one of them falls */
  static colours() {
    const out = new Map();
    for (const combat of game.combats ?? []) if (combat.started) for (const c of combat.combatants) {
      if (c.token?.parent === canvas.scene && !EliteTurns.isSecond(c) && !out.has(c.token.id) && Elite.of(c.actor)) out.set(c.token.id, this.COLOURS[out.size % this.COLOURS.length]);
    }
    return out;
  }

  /** Drawn anew before the next frame; asked for as often as anyone likes */
  static look() {
    if (this.#due || !globalThis.canvas?.ready || (!this.#g && !game.combats?.some(c => c.started))) return;
    this.#due = true;
    requestAnimationFrame(() => {
      this.#due = false;
      try { this.#draw(); } catch (err) { AM.log(1, 'Elite: its zone was not drawn:', err); }
    });
  }

  static #sees(token) {
    return game.user.isGM || !!token.object?.visible;
  }

  /** Where a token is drawn at this moment, moving or not */
  static #at(token) {
    const o = token.object;
    return o ? { x: o.x + o.w / 2, y: o.y + o.h / 2 } : EliteZone.centre(token);
  }

  static #draw() {
    if (!canvas?.ready) return;
    const here = EliteTemper.elites().filter(e => e.token.parent === canvas.scene), left = EliteTies.grounds().filter(g => g.first.sceneId === canvas.scene.id);
    this.#ids.clear();
    if (this.#g?.destroyed) { this.#g = null; this.#labels.clear(); }
    if (!here.length && !left.length) {
      this.#g?.destroy({ children: true });
      this.#g = null;
      this.#aims.clear();
      this.#labels.clear();
      return;
    }
    if (!this.#g) {
      this.#g = canvas.interface.grid.addChild(new PIXI.Graphics());
      this.#g.eventMode = 'none';
    }
    this.#g.clear();
    this.#lying(left);
    const colours = this.colours();
    for (const e of here) this.#one(e, colours.get(e.token.id) ?? this.COLOURS[0]);
  }

  static get #scale() { return canvas.dimensions.uiScale || canvas.grid.size / 100; }

  /* ── what an ability has left ────────────────────────────── */

  static #lying(grounds) {
    const g = this.#g, s = this.#scale, kept = new Set();
    for (const ground of grounds) {
      const colour = this.LEFT[ground.what] ?? this.LEFT.fire;
      g.lineStyle({ width: 2 * s, color: colour, alpha: 0.9 }).beginFill(colour, 0.22).drawPolygon(ground.points).endFill();
      kept.add(ground.id);
      if (this.#labels.has(ground.id)) continue;
      const style = CONFIG.canvasTextStyle.clone();
      Object.assign(style, { fontSize: Math.round(18 * s), fill: '#ffffff', stroke: '#000000', strokeThickness: Math.round(4 * s) });
      const label = g.addChild(new foundry.canvas.containers.PreciseText(EliteTies.say(`ground.${ground.what}`), style)), xs = ground.points.filter((_, i) => !(i % 2)), ys = ground.points.filter((_, i) => i % 2);
      label.anchor.set(0.5);
      label.position.set((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
      this.#labels.set(ground.id, label);
    }
    for (const [id, label] of this.#labels) if (!kept.has(id)) { label.destroy(); this.#labels.delete(id); }
  }

  /* ── whom it goes for, and with what ─────────────────────── */

  static #one(e, colour) {
    const heroes = EliteTemper.heroes(e), hero = EliteTemper.mark(e, heroes);
    this.#ids.add(e.token.id);
    for (const h of heroes) this.#ids.add(h.id);
    if (!this.#sees(e.token)) return;
    const from = this.#at(e.token), at = hero ? this.#swing(e.token.id, hero) : null, s = this.#scale;
    const drawn = this.#deed(e, hero, at, colour), goes = EliteTemper.WHO.includes(e.elite.who);
    if (!hero || !(goes || drawn) || !this.#sees(hero)) return;
    const r = this.#radius(hero) + 13 * s;
    this.#line(from, at, e.token.width * canvas.grid.size / 2, r, { colour, width: 2 * s, alpha: 0.45 });
    this.#ring(at, r, { colour, width: 5 * s, alpha: 1, points: 4, size: 11 * s });
    const next = EliteTemper.answers(e);
    if (next && this.#sees(next)) this.#ring(this.#at(next), this.#radius(next) + 24 * s, { colour, width: 2 * s, alpha: 0.9, points: 8, size: 7 * s });
  }

  /** The ability it has got ready, as it would be done now */
  static #deed(e, hero, aim, colour) {
    const id = EliteTemper.ready(e.combatant);
    if (!id) return false;
    const field = new EliteField(e, { drawn: true, aim }), plan = DEEDS[id].plan(field), g = this.#g, s = this.#scale, faint = plan.short ? 0.4 : 1;
    for (const t of field.everyone) this.#ids.add(t.id);
    for (const ground of plan.ground ?? []) g.lineStyle({ width: 2 * s, color: colour, alpha: 0.85 * faint }).beginFill(colour, 0.16 * faint).drawPolygon(ground.points).endFill();
    /* Where it does not reach: white, so that it is not taken for more of the same */
    for (const safe of plan.safe ?? []) g.lineStyle({ width: 2.5 * s, color: 0xFFFFFF, alpha: 0.95 }).beginFill(0xFFFFFF, 0.14).drawPolygon(safe.points).endFill();
    const own = (a, b) => a === e.token && b === hero;
    for (const [a, b] of plan.lines ?? []) if (!own(a, b) && this.#sees(a) && this.#sees(b)) {
      this.#line(field.at(a), field.at(b), this.#radius(a), this.#radius(b), { colour, width: 3 * s, alpha: 0.8 * faint, head: 12 * s });
    }
    if (!plan.short) for (const x of plan.struck) { const t = x.t ?? x; if (t !== hero && this.#sees(t)) this.#ring(this.#at(t), this.#radius(t), { colour, width: 2 * s, alpha: 0.8 }); }
    return true;
  }

  /* ── lines and rings ─────────────────────────────────────── */

  static #radius(token) {
    return Math.max(token.width, token.height) * canvas.grid.size / 2;
  }

  /** From the edge of one to the edge of the other, with a head when it is told apart by where it goes */
  static #line(a, b, ra, rb, { colour, width, alpha, head = 0 }) {
    const g = this.#g, d = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / d, uy = (b.y - a.y) / d;
    const start = Math.min(d, ra), end = Math.max(start, d - rb), x = a.x + ux * end, y = a.y + uy * end;
    g.lineStyle({ width, color: colour, alpha }).moveTo(a.x + ux * start, a.y + uy * start).lineTo(x, y);
    if (head && end > start) g.lineStyle(0).beginFill(colour, alpha).drawPolygon([x, y, x - ux * head - uy * head * 0.6, y - uy * head + ux * head * 0.6, x - ux * head + uy * head * 0.6, y - uy * head - ux * head * 0.6]).endFill();
  }

  static #ring({ x, y }, r, { colour, width, alpha, points = 0, size = 0 }) {
    const g = this.#g;
    g.lineStyle({ width: width + 2, color: 0x000000, alpha: 0.45 * alpha }).drawCircle(x, y, r);
    g.lineStyle({ width, color: colour, alpha }).drawCircle(x, y, r);
    if (points) g.lineStyle(0).beginFill(colour, alpha);
    for (let i = 0; i < points; i++) {
      const t = Math.PI * (2 * i + 1) / points, c = Math.cos(t), b = Math.sin(t), out = r + size * 0.7, tip = r - size;
      g.drawPolygon([x + c * tip, y + b * tip, x + c * out - b * size * 0.8, y + b * out + c * size * 0.8, x + c * out + b * size * 0.8, y + b * out - c * size * 0.8]);
    }
    if (points) g.endFill();
  }

  /** The hero's place, or on the way there from the hero it went for before */
  static #swing(id, hero) {
    const to = this.#at(hero), now = performance.now(), was = this.#aims.get(id);
    if (!was) { this.#aims.set(id, { hero: hero.id, at: to, from: to, since: 0 }); return to; }
    if (was.hero !== hero.id) Object.assign(was, { hero: hero.id, from: was.at, since: now });
    const k = Math.min(1, (now - was.since) / this.SWING), ease = 1 - (1 - k) ** 3;
    was.at = k < 1 ? { x: was.from.x + (to.x - was.from.x) * ease, y: was.from.y + (to.y - was.from.y) * ease } : to;
    if (k < 1) this.look();
    return was.at;
  }
}
