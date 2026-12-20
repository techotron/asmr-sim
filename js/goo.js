// Goo simulation: a thick, glossy stable-fluid solver with advected pigment,
// per-pixel height-field lighting, bubbles, glitter and texture finishes.

import {
  TAU,
  clamp,
  lerp,
  rand,
  hexToRgb,
  mixRgb,
  smoothstep,
} from './util.js';

const TARGET_CELLS = 47000;
const MAX_DENSITY = 3.2;
const MAX_BUBBLES = 100;
const MAX_GLITTER = 520;

const TEXTURE_PARAMS = {
  gloss: { ambient: 0.68, diffuse: 0.46, specAmt: 0.95, shininess: 46, lo: 0.05, hi: 0.34, heightK: 15, pearl: 0, grain: 0.0 },
  matte: { ambient: 0.79, diffuse: 0.36, specAmt: 0.18, shininess: 9, lo: 0.05, hi: 0.42, heightK: 11, pearl: 0, grain: 0.055 },
  pearl: { ambient: 0.74, diffuse: 0.42, specAmt: 0.62, shininess: 30, lo: 0.05, hi: 0.36, heightK: 14, pearl: 0.62, grain: 0.0 },
  glitter: { ambient: 0.7, diffuse: 0.44, specAmt: 1.0, shininess: 54, lo: 0.05, hi: 0.34, heightK: 16, pearl: 0, grain: 0.0 },
};

