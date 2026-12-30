import { AM } from '../am.js';

/**
 * The map drawn when it has changed, not sixty times a second regardless.
 *
 * "Why is the map worked out 60 times? It is static, isn't it" and "can we
 * make Foundry not work like a game engine?" (the user, 2026-12-26, who plays
 * through blackouts on a laptop's battery). Foundry draws the whole scene again
 * on every tick of its clock - some twenty passes over the full screen - with
 * nothing on it moving.
 *
 * Foundry's clock goes on as it was: animations, light, vision and every
 * module's own ticks run at their usual rate. Only the last step, the drawing,
 * is asked first whether there is anything to draw. Every object on the stage
 * is compared with how it was at the last drawing:
 *   - moved, shown, hidden, another picture, a new shape: drawn on this very
 *     tick, so nothing is late;
 *   - only shaders running on (animated light, the turn marker, a ring's
 *     pulse): thirty times a second;
 *   - only clouds or fog, which drift: fifteen, thirty when they are quick.
 *     Rain falls too fast for that and is drawn on every tick;
 *   - nothing: four times a second all the same, for a change this cannot see.
 *
 * The looking itself costs a little, so once nothing has changed for half a
 * second only every third tick looks, until something does change, or somebody
 * moves the mouse, presses a key, or the world changes.
 *
 * Weather shaders take their time from the clock's last step while they are
 * being drawn, so a drawing after skipped ticks is given the whole of the time
 * since the one before: the clouds keep their speed.
 */
export class QuietCanvas {
  static STEADY = 30;
  static DRIFT = 15;
  static IDLE = 4;
  /* After this many changed ticks in a row the next ones are drawn without looking */
  static STREAK = 6;
  /* After this many looks at a still scene only every CALM-th tick looks */
  static STILL = 30;
  static CALM = 3;

  static #app = null;
  static #own = null;           // PIXI's Application#render, which the clock used to call itself
  static #drawing = false;
  static #touched = false;      // something was drawn into a texture by somebody else
  static #at = 0;               // when the scene was last drawn
  static #graph = 0; static #told = 0;    // the comparison's numbers for what is on the screen
  static #streak = 0; static #blind = 0;
  static #still = 0; static #often = 0;   // looks since the last change; drawings a second for what runs on by itself
  static #stats = null;

  /* Kept here and not read from the settings: it is asked on every tick. settings.js sets it. */
  static on = true;

