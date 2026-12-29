/**
 * The pictures of an elite's look (EliteLook), painted once with the browser's
 * own 2D canvas: no file to fetch, and nothing worked out on the map's own
 * frames. All in white and grey, so that each elite's colour is put on them.
 */
export class EliteArt {

  /** Half the glow's picture, and in it the edge of the token it lies round */
  static HALF = 256;
  static R = 150;

  static SKULL = 'M50 8C26 8 12 24 12 44C12 56 18 63 27 67L29 78Q30 90 40 90L60 90Q70 90 71 78L73 67C82 63 88 56 88 44C88 24 74 8 50 8Z'
    + 'M23 48a10.5 11.5 0 1 0 21 0a10.5 11.5 0 1 0 -21 0ZM56 48a10.5 11.5 0 1 0 21 0a10.5 11.5 0 1 0 -21 0ZM50 57L43 69L57 69Z'
    + 'M40.5 78h3v12h-3ZM48.5 78h3v12h-3ZM56.5 78h3v12h-3Z';

  static #sheet(half) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2 * half;
    const g = canvas.getContext('2d');
    g.translate(half, half);
    return { canvas, g };
  }

  /** A ring of flame, open in the middle where the token is, with a skull at the top; without one, a wave of the burst */
  static glow(skull = true) {
    const { HALF, R } = this, { canvas, g } = this.#sheet(HALF);
    const round = (inner, outer, stops) => {
      const fill = g.createRadialGradient(0, 0, inner, 0, 0, outer);
      for (const [at, colour] of stops) fill.addColorStop(at, colour);
      g.fillStyle = fill;
      g.beginPath(); g.arc(0, 0, outer, 0, 2 * Math.PI); g.fill();
    };
    /* Something dark behind it: seen on a pale map as on a black one */
    round(0.8 * R, 1.62 * R, [[0, 'rgba(0,0,0,0)'], [0.25, 'rgba(0,0,0,.72)'], [0.6, 'rgba(0,0,0,.3)'], [1, 'rgba(0,0,0,0)']]);
    round(0.88 * R, 1.42 * R, [[0, 'rgba(200,200,200,0)'], [0.22, 'rgba(200,200,200,.62)'], [0.5, 'rgba(150,150,150,.26)'], [1, 'rgba(120,120,120,0)']]);
    /* Long tongues, dim, and short bright ones before them, all bent the same way: the same flames for everyone */
    const by = (i, k) => { const x = Math.sin((i + 1) * k) * 43758.5453; return x - Math.floor(x); };
    const flames = (n, shade, long, wide, solid) => {
      for (let i = 0; i < n; i++) {
        const l = R * long * (0.55 + 0.45 * by(i + n, 12.9898)), w = R * wide * (0.75 + 0.5 * by(i, 78.233)), bend = l * (0.5 + 0.3 * by(i, 39.425));
        g.save();
        g.rotate((i + 0.6 * by(i, 4.1414)) * 2 * Math.PI / n);
        const fill = g.createLinearGradient(0.97 * R, 0, R + l, 0), tone = (k, alpha) => `rgba(${[k, k, k].join()},${alpha})`;
        fill.addColorStop(0, tone(shade, solid)); fill.addColorStop(0.5, tone(shade * 0.8, solid * 0.6)); fill.addColorStop(1, tone(shade * 0.6, 0));
        g.fillStyle = fill;
        g.beginPath();
        g.moveTo(0.95 * R, -w);
        g.bezierCurveTo(R + 0.3 * l, -w, R + 0.62 * l, bend * 0.2, R + l, bend);
        g.bezierCurveTo(R + 0.5 * l, bend * 0.75, R + 0.22 * l, w * 1.1, 0.95 * R, w * 1.3);
        g.fill();
        g.restore();
      }
    };
    flames(17, 175, 0.62, 0.13, 0.85);
    flames(23, 255, 0.3, 0.075, 0.8);
    g.globalCompositeOperation = 'destination-out';
    round(0, 1.0 * R, [[0, '#000'], [0.94, '#000'], [1, 'rgba(0,0,0,0)']]);
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = '#fff'; g.lineWidth = 0.03 * R; g.shadowColor = '#fff'; g.shadowBlur = 0.1 * R;
    g.beginPath(); g.arc(0, 0, 1.0 * R, 0, 2 * Math.PI); g.stroke();
    if (!skull) return canvas;
    const r = 0.25 * R, y = -1.2 * R;
    g.shadowBlur = 0.05 * R; g.fillStyle = '#1d1d1d'; g.lineWidth = 0.035 * R;
    g.beginPath(); g.arc(0, y, r, 0, 2 * Math.PI); g.fill(); g.stroke();
    g.shadowBlur = 0;
    this.#skull(g, 0, y, 0.72 * r);
    return canvas;
  }

  static #skull(g, x, y, half) {
    g.save();
    g.translate(x - half, y - half); g.scale(half / 50, half / 50);
    g.fillStyle = '#fff'; g.fill(new Path2D(this.SKULL), 'evenodd');
    g.restore();
  }

  /** The skull that rises from a token as it turns */
  static skull() {
    const { canvas, g } = this.#sheet(128);
    g.shadowColor = 'rgba(0,0,0,.9)'; g.shadowBlur = 16;
    this.#skull(g, 0, 0, 98);
    g.shadowBlur = 5;
    this.#skull(g, 0, 0, 98);
    return canvas;
  }

  /** A spark, and large the flash */
  static spark() {
    const { canvas, g } = this.#sheet(32), fill = g.createRadialGradient(0, 0, 0, 0, 0, 32);
    fill.addColorStop(0, '#fff'); fill.addColorStop(0.3, 'rgba(255,255,255,.75)'); fill.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = fill; g.fillRect(-32, -32, 64, 64);
    return canvas;
  }
}
