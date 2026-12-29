import { AM } from '../am.js';
import { Elite } from './elite.js';
import { EliteArt } from './eliteArt.js';
import { EliteMap } from './eliteMap.js';
import { GraphicsGuard } from './graphicsGuard.js';
import { MagicField } from './magicField.js';

/**
 * What an elite looks like on the map (asked 2026-12-29: "and let there be some
 * effect on the token from it. But so that it does not eat the fps").
 *
 *   - for as long as it is one, a ring of dark flame with a skull lies round its
 *     token: one picture, painted once and shared by all of them (EliteArt),
 *     hung on the token itself as Foundry hangs its turn marker. It goes where
 *     the token goes, is seen by whoever sees the token, and does not move of
 *     itself: a still map stays still (QuietCanvas), and nothing is reckoned;
 *   - at the moment it turns, on every client that sees it, the flame bursts
 *     out and the skull rises, for a second and a half. Then nothing of that
 *     is left, neither on the map nor on the clock.
 *
 * In a fight it has the colour of its temper's ring and zone (EliteMap), so that
 * with two elites it is plain whose is whose. An elite of the book has it from
 * the moment the GM looked at its temper, and `look: false` on the elite, a tick
 * in its window, takes it off one that is in disguise.
 */
export class EliteLook {

  static GLOW = 'amEliteGlow';
  static BURST = 1500;

  static #was = new Map();    // token id => whether it was an elite when last looked at
  static #due = false;
  static #art = null;
  static #ends = new Set();   // what takes a running burst off

