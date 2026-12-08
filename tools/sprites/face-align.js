'use strict';
/* Slopitaire portrait aligner: rewrites every faceStyle in js/cast/characters/*.js so the round face icons put the
 * eyes in the same spot at the same head size, for the idle sprite and the hover wink alike.
 *
 * ANCHORS holds the hand-read pixel positions on each corner_normal.webp. The wink sprite is cropped and posed
 * separately, so its eye position and scale are found by matching its pixels against the normal sprite.
 *
 * Usage: npx electron tools/sprites/face-align.js   (check sheet: tmp/face_align.png)
 * A new skin needs one ANCHORS row: [leftEyeX, leftEyeY, rightEyeX, rightEyeY, chinY].
 */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');
const EYE_Y = 0.53; // eye line, as a fraction of the icon
const HEAD = 0.31; // eye line to chin, as a fraction of the icon

const ANCHORS = {
  ayame: {
    default: [252, 228, 355, 228, 346], casual: [307, 265, 445, 262, 405],
    beach: [287, 366, 409, 362, 496], christmas: [308, 265, 444, 262, 402],
  },
  joel: {
    default: [232, 230, 328, 230, 352], casual: [213, 245, 312, 243, 383],
    beach: [516, 246, 616, 243, 382], christmas: [208, 250, 307, 247, 386],
  },
  kaede: {
    default: [212, 225, 312, 224, 342], casual: [324, 250, 447, 250, 383],
    beach: [340, 285, 457, 285, 413], christmas: [328, 247, 449, 247, 383],
  },
  kira: {
    default: [240, 226, 338, 226, 340], casual: [383, 272, 516, 265, 408],
    beach: [507, 273, 636, 267, 410], christmas: [250, 330, 379, 323, 460],
  },
  mio: {
    default: [250, 218, 358, 214, 343], casual: [222, 218, 332, 214, 343],
    beach: [240, 244, 344, 244, 362], christmas: [248, 220, 356, 216, 342],
  },
  rin: {
    default: [278, 262, 380, 248, 372], casual: [286, 252, 384, 245, 366],
    beach: [497, 413, 597, 411, 520], christmas: [370, 305, 493, 302, 436],
  },
  sakura: {
    default: [360, 215, 460, 215, 332], casual: [358, 212, 462, 210, 325],
    beach: [443, 260, 577, 255, 405], christmas: [438, 310, 570, 305, 445],
  },
  serhan: {
    default: [251, 192, 338, 190, 340], casual: [250, 192, 337, 190, 340],
    beach: [255, 192, 342, 190, 338], christmas: [253, 195, 339, 193, 342],
  },
  yuki: {
    default: [267, 213, 373, 213, 338], casual: [267, 213, 373, 213, 338],
    beach: [265, 207, 376, 206, 339], christmas: [267, 212, 373, 212, 338],
  },
};

