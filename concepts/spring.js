/* Spring: a mass on a spring, following Hooke's law */
import { TAU, clamp, lerp, stage, placeDust } from '../shared.js';

export const spring = {
  id: 'spring',
  name: 'Spring',
  aliases: ['spring', 'hooke', "hooke's law", 'hookes law', 'mass on a spring', 'oscillator', 'bounce', 'elastic', 'slinky'],
  lede: 'A weight hanging on a spring. Pull it down and let go, and it bounces up and down, swapping energy between the stretched spring and its own speed.',
  formula: '<i>T</i> = 2π√<span class="rad"><i>m</i> / <i>k</i></span>',
  energyLabels: ['Spring energy', 'Motion energy'],
  roles: [['beam', 0.05], ['coil', 0.2], ['mass', 0.16], ['eq', 0.05], ['range', 0.04], ['pen', 0.03], ['trace', 0.17], ['dust', 0.3]],
  params: { k: 6, m: 1.2, c: 0.05 },     // one bounce ≈ 2.8 s, the same pace as the pendulum
  steps: [
    { title: 'End of the bounce', body: 'At either end the mass stops for an instant. The spring is stretched or squashed the most and holds all the energy.' },
    { title: 'Pulled back', body: 'The spring pulls or pushes it back toward the balance point. Stored energy turns into speed.' },
    { title: 'Balance point', body: 'The fastest moment. Here the spring’s pull exactly cancels the weight, so nothing speeds it up or slows it down.' },
    { title: 'Overshooting', body: 'Momentum carries it past the middle. Now the spring works against it, slowing it until it stops at the other end.' },
  ],
  readoutDefs: [['pos', 'From balance'], ['speed', 'Speed'], ['period', 'One bounce']],
  controls: [
    { type: 'range', key: 'k', label: 'Spring stiffness', min: 5, max: 60, step: 1, fmt: (v) => `${v} N/m` },
    { type: 'range', key: 'm', label: 'Mass', min: 0.2, max: 3, step: 0.05, fmt: (v) => `${v.toFixed(2)} kg` },
    { type: 'range', key: 'c', label: 'Friction', min: 0, max: 0.8, step: 0.01, fmt: (v) => (v === 0 ? 'None' : v < 0.2 ? 'Light' : v < 0.45 ? 'Medium' : 'Heavy') },
    { type: 'action', label: 'Release from 30 cm', run: (c) => { c.x = 0.3; c.v = 0; } },
  ],
  note: 'Pull it twice as far and each bounce still takes the same time: a bigger bounce is also a faster one. The trace on the right is the mass’s height over time, and it draws a wave.',
  hint: 'Drag the mass to stretch the spring.',

  compare: { what: 'a light weight and a heavy one', left: { m: 0.6 }, right: { m: 2.4 } },

  predict: {
    question: 'Pull the weight down twice as far before letting go. How long does one bounce take?',
    options: ['The same time', 'Twice as long', 'Half as long'],
    answer: 0,
    why: 'It has twice as far to go, but the spring also pulls twice as hard, so it moves twice as fast. The two cancel out.',
    * run(lab) {
      for (const [label, x] of [['Pulled 15 cm', 0.15], ['Pulled 30 cm', 0.3]]) {
        const row = lab.row(label);
        spring.x = x; spring.v = 0;
        const T = yield* lab.cycle(() => spring.x);
        row.show(T, `${T.toFixed(1)} s`);
        yield 0.8;
      }
    },
  },

  init() { this.x = 0.3; this.v = 0; this.hist = []; this.acc = 0; this.dragging = false; },
  deriv(x, v) { const { k, m, c } = this.params; return [v, -(k / m) * x - c * v]; },
  update(dt) {
    // record the trace in simulation time, so pausing freezes it and slow motion doesn't stretch it
    this.acc += dt;
    while (this.acc >= 0.02) { this.acc -= 0.02; this.hist.unshift(this.x); }
    if (this.hist.length > 220) this.hist.length = 220;
    if (this.dragging) return;
    const h = dt / 4;
    for (let s = 0; s < 4; s++) {                 // RK4, as for the pendulum
      const [a1, b1] = this.deriv(this.x, this.v);
      const [a2, b2] = this.deriv(this.x + a1 * h / 2, this.v + b1 * h / 2);
      const [a3, b3] = this.deriv(this.x + a2 * h / 2, this.v + b2 * h / 2);
      const [a4, b4] = this.deriv(this.x + a3 * h, this.v + b3 * h);
      this.x += (a1 + 2 * a2 + 2 * a3 + a4) * h / 6;
      this.v += (b1 + 2 * b2 + 2 * b3 + b4) * h / 6;
    }
  },
  energy() {
    const { k, m } = this.params;
    const ke = 0.5 * m * this.v * this.v, pe = 0.5 * k * this.x * this.x, E = ke + pe;
    return { E, kf: E > 1e-6 ? ke / E : 0 };
  },
  frame() {
    const { k, m } = this.params;
    this.ppm = stage.h * 0.5;                       // pixels per metre of stretch
    this.cx = stage.x + stage.w * 0.3;
    this.ay = stage.y + stage.h * 0.08;             // where the spring hangs from
    this.eqY = this.ay + stage.h * 0.42;            // balance point
    this.my = this.eqY + this.x * this.ppm;         // centre of the mass
    this.s = clamp(stage.h * 0.085, 26, 54) * clamp(Math.cbrt(m), 0.65, 1.5);   // heavier = bigger block
    const e = this.energy();
    this.kf = e.kf;
    this.A = Math.sqrt(2 * e.E / k);
    this.tx0 = this.cx + stage.w * 0.2;
    this.tx1 = stage.x + stage.w * 0.97;
    this.glowCenter = { x: this.cx, y: this.my, r: this.s * 5, a: this.kf * 0.7 };
  },
  place(p, t) {
    const u = (p.ri + 0.5) / p.rn;
    const { cx, ay, eqY, my, s, ppm } = this;
    switch (p.role) {
      case 'beam': {
        const span = Math.min(stage.w * 0.15, 110);
        p.tx = cx - span + u * span * 2; p.ty = ay - 2 + (p.s1 - 0.5) * 3;
        p.ta = 0; p.tw = 0.85; p.tg = 0; p.k = 160; break;
      }
      case 'coil': {          // a helix seen from the side: the back half of each turn is dimmer
        const top = ay + 4, len = my - s / 2 - top, turns = 11, w = clamp(stage.w * 0.032, 12, 24);
        const phi = u * turns * TAU;
        p.tx = cx + Math.sin(phi) * w; p.ty = top + u * len;
        p.ta = Math.atan2(len, Math.cos(phi) * turns * TAU * w);
        p.tw = 0.35 + 0.6 * (Math.cos(phi) + 1) / 2;
        p.tg = this.kf * u * u * 0.5;               // lower coils move faster, so they carry more motion energy
        p.k = 420; break;
      }
      case 'mass': {          // a cross-hatched block
        const cols = Math.ceil(Math.sqrt(p.rn)), rows = Math.ceil(p.rn / cols);
        const col = p.ri % cols, row = Math.floor(p.ri / cols);
        const fx = col / Math.max(1, cols - 1) - 0.5, fy = row / Math.max(1, rows - 1) - 0.5;
        p.tx = cx + fx * s + (p.s1 - 0.5) * 2; p.ty = my + fy * s + (p.s2 - 0.5) * 2;
        p.ta = row % 2 ? 0.7 : -0.7; p.tw = 0.95;
        p.tg = this.kf * (0.45 + 0.55 * (1 - 2 * Math.max(Math.abs(fx), Math.abs(fy)))); p.k = 460; break;
      }
      case 'eq': {            // balance line, which also serves as the trace's time axis
        p.tx = lerp(cx - stage.w * 0.12, this.tx1, u); p.ty = eqY; p.ta = 0; p.tw = 0.26; p.tg = 0; p.k = 100; break;
      }
      case 'range': {         // how far the bounce reaches, with end ticks
        const x = cx - s / 2 - 28, top = eqY - this.A * ppm, bot = eqY + this.A * ppm;
        if (u < 0.08 || u > 0.92) { p.tx = x - 6 + ((u < 0.08 ? u / 0.08 : (u - 0.92) / 0.08)) * 12; p.ty = u < 0.08 ? top : bot; p.ta = 0; }
        else { p.tx = x; p.ty = lerp(top, bot, (u - 0.08) / 0.84); p.ta = Math.PI / 2; }
        p.tw = this.A > 0.01 ? 0.4 : 0; p.tg = 0; p.k = 160; break;
      }
      case 'pen': {           // faint link from the mass to the pen drawing the trace
        p.tx = lerp(cx + s / 2 + 6, this.tx0, u); p.ty = my; p.ta = 0; p.tw = 0.22; p.tg = 0; p.k = 400; break;
      }
      case 'trace': {         // pen recorder: newest sample at the left, older ones scroll right
        const hs = this.hist, j = Math.floor(u * 220);
        const has = j < hs.length;
        const y0 = has ? hs[j] : 0, y1 = has && j + 1 < hs.length ? hs[j + 1] : y0;
        p.tx = lerp(this.tx0, this.tx1, u); p.ty = eqY + y0 * ppm;
        p.ta = Math.atan2((y1 - y0) * ppm, (this.tx1 - this.tx0) / 220);
        p.tw = has ? 0.75 * (1 - u * 0.6) : 0; p.tg = 0; p.k = 300; break;
      }
      default: placeDust(p, t);
    }
  },
  phase() {
    if (this.dragging || this.A < 0.005) return -1;
    const rel = Math.abs(this.x) / this.A;         // same equal-time quarters as the pendulum
    if (rel < 0.383) return 2;
    if (rel > 0.924) return 0;
    return this.x * this.v < 0 ? 1 : 3;
  },
  seek(i) {   // middle of step i, moving upward (from stretched toward squashed)
    const { k, m } = this.params;
    const A = this.A > 0.02 ? this.A : 0.3;
    this.x = A * [1, Math.SQRT1_2, 0, -Math.SQRT1_2][i];
    this.v = -Math.sqrt(Math.max(0, (k / m) * (A * A - this.x * this.x)));
  },
  readouts() {
    const { k, m } = this.params;
    const T = TAU * Math.sqrt(m / k);
    const cm = this.x * 100;
    return {
      pos: `${cm >= 0 ? '+' : '−'}${Math.abs(cm).toFixed(0)} cm`,
      speed: `${Math.abs(this.v).toFixed(2)} m/s`,
      period: `${T.toFixed(2)} s`,
      live: `A ${m.toFixed(2)} kg mass on a ${k} N/m spring bounces once every ${T.toFixed(2)} s. A stiffer spring is quicker; a heavier mass is slower.`,
      kf: this.kf, pf: 1 - this.kf,
    };
  },
  hitTest(x, y) { return Math.abs(x - this.cx) < this.s / 2 + 18 && Math.abs(y - this.my) < this.s / 2 + 18; },
  drag(x, y) { this.x = clamp((y - this.eqY) / this.ppm, -0.5, 0.5); this.v = 0; },
};
