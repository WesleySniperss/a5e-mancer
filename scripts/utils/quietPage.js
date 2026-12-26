/**
 * Endless little animations moved in small steps, not at the screen's full rate.
 *
 * With the map standing still the browser was still putting the whole page
 * together 144 times a second, on this account alone: the pause icon turning
 * once in twenty seconds, or the heart beating beside a dying character's death
 * saves (Firefox, 2026-12-26: its graphics process 84% of a core with one of
 * them on the page, 5% with none; the graphics card 14 W and 7.5 W).
 *
 * They stay, with the same keyframes and the same pace. Only the progress is
 * cut into steps: fifteen a second for the slow ones, thirty for the quick. An
 * animation that ends by itself is left as it is.
 */
export class QuietPage {
  static SLOW = 15;
  static QUICK = 30;
  static LONG = 4000;     // from this many milliseconds a turn is slow

  static #on = false;
  static #done = new WeakMap();   // animation -> the easing it came with

  static set on(value) {
    if (value === this.#on) return;
    this.#on = value;
    if (value) {
      document.addEventListener('animationstart', this.#started, true);
      for (const a of document.getAnimations()) this.#calm(a);
    } else {
      document.removeEventListener('animationstart', this.#started, true);
      for (const a of document.getAnimations()) if (this.#done.has(a)) { a.effect?.updateTiming({ easing: this.#done.get(a) }); this.#done.delete(a); }
    }
  }
  static get on() { return this.#on; }

  static #started = (event) => {
    const el = event.target;
    if (!el?.getAnimations) return;
    /* the one on ::before or ::after belongs to the element too */
    for (const a of el.getAnimations({ subtree: Boolean(event.pseudoElement) })) if (a.animationName === event.animationName) this.#calm(a);
  };

  static #calm(a) {
    if (!a.animationName || this.#done.has(a) || !a.effect) return;
    const t = a.effect.getTiming(), ms = Number(t.duration);
    if (t.iterations !== Infinity || !(ms > 0) || t.easing !== 'linear') return;
    this.#done.set(a, t.easing);
    a.effect.updateTiming({ easing: `steps(${Math.max(2, Math.round(ms / 1000 * (ms >= this.LONG ? this.SLOW : this.QUICK)))})` });
  }
}