  /** Called at every canvasReady: the application is made once, but may be made again */
  static install() {
    const app = globalThis.canvas?.app;
    if (!app?.ticker || !app.renderer || app === this.#app) return;
    const own = app.render, before = app.ticker.count;
    app.ticker.remove(own, app);
    if (app.ticker.count !== before - 1) {
      /* Somebody else drives the drawing: leave it, or the scene is drawn twice */
      if (app.ticker.count < before) app.ticker.add(own, app, PIXI.UPDATE_PRIORITY.LOW);
      AM.log(2, 'Quiet canvas: the drawing is driven by another module, left as it is');
      return;
    }
    this.#app = app; this.#own = own;
    app.ticker.add(this.#tick, this, PIXI.UPDATE_PRIORITY.LOW);
    app.renderer.on('prerender', () => { if (!this.#drawing && !app.renderer.objectRenderer?.renderingToScreen) this.#touched = true; });
    app.renderer.on('resize', () => this.wake());
    this.#watch();
    this.reset();
  }

  /** Draw on the next tick, whatever the comparison says */
  static wake() { this.#touched = true; }

  /** Somebody is at it, here or elsewhere: look on every tick again */
  static stir() { this.#still = 0; }

  static #watched = false;
  static #watch() {
    if (this.#watched) return; this.#watched = true;
    const stir = () => this.stir();
    for (const what of ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup']) globalThis.addEventListener?.(what, stir, { capture: true, passive: true });
    globalThis.game?.socket?.onAny?.(stir);
  }

  static reset() {
    this.#stats = { since: performance.now(), ticks: 0, changed: 0, steady: 0, idle: 0, skipped: 0, looks: 0, lookMs: 0 };
  }

  /** How often the scene was drawn since the last reset, and why */
  static report() {
    const s = this.#stats; if (!s) return null;
    const sec = (performance.now() - s.since) / 1000, drawn = s.changed + s.steady + s.idle;
    return { seconds: Math.round(sec), ticksPerSecond: +(s.ticks / sec).toFixed(1), drawnPerSecond: +(drawn / sec).toFixed(1),
      changed: s.changed, steady: s.steady, idle: s.idle, skipped: s.skipped, lookMs: +(s.lookMs / Math.max(s.looks, 1)).toFixed(3) };
  }

  static #tick() {
    const app = this.#app, now = performance.now(), s = this.#stats, since = now - this.#at;
    s.ticks++;
    if (!this.on || this.#blind > 0) { if (this.#blind > 0) this.#blind--; s.changed++; return this.#draw(app, now); }
    let why = null;
    if (this.#still >= this.STILL && !this.#touched && s.ticks % this.CALM) {
      /* What runs on by itself is still drawn in time: that needs no look */
      if (this.#often && since >= 1000 / this.#often - 8) { s.steady++; return this.#draw(app, now); }
      s.skipped++; return;
    }
    try {
      look(app.stage);
      s.looks++; s.lookMs += performance.now() - now;
      if (this.#touched || graph !== this.#graph) why = 'changed';
      else {
        const often = this.#often = told !== this.#told ? Math.max(rate, this.STEADY) : rate;
        /* half a tick early is on time: the ticks do not fall on the exact millisecond */
        if (often && since >= 1000 / often - 8) why = 'steady';
        else if (since >= 1000 / this.IDLE - 8) why = 'idle';
      }
      if (why) { this.#graph = graph; this.#told = told; }
    } catch (err) {
      /* A picture that cannot be compared is drawn, as Foundry would */
      if (!this.#failed) { this.#failed = true; AM.log(1, 'Quiet canvas could not compare the scene:', err); }
      why = 'changed';
    }
    if (why === 'changed') this.#still = 0; else this.#still++;
    if (!why) { s.skipped++; this.#streak = 0; return; }
    s[why]++;
    if (why === 'changed') { if (++this.#streak >= this.STREAK) { this.#streak = 0; this.#blind = 2 * this.STREAK; } }
    else this.#streak = 0;
    this.#draw(app, now);
  }
  static #failed = false;

  static #draw(app, now) {
    const clock = app.ticker, step = clock.deltaMS, since = now - this.#at;
    if (this.#at && since > step) clock.deltaMS = Math.min(since, 1000);
    this.#drawing = true; this.#touched = false; this.#at = now;
    try { this.#own.call(app); }
    finally { this.#drawing = false; clock.deltaMS = step; }
  }
}

/* ── The comparison ───────────────────────────────────────
   Plain functions over three numbers: it runs on every tick, over every object
   that is on the stage. */

let graph = 0;    // what is where, and which picture it shows
let told = 0;     // what the shaders are told
let rate = 0;     // drawings a second for what runs on by itself
let Weather = null, Fog = null, Rain = null, Marker = null, Layer = null;
/* Combat Booster draws the turn markers itself and spins them on every tick */
const MARKERS = new Set(['CBTurnMarker', 'CBNextTurnMarker']);

const mix = (x) => { graph = Math.imul(graph ^ x, 16777619) + 1 | 0; };
const tell = (x) => { told = Math.imul(told ^ (x * 1e5), 16777619) + 1 | 0; };
const runs = (n) => { if (n > rate) rate = n; };

function look(stage) {
  graph = 17; told = 17; rate = 0;
  const shaders = foundry.canvas.rendering?.shaders;
  Weather ??= shaders?.AbstractWeatherShader ?? null; Fog ??= shaders?.FogShader ?? null; Rain ??= shaders?.RainShader ?? null;
  Marker ??= foundry.canvas.placeables?.tokens?.TokenTurnMarker ?? null;
  Layer ??= foundry.canvas.layers?.CanvasLayer ?? null;
  object(stage, false);
  /* A token ring's pulse, wave and shimmer are worked out in the shader from the clock */
  const E = CONFIG.Token.ring?.ringClass?.effects;
  if (E) {
    const moving = E.RING_PULSE | E.RING_GRADIENT | E.BKG_WAVE | E.INVISIBILITY;
    for (const t of canvas.tokens?.placeables ?? []) if (t.visible && (t.ring?.effects & moving)) { runs(QuietCanvas.STEADY); break; }
  }
}

function object(o, spins) {
  if (!o.visible) return mix(1);
  /* A layer works its name out of its options at every question, and is no marker */
  if (!spins && (Marker !== null && o instanceof Marker || !(Layer !== null && o instanceof Layer) && o.name && MARKERS.has(o.name))) { spins = true; runs(QuietCanvas.STEADY); }
  /* A turn marker turns and swells without end; where it stands is still a change */
  if (spins) { mix(o.position?.x); mix(o.position?.y); }
  else mix(o.transform._localID);
  mix(o.alpha * 1e5); mix(o.renderable ? 3 : 5);
  if (o._hoverFadeState?.fading) runs(Infinity);
  const tint = o.tint; if (typeof tint === 'number') mix(tint);
  /* A text to be written anew, a cached layer to be made anew: each is clean again once drawn */
  if (o.dirty === true || o.renderDirty === true) mix(7);
  const g = o._geometry ?? o.geometry;
  if (g) {
    mix(g.id); mix(g.dirty);
    const b = g.buffers; if (b) for (let i = 0; i < b.length; i++) mix(b[i]._updateID);
  }
  if (o._texture) texture(o._texture);
  const s = o.shader;
  if (s) {
    if (Weather !== null && s instanceof Weather) {
      if (s.speed) runs(Rain !== null && s instanceof Rain ? Infinity
        : Fog !== null && s instanceof Fog && Math.abs(s.speed) <= .5 ? QuietCanvas.DRIFT : QuietCanvas.STEADY);
    } else if (s.uniforms) uniforms(s.uniforms, 0);
  }
  const f = o.filters;
  if (f) for (let i = 0; i < f.length; i++) { const on = f[i].enabled; mix(on ? 11 : 13); if (on && f[i].uniforms) uniforms(f[i].uniforms, 0); }
  const c = o.children;
  if (c !== undefined) { mix(c.length); for (let i = 0; i < c.length; i++) object(c[i], spins); }
}

function texture(t) {
  const b = t.baseTexture ?? t;
  /* One that is drawn into says nothing here: filters take them by turns from a
     shared store, and they count up at every drawing of ours. One drawn into by
     somebody else is told by the renderer (see install). */
  if (b.framebuffer) return;
  mix(b.uid); mix(b.dirtyId); mix(t._updateID);
}

function uniforms(u, deep) {
  for (const k in u) {
    const v = u[k];
    if (typeof v === 'number') tell(v);
    else if (typeof v === 'boolean') tell(v ? 1 : 0);
    else if (!v || typeof v !== 'object') continue;
    else if (typeof v.length === 'number') { const n = Math.min(v.length, 32); for (let i = 0; i < n; i++) if (typeof v[i] === 'number') tell(v[i]); }
    /* A group shared between shaders: its values, not its count of drawings. The
       two that PIXI fills in for whatever it is drawing at the moment say nothing. */
    else if (v.uniforms) { if (deep < 2 && k !== 'filterGlobals' && k !== 'globals') uniforms(v.uniforms, deep + 1); }
    else if (v.baseTexture || v.dirtyId !== undefined) texture(v);
  }
}