// Runs in the hidden window. Finds where the normal sprite's eye midpoint `e` landed in the wink sprite, and how
// much bigger or smaller the head is there: coarse search over scale, tilt and position, then a fine pass.
const MATCH = `async (normalUrl, winkUrl, e, d) => {
  const load = async (u) => { const i = new Image(); i.src = u; await i.decode(); return i; };
  const normal = await load(normalUrl), wink = await load(winkUrl);
  const box = { x: -1.1 * d, y: -0.9 * d, w: 2.2 * d, h: 2.1 * d };
  const pixels = (w, h, draw) => {
    const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#356'; x.fillRect(0, 0, w, h);
    x.imageSmoothingQuality = 'high';
    draw(x);
    return x.getImageData(0, 0, w, h).data;
  };
  const search = (f, scales, tilts, near, radius, step) => {
    const tw = Math.round(box.w / f), th = Math.round(box.h / f);
    const tpl = pixels(tw, th, (x) => {
      x.scale(1 / f, 1 / f);
      x.drawImage(normal, -(e[0] + box.x), -(e[1] + box.y));
    });
    let best = { score: Infinity };
    for (const s of scales) for (const a of tilts) {
      const k = 1 / (s * f), cos = Math.cos(a) * k, sin = Math.sin(a) * k;
      // wink pixel -> normal-sized search canvas
      const map = (px, py) => [cos * px + sin * py, -sin * px + cos * py];
      const pts = [map(0, 0), map(wink.width, 0), map(0, wink.height * 0.7), map(wink.width, wink.height * 0.7)];
      const minX = Math.min(...pts.map((p) => p[0])), minY = Math.min(...pts.map((p) => p[1]));
      const W = Math.ceil(Math.max(...pts.map((p) => p[0])) - minX), H = Math.ceil(Math.max(...pts.map((p) => p[1])) - minY);
      const img = pixels(W, H, (x) => {
        x.setTransform(cos, -sin, sin, cos, -minX, -minY);
        x.drawImage(wink, 0, 0);
      });
      let x0 = 0, x1 = W - tw, y0 = 0, y1 = H - th;
      if (near) {
        const [mx, my] = map(near[0], near[1]);
        const cx = Math.round(mx - minX + box.x / f), cy = Math.round(my - minY + box.y / f);
        x0 = Math.max(0, cx - radius); x1 = Math.min(x1, cx + radius);
        y0 = Math.max(0, cy - radius); y1 = Math.min(y1, cy + radius);
      }
      for (let oy = y0; oy <= y1; oy++) for (let ox = x0; ox <= x1; ox++) {
        let sum = 0, n = 0;
        const limit = best.score;
        for (let ty = 0; ty < th; ty += step) {
          for (let tx = 0; tx < tw; tx += step) {
            const t = (ty * tw + tx) * 4, i = ((oy + ty) * W + ox + tx) * 4;
            sum += Math.abs(tpl[t] - img[i]) + Math.abs(tpl[t + 1] - img[i + 1]) + Math.abs(tpl[t + 2] - img[i + 2]);
            n++;
          }
          if (sum > limit * Math.ceil(tw / step) * Math.ceil(th / step)) { n = 0; break; }
        }
        if (!n || sum / n >= best.score) continue;
        const u = ox - box.x / f + minX, v = oy - box.y / f + minY;
        const det = cos * cos + sin * sin;
        best = { score: sum / n, s, a, x: (cos * u - sin * v) / det, y: (sin * u + cos * v) / det };
      }
    }
    return best;
  };
  const range = (from, to, by) => Array.from({ length: Math.round((to - from) / by) + 1 }, (_, i) => from + i * by);
  const deg = Math.PI / 180;
  const c = search(8, range(0.72, 1.35, 0.035), range(-12, 12, 3).map((v) => v * deg), null, 0, 1);
  const m = search(2, range(c.s - 0.03, c.s + 0.03, 0.01), range(-3, 3, 1).map((v) => c.a + v * deg), [c.x, c.y], 8, 3);
  return { x: m.x, y: m.y, s: m.s, tilt: m.a / deg, score: m.score,
    normal: [normal.width, normal.height], wink: [wink.width, wink.height] };
}`;

const SHEET = `async (rows) => {
  const S = 120, c = document.createElement('canvas');
  c.width = 4 * (S * 3 + 24); c.height = Math.ceil(rows.length / 4) * (S + 22);
  const x = c.getContext('2d');
  x.fillStyle = '#101c26'; x.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], ox = (i % 4) * (S * 3 + 24), oy = Math.floor(i / 4) * (S + 22);
    x.fillStyle = '#fff'; x.font = '12px monospace'; x.fillText(r.label, ox + 4, oy + 14);
    const imgs = [];
    for (const u of r.urls) { const im = new Image(); im.src = u; await im.decode(); imgs.push(im); }
    // idle, wink, then both overlaid to show any drift
    for (const [col, layers] of [[0, [0]], [1, [1]], [2, [0, 1]]]) {
      const cx = ox + col * (S + 4);
      x.save(); x.beginPath(); x.arc(cx + S / 2, oy + 18 + S / 2, S / 2, 0, 7); x.fillStyle = '#356'; x.fill(); x.clip();
      layers.forEach((n, j) => {
        const [fw, fl, ft] = r.css[n];
        x.globalAlpha = j ? 0.5 : 1;
        const w = S * fw / 100;
        x.drawImage(imgs[n], cx + S * fl / 100, oy + 18 + S * ft / 100, w, w * imgs[n].height / imgs[n].width);
      });
      x.restore();
    }
  }
  return c.toDataURL('image/png');
}`;

