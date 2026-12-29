import { AM } from '../am.js';
import { Elite } from './elite.js';
import { EliteBlow } from './eliteBlow.js';
import { EliteTemper } from './eliteTemper.js';
import { EliteZone } from './eliteZone.js';

/**
 * An elite's temper on the map: a line from the creature to the hero it goes
 * for, a ring round that hero, and the ground its blow would cover, swinging
 * over to another hero as soon as the creature minds them more.
 *
 * Every client draws it for itself out of what the documents say (EliteTemper),
 * and only when one of those has changed or one of the tokens is moving; with
 * no such elite in a running encounter there is nothing here at all. Players
 * see it for a creature they see: the rule is there to be found out and played
 * by. The colour is not the only sign: the ring has points turned in at the hero,
 * and lies outside Foundry's own turn marker.
 */
export class EliteMap {

  static COLOURS = [0xF44336, 0xFFA000, 0xE040FB];
  static SWING = 380;

  static #g = null;
  static #ids = new Set();
  static #aims = new Map();
  static #due = false;

  static install() {
    const look = () => this.look();
    for (const hook of ['canvasReady', 'updateCombat', 'deleteCombat', 'createCombatant', 'updateCombatant', 'deleteCombatant',
      'updateActor', 'updateItem', 'createItem', 'deleteItem', 'createToken', 'updateToken', 'deleteToken']) Hooks.on(hook, look);
    for (const hook of ['createSetting', 'updateSetting']) Hooks.on(hook, (setting) => { if (setting.key === `${AM.ID}.eliteRule`) this.look(); });
    Hooks.on('sightRefresh', () => { if (this.#ids.size) this.look(); });
    Hooks.on('refreshToken', (token) => { if (this.#ids.has(token.id)) this.look(); });
    Hooks.on('canvasTearDown', () => { this.#g = null; this.#ids.clear(); this.#aims.clear(); });
  }

  /** Token id => its colour, for the elites that fight on this scene: the fallen too, so that nobody's changes when one of them falls */
  static colours() {
    const out = new Map();
    for (const combat of game.combats ?? []) if (combat.started) for (const { token, actor } of combat.combatants) {
      if (token?.parent === canvas.scene && EliteTemper.WHO.includes(Elite.of(actor)?.who)) out.set(token.id, this.COLOURS[out.size % this.COLOURS.length]);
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
    const here = EliteTemper.elites().filter(e => e.token.parent === canvas.scene);
    this.#ids.clear();
    if (this.#g?.destroyed) this.#g = null;
    if (!here.length) {
      this.#g?.destroy();
      this.#g = null;
      this.#aims.clear();
      return;
    }
    if (!this.#g) {
      this.#g = canvas.interface.grid.addChild(new PIXI.Graphics());
      this.#g.eventMode = 'none';
    }
    this.#g.clear();
    const colours = this.colours();
    for (const e of here) this.#one(e, colours.get(e.token.id) ?? this.COLOURS[0]);
  }

  static #one(e, colour) {
    const heroes = EliteTemper.heroes(e), hero = EliteTemper.mark(e, heroes);
    this.#ids.add(e.token.id);
    for (const h of heroes) this.#ids.add(h.id);
    if (!hero || !this.#sees(e.token)) return;
    const g = this.#g, s = canvas.dimensions.uiScale || canvas.grid.size / 100, from = this.#at(e.token), at = this.#swing(e.token.id, hero);
    const blow = EliteBlow.ready(e.actor), laid = blow ? EliteZone.lay(e.token, hero, blow, { from, at }) : null;
    if (laid) {
      const faint = laid.short ? 0.4 : 1;
      g.lineStyle({ width: 2 * s, color: colour, alpha: 0.85 * faint });
      g.beginFill(colour, 0.16 * faint).drawPolygon(laid.polygon.points).endFill();
      if (laid.moved) g.lineStyle({ width: 1.5 * s, color: colour, alpha: 0.4 }).drawCircle(laid.origin.x, laid.origin.y, e.token.width * canvas.grid.size / 2);
      if (!laid.short) for (const t of EliteZone.under(laid, heroes, true)) if (t !== hero && this.#sees(t)) this.#ring(this.#at(t), this.#radius(t), { colour, width: 2 * s, alpha: 0.8 });
    }
    if (!this.#sees(hero)) return;
    const r = this.#radius(hero) + 13 * s, d = Math.hypot(at.x - from.x, at.y - from.y) || 1, ux = (at.x - from.x) / d, uy = (at.y - from.y) / d;
    const start = Math.min(d, e.token.width * canvas.grid.size / 2), end = Math.max(start, d - r);
    g.lineStyle({ width: 2 * s, color: colour, alpha: 0.45 }).moveTo(from.x + ux * start, from.y + uy * start).lineTo(from.x + ux * end, from.y + uy * end);
    this.#ring(at, r, { colour, width: 5 * s, alpha: 1, points: 4, size: 11 * s });
    const next = EliteTemper.answers(e);
    if (next && this.#sees(next)) this.#ring(this.#at(next), this.#radius(next) + 24 * s, { colour, width: 2 * s, alpha: 0.9, points: 8, size: 7 * s });
  }

  static #radius(token) {
    return Math.max(token.width, token.height) * canvas.grid.size / 2;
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
