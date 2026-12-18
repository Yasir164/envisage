/* Wave: a sine wave travelling along a rope */
import { TAU, lerp, stage, placeDust } from '../shared.js';

export const wave = {
  id: 'wave',
  name: 'Wave',
  aliases: ['wave', 'waves', 'sine', 'rope', 'ripple', 'sound', 'vibration', 'wavelength', 'frequency'],
  lede: 'Shake one end of a rope and a shape travels along it. The shape moves forward, but every bit of the rope only goes up and down.',
  formula: '<i>v</i> = <i>f</i> × <i>λ</i>',
  energyLabels: ['Stretch energy', 'Motion energy'],
  roles: [['rope', 0.42], ['axis', 0.05], ['track', 0.04], ['marker', 0.07], ['span', 0.05], ['source', 0.05], ['dust', 0.32]],
  params: { f: 0.5, A: 0.6, lam: 1.6 },
  steps: [
    { title: 'At a crest', body: 'The marked bit of rope reaches the top and stops for an instant.' },
    { title: 'Moving down', body: 'Its neighbours pull it back down. It is fastest as it crosses the middle line.' },
    { title: 'At a trough', body: 'It stops again at the bottom. It still hasn’t moved sideways at all.' },
    { title: 'Moving up', body: 'It rises one beat behind its left-hand neighbour. That small delay, passed along the rope, is the wave.' },
  ],
  readoutDefs: [['speed', 'Wave speed'], ['period', 'One cycle'], ['height', 'Marker']],
  controls: [
    { type: 'range', key: 'f', label: 'Frequency', min: 0.15, max: 1.5, step: 0.05, fmt: (v) => `${v.toFixed(2)} Hz` },
    { type: 'range', key: 'lam', label: 'Wavelength', min: 0.6, max: 3, step: 0.05, fmt: (v) => `${v.toFixed(2)} m` },
    { type: 'range', key: 'A', label: 'Height', min: 0.15, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 30)} cm` },
  ],
  note: 'The bracket above the rope is one wavelength, crest to crest. Watch it glide right while the marker stays in its lane.',
  hint: 'The marked point only moves up and down.',

  compare: { what: 'a slow shake and a fast one', left: { f: 0.3 }, right: { f: 0.9 } },

  predict: {
    question: 'A wave travels along this rope to the right. What does the marked point do?',
    options: ['Bobs up and down in place', 'Rides along with the wave', 'Drifts slowly to the right'],
    answer: 0,
    why: 'The shape travels, but the rope doesn’t. Each bit only moves up and down, and passes the movement on to the next.',
    * run(lab) {
      const along = () => (wave.mx - wave.x0) / wave.ppm, height = () => wave.params.A * 30 * Math.sin(wave.mphi);
      const crest = lab.row('The wave moved right'), right = lab.row('The marker moved right'), up = lab.row('The marker moved up and down');
      const start = lab.time, from = along();
      let top = height(), bottom = top;
      yield () => { top = Math.max(top, height()); bottom = Math.min(bottom, height()); return lab.time - start >= 4; };
      const { f, lam } = wave.params, cm = (v) => `${Math.round(v)} cm`;
      const gone = f * lam * (lab.time - start) * 100, moved = Math.abs(along() - from) * 100;
      crest.show(gone, cm(gone)); right.show(moved, cm(moved)); up.show(top - bottom, cm(top - bottom));
      yield 1;
    },
  },

  init() { this.ph = 0; },
  update(dt) { this.ph += dt * TAU * this.params.f; },
  frame() {
    const { A, lam } = this.params;
    this.x0 = stage.x + stage.w * 0.07;
    this.x1 = stage.x + stage.w * 0.95;
    this.cy = stage.y + stage.h * 0.52;
    this.ppm = (this.x1 - this.x0) / 4;                 // rope is 4 m long
    this.Apx = A * Math.min(stage.h * 0.26, 150);
    this.k = TAU / (lam * this.ppm);
    this.mx = this.x0 + (this.x1 - this.x0) * 0.62;
    this.mphi = this.ph - this.k * (this.mx - this.x0);
    this.kf = Math.cos(this.mphi) ** 2;
    this.glowCenter = { x: this.mx, y: this.cy - this.Apx * Math.sin(this.mphi), r: 120, a: this.kf * 0.5 };
  },
  yAt(x) { return this.cy - this.Apx * Math.sin(this.ph - this.k * (x - this.x0)); },
  place(p, t) {
    const u = (p.ri + 0.5) / p.rn;
    const { x0, x1, cy, Apx, k } = this;
    switch (p.role) {
      case 'rope': {
        const x = lerp(x0, x1, u);
        const phi = this.ph - k * (x - x0);
        const slope = Apx * k * Math.cos(phi);
        const off = (p.s1 - 0.5) * 4;
        p.tx = x; p.ty = cy - Apx * Math.sin(phi) + off;
        p.ta = Math.atan(slope); p.tw = 0.9;
        p.tg = 0.55 * Math.cos(phi) ** 2; p.k = 380; break;
      }
      case 'axis': {
        p.tx = lerp(x0, x1, u); p.ty = cy; p.ta = 0; p.tw = 0.26; p.tg = 0; p.k = 100; break;
      }
      case 'track': {     // the marker's lane: straight up and down
        p.tx = this.mx; p.ty = cy - Apx - 14 + u * (Apx * 2 + 28);
        p.ta = Math.PI / 2; p.tw = 0.3; p.tg = 0; p.k = 120; break;
      }
      case 'marker': {
        const r = 9 * Math.sqrt(u);
        const a = p.ri * 2.399963 + t;
        p.tx = this.mx + Math.cos(a) * r; p.ty = this.yAt(this.mx) + Math.sin(a) * r;
        p.ta = a; p.tw = 0.98; p.tg = 0.2 + this.kf * 0.8; p.k = 480; break;
      }
      case 'span': {      // one wavelength, crest to crest, riding above the wave
        const lamPx = TAU / k;
        const rc = ((((this.ph - Math.PI / 2) / k) % lamPx) + lamPx) % lamPx;
        const fits = rc + lamPx <= x1 - x0;
        const y = cy - Apx - 30;
        if (u < 0.1 || u > 0.9) {   // end ticks
          const end = u < 0.1 ? rc : rc + lamPx;
          p.tx = x0 + end; p.ty = y - 7 + (u < 0.1 ? u / 0.1 : (u - 0.9) / 0.1) * 14; p.ta = Math.PI / 2;
        } else {
          p.tx = x0 + rc + (u - 0.1) / 0.8 * lamPx; p.ty = y; p.ta = 0;
        }
        p.tw = fits ? 0.55 : 0; p.tg = 0; p.k = 200; break;
      }
      case 'source': {    // the hand shaking the end of the rope
        const sy = this.yAt(x0);
        p.tx = x0 - 16 + (p.s1 - 0.5) * 12; p.ty = sy + (p.s2 - 0.5) * 26;
        p.ta = Math.PI / 2; p.tw = 0.9; p.tg = 0; p.k = 400; break;
      }
      default: placeDust(p, t);
    }
  },
  phase() {
    // equal quarters of the marker's cycle, centred on crest, middle (down), trough, middle (up)
    const d = (((this.mphi - Math.PI / 4) % TAU) + TAU) % TAU;
    return Math.floor(d / (Math.PI / 2)) % 4;
  },
  seek(i) { this.ph = Math.PI / 2 * (i + 1) + this.k * (this.mx - this.x0); },
  readouts() {
    const { f, lam, A } = this.params;
    const h = Math.sin(this.mphi) * A * 30;
    const v = f * lam;
    return {
      speed: `${v.toFixed(2)} m/s`,
      period: `${(1 / f).toFixed(2)} s`,
      height: `${h >= 0 ? '+' : '−'}${Math.abs(h).toFixed(0)} cm`,
      live: `${f.toFixed(2)} Hz × ${lam.toFixed(2)} m = ${v.toFixed(2)} m/s. Each crest moves that fast, while the rope itself goes nowhere.`,
      kf: this.kf, pf: 1 - this.kf,
    };
  },
};