const pct = (v) => `${+v.toFixed(1)}%`;

// Size and offset (percent of the icon) that put image point (ex, ey) at the shared anchor.
function place(ex, ey, headPx, [w, h]) {
  const k = (HEAD / headPx) * 100;
  return { box: [w * k, 50 - ex * k, EYE_Y * 100 - ey * k], origin: `${pct((ex / w) * 100)} ${pct((ey / h) * 100)}` };
}

function writeStyles(girl, styles) {
  const file = path.join(ROOT, 'js', 'cast', 'characters', `${girl}.js`);
  let skin = 'default';
  const out = fs.readFileSync(file, 'utf8').split('\n').map((line) => {
    const head = /^ {6}(\w+): \{\r?$/.exec(line);
    if (head && styles[head[1]]) skin = head[1];
    if (/^ {4}faceStyle:/.test(line)) skin = 'default';
    return line.replace(/(faceStyle: ')[^']*(')/, (_, a, b) => a + styles[skin] + b);
  });
  fs.writeFileSync(file, out.join('\n'));
}

app.disableHardwareAcceleration();
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'slop-face-')));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { webSecurity: false, backgroundThrottling: false } });
  fs.mkdirSync(path.join(ROOT, 'tmp'), { recursive: true });
  const blank = path.join(ROOT, 'tmp', 'face_align.html');
  fs.writeFileSync(blank, '<!doctype html><body></body>');
  await win.loadFile(blank);
  const run = (fn, ...args) => win.webContents.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`);

  const rows = [];
  for (const [girl, skins] of Object.entries(ANCHORS)) {
    // eye spacing tracks head scale between outfits; the chin ratio evens out differences between characters
    const dist = ([lx, ly, rx, ry]) => Math.hypot(rx - lx, ry - ly);
    const ratios = Object.values(skins).map((a) => (a[4] - (a[1] + a[3]) / 2) / dist(a));
    const ratio = ratios.reduce((p, q) => p + q) / ratios.length;
    const styles = {};
    for (const [skin, a] of Object.entries(skins)) {
      const urls = ['normal', 'wink'].map((m) => pathToFileURL(path.join(ROOT, 'images', girl, skin, `corner_${m}.webp`)).href);
      const e = [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2];
      const d = dist(a);
      const m = await run(MATCH, urls[0], urls[1], e, d);
      const idle = place(e[0], e[1], ratio * d, m.normal);
      const wink = place(m.x, m.y, ratio * d * m.s, m.wink);
      styles[skin] = `--fw:${pct(idle.box[0])};--fl:${pct(idle.box[1])};--ft:${pct(idle.box[2])};--fo:${idle.origin};` +
        `--wfw:${pct(wink.box[0])};--wfl:${pct(wink.box[1])};--wft:${pct(wink.box[2])};--wfo:${wink.origin}`;
      rows.push({ label: `${girl} ${skin}`, urls, css: [idle.box, wink.box] });
      console.log(`${girl.padEnd(7)} ${skin.padEnd(10)} wink scale ${m.s.toFixed(2)} tilt ${m.tilt.toFixed(0)} diff ${m.score.toFixed(1)}`);
    }
    writeStyles(girl, styles);
  }
  const sheet = await run(SHEET, rows);
  fs.writeFileSync(path.join(ROOT, 'tmp', 'face_align.png'), Buffer.from(sheet.split(',')[1], 'base64'));
  app.quit();
}).catch((err) => {
  console.error(err);
  app.exit(1);
});
