/* The map drawn when it has changed (scripts/utils/quietCanvas.js), without
 * Foundry: a clock and a stage of our own, with the shapes PIXI 7 gives them.
 *
 * What must hold, whatever the scene:
 *   - nothing moving: four drawings a second, not sixty;
 *   - a change of any kind is drawn on the very tick it is made;
 *   - clouds drift at fifteen a second and are given the whole of the time that
 *     passed, so they keep their speed; animated light runs at thirty;
 *   - what PIXI changes by drawing (pooled textures, its own counters) is not
 *     taken for a change;
 *   - switched off, or driven by another module, it is Foundry's own drawing.
 *
 *   node tools/checks/quietcanvas.mjs
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';

const file = fileURLToPath(new URL('../../scripts/utils/quietCanvas.js', import.meta.url));
const source = readFileSync(file, 'utf8').replace("import { AM } from '../am.js';", 'const AM = { ID: "a5e-mancer", log: (...a) => globalThis.said.push(a.join(" ")) };');
const load = async () => (await import('data:text/javascript;base64,' + Buffer.from(source + '\n//' + Math.random()).toString('base64'))).QuietCanvas;

let failures = 0, passes = 0;
const check = (ok, label, detail = '') => { ok ? passes++ : failures++; console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${!ok && detail !== '' ? ': ' + detail : ''}`); };

/* A clock that can be turned by hand, as PIXI.Ticker calls its listeners */
let now = 1000; Object.defineProperty(performance, 'now', { value: () => now, configurable: true });
globalThis.said = [];
globalThis.PIXI = { UPDATE_PRIORITY: { LOW: -25 } };
class Weather { constructor(speed) { this.speed = speed; this.uniforms = { time: 0 }; } }
class Fog extends Weather {}
class Rain extends Weather {}
class Marker {}
globalThis.foundry = { canvas: { rendering: { shaders: { AbstractWeatherShader: Weather, FogShader: Fog, RainShader: Rain } }, placeables: { tokens: { TokenTurnMarker: Marker } } } };
globalThis.CONFIG = { Token: { ring: { ringClass: { effects: { RING_PULSE: 2, RING_GRADIENT: 4, BKG_WAVE: 8, INVISIBILITY: 16 } } } } };
const node = (extra = {}) => Object.assign(Object.create(extra.of?.prototype ?? Object.prototype), { visible: true, alpha: 1, renderable: true, transform: { _localID: 0 }, children: [] }, extra);

const scene = async () => {
  const QuietCanvas = await load();
  const ticker = { deltaMS: 1000 / 60, list: [], get count() { return this.list.length; },
    add(fn, ctx) { this.list.push([fn, ctx]); }, remove(fn, ctx) { this.list = this.list.filter(l => l[0] !== fn || l[1] !== ctx); } };
  const on = {}, renderer = { on: (e, f) => { (on[e] ??= []).push(f); }, objectRenderer: { renderingToScreen: true } };
  const stage = node(); const S = { QuietCanvas, ticker, stage, renderer, draws: 0, time: 0, each: null, on };
  const app = { ticker, renderer, stage, render() { S.draws++; S.time += this.ticker.deltaMS; S.each?.(); } };
  ticker.add(app.render, app); globalThis.canvas = { app, tokens: { placeables: [] } }; S.app = app;
  S.tick = (n = 1, before) => { for (let i = 0; i < n; i++) { now += 1000 / 60; before?.(i); for (const [f, c] of [...ticker.list]) f.call(c, 1); } };
  S.rate = (before) => { S.tick(30, before); S.draws = 0; S.time = 0; S.tick(300, before); return S.draws / 5; };
  return S;
};

{ const S = await scene(); S.stage.children.push(node(), node({ children: [node()] })); S.QuietCanvas.install();
  check(S.ticker.count === 1, 'the clock has one drawing, ours', S.ticker.count);
  const r = S.rate(); check(r >= 3.5 && r <= 4.5, 'nothing moving: four drawings a second', r);
  S.QuietCanvas.install(); check(S.ticker.count === 1, 'the next scene does not add another'); }

