/* Pendulum: solved numerically (RK4), so big swings behave properly too */
import { TAU, DEG, clamp, lerp, stage, placeDust } from '../shared.js';

export const pendulum = {
  id: 'pendulum',
  name: 'Pendulum',
  aliases: ['pendulum', 'swing', 'clock', 'oscillation', 'harmonic motion', 'simple harmonic', 'gravity swing'],
  lede: 'A weight hanging from a fixed point. Pull it aside, let go, and it swings back and forth, trading height for speed and back again.',
  formula: '<i>T</i> = 2π√<span class="rad"><i>L</i> / <i>g</i></span>',
  energyLabels: ['Height energy', 'Motion energy'],
  roles: [['beam', 0.06], ['plumb', 0.04], ['arc', 0.13], ['rod', 0.11], ['bob', 0.2], ['trail', 0.16], ['dust', 0.3]],
  params: { L: 2, g: 9.81, c: 0.03 },
  steps: [
    { title: 'Turning point', body: 'At the edge of the swing the bob stops for an instant. All of its energy is stored as height.' },
    { title: 'Falling', body: 'Gravity pulls it back toward the centre. Height turns into speed.' },
    { title: 'Lowest point', body: 'It moves fastest here and the energy is all motion. Nothing pulls it sideways, so it keeps going.' },
    { title: 'Climbing', body: 'Momentum carries it up the other side. It slows as speed turns back into height, then the cycle repeats.' },
  ],
  readoutDefs: [['angle', 'Angle'], ['speed', 'Speed'], ['period', 'One swing']],
  controls: [
    { type: 'range', key: 'L', label: 'String length', min: 0.5, max: 3, step: 0.05, fmt: (v) => `${v.toFixed(2)} m` },
    { type: 'seg', key: 'g', label: 'Gravity', options: [['Moon', 1.62], ['Mars', 3.71], ['Earth', 9.81], ['Jupiter', 24.79]] },
    { type: 'range', key: 'c', label: 'Air resistance', min: 0, max: 0.6, step: 0.01, fmt: (v) => (v === 0 ? 'None' : v < 0.15 ? 'Light' : v < 0.35 ? 'Medium' : 'Heavy') },
    { type: 'action', label: 'Release from 35°', run: (c) => c.release() },
  ],
  note: 'The mass of the bob is missing from the formula. A heavy bob and a light one, on the same string, swing in step.',
  hint: 'Drag the bob to choose where it starts.',

  compare: { what: 'the Moon and Earth', left: { g: 1.62 }, right: { g: 9.81 } },

  predict: {
    question: 'Make the string four times longer. How long does one swing take now?',
    options: ['Four times as long', 'Twice as long', 'The same time'],
    answer: 1,
    why: 'Four times the string only doubled the swing. The time grows with the square root of the length, and √4 is 2.',
    * run(lab) {
      for (const [label, L] of [['Short string', 0.75], ['Four times longer', 3]]) {
        const row = lab.row(label);
        lab.set('L', L); pendulum.release();
        const T = yield* lab.cycle(() => pendulum.th);
        row.show(T, `${T.toFixed(1)} s`);
        yield 0.8;
      }
    },
  },

  init() { this.th = 35 * DEG; this.w = 0; this.hist = []; this.dragging = false; },
  release() { this.th = 35 * DEG; this.w = 0; this.hist.length = 0; },
  deriv(th, w) { const { L, g, c } = this.params; return [w, -(g / L) * Math.sin(th) - c * w]; },
  update(dt) {
    if (this.dragging) return;
    const h = dt / 4;                              // RK4, 4 substeps per frame
    for (let s = 0; s < 4; s++) {
      const [a1, b1] = this.deriv(this.th, this.w);
      const [a2, b2] = this.deriv(this.th + a1 * h / 2, this.w + b1 * h / 2);
      const [a3, b3] = this.deriv(this.th + a2 * h / 2, this.w + b2 * h / 2);
      const [a4, b4] = this.deriv(this.th + a3 * h, this.w + b3 * h);
      this.th += (a1 + 2 * a2 + 2 * a3 + a4) * h / 6;
      this.w += (b1 + 2 * b2 + 2 * b3 + b4) * h / 6;
    }
  },
  energy() {
    const { L, g } = this.params;
    const ke = 0.5 * (L * this.w) ** 2;
    const pe = g * L * (1 - Math.cos(this.th));
    const E = ke + pe;
    return { ke, pe, E, kf: E > 1e-6 ? ke / E : 0 };
  },
  frame() {
    const { L, g } = this.params;
    let ppm = stage.h * 0.78 / 3;               // pixels per metre (3 m string fills the stage)
    if (this.twin) ppm = Math.min(ppm, (stage.w / 2 - 40) / (0.574 * Math.max(L, this.twin.params.L)));   // half a stage: fit the longer string's 35° swing, one scale for both
    this.px = stage.x + stage.w * 0.5;
    this.py = stage.y + stage.h * 0.07;
    this.Lpx = L * ppm;
    this.bx = this.px + Math.sin(this.th) * this.Lpx;
    this.by = this.py + Math.cos(this.th) * this.Lpx;
    this.rb = clamp(stage.h * 0.05, 14, 34);
    const e = this.energy();
    this.kf = e.kf;
    this.amp = Math.acos(clamp(1 - e.E / (g * L), -1, 1));
    this.hist.unshift([this.bx, this.by]);
    if (this.hist.length > 34) this.hist.length = 34;
    this.glowCenter = { x: this.bx, y: this.by, r: this.rb * 9, a: this.kf * 0.75 };
  },
  place(p, t) {
    const u = (p.ri + 0.5) / p.rn;
    const { px, py, bx, by, rb, Lpx } = this;
    switch (p.role) {
      case 'beam': {
        const span = Math.min(stage.w * 0.26, 170);
        p.tx = px - span + u * span * 2; p.ty = py - 2 + (p.s1 - 0.5) * 3;
        p.ta = 0; p.tw = 0.85; p.tg = 0; p.k = 160; break;
      }
      case 'plumb': {          // dashed rest line straight down: where the pendulum wants to be
        const len = Lpx + rb + 26;
        p.tx = px; p.ty = py + 10 + u * len; p.ta = Math.PI / 2; p.tw = 0.28; p.tg = 0; p.k = 120; break;
      }
      case 'arc': {            // the path of the current swing
        const a = lerp(-this.amp, this.amp, u);
        p.tx = px + Math.sin(a) * Lpx; p.ty = py + Math.cos(a) * Lpx;
        p.ta = -a; p.tw = this.amp > 0.02 ? 0.34 : 0; p.tg = 0; p.k = 90; break;
      }
      case 'rod': {
        const ang = Math.atan2(by - py, bx - px);
        const L2 = Math.max(0, Lpx - rb);
        const off = (p.s1 - 0.5) * 2.4;
        p.tx = px + Math.cos(ang) * u * L2 - Math.sin(ang) * off;
        p.ty = py + Math.sin(ang) * u * L2 + Math.cos(ang) * off;
        p.ta = ang; p.tw = 0.92; p.tg = 0; p.k = 420; break;
      }
      case 'bob': {            // a small spinning disc; it glows with kinetic energy
        const r = rb * Math.sqrt(u);
        const a = p.ri * 2.399963 + this.th * 1.5 + t * 0.4;
        p.tx = bx + Math.cos(a) * r; p.ty = by + Math.sin(a) * r;
        p.ta = a + Math.PI / 2; p.tw = 0.95;
        p.tg = this.kf * (0.35 + 0.65 * (1 - r / rb)); p.k = 460; break;
      }
      case 'trail': {
        const hs = this.hist;
        const j = Math.min(hs.length - 1, Math.floor(u * hs.length));
        const h = hs[Math.max(0, j)] || [bx, by];
        const spread = rb * 0.7 * (1 - u * 0.5);
        p.tx = h[0] + (p.s1 - 0.5) * spread; p.ty = h[1] + (p.s2 - 0.5) * spread;
        p.ta = p.s3 * TAU; p.tw = 0.55 * (1 - u); p.tg = this.kf * 0.6 * (1 - u); p.k = 300; break;
      }
      default: placeDust(p, t);
    }
  },
  phase() {
    if (this.dragging || this.amp < 0.02) return -1;
    // Swing ≈ A·cos(φ). Splitting φ into equal quarters gives each step the same time on screen;
    // cos(π/8) and cos(3π/8) are where those quarters begin and end.
    const rel = Math.abs(this.th) / this.amp;
    if (rel < 0.383) return 2;
    if (rel > 0.924) return 0;
    return this.th * this.w < 0 ? 1 : 3;
  },
  seek(i) {   // put the bob in the middle of step i, swinging right to left
    const { L, g } = this.params;
    const A = this.amp > 0.05 ? this.amp : 35 * DEG;
    this.th = A * [1, Math.SQRT1_2, 0, -Math.SQRT1_2][i];
    const E = g * L * (1 - Math.cos(A));
    this.w = -Math.sqrt(Math.max(0, 2 * (E - g * L * (1 - Math.cos(this.th))))) / L;
    this.hist.length = 0;
  },
  readouts() {
    const { L, g } = this.params;
    const T = TAU * Math.sqrt(L / g);
    const e = this.energy();
    return {
      angle: `${Math.round(this.th / DEG)}°`,
      speed: `${(L * Math.abs(this.w)).toFixed(2)} m/s`,
      period: `${T.toFixed(2)} s`,
      live: `With a ${L.toFixed(2)} m string and g = ${g} m/s², one full swing there and back takes ${T.toFixed(2)} s.`,
      kf: e.E > 1e-6 ? e.kf : 0, pf: e.E > 1e-6 ? 1 - e.kf : 0,
    };
  },
  hitTest(x, y) { return Math.hypot(x - this.bx, y - this.by) < this.rb + 26; },
  drag(x, y) {
    this.th = clamp(Math.atan2(x - this.px, y - this.py), -170 * DEG, 170 * DEG);
    this.w = 0;
  },
};
