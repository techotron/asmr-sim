// Iron filings simulation: thousands of tiny magnetic dipoles, brushed and
// pulled into field-line spikes by switchable bar electromagnets.

import {
  TAU,
  clamp,
  rand,
  hexToRgb,
  mixRgb,
  rgbCss,
  luminance,
  angleDiff,
  roundRectPath,
} from './util.js';

const FIELD_K = 900; // pole strength scale
const POLE_OFFSET = 36; // half distance between N and S poles, px
const POLE_SOFT = 70; // softens the field right on a pole
const MAGNET_LIMIT = 4;
const PULSE_TIME = 0.8;

const DEFAULT_MAGNETS = [
  { nx: 0.34, ny: 0.42, angle: -0.48, strength: 0.78, on: true },
  { nx: 0.67, ny: 0.61, angle: 0.62, strength: 0.7, on: false },
];
const EXTRA_MAGNETS = [
  { nx: 0.28, ny: 0.69, angle: 0.25, strength: 0.74, on: true },
  { nx: 0.71, ny: 0.3, angle: -0.78, strength: 0.74, on: true },
];

export class IronSim {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.opts = opts;
    this.ready = false;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.theme = opts.theme || 'light';
    this.finish = opts.finish || { id: 'graphite', name: 'Graphite', color: '#565b63' };
    this.tool = opts.tool || { id: 'feather', radius: 0.68 };
    this.size = 86;
    this.time = 0;
    this.particles = [];
    this.maxParticles = 0;
    this.baseCount = 0;
    this._active = [];
    this._b = { x: 0, y: 0 };
    this._b1 = { x: 0, y: 0 };
    this._b2 = { x: 0, y: 0 };
    this._sieveAcc = 0;
    this.pointer = { down: false, x: 0, y: 0, lastT: 0 };
    this.head = null;
    this.next = null;
    this.shadeCss = [];
    this.shadowCss = 'rgba(0,0,0,.25)';