{ const S = await scene(); const tex = { baseTexture: { uid: 1, dirtyId: 0 }, _updateID: 0 }, f = { enabled: true, uniforms: { strength: 0, uSampler: { baseTexture: { uid: 9, dirtyId: 0, framebuffer: {} } }, filterGlobals: { dirtyId: 0, uniforms: { inputSize: [1, 2] } } } };
  const o = node({ _texture: tex, tint: 1, _geometry: { id: 1, dirty: 0, buffers: [{ _updateID: 0 }] }, filters: [f] }), child = node(); S.stage.children.push(node({ children: [o] })); S.QuietCanvas.install();
  const changes = { 'moved': () => o.transform._localID++, 'the view panned': () => S.stage.transform._localID++, 'hidden': () => { o.visible = false; }, 'shown': () => { o.visible = true; }, 'faded a little': () => { o.alpha = .97; },
    'tinted': () => { o.tint = 2; }, 'another picture': () => { o._texture = { baseTexture: { uid: 2, dirtyId: 0 }, _updateID: 0 }; }, 'a video\'s next frame': () => { o._texture.baseTexture.dirtyId++; }, 'a shape redrawn': () => { o._geometry.dirty++; }, 'a mesh reshaped': () => { o._geometry.buffers[0]._updateID++; },
    'something added': () => { o.children.push(child); }, 'something removed': () => { o.children.pop(); }, 'a filter switched off': () => { f.enabled = false; }, 'drawn into a texture by a module': () => { S.renderer.objectRenderer.renderingToScreen = false; S.on.prerender.forEach(p => p()); S.renderer.objectRenderer.renderingToScreen = true; }, 'the window resized': () => S.on.resize.forEach(p => p()) };
  const late = []; for (const [k, make] of Object.entries(changes)) { S.tick(40); S.tick(1); /* past the last look of all */ while (true) { const d = S.draws; S.tick(1); if (S.draws !== d) break; } S.tick(2); const d = S.draws; make(); S.tick(1); if (S.draws !== d + 1) late.push(k); S.tick(3); if (S.draws !== d + 1) late.push(k + ' (drawn again, ' + (S.draws - d) + ')'); }
  check(late.length === 0, `every kind of change is drawn on its own tick (${Object.keys(changes).length} kinds)`, late.join(', '));
  f.enabled = true; let n = 0; S.each = () => { f.uniforms.uSampler = { baseTexture: { uid: 100 + (n++ % 3), dirtyId: n, framebuffer: {} } }; f.uniforms.filterGlobals.dirtyId += 11; f.uniforms.filterGlobals.uniforms.inputSize = [n, 1]; };
  const r = S.rate(); check(r <= 4.5, 'what drawing itself changes is not taken for a change', r); S.each = null;
  const u = S.rate(() => { f.uniforms.strength += .01; }); check(u >= 28 && u <= 32, 'a shader told something new on every tick: thirty a second', u);
  const m = S.rate(() => { o.transform._localID++; }); check(m >= 59, 'moving without a stop: every tick', m); }

{ /* A scene that has been still for a while is looked at on every third tick, until somebody stirs */
  const S = await scene(); let seen = 0; const o = Object.defineProperty(node(), 'visible', { get() { seen++; return true; } }); S.stage.children.push(o); S.QuietCanvas.install();
  const changed = () => S.QuietCanvas.report().changed;
  S.tick(60); seen = 0; S.tick(300); check(seen >= 95 && seen <= 105, 'still for half a second: every third tick looks', seen + ' of 300');
  const slow = [], late = []; for (let k = 0; k < 6; k++) { S.tick(90 + k); const c = changed(); o.transform._localID++; let n = 0; while (changed() === c && n < 20) { S.tick(1); n++; } slow.push(n); }
  check(Math.max(...slow) <= 3, 'a change nobody announced is on the screen within three ticks', slow.join());
  for (let k = 0; k < 6; k++) { S.tick(90 + k); const c = changed(); S.QuietCanvas.stir(); o.transform._localID++; S.tick(1); if (changed() !== c + 1) late.push(k); }
  check(late.length === 0, 'with the mouse moving or the world changing: on its own tick', late.join());
  S.stage.children.push(node({ shader: new Fog(.1) })); const r = S.rate(); check(r >= 14 && r <= 16, 'clouds over a still scene keep their fifteen a second', r); }

{ const S = await scene(); S.stage.children.push(node({ shader: new Fog(.1) })); S.QuietCanvas.install();
  const r = S.rate(); check(r >= 14 && r <= 16, 'slow clouds: fifteen a second', r); check(Math.abs(S.time - 5000) < 80, 'and they are given all the time that passed', S.time.toFixed(0) + ' of 5000 ms'); check(Math.abs(S.ticker.deltaMS - 1000 / 60) < .001, 'the clock is left as it was'); }
{ const S = await scene(); S.stage.children.push(node({ shader: new Fog(2) })); S.QuietCanvas.install(); const r = S.rate(); check(r >= 28 && r <= 32, 'quick fog: thirty', r); }
{ const S = await scene(); S.stage.children.push(node({ shader: new Rain(.2) })); S.QuietCanvas.install(); const r = S.rate(); check(r === 60, 'rain: every tick, however low its speed is set', r); }
{ const S = await scene(); const k = node({ of: Marker, position: { x: 0, y: 0 } }), leaf = node({ position: { x: 0, y: 0 } }), cb = node({ name: 'CBTurnMarker', position: { x: 0, y: 0 }, children: [leaf] }); S.stage.children.push(k, cb); S.QuietCanvas.install(); const r = S.rate(() => { k.transform._localID++; leaf.transform._localID++; }); check(r >= 28 && r <= 32, 'a turn marker spinning, Foundry\'s or Combat Booster\'s: thirty, not sixty', r);
  const m = S.rate((i) => { cb.position.x = i; }); check(m === 60, 'and following its token: every tick', m); }
{ const S = await scene(); S.QuietCanvas.install(); canvas.tokens.placeables.push({ visible: true, ring: { effects: 2 } }); const r = S.rate(); check(r >= 28 && r <= 32, 'a token\'s ring pulsing: thirty', r); }
{ const S = await scene(); S.QuietCanvas.install(); S.QuietCanvas.on = false; const r = S.rate(); check(r === 60, 'switched off: every tick, as Foundry does', r); }
{ const S = await scene(); S.ticker.list = [[() => { S.app.render(); }, null]]; S.QuietCanvas.install(); const r = S.rate(); check(S.ticker.count === 1 && r === 60, 'the drawing driven by another module: left alone', S.ticker.count + ' listeners, ' + r); }
{ const S = await scene(); S.stage.children.push({ visible: true }); S.QuietCanvas.install(); const r = S.rate(); check(r === 60 && said.filter(x => /could not compare/.test(x)).length === 1, 'a scene it cannot compare is drawn on every tick, and said once', r + ', ' + said.length); }

console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