export class GooSim {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.low = document.createElement('canvas');
    this.lctx = this.low.getContext('2d');
    this.opts = opts;
    this.ready = false;
    this.theme = opts.theme || 'light';
    this.color = opts.color || { id: 'lagoon', color: '#17c3bf', accent: '#8ff2df' };
    this.texture = opts.texture || 'gloss';
    this.viscosity = opts.viscosity ?? 0.66;
    this.tool = opts.tool || { id: 'finger', radius: 0.95 };
    this.size = opts.size ?? 78;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.W = 0;
    this.H = 0;
    this.n = 0;
    this.time = 0;
    this.bubbles = [];
    this.glitters = [];
    this.probes = [];
    this._acc = { drop: 0, bubble: 0, glitter: 0 };
    this.pointer = { down: false, x: 0, y: 0, lastT: 0, moved: false };
    this.u = this.v = this.u0 = this.v0 = null;
    this.dens = this.dens0 = null;
    this.r = this.g = this.b = null;
    this.r0 = this.g0 = this.b0 = null;
    this.p = this.div = null;
    this.imageData = null;
  }

  // ---------------------------------------------------------------- settings

  setTheme(theme) {
    this.theme = theme;
  }

  setPalette(color) {
    this.color = color;
    if (!this.ready) return;
    const t = hexToRgb(color.color).map((v) => v / 255);
    const { dens, r, g, b, n } = this;
    for (let i = 0; i < n; i++) {
      const d = dens[i];
      if (d < 0.004) continue;
      let cr = clamp(r[i] / d, 0, 1);
      let cg = clamp(g[i] / d, 0, 1);
      let cb = clamp(b[i] / d, 0, 1);
      cr = lerp(cr, t[0], 0.78);
      cg = lerp(cg, t[1], 0.78);
      cb = lerp(cb, t[2], 0.78);
      r[i] = cr * d;
      g[i] = cg * d;
      b[i] = cb * d;
    }
  }

  setTexture(texture) {
    this.texture = TEXTURE_PARAMS[texture] ? texture : 'gloss';
  }

  setViscosity(v) {
    this.viscosity = clamp(Number(v) || 0, 0, 1);
  }

  setTool(tool) {
    this.tool = tool;
  }

  setSize(size) {
    this.size = clamp(Number(size) || 60, 16, 160);
  }

  // ------------------------------------------------------------------ sizing

  resize(w, h, dpr = 1) {
    if (!(w > 10 && h > 10)) return;
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (this.canvas.width === pw && this.canvas.height === ph && this.w === w && this.h === h) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = pw;
    this.canvas.height = ph;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const aspect = w / h;
    const W = clamp(Math.round(Math.sqrt(TARGET_CELLS * aspect)), 96, 300);
    const H = clamp(Math.round(Math.sqrt(TARGET_CELLS / aspect)), 72, 360);
    if (W !== this.W || H !== this.H || !this.ready) {
      this.W = W;
      this.H = H;
      this.n = W * H;
      this.low.width = W;
      this.low.height = H;
      this.allocate();
      this.ready = true;
      this.reset();
    }
  }

  allocate() {
    const n = this.n;
    this.u = new Float32Array(n);
    this.v = new Float32Array(n);
    this.u0 = new Float32Array(n);
    this.v0 = new Float32Array(n);
    this.dens = new Float32Array(n);
    this.dens0 = new Float32Array(n);
    this.r = new Float32Array(n);
    this.g = new Float32Array(n);
    this.b = new Float32Array(n);
    this.r0 = new Float32Array(n);
    this.g0 = new Float32Array(n);
    this.b0 = new Float32Array(n);
    this.p = new Float32Array(n);
    this.div = new Float32Array(n);
    this.imageData = this.lctx.createImageData(this.W, this.H);
  }

  reset() {
    if (!this.ready) return;
    this.u.fill(0);
    this.v.fill(0);
    this.dens.fill(0);
    this.r.fill(0);
    this.g.fill(0);
    this.b.fill(0);
    this.bubbles = [];
    this.glitters = [];
    this._acc = { drop: 0, bubble: 0, glitter: 0 };
    this.time = 0;
    this.makeProbes();
    this.seed();
  }

  makeProbes() {
    const { W, H } = this;
    const count = Math.round((W * H) / 165);
    this.probes = [];
    for (let i = 0; i < count; i++) {
      this.probes.push({
        x: rand(1, W - 1),
        y: rand(1, H - 1),
        phase: rand(0, TAU),
        speed: rand(2.2, 5.2),
        size: rand(0.9, 2.1),
        tone: Math.floor(rand(0, 3)),
      });
    }
  }

  seed() {
    const { W, H, w, h } = this;
    const base = hexToRgb(this.color.color).map((v) => v / 255);
    const accent = hexToRgb(this.color.accent).map((v) => v / 255);
    const blend = mixRgb(base, accent, 0.5);
    const cols = [base, accent, blend];
    const minDim = Math.min(w, h);

    // A few overlapping puddles in related tones; swirls get folded in below.
    const blobs = [
      [0.35, 0.5, 0.215, 1.7, 0, 1.0],
      [0.57, 0.42, 0.17, 1.55, 1, -0.9],
      [0.62, 0.62, 0.16, 1.45, 2, 0.8],
      [0.46, 0.68, 0.12, 1.35, 0, -0.7],
      [0.25, 0.31, 0.08, 1.25, 1, 0.7],
      [0.74, 0.33, 0.06, 1.2, 2, -0.5],
    ];
    for (const [bx, by, br, amount, ci, swirl] of blobs) {
      const px = (bx + rand(-0.018, 0.018)) * w;
      const py = (by + rand(-0.018, 0.018)) * h;
      const radiusPx = br * minDim;
      const gx = (px / w) * W;
      const gy = (py / h) * H;
      const rad = (radiusPx / w) * W;
      this.splatGoo(gx, gy, rad, amount, cols[ci]);
      if (swirl !== 0) this.splatSwirl(gx, gy, rad * 0.85, swirl * 15);
    }
    // Let the puddles settle and fold their colours together.
    for (let i = 0; i < 26; i++) this.step(1 / 60);
  }

  // --------------------------------------------------------------- pointer

  pointerDown(x, y, t = performance.now()) {
    if (!this.ready) return;
    const pt = this.pointer;
    pt.down = true;
    pt.x = x;
    pt.y = y;
    pt.lastT = t;
    pt.moved = false;
    this._acc.drop = 0.16;
    this._acc.bubble = 0.085;
    this._acc.glitter = 0.045;
    const tool = this.tool.id;
    if (tool === 'dropper') {
      this.dropBlob(x, y);
    } else if (tool === 'bubbles') {
      this.spawnBubbles(x, y, 1);
    } else if (tool === 'glitter') {
      this.spawnGlitter(x, y, 9);
    } else if (tool === 'whisk') {
      // A quick stir even on a tap-and-hold with no drag.
      this.applyVortex(x + 1, y, this.size * this.tool.radius * 0.35, 1 / 60);
    }
  }

  pointerMove(x, y, t = performance.now()) {
    const pt = this.pointer;
    if (!pt.down) return;
    const dt = clamp((t - pt.lastT) / 1000, 0.004, 0.05);
    pt.lastT = t;
    const dx = x - pt.x;
    const dy = y - pt.y;
    pt.x = x;
    pt.y = y;
    if (Math.abs(dx) + Math.abs(dy) < 0.05) return;
    pt.moved = true;
    this.stroke(x - dx, y - dy, dx, dy, dt);
  }

  pointerUp() {
    this.pointer.down = false;
  }

  // ------------------------------------------------------------ grid helpers

  splatGoo(gx, gy, rad, amount, color) {
    const { W, H, dens, r, g, b } = this;
    const rad2 = rad * rad;
    const x0 = Math.max(0, Math.floor(gx - rad));
    const x1 = Math.min(W - 1, Math.ceil(gx + rad));
    const y0 = Math.max(0, Math.floor(gy - rad));
    const y1 = Math.min(H - 1, Math.ceil(gy + rad));
    const cr = color[0];
    const cg = color[1];
    const cb = color[2];
    for (let y = y0; y <= y1; y++) {
      const dy = y - gy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - gx;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rad2) continue;
        const fall = Math.exp(-3.1 * (d2 / rad2));
        if (fall < 0.012) continue;
        const i = y * W + x;
        const before = dens[i];
        const after = Math.min(MAX_DENSITY, before + amount * fall);
        const real = after - before;
        if (real <= 0) continue;
        dens[i] = after;
        r[i] += cr * real;
        g[i] += cg * real;
        b[i] += cb * real;
      }
    }
  }

  splatSwirl(gx, gy, rad, strength) {
    const { W, H, u, v } = this;
    const rad2 = rad * rad;
    const x0 = Math.max(1, Math.floor(gx - rad));
    const x1 = Math.min(W - 2, Math.ceil(gx + rad));
    const y0 = Math.max(1, Math.floor(gy - rad));
    const y1 = Math.min(H - 2, Math.ceil(gy + rad));
    for (let y = y0; y <= y1; y++) {
      const dy = y - gy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - gx;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rad2) continue;
        const f = 1 - d2 / rad2;
        const i = y * W + x;
        u[i] += (-dy * strength - dx * strength * 0.12) * f * f;
        v[i] += (dx * strength - dy * strength * 0.12) * f * f;
      }
    }
  }

  addVelocityAt(gx, gy, rad, vx, vy) {
    const { W, H, u, v } = this;
    const rad2 = rad * rad;
    const x0 = Math.max(1, Math.floor(gx - rad));
    const x1 = Math.min(W - 2, Math.ceil(gx + rad));
    const y0 = Math.max(1, Math.floor(gy - rad));
    const y1 = Math.min(H - 2, Math.ceil(gy + rad));
    for (let y = y0; y <= y1; y++) {
      const dy = y - gy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - gx;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rad2) continue;
        const f = 1 - d2 / rad2;
        const i = y * W + x;
        u[i] += vx * f * f;
        v[i] += vy * f * f;
      }
    }
  }

  // Blend velocity toward a target (a moving tool dragging goo along with it).
  splatVelocityTo(gx, gy, rad, tvx, tvy, rate, dt) {
    if (rad < 0.8) rad = 0.8;
    const { W, H, u, v } = this;
    const mob = lerp(1.22, 0.78, this.viscosity);
    rate *= mob;
    const rad2 = rad * rad;
    const x0 = Math.max(1, Math.floor(gx - rad));
    const x1 = Math.min(W - 2, Math.ceil(gx + rad));
    const y0 = Math.max(1, Math.floor(gy - rad));
    const y1 = Math.min(H - 2, Math.ceil(gy + rad));
    for (let y = y0; y <= y1; y++) {
      const dy = y - gy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - gx;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rad2) continue;
        const f = 1 - d2 / rad2;
        const soft = 0.4 + 0.6 * f;
        const k = 1 - Math.exp(-rate * f * dt);
        const i = y * W + x;
        u[i] += (tvx * soft - u[i]) * k;
        v[i] += (tvy * soft - v[i]) * k;
      }
    }
  }

  carve(gx, gy, rad, amount) {
    if (rad < 0.7) rad = 0.7;
    const { W, H, dens, r, g, b } = this;
    const rad2 = rad * rad;
    const x0 = Math.max(0, Math.floor(gx - rad));
    const x1 = Math.min(W - 1, Math.ceil(gx + rad));
    const y0 = Math.max(0, Math.floor(gy - rad));
    const y1 = Math.min(H - 1, Math.ceil(gy + rad));
    for (let y = y0; y <= y1; y++) {
      const dy = y - gy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - gx;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rad2) continue;
        const i = y * W + x;
        const d = dens[i];
        if (d < 0.01) continue;
        const fall = 1 - d2 / rad2;
        const nd = Math.max(0, d - amount * fall);
        if (nd < d) {
          const s = nd / d;
          dens[i] = nd;
          r[i] *= s;
          g[i] *= s;
          b[i] *= s;
        }
      }
    }
  }

  // ------------------------------------------------------------------ tools

  stroke(fromX, fromY, dx, dy, dt) {
    const { w, h, W, H } = this;
    if (!this.ready) return;
    const tool = this.tool.id;
    const rCss = this.size * this.tool.radius;
    const dist = Math.hypot(dx, dy);
    const rad = Math.max(1.5, (rCss * W) / w);

    if (tool === 'glitter') {
      const count = clamp(Math.ceil(dist / 4.5), 1, 22);
      for (let i = 0; i < count; i++) {
        const t = (i + Math.random()) / count;
        this.spawnGlitter(fromX + dx * t, fromY + dy * t, 1);
      }
      return;
    }
    if (tool === 'bubbles' || tool === 'dropper') return;

    const vgx = (dx / dt) * (W / w);
    const vgy = (dy / dt) * (H / h);
    const steps = clamp(Math.ceil(dist / Math.max(4, rCss * 0.28)), 1, 10);
    const subDt = dt / steps;
    const sdx = dx / steps;
    const sdy = dy / steps;
    const dirLen = Math.hypot(vgx, vgy) || 1;
    const ngx = -vgy / dirLen;
    const ngy = vgx / dirLen;

    for (let s = 0; s < steps; s++) {
      const cx = fromX + sdx * (s + 0.5);
      const cy = fromY + sdy * (s + 0.5);
      const gx = (cx / w) * W;
      const gy = (cy / h) * H;

      if (tool === 'finger') {
        this.splatVelocityTo(gx, gy, rad, vgx * 0.52, vgy * 0.52, 16, subDt);
      } else if (tool === 'spreader') {
        this.splatVelocityTo(gx, gy, rad, vgx * 0.66, vgy * 0.66, 17, subDt);
      } else if (tool === 'roller') {
        this.splatVelocityTo(gx, gy, rad, vgx * 0.7, vgy * 0.7, 24, subDt);
      } else if (tool === 'scraper') {
        this.splatVelocityTo(gx, gy, rad, vgx * 0.74, vgy * 0.74, 24, subDt);
        this.carve(gx, gy, rad * 0.62, Math.min(0.075, 0.018 + dirLen * 0.0045));
      } else if (tool === 'fork') {
        const spacing = rad * 0.36;
        const tineRad = Math.max(1.7, rad * 0.115);
        for (let k = -2; k <= 2; k++) {
          const tx = gx + ngx * spacing * k;
          const ty = gy + ngy * spacing * k;
          this.splatVelocityTo(tx, ty, tineRad, vgx * 0.5, vgy * 0.5, 16, subDt);
          this.carve(tx, ty, tineRad * 0.95, Math.min(0.07, 0.02 + dirLen * 0.0035));
        }
      }
    }
  }

  applyVortex(cssX, cssY, rCss, dt) {
    const { W, H, w, h, u, v } = this;
    const gx = (cssX / w) * W;
    const gy = (cssY / h) * H;
    const rad = Math.max(2, (rCss * W) / w);
    const rad2 = rad * rad;
    const strength = 680 * lerp(1.15, 0.85, this.viscosity);
    const x0 = Math.max(1, Math.floor(gx - rad));
    const x1 = Math.min(W - 2, Math.ceil(gx + rad));
    const y0 = Math.max(1, Math.floor(gy - rad));
    const y1 = Math.min(H - 2, Math.ceil(gy + rad));
    for (let y = y0; y <= y1; y++) {
      const dy = y - gy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - gx;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rad2) continue;
        const f = 1 - d2 / rad2;
        const d = Math.sqrt(d2) + 1.5;
        const tx = -dy / d;
        const ty = dx / d;
        const i = y * W + x;
        u[i] += (tx * strength - (dx / d) * strength * 0.07) * f * f * dt;
        v[i] += (ty * strength - (dy / d) * strength * 0.07) * f * f * dt;
      }
    }
  }

  dropBlob(cssX, cssY) {
    const { W, H, w, h } = this;
    const rCss = this.size * this.tool.radius * 1.2;
    const gx = (cssX / w) * W;
    const gy = (cssY / h) * H;
    const rad = Math.max(2.4, (rCss * W) / w);
    const col = hexToRgb(this.color.color).map((v) => v / 255);
    const accent = hexToRgb(this.color.accent).map((v) => v / 255);
    // A little two-tone highlight in each drop keeps things juicy.
    this.splatGoo(gx, gy, rad, 1.25, col);
    this.splatGoo(gx + rad * 0.2, gy - rad * 0.22, rad * 0.55, 0.45, accent);
    this.addVelocityAt(gx, gy, rad * 0.95, rand(-10, 10), rand(-10, 6));
  }

  spawnBubbles(cssX, cssY, count) {
    const { w, h } = this;
    const rCss = this.size * this.tool.radius;
    for (let i = 0; i < count; i++) {
      if (this.bubbles.length >= MAX_BUBBLES) this.bubbles.shift();
      const ang = rand(0, TAU);
      const rr = Math.sqrt(Math.random()) * rCss * 0.72;
      const r = clamp(rand(4.4, 12.5) + (this.size - 60) * 0.06, 3.6, 21);
      this.bubbles.push({
        x: clamp(cssX + Math.cos(ang) * rr, r + 5, w - r - 5),
        y: clamp(cssY + Math.sin(ang) * rr, r + 5, h - r - 5),
        vx: rand(-12, 12),
        vy: rand(-22, -6),
        r,
        age: 0,
        life: rand(3.2, 7.8),
        phase: rand(0, TAU),
        wob: rand(1.1, 2.5),
      });
    }
  }

  spawnGlitter(cssX, cssY, count) {
    const { w, h } = this;
    const rCss = this.size * this.tool.radius;
    const tones = [
      this.color.accent,
      '#ffffff',
      '#ffe6a3',
      this.color.color,
    ];
    for (let i = 0; i < count; i++) {
      if (this.glitters.length >= MAX_GLITTER) this.glitters.shift();
      const ang = rand(0, TAU);
      const rr = Math.sqrt(Math.random()) * rCss;
      this.glitters.push({
        x: clamp(cssX + Math.cos(ang) * rr, 4, w - 4),
        y: clamp(cssY + Math.sin(ang) * rr, 4, h - 4),
        size: rand(1.6, 4.6),
        phase: rand(0, TAU),
        speed: rand(1.8, 4.8),
        drift: rand(0.25, 0.8),
        tone: tones[Math.floor(rand(0, tones.length))],
        age: 0,
      });
    }
  }

  // ----------------------------------------------------------------- physics

  advect(dst, src, u, v, dt, diss) {
    const { W, H } = this;
    const maxX = W - 1.001;
    const maxY = H - 1.001;
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const i = row + x;
        let px = x - dt * u[i];
        let py = y - dt * v[i];
        if (px < 0) px = 0;
        else if (px > maxX) px = maxX;
        if (py < 0) py = 0;
        else if (py > maxY) py = maxY;
        const x0 = px | 0;
        const y0 = py | 0;
        const fx = px - x0;
        const fy = py - y0;
        const i00 = y0 * W + x0;
        const i10 = i00 + 1;
        const i01 = i00 + W;
        const i11 = i01 + 1;
        const a = src[i00] + (src[i10] - src[i00]) * fx;
        const b = src[i01] + (src[i11] - src[i01]) * fx;
        dst[i] = (a + (b - a) * fy) * diss;
      }
    }
  }

  project(u, v, p, div, iters) {
    const { W, H } = this;
    p.fill(0);
    for (let y = 1; y < H - 1; y++) {
      const row = y * W;
      for (let x = 1; x < W - 1; x++) {
        const i = row + x;
        div[i] = -0.5 * (u[i + 1] - u[i - 1] + v[i + W] - v[i - W]);
      }
    }
    for (let k = 0; k < iters; k++) {
      for (let y = 1; y < H - 1; y++) {
        const row = y * W;
        for (let x = 1; x < W - 1; x++) {
          const i = row + x;
          p[i] = (div[i] + p[i - 1] + p[i + 1] + p[i - W] + p[i + W]) * 0.25;
        }
      }
    }
    for (let y = 1; y < H - 1; y++) {
      const row = y * W;
      for (let x = 1; x < W - 1; x++) {
        const i = row + x;
        u[i] -= 0.5 * (p[i + 1] - p[i - 1]);
        v[i] -= 0.5 * (p[i + W] - p[i - W]);
      }
    }
    // No flow through the tray walls.
    for (let x = 0; x < W; x++) {
      u[x] = 0;
      v[x] = 0;
      u[(H - 1) * W + x] = 0;
      v[(H - 1) * W + x] = 0;
    }
    for (let y = 0; y < H; y++) {
      const row = y * W;
      u[row] = 0;
      v[row] = 0;
      u[row + W - 1] = 0;
      v[row + W - 1] = 0;
    }
  }

  step(dt) {
    const { n } = this;
    const visc = this.viscosity;
    const dragK = Math.exp(-lerp(2.5, 6.8, visc) * dt);
    const velDiss = Math.exp(-lerp(0.15, 0.45, visc) * dt);
    const gooDiss = Math.exp(-lerp(0.11, 0.018, visc) * dt);
    const { u, v } = this;
    for (let i = 0; i < n; i++) {
      u[i] *= dragK;
      v[i] *= dragK;
    }

    // Velocity advection (read old fields, write into scratch, then swap).
    this.advect(this.u0, this.u, this.u, this.v, dt, velDiss);
    this.advect(this.v0, this.v, this.u, this.v, dt, velDiss);
    let tmp = this.u;
    this.u = this.u0;
    this.u0 = tmp;
    tmp = this.v;
    this.v = this.v0;
    this.v0 = tmp;

    this.project(this.u, this.v, this.p, this.div, 12);

    // Pigment and thickness ride the same flow.
    this.advect(this.dens0, this.dens, this.u, this.v, dt, gooDiss);
    this.advect(this.r0, this.r, this.u, this.v, dt, gooDiss);
    this.advect(this.g0, this.g, this.u, this.v, dt, gooDiss);
    this.advect(this.b0, this.b, this.u, this.v, dt, gooDiss);
    tmp = this.dens;
    this.dens = this.dens0;
    this.dens0 = tmp;
    tmp = this.r;
    this.r = this.r0;
    this.r0 = tmp;
    tmp = this.g;
    this.g = this.g0;
    this.g0 = tmp;
    tmp = this.b;
    this.b = this.b0;
    this.b0 = tmp;
  }

  update(dt) {
    if (!this.ready) return;
    this.time += dt;

    const pt = this.pointer;
    if (pt.down) {
      const tool = this.tool.id;
      const rCss = this.size * this.tool.radius;
      if (tool === 'dropper') {
        this._acc.drop -= dt;
        if (this._acc.drop <= 0) {
          this.dropBlob(pt.x, pt.y);
          this._acc.drop += 0.17;
        }
      } else if (tool === 'whisk') {
        this.applyVortex(pt.x, pt.y, rCss, dt);
      } else if (tool === 'bubbles') {
        this._acc.bubble -= dt;
        if (this._acc.bubble <= 0) {
          this.spawnBubbles(pt.x, pt.y, 1);
          this._acc.bubble += 0.085;
        }
      } else if (tool === 'glitter') {
        this._acc.glitter -= dt;
        if (this._acc.glitter <= 0) {
          this.spawnGlitter(pt.x, pt.y, 2);
          this._acc.glitter += 0.045;
        }
      }
    }

    // Bubbles drift, wobble, then pop near the end of their life.
    if (this.bubbles.length) {
      const { w, h } = this;
      for (const b of this.bubbles) {
        b.age += dt;
        b.x += (b.vx + Math.sin(this.time * b.wob + b.phase) * 11) * dt;
        b.y += b.vy * dt;
        if (b.x < b.r + 3) {
          b.x = b.r + 3;
          b.vx = Math.abs(b.vx);
        } else if (b.x > w - b.r - 3) {
          b.x = w - b.r - 3;
          b.vx = -Math.abs(b.vx);
        }
        if (b.y > h - b.r - 3) b.y = h - b.r - 3;
      }
      this.bubbles = this.bubbles.filter((b) => b.age < b.life && b.y > -b.r - 22);
    }
    if (this.glitters.length) {
      for (const g of this.glitters) g.age += dt;
    }

    const steps = dt > 0.024 ? 2 : 1;
    const sub = dt / steps;
    for (let i = 0; i < steps; i++) this.step(sub);
  }

  // --------------------------------------------------------------- rendering

  render() {
    if (!this.ready) return;
    const { W, H, w, h, dens, r, g, b, imageData } = this;
    const data = imageData.data;
    const tp = TEXTURE_PARAMS[this.texture] || TEXTURE_PARAMS.gloss;
    const pearl = tp.pearl;
    const grain = tp.grain;
    const dark = this.theme === 'dark';
    const heightK = tp.heightK;
    const ambient = tp.ambient;
    const diffuse = tp.diffuse;
    const specAmt = tp.specAmt;
    const shininess = tp.shininess;
    const lo = tp.lo;
    const hi = tp.hi;
    const t = this.time;

    // Light from the top-left; half-vector precomputed for Blinn-Phong.
    const Lx = -0.5;
    const Ly = -0.62;
    const Lz = 0.6;
    let Hx = Lx;
    let Hy = Ly;
    let Hz = Lz + 1;
    const hl = 1 / Math.sqrt(Hx * Hx + Hy * Hy + Hz * Hz);
    Hx *= hl;
    Hy *= hl;
    Hz *= hl;

    const edgeLift = dark ? 0.12 : 0.06;
    let o = 0;
    for (let y = 0; y < H; y++) {
      const row = y * W;
      const up = row - W;
      const dn = row + W;
      for (let x = 0; x < W; x++, o += 4) {
        const i = row + x;
        const d = dens[i];
        if (d < 0.018) {
          data[o + 3] = 0;
          continue;
        }
        const xm = x > 0 ? i - 1 : i;
        const xp = x < W - 1 ? i + 1 : i;
        const ym = y > 0 ? up + x : i;
        const yn = y < H - 1 ? dn + x : i;
        const gx = (dens[xp] - dens[xm]) * 0.5;
        const gy = (dens[yn] - dens[ym]) * 0.5;

        let nx = -gx * heightK;
        let ny = -gy * heightK;
        const invN = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        nx *= invN;
        ny *= invN;
        const nz = invN;

        let diff = nx * Lx + ny * Ly + nz * Lz;
        if (diff < 0) diff = 0;
        let spec = 0;
        const ndh = nx * Hx + ny * Hy + nz * Hz;
        if (ndh > 0) spec = Math.pow(ndh, shininess);

        const invD = 1 / d;
        let cr = clamp(r[i] * invD, 0, 1);
        let cg = clamp(g[i] * invD, 0, 1);
        let cb = clamp(b[i] * invD, 0, 1);

        const shade = ambient + diffuse * diff + edgeLift * (d < 0.2 ? 1 - d / 0.2 : 0);
        cr *= shade;
        cg *= shade;
        cb *= shade;

        if (grain > 0) {
          const noise = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
          const n = (noise - Math.floor(noise) - 0.5) * grain;
          cr += n;
          cg += n;
          cb += n;
        }

        if (pearl > 0) {
          const phase = Math.atan2(gy, gx) * 1.25 + d * 1.45 + t * 0.32 + x * 0.028 + y * 0.02;
          const pr = 0.5 + 0.5 * Math.sin(phase);
          const pg = 0.5 + 0.5 * Math.sin(phase + 2.0944);
          const pb = 0.5 + 0.5 * Math.sin(phase + 4.1888);
          const mixAmt = clamp(pearl * (0.2 + 0.5 * spec + 0.12 * diff), 0, 0.8);
          cr = cr * (1 - mixAmt) + pr * mixAmt;
          cg = cg * (1 - mixAmt) + pg * mixAmt;
          cb = cb * (1 - mixAmt) + pb * mixAmt;
        }

        const s = spec * specAmt;
        if (s > 0) {
          cr += s;
          cg += s;
          cb += s;
        }

        const alpha = smoothstep(lo, hi, d);
        data[o] = cr >= 1 ? 255 : cr <= 0 ? 0 : cr * 255;
        data[o + 1] = cg >= 1 ? 255 : cg <= 0 ? 0 : cg * 255;
        data[o + 2] = cb >= 1 ? 255 : cb <= 0 ? 0 : cb * 255;
        data[o + 3] = alpha * 255;
      }
    }

    this.lctx.putImageData(imageData, 0, 0);
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.low, 0, 0, w, h);

    if (this.texture === 'glitter') this.drawTextureSparkles(ctx);
    if (this.glitters.length) this.drawGlitters(ctx);
    if (this.bubbles.length) this.drawBubbles(ctx);
  }

  drawTextureSparkles(ctx) {
    const { W, H, w, h, dens } = this;
    const tones = [this.color.accent, '#ffffff', '#ffe6a3'];
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < this.probes.length; i++) {
      const p = this.probes[i];
      const cx = clamp(Math.round(p.x), 0, W - 1);
      const cy = clamp(Math.round(p.y), 0, H - 1);
      if (dens[cy * W + cx] < 0.34) continue;
      const tw = Math.pow(0.5 + 0.5 * Math.sin(this.time * p.speed + p.phase), 4);
      if (tw < 0.06) continue;
      const x = (p.x / W) * w;
      const y = (p.y / H) * h;
      const s = p.size * 0.9 * (0.65 + 0.75 * tw);
      ctx.globalAlpha = 0.25 + 0.75 * tw;
      ctx.strokeStyle = tones[p.tone];
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - s * 2.1, y);
      ctx.lineTo(x + s * 2.1, y);
      ctx.moveTo(x, y - s * 2.1);
      ctx.lineTo(x, y + s * 2.1);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawGlitters(ctx) {
    ctx.save();
    for (let i = 0; i < this.glitters.length; i++) {
      const g = this.glitters[i];
      const tw = Math.pow(0.5 + 0.5 * Math.sin(g.age * g.speed + g.phase), 2.2);
      const fadeIn = smoothstep(0, 0.28, g.age);
      const s = g.size * (0.55 + 0.75 * tw);
      const x = g.x;
      const y = g.y;
      ctx.globalAlpha = fadeIn * (0.28 + 0.72 * tw);
      ctx.fillStyle = g.tone;
      ctx.beginPath();
      ctx.moveTo(x, y - s);
      ctx.lineTo(x + s * 0.3, y - s * 0.3);
      ctx.lineTo(x + s, y);
      ctx.lineTo(x + s * 0.3, y + s * 0.3);
      ctx.lineTo(x, y + s);
      ctx.lineTo(x - s * 0.3, y + s * 0.3);
      ctx.lineTo(x - s, y);
      ctx.lineTo(x - s * 0.3, y - s * 0.3);
      ctx.closePath();
      ctx.fill();
      if (tw > 0.55) {
        ctx.globalAlpha = fadeIn * (tw - 0.55) * 0.85;
        ctx.beginPath();
        ctx.arc(x, y, s * 0.5, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  drawBubbles(ctx) {
    const dark = this.theme === 'dark';
    ctx.save();
    for (let i = 0; i < this.bubbles.length; i++) {
      const b = this.bubbles[i];
      const r = b.r;
      const fadeIn = smoothstep(0, 0.35, b.age);
      const fadeOut = 1 - smoothstep(b.life - 0.65, b.life, b.age);
      const life = fadeIn * fadeOut;
      if (life <= 0.01) continue;
      const x = b.x;
      const y = b.y;

      ctx.globalAlpha = life;
      const fill = ctx.createRadialGradient(x - r * 0.32, y - r * 0.36, r * 0.05, x, y, r);
      fill.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
      fill.addColorStop(0.28, 'rgba(255, 255, 255, 0.07)');
      fill.addColorStop(0.8, 'rgba(255, 255, 255, 0.05)');
      fill.addColorStop(1, dark ? 'rgba(225, 245, 255, 0.34)' : 'rgba(255, 255, 255, 0.55)');
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();

      ctx.strokeStyle = dark ? 'rgba(235, 248, 255, 0.5)' : 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.stroke();

      // Inner wobble rim.
      ctx.strokeStyle = dark ? 'rgba(212, 255, 95, 0.24)' : 'rgba(60, 80, 76, 0.15)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.8, 0.2 + Math.sin(b.phase), 1.7 + Math.sin(b.phase));
      ctx.stroke();

      // Specular glint.
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.lineWidth = Math.max(1.1, r * 0.13);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.66, Math.PI * 1.06, Math.PI * 1.42);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.beginPath();
      ctx.arc(x - r * 0.18, y - r * 0.62, Math.max(0.8, r * 0.075), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
}
