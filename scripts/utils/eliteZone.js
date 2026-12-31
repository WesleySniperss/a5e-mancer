import { AM } from '../am.js';

/**
 * Ground on the map: what an elite's ability covers and who stands on it.
 *
 * Reckoned from where the tokens stand or are walking to: until a token has
 * arrived, Foundry keeps the place it is drawn at in the document itself, and
 * the one it is going to in the document's source. The caller says which of the
 * two it means by the point it gives. Measured from a creature's edge, in feet.
 * Walls stop it: whoever stands behind one is not under it.
 */
export class EliteZone {

  static HALF = Math.atan(0.5); // a cone is as wide as it is long, as the book has it

  static centre(token) {
    const { x, y, width, height } = token._source ?? token, size = token.parent.grid.size;
    return { x: x + width * size / 2, y: y + height * size / 2 };
  }

  static px(token) {
    const grid = token.parent.grid;
    return grid.size / (grid.distance || 5);
  }

  static half(token) {
    return Math.max(token.width, token.height) * token.parent.grid.size / 2;
  }

  /** So many feet all round a creature, or round a point that is nobody's */
  static around(token, at, feet, { bare = false } = {}) {
    return this.#cut(token, at, this.#arc(at, feet * this.px(token) + (bare ? token.parent.grid.size / 2 : this.half(token)) + 1, 0, 2 * Math.PI, 40));
  }

  static cone(token, at, to, feet) {
    const t = Math.atan2(to.y - at.y, to.x - at.x);
    return this.#cut(token, at, [at.x, at.y, ...this.#arc(at, feet * this.px(token) + this.half(token) + 1, t - this.HALF, t + this.HALF, 14)]);
  }

  /** A strip from a creature through a point and on, `width` feet wide */
  static line(token, at, to, feet, width = 5) {
    const d = Math.hypot(to.x - at.x, to.y - at.y) || 1, ux = (to.x - at.x) / d, uy = (to.y - at.y) / d;
    const long = feet * this.px(token) + this.half(token) + 1, half = width * this.px(token) / 2;
    const ax = -uy * half, ay = ux * half, ex = at.x + ux * long, ey = at.y + uy * long;
    return this.#cut(token, at, [at.x + ax, at.y + ay, ex + ax, ey + ay, ex - ax, ey - ay, at.x - ax, at.y - ay]);
  }

  /** Those of these tokens the ground lies under: one square of a large creature is enough */
  static under(ground, tokens, drawn = false) {
    return tokens.filter(t => this.#squares(t, drawn).some(([x, y]) => ground.contains(x, y)));
  }

  static #squares(t, drawn) {
    const { x, y, width, height } = drawn ? t : t._source ?? t, size = t.parent.grid.size, out = [];
    const across = Math.max(1, Math.round(width)), down = Math.max(1, Math.round(height));
    for (let i = 0; i < across; i++) for (let j = 0; j < down; j++) out.push([x + (i + 0.5) * width * size / across, y + (j + 0.5) * height * size / down]);
    return out;
  }

  static #arc(o, r, a, b, n) {
    const out = [];
    for (let i = 0; i <= n; i++) { const t = a + (b - a) * i / n; out.push(o.x + r * Math.cos(t), o.y + r * Math.sin(t)); }
    return out;
  }

  /* ── walls: known only of the scene on view ──────────────── */

  static #sweep(token) {
    if (!globalThis.canvas?.ready || canvas.scene !== token.parent || !canvas.walls?.placeables?.length) return null;
    return CONFIG.Canvas.polygonBackends?.move ?? foundry.canvas.geometry.ClockwiseSweepPolygon;
  }

  /** What of the shape its origin can reach past the walls */
  static #cut(token, origin, points) {
    const whole = new PIXI.Polygon(points), sweep = this.#sweep(token);
    if (!sweep) return whole;
    try {
      const cut = sweep.create({ x: origin.x, y: origin.y, elevation: token.elevation ?? 0 }, { type: 'move', boundaryShapes: [whole] });
      if (cut?.points?.length >= 6) return cut;
    } catch (err) { AM.log(2, 'Elite: walls were not reckoned with:', err); }
    return whole;
  }

  /** Is there a wall on the way from one point to the other? */
  static walled(token, from, to) {
    const sweep = this.#sweep(token);
    if (!sweep || (from.x === to.x && from.y === to.y)) return false;
    const up = token.elevation ?? 0;
    try { return !!sweep.testCollision({ ...from, elevation: up }, { ...to, elevation: up }, { type: 'move', mode: 'any' }); }
    catch (err) { AM.log(2, 'Elite: a wall was not looked for:', err); return false; }
  }
}