    this.nextId = 1;
    this.magnets = DEFAULT_MAGNETS.map((d) => this._makeMagnet(d));
    this.buildShades();
  }

  _makeMagnet(d) {
    const id = this.nextId++;
    return {
      id,
      name: `Coil ${String(id).padStart(2, '0')}`,
      nx: d.nx,
      ny: d.ny,
      x: 0,
      y: 0,
      angle: d.angle,
      strength: d.strength,
      on: d.on,
      power: d.on ? 1 : 0,
      pulseT: -1,
      ux: 1,
      uy: 0,
    };
  }

  // ---------------------------------------------------------------- settings

  setTheme(theme) {
    this.theme = theme;
    this.buildShades();
  }

  setFinish(finish) {
    this.finish = finish;
    this.buildShades();
  }

  setTool(tool) {
    this.tool = tool;
  }

  setSize(size) {
    this.size = clamp(Number(size) || 60, 16, 160);
  }

  buildShades() {
    let base = hexToRgb(this.finish.color);
    const lum = luminance(base);
    if (this.theme === 'dark' && lum < 0.38) {
      // Lift very dark metals a touch so they read on the dark bench.
      base = mixRgb(base, [255, 255, 255], (0.4 - lum) * 0.85);
    } else if (this.theme === 'light' && lum > 0.78) {
      base = mixRgb(base, [15, 16, 18], (lum - 0.72) * 0.9);
    }
    const dark = mixRgb(base, [5, 6, 8], 0.44);
    const light = mixRgb(base, [255, 255, 255], 0.32);
    const hi = mixRgb(base, [255, 255, 255], 0.78);
    this.shadeCss = [
      rgbCss(dark),
      rgbCss(base),
      rgbCss(light),
      rgbCss(hi),
    ];
    this.shadowCss = this.theme === 'dark' ? 'rgba(0, 0, 0, 0.55)' : 'rgba(24, 20, 14, 0.22)';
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
    for (const m of this.magnets) {
      m.x = clamp(m.nx * w, 64, Math.max(64, w - 64));
      m.y = clamp(m.ny * h, 86, Math.max(86, h - 94));
    }
    this.ready = true;
    this.resetParticles();
  }

  resetParticles() {
    const { w, h } = this;
    if (!(w > 10 && h > 10)) return;
    this.baseCount = clamp(Math.round((w * h) / 86), 1800, 9200);
    this.maxParticles = Math.min(12000, Math.round(this.baseCount * 1.28));
    this.particles = [];

    // Jittered grid gives an even, natural dusting.
    const cols = Math.max(1, Math.round(Math.sqrt((this.baseCount * w) / h)));
    const rows = Math.max(1, Math.ceil(this.baseCount / cols));
    const jx = w / cols;
    const jy = h / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (this.particles.length >= this.baseCount) break;
        const x = (c + 0.5 + rand(-0.46, 0.46)) * jx;
        const y = (r + 0.5 + rand(-0.46, 0.46)) * jy;
        const p = this.makeParticle(clamp(x, 4, w - 4), clamp(y, 4, h - 4), rand(0, TAU));
        this.particles.push(p);
      }
    }
    // Let active electromagnets pull the dust into shape before first paint.
    for (let i = 0; i < 85; i++) this.step(1 / 60);
  }

  reset() {
    this.resetParticles();
  }

  makeParticle(x, y, angle) {
    const shadeRoll = Math.random();
    const shade = shadeRoll < 0.24 ? 0 : shadeRoll < 0.7 ? 1 : shadeRoll < 0.93 ? 2 : 3;
    return {
      x,
      y,
      vx: 0,
      vy: 0,
      a: angle,
      len: rand(3.4, 7.6),
      shade,
      k: rand(0.72, 1.3),
      deflect: rand(-1, 1),
    };
  }

  // --------------------------------------------------------------- magnets

  getMagnets() {
    return this.magnets.map((m) => ({
      id: m.id,
      name: m.name,
      on: m.on,
      strength: m.strength,
      angle: m.angle,
    }));
  }

  getActiveCount() {
    return this.magnets.filter((m) => m.on).length;
  }

  getParticleCount() {
    return this.particles.length;
  }

  _changed() {
    if (typeof this.opts.onMagnetsChanged === 'function') this.opts.onMagnetsChanged();
  }

  getMagnetAt(x, y) {
    for (let i = this.magnets.length - 1; i >= 0; i--) {
      const m = this.magnets[i];
      const dx = x - m.x;
      const dy = y - m.y;
      const cos = Math.cos(m.angle);
      const sin = Math.sin(m.angle);
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;
      if (Math.abs(lx) <= 58 && Math.abs(ly) <= 34) {
        return { id: m.id, name: m.name, on: m.on };
      }
      // The little label pill under the coil is a click/drag target too.
      const labelY = m.y + 36 + Math.abs(sin) * 32;
      if (Math.abs(dx) <= 42 && Math.abs(y - labelY) <= 15) {
        return { id: m.id, name: m.name, on: m.on };
      }
    }
    return null;
  }

  addMagnet() {
    if (this.magnets.length >= MAGNET_LIMIT) return null;
    const idx = Math.min(this.magnets.length - DEFAULT_MAGNETS.length, EXTRA_MAGNETS.length - 1);
    const preset = EXTRA_MAGNETS[Math.max(0, idx)];
    const m = this._makeMagnet({ ...preset, on: true });
    m.power = 0;
    m.pulseT = 0;
    m.x = clamp(m.nx * this.w, 64, Math.max(64, this.w - 64));
    m.y = clamp(m.ny * this.h, 86, Math.max(86, this.h - 94));
    this.magnets.push(m);
    this._changed();
    return { id: m.id, name: m.name };
  }

  toggleMagnet(id) {
    const m = this.magnets.find((x) => x.id === id);
    if (!m) return;
    m.on = !m.on;
    if (m.on) m.pulseT = 0;
    else m.pulseT = -1;
    this._changed();
  }

  rotateMagnet(id, delta = Math.PI / 4) {
    const m = this.magnets.find((x) => x.id === id);
    if (!m) return;
    m.angle += delta;
    while (m.angle > Math.PI) m.angle -= TAU;
    while (m.angle < -Math.PI) m.angle += TAU;
    this._changed();
  }

  removeMagnet(id) {
    if (this.magnets.length <= 1) return false;
    const before = this.magnets.length;
    this.magnets = this.magnets.filter((m) => m.id !== id);
    if (this.magnets.length === before) return false;
    this._changed();
    return true;
  }

  setMagnetStrength(id, strength) {
    const m = this.magnets.find((x) => x.id === id);
    if (!m) return;
    m.strength = clamp(strength, 0.25, 1);
  }

  moveMagnet(id, x, y) {
    const m = this.magnets.find((mm) => mm.id === id);
    if (!m || !this.ready) return;
    const cx = clamp(x, 64, Math.max(64, this.w - 64));
    const cy = clamp(y, 86, Math.max(86, this.h - 94));
    m.x = cx;
    m.y = cy;
    m.nx = cx / this.w;
    m.ny = cy / this.h;
  }

  // ----------------------------------------------------------------- physics

  fieldAt(x, y, out) {
    let bx = 0;
    let by = 0;
    const active = this._active;
    for (let i = 0; i < active.length; i++) {
      const m = active[i];
      const s = FIELD_K * m.strength * m.power;
      const hx = m.ux * POLE_OFFSET;
      const hy = m.uy * POLE_OFFSET;
      // North pole (+)
      let dx = x - (m.x + hx);
      let dy = y - (m.y + hy);
      let inv = s / (dx * dx + dy * dy + POLE_SOFT);
      bx += dx * inv;
      by += dy * inv;
      // South pole (-)
      dx = x - (m.x - hx);
      dy = y - (m.y - hy);
      inv = s / (dx * dx + dy * dy + POLE_SOFT);
      bx -= dx * inv;
      by -= dy * inv;
    }
    out.x = bx;
    out.y = by;
  }

  update(dt) {
    if (!this.ready) return;
    for (const m of this.magnets) {
      const target = m.on ? 1 : 0;
      m.power += (target - m.power) * (1 - Math.exp(-dt * 9));
      if (Math.abs(target - m.power) < 0.004) m.power = target;
      if (m.pulseT >= 0) {
        m.pulseT += dt;
        if (m.pulseT > PULSE_TIME) m.pulseT = -1;
      }
    }
    if (this.pointer.down) this.applyHeldTool(dt);
    const steps = dt > 0.021 ? 2 : 1;
    const sub = dt / steps;
    for (let i = 0; i < steps; i++) this.step(sub);
    this.time += dt;
  }

  step(dt) {
    const { w, h, particles: ps } = this;
    const N = ps.length;
    if (!N) return;

    const active = [];
    for (const m of this.magnets) {
      m.ux = Math.cos(m.angle);
      m.uy = Math.sin(m.angle);
      if (m.power > 0.002) active.push(m);
    }
    this._active = active;
    const hasField = active.length > 0;

    const b = this._b;
    const b1 = this._b1;
    const b2 = this._b2;
    const gain = 5200;
    const maxAcc = 2300;
    const drag = 6.2;
    const dragK = Math.exp(-drag * dt);
    const maxSpeed = 430;
    const eps = 2;

    for (let i = 0; i < N; i++) {
      const p = ps[i];
      let ax = 0;
      let ay = 0;
      if (hasField) {
        this.fieldAt(p.x, p.y, b);
        const bx = b.x;
        const by = b.y;
        const m = Math.hypot(bx, by);
        if (m > 1e-4) {
          // Filings align with the local field...
          const target = Math.atan2(by, bx) + p.deflect * 0.2;
          const align = 1 - Math.exp(-dt * (1.0 + 5.5 * Math.min(m, 1.6)));
          p.a += angleDiff(target, p.a) * align;

          // ...and drift up the field gradient (towards poles and field ridges).
          this.fieldAt(p.x + eps, p.y, b1);
          this.fieldAt(p.x, p.y + eps, b2);
          const m1 = Math.hypot(b1.x, b1.y);
          const m2 = Math.hypot(b2.x, b2.y);
          let fx = ((m1 - m) / eps) * m * gain * p.k;
          let fy = ((m2 - m) / eps) * m * gain * p.k;
          const am = Math.hypot(fx, fy);
          if (am > maxAcc) {
            const s = maxAcc / am;
            fx *= s;
            fy *= s;
          }
          ax += fx;
          ay += fy;
        }
      }
      let vx = (p.vx + ax * dt) * dragK;
      let vy = (p.vy + ay * dt) * dragK;
      const sp = Math.hypot(vx, vy);
      if (sp > maxSpeed) {
        const s = maxSpeed / sp;
        vx *= s;
        vy *= s;
      }
      p.vx = vx;
      p.vy = vy;
      p.x += vx * dt;
      p.y += vy * dt;
    }

    // The coil is solid: filings that reach it slide around its body instead
    // of vanishing underneath, so the dust piles up in visible bristly collars.
    const HW = 53;
    const HH = 23;
    for (let mi = 0; mi < this.magnets.length; mi++) {
      const m = this.magnets[mi];
      const ux = m.ux;
      const uy = m.uy;
      const mx = m.x;
      const my = m.y;
      for (let i = 0; i < N; i++) {
        const p = ps[i];
        const dx = p.x - mx;
        const dy = p.y - my;
        if (dx > 82 || dx < -82 || dy > 82 || dy < -82) continue;
        const lx = dx * ux + dy * uy;
        const ly = -dx * uy + dy * ux;
        const ax = Math.abs(lx);
        const ay = Math.abs(ly);
        if (ax >= HW || ay >= HH) continue;
        if (HW - ax < HH - ay) {
          const sign = lx >= 0 ? 1 : -1;
          const push = HW - ax;
          const nx = ux * sign;
          const ny = uy * sign;
          p.x += nx * push;
          p.y += ny * push;
          const vn = p.vx * nx + p.vy * ny;
          if (vn < 0) {
            p.vx -= nx * vn;
            p.vy -= ny * vn;
          }
        } else {
          const sign = ly >= 0 ? 1 : -1;
          const push = HH - ay;
          const nx = -uy * sign;
          const ny = ux * sign;
          p.x += nx * push;
          p.y += ny * push;
          const vn = p.vx * nx + p.vy * ny;
          if (vn < 0) {
            p.vx -= nx * vn;
            p.vy -= ny * vn;
          }
        }
      }
    }

    // Short-range repulsion via a spatial hash. Repulsion is weaker along the
    // filing's own axis, so dust stacks into bristly chains instead of a blob.
    const cell = 6.4;
    const cols = Math.max(1, Math.ceil(w / cell));
    const rows = Math.max(1, Math.ceil(h / cell));
    const nCells = cols * rows;
    if (!this.head || this.head.length < nCells) this.head = new Int32Array(nCells);
    const head = this.head;
    head.fill(-1);
    if (!this.next || this.next.length < N) this.next = new Int32Array(Math.max(N, this.maxParticles + 8));
    const next = this.next;
    for (let i = 0; i < N; i++) {
      const p = ps[i];
      const cx = clamp(Math.floor(p.x / cell), 0, cols - 1);
      const cy = clamp(Math.floor(p.y / cell), 0, rows - 1);
      const c = cx + cy * cols;
      next[i] = head[c];
      head[c] = i;
    }
    const R = 5.6;
    const R2 = R * R;
    for (let i = 0; i < N; i++) {
      const p = ps[i];
      const cxi = clamp(Math.floor(p.x / cell), 0, cols - 1);
      const cyi = clamp(Math.floor(p.y / cell), 0, rows - 1);
      const pux = Math.cos(p.a);
      const puy = Math.sin(p.a);
      for (let oy = -1; oy <= 1; oy++) {
        const gy = cyi + oy;
        if (gy < 0 || gy >= rows) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const gx = cxi + ox;
          if (gx < 0 || gx >= cols) continue;
          for (let j = head[gx + gy * cols]; j !== -1; j = next[j]) {
            if (j <= i) continue;
            const q = ps[j];
            const dx = q.x - p.x;
            const dy = q.y - p.y;
            const d2 = dx * dx + dy * dy;
            if (d2 >= R2 || d2 < 1e-8) continue;
            const d = Math.sqrt(d2);
            const nx = dx / d;
            const ny = dy / d;
            const overlap = (R - d) / R;
            const cross = Math.abs(nx * puy - ny * pux);
            const weight = 0.5 + 1.15 * cross;
            const push = overlap * 0.36 * weight;
            p.x -= nx * push;
            p.y -= ny * push;
            q.x += nx * push;
            q.y += ny * push;
          }
        }
      }
    }

    // Soft walls.
    for (let i = 0; i < N; i++) {
      const p = ps[i];
      if (p.x < 4) {
        p.x = 4;
        if (p.vx < 0) p.vx *= -0.2;
      } else if (p.x > w - 4) {
        p.x = w - 4;
        if (p.vx > 0) p.vx *= -0.2;
      }
      if (p.y < 4) {
        p.y = 4;
        if (p.vy < 0) p.vy *= -0.2;
      } else if (p.y > h - 4) {
        p.y = h - 4;
        if (p.vy > 0) p.vy *= -0.2;
      }
    }
  }

  // ------------------------------------------------------------------ tools

  pointerDown(x, y) {
    if (!this.ready) return;
    const pt = this.pointer;
    pt.down = true;
    pt.x = x;
    pt.y = y;
    pt.lastT = performance.now();
    this._sieveAcc = 0;
    const tool = this.tool.id;
    const r = this.size * this.tool.radius;
    if (tool === 'puff') this.burst(x, y);
    else if (tool === 'sieve') {
      this.addFilingsAt(x, y, 28, r * 0.5);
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
    if (Math.abs(dx) + Math.abs(dy) < 0.01) return;
    this.applyStroke(x - dx, y - dy, x, y, dx, dy, dt);
  }

  pointerUp() {
    this.pointer.down = false;
    this._sieveAcc = 0;
  }

  addFilingsAt(x, y, count, spread) {
    const ps = this.particles;
    const { w, h } = this;
    if (!this.ready) return;
    for (let i = 0; i < count; i++) {
      if (ps.length >= this.maxParticles) break;
      const ang = rand(0, TAU);
      const rr = Math.sqrt(Math.random()) * spread;
      const px = clamp(x + Math.cos(ang) * rr, 5, w - 5);
      const py = clamp(y + Math.sin(ang) * rr, 5, h - 5);
      const p = this.makeParticle(px, py, rand(0, TAU));
      p.vx = rand(-14, 14);
      p.vy = rand(-14, 14);
      ps.push(p);
    }
  }

  burst(x, y) {
    const ps = this.particles;
    const r = this.size * this.tool.radius * 1.08;
    const r2 = r * r;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      const dx = p.x - x;
      const dy = p.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r2) continue;
      const f = 1 - d2 / r2;
      const d = Math.sqrt(d2) + 2;
      const impulse = (5 + 25 * f) * p.k * rand(0.75, 1.15);
      const ux = dx / d;
      const uy = dy / d;
      p.vx += ux * impulse;
      p.vy += uy * impulse;
      p.a += angleDiff(Math.atan2(uy, ux) + p.deflect * 0.25, p.a) * (0.24 * f);
    }
  }

  applyHeldTool(dt) {
    const tool = this.tool.id;
    const size = this.size;
    const pt = this.pointer;
    const r = size * this.tool.radius;

    if (tool === 'pinch') {
      const ps = this.particles;
      const r2 = r * r;
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        const dx = pt.x - p.x;
        const dy = pt.y - p.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r2) continue;
        const f = 1 - d2 / r2;
        const d = Math.sqrt(d2) + 7;
        const pull = 640 * f * f * p.k;
        const ux = dx / d;
        const uy = dy / d;
        // Pull inward with a little lopsided orbit for spiky clumps.
        p.vx += (ux * pull - uy * pull * 0.34) * dt;
        p.vy += (uy * pull + ux * pull * 0.34) * dt;
        p.a += angleDiff(Math.atan2(dy, dx) + p.deflect * 0.22, p.a) * (1 - Math.exp(-5 * f * dt));
      }
    } else if (tool === 'sieve') {
      this._sieveAcc += dt * 170;
      let guard = 0;
      while (this._sieveAcc >= 1 && guard < 12) {
        this._sieveAcc -= 1;
        guard++;
        this.addFilingsAt(pt.x + rand(-r * 0.28, r * 0.28), pt.y + rand(-r * 0.28, r * 0.28), 1, r * 0.42);
      }
    } else if (tool === 'whisk') {
      const ps = this.particles;
      const r2 = r * r;
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        const dx = p.x - pt.x;
        const dy = p.y - pt.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r2) continue;
        const f = 1 - d2 / r2;
        const d = Math.sqrt(d2) + 2;
        const acc = 560 * f;
        p.vx += ((-dy / d) * acc - (dx / d) * acc * 0.08) * dt;
        p.vy += ((dx / d) * acc - (dy / d) * acc * 0.08) * dt;
      }
    }
  }

  applyStroke(fromX, fromY, toX, toY, dx, dy, dtEvent) {
    const ps = this.particles;
    const N = ps.length;
    if (!N) return;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.01) return;

    const tool = this.tool.id;
    const size = this.size;
    const r = size * this.tool.radius;
    const speed = Math.min(dist / dtEvent, 2200);
    const vx = dx / dtEvent;
    const vy = dy / dtEvent;
    const ux = dx / dist;
    const uy = dy / dist;
    const nx = -uy;
    const ny = ux;
    const strokeAng = Math.atan2(dy, dx);

    if (tool === 'sieve') {
      const count = Math.min(44, Math.max(1, Math.floor(dist * 0.72)));
      for (let i = 0; i < count; i++) {
        const t = (i + Math.random()) / count;
        this.addFilingsAt(fromX + dx * t + rand(-r * 0.25, r * 0.25), fromY + dy * t + rand(-r * 0.25, r * 0.25), 1, r * 0.4);
      }
      return;
    }

    const steps = clamp(Math.ceil(dist / Math.max(4, r * 0.3)), 1, 8);
    const subDt = dtEvent / steps;
    const sdx = dx / steps;
    const sdy = dy / steps;

    for (let s = 0; s < steps; s++) {
      const cx = fromX + sdx * (s + 0.5);
      const cy = fromY + sdy * (s + 0.5);

      if (tool === 'feather') {
        const r2 = r * r;
        const tvx = vx * 0.68;
        const tvy = vy * 0.68;
        for (let i = 0; i < N; i++) {
          const p = ps[i];
          const ddx = p.x - cx;
          const ddy = p.y - cy;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 >= r2) continue;
          let f = 1 - d2 / r2;
          f *= 0.75 + 0.25 * f;
          const k = 1 - Math.exp(-14 * f * subDt);
          p.vx += (tvx - p.vx) * k;
          p.vy += (tvy - p.vy) * k;
          p.a += angleDiff(strokeAng + p.deflect * 0.22, p.a) * (1 - Math.exp(-7 * f * subDt));
        }
      } else if (tool === 'rake') {
        const spacing = Math.max(9, r * 0.4);
        const tr = Math.max(5, r * 0.14);
        const tr2 = tr * tr;
        const tvx = vx * 0.86;
        const tvy = vy * 0.86;
        for (let i = 0; i < N; i++) {
          const p = ps[i];
          const ddx = p.x - cx;
          const ddy = p.y - cy;
          const along = ddx * ux + ddy * uy;
          if (Math.abs(along) >= tr) continue;
          const side = ddx * nx + ddy * ny;
          const tine = Math.round(side / spacing);
          if (Math.abs(tine) > 2) continue;
          const off = side - tine * spacing;
          if (Math.abs(off) >= tr) continue;
          const f = 1 - (along * along + off * off) / tr2;
          if (f <= 0) continue;
          const k = 1 - Math.exp(-24 * f * subDt);
          p.vx += (tvx - p.vx) * k;
          p.vy += (tvy - p.vy) * k;
          p.a += angleDiff(strokeAng + p.deflect * 0.12, p.a) * (1 - Math.exp(-10 * f * subDt));
        }
      } else if (tool === 'paddle') {
        const r2 = r * r;
        const tvx = vx * 0.86;
        const tvy = vy * 0.86;
        for (let i = 0; i < N; i++) {
          const p = ps[i];
          const ddx = p.x - cx;
          const ddy = p.y - cy;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 >= r2) continue;
          let f = 1 - d2 / r2;
          f = f * (1.2 - 0.2 * f);
          const k = 1 - Math.exp(-26 * f * subDt);
          p.vx += (tvx - p.vx) * k;
          p.vy += (tvy - p.vy) * k;
        }
      } else if (tool === 'stylus') {
        const r2 = r * r;
        const sideSpeed = Math.min(speed * 0.62 + 45, 820);
        for (let i = 0; i < N; i++) {
          const p = ps[i];
          const ddx = p.x - cx;
          const ddy = p.y - cy;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 >= r2) continue;
          const f = 1 - d2 / r2;
          const side = ddx * nx + ddy * ny;
          const sgn = side === 0 ? (p.deflect >= 0 ? 1 : -1) : side > 0 ? 1 : -1;
          const lat = Math.min(Math.abs(side) / (r * 0.55), 1);
          const push = sideSpeed * (0.45 + 0.55 * f) * (1 - 0.5 * lat);
          const tvx = nx * sgn * push + vx * 0.22;
          const tvy = ny * sgn * push + vy * 0.22;
          const k = 1 - Math.exp(-26 * f * subDt);
          p.vx += (tvx - p.vx) * k;
          p.vy += (tvy - p.vy) * k;
          p.a += angleDiff(strokeAng + p.deflect * 0.16, p.a) * (1 - Math.exp(-9 * f * subDt));
        }
      } else if (tool === 'whisk') {
        const r2 = r * r;
        const twist = Math.min(160 + speed * 0.42, 520);
        for (let i = 0; i < N; i++) {
          const p = ps[i];
          const ddx = p.x - cx;
          const ddy = p.y - cy;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 >= r2) continue;
          const f = 1 - d2 / r2;
          const d = Math.sqrt(d2) + 2;
          const tx = -ddy / d;
          const ty = ddx / d;
          const tvx = tx * twist + vx * 0.15;
          const tvy = ty * twist + vy * 0.15;
          const k = 1 - Math.exp(-20 * f * subDt);
          p.vx += (tvx - p.vx) * k;
          p.vy += (tvy - p.vy) * k;
          p.a += angleDiff(Math.atan2(ty, tx) + p.deflect * 0.22, p.a) * (1 - Math.exp(-6 * f * subDt));
        }
      } else if (tool === 'puff') {
        const r2 = r * r;
        for (let i = 0; i < N; i++) {
          const p = ps[i];
          const ddx = p.x - cx;
          const ddy = p.y - cy;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 >= r2) continue;
          const f = 1 - d2 / r2;
          const d = Math.sqrt(d2) + 2;
          const gust = (120 + speed * 0.25) * (0.55 + 0.55 * f);
          const tx = ddx / d;
          const ty = ddy / d;
          const tvx = tx * gust + vx * 0.12;
          const tvy = ty * gust + vy * 0.12;
          const k = 1 - Math.exp(-22 * f * subDt);
          p.vx += (tvx - p.vx) * k;
          p.vy += (tvy - p.vy) * k;
          p.a += angleDiff(Math.atan2(ty, tx) + p.deflect * 0.25, p.a) * (1 - Math.exp(-9 * f * subDt));
        }
      }
      // 'pinch' is driven entirely by hold in applyHeldTool().
    }
  }

  // ---------------------------------------------------------------- rendering

  render() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const { w, h, particles: ps } = this;
    ctx.clearRect(0, 0, w, h);

    ctx.lineCap = 'round';
    // Soft cast shadow under the filings gives them a little lift off the paper.
    ctx.strokeStyle = this.shadowCss;
    ctx.lineWidth = 2.7;
    ctx.beginPath();
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      const hx = Math.cos(p.a) * p.len * 0.5;
      const hy = Math.sin(p.a) * p.len * 0.5;
      ctx.moveTo(p.x - hx + 1.1, p.y - hy + 1.4);
      ctx.lineTo(p.x + hx + 1.1, p.y + hy + 1.4);
    }
    ctx.stroke();

    ctx.lineWidth = 1.75;
    for (let rel = 0; rel < 4; rel++) {
      const shade = rel === 0 ? 0 : rel === 1 ? 1 : rel === 2 ? 2 : 3;
      ctx.strokeStyle = this.shadeCss[shade];
      ctx.beginPath();
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        if (p.shade !== shade) continue;
        const hx = Math.cos(p.a) * p.len * 0.5;
        const hy = Math.sin(p.a) * p.len * 0.5;
        ctx.moveTo(p.x - hx, p.y - hy);
        ctx.lineTo(p.x + hx, p.y + hy);
      }
      ctx.stroke();
    }

    for (const m of this.magnets) this.drawMagnet(ctx, m);
  }

  drawMagnet(ctx, m) {
    const power = m.power;
    const { x, y, angle } = m;

    if (power > 0.01) {
      const glow = ctx.createRadialGradient(x, y, 8, x, y, 118);
      glow.addColorStop(0, `rgba(212, 255, 95, ${0.22 * power})`);
      glow.addColorStop(0.45, `rgba(212, 255, 95, ${0.08 * power})`);
      glow.addColorStop(1, 'rgba(212, 255, 95, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, 118, 0, TAU);
      ctx.fill();
    }

    if (m.pulseT >= 0) {
      const t = clamp(m.pulseT / PULSE_TIME, 0, 1);
      const ease = 1 - (1 - t) * (1 - t);
      ctx.save();
      ctx.strokeStyle = `rgba(212, 255, 95, ${(1 - t) * 0.55})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 54 + ease * 96, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // Body drop shadow.
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 7;
    roundRectPath(ctx, -50, -19, 100, 38, 15);
    ctx.fillStyle = '#1b1e1b';
    ctx.fill();
    ctx.restore();

    // Ferrite body.
    const body = ctx.createLinearGradient(0, -19, 0, 19);
    body.addColorStop(0, '#3b403b');
    body.addColorStop(0.48, '#222622');
    body.addColorStop(1, '#111311');
    roundRectPath(ctx, -50, -19, 100, 38, 15);
    ctx.fillStyle = body;
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, -50, -19, 100, 38, 15);
    ctx.clip();

    // Steel pole faces (S left, N right along the magnet's axis).
    for (const side of [-1, 1]) {
      const px = side < 0 ? -50 : 35;
      const pole = ctx.createLinearGradient(0, -19, 0, 19);
      pole.addColorStop(0, '#eef1ec');
      pole.addColorStop(0.4, '#b9c0ba');
      pole.addColorStop(1, '#727a75');
      ctx.fillStyle = pole;
      ctx.fillRect(px, -19, 15, 38);
      ctx.strokeStyle = 'rgba(0,0,0,.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(side < 0 ? -35 : 35, -19);
      ctx.lineTo(side < 0 ? -35 : 35, 19);
      ctx.stroke();
      ctx.fillStyle = '#252922';
      ctx.font = '700 9px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(side < 0 ? 'S' : 'N', side < 0 ? -42.5 : 42.5, 0.5);
    }

    // Copper windings.
    for (let i = 0; i < 7; i++) {
      const wx = -27.5 + i * 9;
      const copper = ctx.createLinearGradient(wx - 3, 0, wx + 3, 0);
      copper.addColorStop(0, '#6f3a20');
      copper.addColorStop(0.45, '#e0a06a');
      copper.addColorStop(0.65, '#b96c3e');
      copper.addColorStop(1, '#5f311b');
      ctx.strokeStyle = copper;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(wx, -17);
      ctx.lineTo(wx, 17);
      ctx.stroke();
      // Bright wire glint; warms up when energised.
      ctx.strokeStyle = power > 0.2 ? `rgba(238, 255, 190, ${0.2 + 0.45 * power})` : 'rgba(255, 220, 190, 0.22)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(wx - 1.4, -15);
      ctx.lineTo(wx - 1.4, 15);
      ctx.stroke();
    }

    // Energised inner rim.
    if (power > 0.02) {
      roundRectPath(ctx, -47.5, -16.5, 95, 33, 12.5);
      ctx.strokeStyle = `rgba(212, 255, 95, ${0.55 * power})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();

    // Outer edge highlight.
    roundRectPath(ctx, -49.5, -18.5, 99, 37, 14.5);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Unrotated instrument label with LED.
    const vertical = Math.abs(Math.sin(angle));
    const labelY = y + 36 + vertical * 32;
    const label = m.name.toUpperCase();
    ctx.save();
    ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
    const textW = ctx.measureText(label).width;
    const pillW = Math.max(64, textW + 32);
    const pillH = 22;
    ctx.shadowColor = 'rgba(0,0,0,.25)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;
    roundRectPath(ctx, x - pillW / 2, labelY - pillH / 2, pillW, pillH, 11);
    ctx.fillStyle = 'rgba(20, 22, 19, 0.9)';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // LED dot.
    const ledX = x - pillW / 2 + 12;
    if (power > 0.05) {
      ctx.fillStyle = `rgba(212, 255, 95, ${0.22 * power})`;
      ctx.beginPath();
      ctx.arc(ledX, labelY, 7, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = power > 0.5 ? '#d4ff5f' : power > 0.05 ? '#97a35f' : '#5c6258';
    ctx.beginPath();
    ctx.arc(ledX, labelY, 3.2, 0, TAU);
    ctx.fill();

    ctx.fillStyle = power > 0.5 ? '#f4f1e7' : 'rgba(244, 241, 231, 0.72)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, ledX + 9, labelY + 0.5);
    ctx.restore();
  }
}