  static install() {
    const look = () => this.look();
    for (const hook of ['canvasReady', 'drawToken', 'updateActor', 'updateCombat', 'deleteCombat', 'createCombatant', 'deleteCombatant']) Hooks.on(hook, look);
    Hooks.on('updateToken', (token, changes) => { if (['actorId', 'actorLink', 'width', 'height'].some(k => k in changes)) this.look(); });
    for (const hook of ['createSetting', 'updateSetting']) Hooks.on(hook, (setting) => { if (setting.key === `${AM.ID}.eliteRule`) { this.#was.clear(); this.look(); } });
    Hooks.on('canvasTearDown', () => { for (const end of this.#ends) end(); this.#was.clear(); });
  }

  /** Is this token to be seen as an elite: while it stands, and is in no disguise */
  static wanted(token) {
    const elite = Elite.of(token?.actor);
    return !!elite && elite.look !== false && MagicField.standing(token.actor);
  }

  /** Every token looked over before the next frame; asked for as often as anyone likes */
  static look() {
    if (this.#due || !globalThis.canvas?.ready) return;
    this.#due = true;
    requestAnimationFrame(() => {
      this.#due = false;
      try { this.#over(); } catch (err) { AM.log(1, 'Elite: its look was not drawn:', err); }
    });
  }

  static #over() {
    if (!canvas?.ready) return;
    const colours = EliteMap.colours(), here = new Set();
    for (const token of canvas.tokens.placeables) {
      if (token.destroyed || !token.mesh) continue;
      const on = this.wanted(token.document), was = this.#was.get(token.id);
      here.add(token.id);
      this.#was.set(token.id, on);
      if (!on) this.of(token)?.destroy();
      else {
        const colour = colours.get(token.id) ?? EliteMap.COLOURS[0], glow = this.#glow(token, colour);
        if (was === false && token.visible) this.#burst(token, glow, colour);
      }
    }
    for (const id of this.#was.keys()) if (!here.has(id)) this.#was.delete(id);
  }

  static of(token) {
    return token?.children?.find(c => c.name === this.GLOW) ?? null;
  }

  static get #pictures() {
    if (!this.#art) {
      const of = (canvas) => PIXI.Texture.from(canvas, { mipmap: PIXI.MIPMAP_MODES.ON, scaleMode: PIXI.SCALE_MODES.LINEAR });
      this.#art = { glow: of(EliteArt.glow()), wave: of(EliteArt.glow(false)), skull: of(EliteArt.skull()), spark: of(EliteArt.spark()) };
    }
    return this.#art;
  }

  static #glow(token, colour) {
    let glow = this.of(token);
    if (!glow) {
      glow = token.addChildAt(new PIXI.Sprite(this.#pictures.glow), 0);
      Object.assign(glow, { name: this.GLOW, eventMode: 'none', zIndex: -Infinity });
      glow.anchor.set(0.5);
    }
    glow.position.set(token.w / 2, token.h / 2);
    glow.scale.set(Math.max(token.w, token.h) / 2 / EliteArt.R);
    glow.tint = colour;
    return glow;
  }

  /* ── the moment it turns ─────────────────────────────────── */

  static #burst(token, glow, colour) {
    /* Nothing flashes for whoever has asked Foundry for that: the flame only comes up */
    const calm = !!canvas.photosensitiveMode, art = this.#pictures, r = Math.max(token.w, token.h) / 2, clock = canvas.app.ticker;
    const box = canvas.interface.addChild(new PIXI.Container());
    Object.assign(box, { name: 'amEliteBurst', eventMode: 'none', zIndex: 1050 });
    const sprite = (texture, tint = colour) => {
      const s = box.addChild(new PIXI.Sprite(texture));
      s.anchor.set(0.5); s.tint = tint; s.alpha = 0;
      return s;
    };
    const flash = calm ? null : sprite(art.spark), waves = calm ? [] : [sprite(art.wave), sprite(art.wave)];
    const all = GraphicsGuard.light ? 6 : 14;
    const sparks = calm ? [] : Array.from({ length: all }, (_, i) => {
      const at = (i + Math.random() * 0.7) * 2 * Math.PI / all;
      return { s: sprite(art.spark), x: Math.cos(at), y: Math.sin(at), far: 1.5 + Math.random() * 1.1, size: (0.09 + Math.random() * 0.12) * r / 32 };
    });
    const skull = sprite(art.skull);
    this.#upright(skull);
    const upTo = (k, a, b) => Math.min(1, Math.max(0, (k - a) / (b - a))), out = (k) => 1 - (1 - k) ** 3;
    const stand = skull.transform.localTransform.clone();
    let last = performance.now(), spent = 0;
    const end = () => {
      clock.remove(step);
      this.#ends.delete(end);
      if (!glow.destroyed) glow.alpha = 1;
      if (!box.destroyed) box.destroy({ children: true });
    };
    const step = () => {
      /* A clock of its own: while the page is busy with what the elite is given, the burst waits and is not swallowed */
      const now = performance.now();
      spent += Math.min(now - last, 50);
      last = now;
      const k = spent / this.BURST;
      if (k >= 1 || box.destroyed || token.destroyed || glow.destroyed) return end();
      const c = token.center;
      box.position.set(c.x, c.y);
      box.visible = token.visible;
      glow.alpha = upTo(k, 0.05, 0.5);
      if (flash) { flash.scale.set(r * (1.1 + 1.5 * out(k)) / 32); flash.alpha = 0.9 * Math.min(upTo(k, 0, 0.03), 1 - upTo(k, 0.03, 0.35)); }
      waves.forEach((w, i) => { const t = upTo(k, 0.03 + 0.16 * i, 0.7 + 0.16 * i); w.scale.set(r * (0.7 + 1.7 * out(t)) / EliteArt.R); w.rotation = 0.5 * out(t); w.alpha = t > 0 ? (0.95 - 0.35 * i) * (1 - t) : 0; });
      for (const { s, x, y, far, size } of sparks) { const t = out(upTo(k, 0.04, 0.95)), d = r * (0.6 + far * t); s.position.set(x * d, y * d); s.scale.set(size); s.alpha = Math.min(upTo(k, 0, 0.06), 1 - upTo(k, 0.35, 0.95)); }
      const t = upTo(k, 0.04, 1), size = r * (0.75 + 0.55 * out(t)) / 128, rise = -1.15 * r * out(t);
      skull.transform.setFromMatrix(new PIXI.Matrix(stand.a * size, stand.b * size, stand.c * size, stand.d * size, stand.c * rise, stand.d * rise));
      skull.alpha = Math.min(upTo(k, 0.03, 0.18), 1 - upTo(k, 0.62, 1));
    };
    glow.alpha = 0;
    this.#ends.add(end);
    clock.add(step);
    step();
  }

  /** On a map seen aslant (isometric) the skull still stands upright on the screen */
  static #upright(sprite) {
    const m = canvas.stage.worldTransform, det = m.a * m.d - m.b * m.c, s = Math.sqrt(Math.abs(det)) / (det || 1);
    if (det > 0) sprite.transform.setFromMatrix(new PIXI.Matrix(m.d * s, -m.b * s, -m.c * s, m.a * s, 0, 0));
    sprite.transform.updateLocalTransform();
  }
}
