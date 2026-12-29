import { AM } from '../am.js';
import { EliteBlow } from './eliteBlow.js';

/**
 * Where an elite's blow lies when it is dealt at a given hero, and who is under
 * it. Reckoned from where the tokens stand or are walking to: until a token has
 * arrived, Foundry keeps the place it is drawn at in the document itself, and
 * the one it is going to in the document's source. `from` and `at` are given
 * instead, and `drawn`, for what the eye sees on the way.
 *
 *   - a cone (as wide as it is long, as the book has it), a line, or all round
 *     the creature: measured from its edge, toward the hero. Out of its reach
 *     the creature is taken to come nearer first, straight at the hero, as far
 *     as it walks: that is what its turn will look like. `short` says that even
 *     so it does not get there;
 *   - a burst or a square lies on the hero himself.
 * Walls stop it: whoever stands behind one is not under it.
 */
export class EliteZone {

  static HALF = Math.atan(0.5);

  static centre(token) {
    const { x, y, width, height } = token._source ?? token, size = token.parent.grid.size;
    return { x: x + width * size / 2, y: y + height * size / 2 };
  }

  /** @returns {{polygon: PIXI.Polygon, origin: {x, y}, at: {x, y}, moved: boolean, short: boolean}} */
  static lay(token, hero, blow, { stand = true, from = null, at = null } = {}) {
    const grid = token.parent.grid, px = grid.size / (grid.distance || 5);
    const c = from ?? this.centre(token), h = at ?? this.centre(hero);
    const half = Math.max(token.width, token.height) * grid.size / 2, his = Math.max(hero.width, hero.height) * grid.size / 2;
    const dx = h.x - c.x, dy = h.y - c.y, d = Math.hypot(dx, dy), ux = d ? dx / d : 1, uy = d ? dy / d : 0;
    const { shape, feet, width } = blow.area;
    if (shape === 'burst' || shape === 'square') {
      const points = shape === 'burst' ? this.#arc(h, feet * px + his - grid.size / 2 + 1, 0, 2 * Math.PI, 36) : this.#square(h, feet * px / 2 + 1);
      return { polygon: this.#cut(token, h, points), origin: c, at: h, moved: false, short: d - half - his > blow.reach * px + 1 };
    }
    const length = feet * px + half + 1, need = d - length;
    let origin = c, short = need > 0;
    if (short && stand) {
      const walk = EliteBlow.speed(token.actor) * px, step = Math.min(need, walk);
      origin = { x: c.x + ux * step, y: c.y + uy * step };
      short = need > walk;
    }
    const facing = Math.atan2(uy, ux);
    const points = shape === 'cone' ? [origin.x, origin.y, ...this.#arc(origin, length, facing - this.HALF, facing + this.HALF, 14)]
      : shape === 'line' ? this.#strip(origin, ux, uy, length, width * px / 2)
        : this.#arc(origin, length, 0, 2 * Math.PI, 40);
    return { polygon: this.#cut(token, origin, points), origin, at: h, moved: origin !== c, short };
  }

  /** Those of these tokens the blow lies on: one square of a large creature is enough */
  static under(laid, tokens, drawn = false) {
    return tokens.filter(t => {
      const { x, y, width, height } = drawn ? t : t._source ?? t, size = t.parent.grid.size;
      const across = Math.max(1, Math.round(width)), down = Math.max(1, Math.round(height));
      for (let i = 0; i < across; i++) for (let j = 0; j < down; j++) {
        if (laid.polygon.contains(x + (i + 0.5) * width * size / across, y + (j + 0.5) * height * size / down)) return true;
      }
      return false;
    });
  }

  static #arc(o, r, a, b, n) {
    const out = [];
    for (let i = 0; i <= n; i++) { const t = a + (b - a) * i / n; out.push(o.x + r * Math.cos(t), o.y + r * Math.sin(t)); }
    return out;
  }

  static #square(o, half) {
    return [o.x - half, o.y - half, o.x + half, o.y - half, o.x + half, o.y + half, o.x - half, o.y + half];
  }

  static #strip(o, ux, uy, length, half) {
    const ax = -uy * half, ay = ux * half, ex = o.x + ux * length, ey = o.y + uy * length;
    return [o.x + ax, o.y + ay, ex + ax, ey + ay, ex - ax, ey - ay, o.x - ax, o.y - ay];
  }

  /** What of the shape its origin can reach past the walls; only of the scene on view are the walls known */
  static #cut(token, origin, points) {
    const whole = new PIXI.Polygon(points);
    if (!globalThis.canvas?.ready || canvas.scene !== token.parent || !canvas.walls?.placeables?.length) return whole;
    try {
      const sweep = CONFIG.Canvas.polygonBackends?.move ?? foundry.canvas.geometry.ClockwiseSweepPolygon;
      const cut = sweep.create({ x: origin.x, y: origin.y, elevation: token.elevation ?? 0 }, { type: 'move', boundaryShapes: [whole] });
      if (cut?.points?.length >= 6) return cut;
    } catch (err) { AM.log(2, 'Elite: walls were not reckoned with:', err); }
    return whole;
  }
}
