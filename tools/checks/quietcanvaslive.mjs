/* The map drawn when it has changed, in real Foundry with the canvas on
 * (scripts/utils/quietCanvas.js, 2026-12-26). quietcanvas.mjs has the logic;
 * this has everything that moves on a real map.
 *
 * For each thing that happens - a token walking, a ping, the view gliding, a
 * drawing, a light burning, the turn marker, floating numbers, rain, clouds, a
 * video, an effect of Sequencer's - it counts the drawings, and at the ticks
 * that were skipped draws after all, with the clock held still, and compares
 * with the screen pixel by pixel: a difference is a change that was missed.
 * What it makes on the map it deletes. This browser's setting is put back.
 *
 *   node tools/checks/quietcanvaslive.mjs --url <a copy's url> --user <a GM's user id>
 */
import { openBrowser } from './lib/cdp.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('url', 'http://localhost:30011'), USER = arg('user', null);
let failures = 0, passes = 0;
const check = (ok, label, detail = '') => { ok ? passes++ : failures++; console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${detail && !ok ? ': ' + detail : ''}`); };

const b = await openBrowser({ port: 9483, width: 1300, height: 800, gpu: true });
try {
  await b.send('Page.navigate', { url: `${BASE}/join` }); await b.sleep(2500);
  await b.evaluate(`fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'join', userid: ${JSON.stringify(USER)}, userId: ${JSON.stringify(USER)}, password: '' }) }).then(r => r.status)`);
  await b.evaluate("localStorage.setItem('core.noCanvas', 'false')");
  await b.send('Page.navigate', { url: `${BASE}/game` });
  let ready = false;
  for (let i = 0; i < 200 && !ready; i++) { await b.sleep(700); try { ready = await b.evaluate('!!(window.game?.ready && globalThis.a5eMancer && canvas?.ready)'); } catch { /* loading */ } }
  if (!ready) throw new Error('the world never came up');
  console.log(await b.evaluate("'a5e ' + game.system.version + ', a5e-mancer ' + game.modules.get('a5e-mancer').version + ', ' + canvas.scene.name + ' ' + canvas.app.renderer.width + 'x' + canvas.app.renderer.height + ', ' + game.modules.filter(m => m.active).length + ' modules'"));

  const r = await b.evaluate(`(async () => {
    const nap = (ms) => new Promise(r => setTimeout(r, ms));
    const { QuietCanvas: Q } = await import('/modules/a5e-mancer/scripts/utils/quietCanvas.js');
    const out = { was: game.settings.get('a5e-mancer', 'quietCanvas'), cases: {} };
    for (const w of [...foundry.applications.instances.values()]) if (w.hasFrame) await w.close({ animate: false }).catch(() => {});
    if (game.paused) game.togglePause(false, { broadcast: true });
    const app = canvas.app, R = app.renderer, gl = R.gl, W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, A = new Uint32Array(W * H), B = new Uint32Array(W * H);
    const read = (x) => { R.framebuffer.bind(null); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(x.buffer)); };
    let draws = 0, seen = 0, have = false, n = 0, looked = 0, missed = 0, late = 0, every = 2; const LATE = (Q.CALM ?? 1) - 1; R.on('postrender', () => { if (R.objectRenderer.renderingToScreen) draws++; });
    /* Only a tick with a drawing has the picture in the buffer: the browser empties it after showing it */
    const probe = () => { if (draws !== seen) { seen = draws; read(A); have = true; late = 0; return; } if (!have || (!late && ++n % every)) return; looked++;
      const d = app.ticker.deltaMS; app.ticker.deltaMS = 0; PIXI.Application.prototype.render.call(app); app.ticker.deltaMS = d; seen = draws; read(B); let c = 0; for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) c++; /* a still scene is looked at on every third tick: two ticks late is as it should be */ if (c <= 40) late = 0; else if (++late > LATE) { missed++; (out.where ??= []).push(now + ': ' + c + ' pixels'); } };
    let now = ''; const run = async (name, ms, make, { compare = true, before } = {}) => { let undo; now = name; try { undo = await before?.(); await nap(before ? 700 : 100); have = false; seen = draws; looked = missed = 0; if (compare) app.ticker.add(probe, null, PIXI.UPDATE_PRIORITY.LOW - 1); Q.reset(); const e = make?.(); await nap(ms); const q = Q.report(); app.ticker.remove(probe, null); await e; out.cases[name] = { ...q, looked, missed }; } catch (err) { app.ticker.remove(probe, null); out.cases[name] = { error: String(err?.message ?? err) }; } try { await undo?.(); } catch {} await nap(350); };
    const S = canvas.scene, D = canvas.dimensions, g = D.size, cx = canvas.stage.pivot.x, cy = canvas.stage.pivot.y;
    const actor = game.actors.find(a => a.type === 'character');
    const [tok] = await S.createEmbeddedDocuments('Token', [{ ...(await actor.getTokenDocument({ x: Math.round(cx / g) * g, y: Math.round(cy / g) * g })).toObject(), actorLink: true }]); await nap(1500);

    await run('still', 3000);
    out.lookMs = Q.report().lookMs;
    await run('token walks', 2000, () => tok.update({ x: tok.x + 4 * g }));
    await run('token selected', 700, async () => { canvas.tokens.releaseAll(); await nap(200); tok.object.control(); });
    await run('ping', 1500, () => canvas.ping({ x: cx, y: cy }));
    await run('view glides', 1200, () => canvas.animatePan({ x: cx + 200, y: cy + 100, scale: canvas.stage.scale.x * 1.2, duration: 900 }));
    await run('floating number', 2000, () => { canvas.interface.createScrollingText(tok.object.center, '-7', { duration: 1500 }); });
    await run('drawing appears', 800, async () => { const [d] = await S.createEmbeddedDocuments('Drawing', [{ shape: { type: 'r', width: 2 * g, height: g }, x: cx, y: cy, strokeWidth: 8, fillType: 1, fillColor: '#ff0000' }]); await nap(400); await d.delete(); });
    await run('condition icon', 1500, async () => { await actor.toggleStatusEffect('prone', { active: true }); await nap(600); await actor.toggleStatusEffect('prone', { active: false }); });
    await run('hit points', 1200, async () => { const hp = actor.system.attributes.hp.value; await actor.update({ 'system.attributes.hp.value': Math.max(1, hp - 1) }); await nap(400); await actor.update({ 'system.attributes.hp.value': hp }); });
    await run('torch burning', 2500, null, { compare: false, before: async () => { const [l] = await S.createEmbeddedDocuments('AmbientLight', [{ x: cx, y: cy, config: { dim: 20, bright: 10, animation: { type: 'torch', speed: 5, intensity: 5 } } }]); return () => l.delete(); } });
    await run('turn marker', 2500, null, { compare: false, before: async () => { const c = await Combat.create({ scene: S.id, active: true }); await c.createEmbeddedDocuments('Combatant', [{ tokenId: tok.id, sceneId: S.id, initiative: 10 }]); await c.startCombat(); return () => c.delete(); } });
    const weather = (id) => ({ compare: false, before: async () => { canvas.weather.initializeEffects(CONFIG.weatherEffects[id]); return () => canvas.weather.initializeEffects(null); } });
    if (CONFIG.weatherEffects.partlyCloudy) await run('clouds', 2500, null, weather('partlyCloudy'));
    await run('rain', 2500, null, weather('rain'));
    await run('video', 2500, null, { compare: false, before: async () => { const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), x = c.getContext('2d'), rec = new MediaRecorder(c.captureStream(24)), parts = []; rec.ondataavailable = e => parts.push(e.data); rec.start(); const t0 = performance.now(); while (performance.now() - t0 < 1200) { x.fillStyle = 'hsl(' + Math.random() * 360 + ' 90% 50%)'; x.fillRect(0, 0, 64, 64); await nap(40); } rec.stop(); await new Promise(r => { rec.onstop = r; }); const v = Object.assign(document.createElement('video'), { src: URL.createObjectURL(new Blob(parts)), muted: true, loop: true }); await v.play(); const s = canvas.interface.addChild(new PIXI.Sprite(PIXI.Texture.from(v))); s.position.set(cx, cy); return () => { v.pause(); s.destroy(); }; } });
    if (globalThis.Sequence) await run('Sequencer effect', 1800, () => { new Sequence().effect().file('icons/svg/sun.svg').atLocation(tok.object).size(g * 2).fadeIn(300).rotateIn(180, 800).fadeOut(300).duration(1500).play(); });
    /* The page around the map: an endless animation is cut into steps, one that ends is not */
    { const st = document.head.appendChild(document.createElement('style')); st.textContent = '@keyframes amqa { to { transform: translateX(300px); } } .amq1 { animation: amqa 6s linear infinite; } .amq2 { animation: amqa 2s ease infinite; } .amq3 { animation: amqa 6s linear 1; } .amq4::after { content: ""; animation: amqa 6s linear infinite; }';
      const box = document.body.appendChild(document.createElement('div')); box.innerHTML = '<i class="amq1"></i><i class="amq2"></i><i class="amq3"></i><i class="amq4"></i>'; await nap(700);
      const ease = () => [...box.children].map(e => e.getAnimations({ subtree: true })[0]?.effect.getTiming().easing), at = box.children[0].getAnimations()[0]; const p0 = at.effect.getComputedTiming().progress, t0 = at.currentTime; await nap(600);
      out.page = { ease: ease(), pace: (at.effect.getComputedTiming().progress - p0) / ((at.currentTime - t0) / 6000) }; await game.settings.set('a5e-mancer', 'quietCanvas', false); await nap(300); out.page.off = ease(); await game.settings.set('a5e-mancer', 'quietCanvas', true); await nap(300); box.remove(); st.remove(); }
    await run('still again', 2500);
    await game.settings.set('a5e-mancer', 'quietCanvas', false); await nap(200); await run('switched off', 1500, null, { compare: false }); await game.settings.set('a5e-mancer', 'quietCanvas', out.was);
    /* For the drag below: a token in the middle, and the same watch for missed changes */
    const sr = D.sceneRect, busy = new Set(S.tokens.filter(t => t !== tok).map(t => Math.round(t.x / g) + ',' + Math.round(t.y / g)));
    const free = (i, j) => { for (let p = -1; p < 5; p++) for (let q = -1; q < 3; q++) if (busy.has((i + p) + ',' + (j + q))) return false; return true; };
    find: for (let i = 3; i < 20; i++) for (let j = 3; j < 20; j++) { const X = Math.round(sr.x / g) + i, Y = Math.round(sr.y / g) + j; if (free(X, Y)) { await tok.update({ x: X * g, y: Y * g }, { animate: false, teleport: true }); break find; } }
    canvas.tokens.activate(); canvas.tokens.releaseAll(); await nap(500); ui.notifications.clear(); canvas.pan({ x: tok.object.center.x, y: tok.object.center.y, scale: .6 }); await nap(500);
    globalThis.__drag = { start() { have = false; seen = draws; looked = missed = 0; now = 'dragging'; every = 1; app.ticker.add(probe, null, PIXI.UPDATE_PRIORITY.LOW - 1); Q.reset(); const p = canvas.clientCoordinatesFromCanvas(tok.object.center), q = canvas.clientCoordinatesFromCanvas({ x: tok.object.center.x + 3 * g, y: tok.object.center.y + g }); return { x: p.x, y: p.y, X: q.x, Y: q.y, from: tok.x }; },
      look() { return { previews: canvas.tokens.preview.children.length }; },
      async end() { await nap(900); const e = Q.report(); app.ticker.remove(probe, null); const o = { ...e, looked, missed, moved: tok.x, where: out.where }; await tok.delete(); return o; } };
    return out;
  })()`);
  /* The mouse itself: a token dragged, with its ruler */
  const m = await b.evaluate('__drag.start()'), mouse = (type, x, y, buttons) => b.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
  const over = async () => { for (let i = 4; i >= 0; i--) { await mouse('mouseMoved', m.x - 2 * i, m.y, 0); await b.sleep(40); } };
  // A click first: the first press on a token after a load can take the page 0.7 s, and a drag begun in it is lost, with this drawing or without
  await over(); const t0 = Date.now(); await mouse('mousePressed', m.x, m.y, 1); console.log(`        the first press was answered in ${Date.now() - t0} ms`); await mouse('mouseReleased', m.x, m.y, 0); await b.sleep(1200);
  await over(); await mouse('mousePressed', m.x, m.y, 1); await b.sleep(150);
  for (let i = 1; i <= 30; i++) { await mouse('mouseMoved', m.x + (m.X - m.x) * i / 30, m.y + (m.Y - m.y) * i / 30, 1); await b.sleep(20); }
  const held = await b.evaluate('__drag.look()'); await b.sleep(300); await mouse('mouseReleased', m.X, m.Y, 0);
  const drag = await b.evaluate('__drag.end()'); r.cases['dragged by mouse'] = drag; r.where = drag.where;
  for (const [k, c] of Object.entries(r.cases)) console.log(`        ${k.padEnd(18)} ${c.error ?? `${String(c.drawnPerSecond).padStart(5)} drawings a second of ${c.ticksPerSecond}, changed ${c.changed}, steady ${c.steady}, idle ${c.idle}, a look ${c.lookMs} ms; skipped ones tried ${c.looked}, missed ${c.missed}`}`);
  const c = r.cases, per = (k) => c[k]?.drawnPerSecond ?? -1;
  check(Object.values(c).every(x => !x.error), 'every case ran', Object.entries(c).filter(([, x]) => x.error).map(([k, x]) => k + ': ' + x.error).join('; '));
  check(per('still') <= 8 && per('still again') <= 8, 'a map that stands still is hardly drawn', per('still') + ', ' + per('still again'));
  if (r.where) console.log('        ' + r.where.join('; '));
  const missed = Object.entries(c).filter(([, x]) => x.missed).map(([k, x]) => `${k} ${x.missed} of ${x.looked}`);
  check(missed.length === 0, 'no change was missed', missed.join(', '));
  check(per('torch burning') >= 24 && per('torch burning') <= 36, 'animated light: about thirty', per('torch burning'));
  check(per('turn marker') >= 24 && per('turn marker') <= 36, 'the turn marker: about thirty', per('turn marker'));
  if (c.clouds) check(per('clouds') >= 13 && per('clouds') <= 18, 'slow clouds: about fifteen', per('clouds'));
  check(per('rain') >= 45, 'rain: every tick', per('rain'));
  check(per('video') >= 10 && per('video') <= 40, 'a video is drawn at its own pace', per('video'));
  if (c['Sequencer effect']) check(c['Sequencer effect'].changed >= 40, "Sequencer's effect is drawn as it moves", c['Sequencer effect'].changed);
  check(c['token walks'].changed >= 25, 'a walking token is drawn as it walks', c['token walks'].changed);
  check(per('switched off') >= 0.95 * c['switched off'].ticksPerSecond, 'switched off: every tick', per('switched off'));
  check(held.previews > 0 && drag.moved !== m.from && drag.changed >= 25, 'a token dragged by the mouse is drawn as it goes', JSON.stringify([held, m.from, drag.moved, drag.changed]));
  check(/^steps\(90/.test(r.page.ease[0]) && /^steps\(60/.test(r.page.ease[1]) && r.page.ease[2] === 'linear' && /^steps\(90/.test(r.page.ease[3]), 'endless animations of the page go in steps, one that ends does not', JSON.stringify(r.page.ease));
  check(Math.abs(r.page.pace - 1) < .2, 'at the pace they had', r.page.pace);
  check(r.page.off.every(x => x === 'linear'), 'switched off: as they came', JSON.stringify(r.page.off));
  const errors = b.console.filter(m => /a5e.?mancer|quietCanvas/i.test(m) && /^\[(error|exception)\]/.test(m));
  check(errors.length === 0, 'no errors of the module', errors.slice(0, 3).join(' | '));
} catch (err) { failures++; console.log('  FAIL  ' + err.message); }
await b.close();
console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
