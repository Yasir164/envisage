/* Orbit: a planet on an ellipse, placed by solving Kepler's equation */
import { TAU, lerp, stage, placeDust } from '../shared.js';

export const orbit = {
  id: 'orbit',
  name: 'Orbit',
  aliases: ['orbit', 'planet', 'kepler', 'ellipse', 'satellite', 'solar system', 'gravity', 'sun', 'moon orbit'],
  lede: 'A planet is always falling toward its star, but it moves sideways fast enough that it keeps missing. That endless miss is an orbit.',
  formula: '<i>T</i>² ∝ <i>a</i>³ / <i>M</i>',
  energyLabels: null,
  roles: [['star', 0.15], ['path', 0.19], ['radius', 0.07], ['sweep', 0.12], ['planet', 0.09], ['trail', 0.12], ['dust', 0.26]],
  params: { e: 0.55, M: 1 },
  steps: [
    { title: 'Closest pass', body: 'Gravity is strongest here and the planet moves fastest. It is going too fast to fall in, so it swings around.' },
    { title: 'Climbing away', body: 'As it moves out, the star pulls back on it. Speed turns into distance.' },
    { title: 'Farthest point', body: 'The slowest part of the orbit. The star’s pull wins and the planet starts to fall back.' },
    { title: 'Falling back in', body: 'It speeds up as it falls toward the star, whips around, and the cycle repeats.' },
  ],
  readoutDefs: [['dist', 'Distance'], ['speed', 'Speed'], ['period', 'One orbit']],
  controls: [
    { type: 'range', key: 'e', label: 'Orbit shape', min: 0, max: 0.85, step: 0.01, fmt: (v) => (v < 0.05 ? 'Round' : v < 0.35 ? 'Slightly stretched' : v < 0.65 ? 'Stretched' : 'Very stretched') },
    { type: 'range', key: 'M', label: 'Star mass', min: 0.4, max: 3, step: 0.05, fmt: (v) => `${v.toFixed(2)} × Sun` },
  ],
  note: 'Kepler’s second law: the faint wedge is the area the planet sweeps in one twelfth of an orbit. Near the star it is short and wide, far away long and thin, but its area never changes.',
  hint: 'Change the orbit shape to see the speed change.',

  compare: { what: 'a round orbit and a stretched one', left: { e: 0 }, right: { e: 0.7 } },

  predict: {
    question: 'This planet’s orbit is stretched. When does it move fastest?',
    options: ['Farthest from the star', 'Its speed never changes', 'Closest to the star'],
    answer: 2,
    why: 'Falling toward the star speeds the planet up, and climbing away slows it down again. Near the star it has fallen the farthest.',
    * run(lab) {
      const speed = () => parseFloat(orbit.readouts().speed);
      orbit.Mn = Math.PI * 0.75; orbit.hist.length = 0;
      const far = lab.row('Farthest point'), near = lab.row('Closest point');
      yield () => orbit.Mn >= Math.PI;
      far.show(speed(), `${speed().toFixed(0)} km/s`);
      yield () => orbit.Mn < 1;                                              // back round to the closest point
      near.show(speed(), `${speed().toFixed(0)} km/s`);
      yield 1;
    },
  },

  init() { this.Mn = 0; this.hist = []; },
  simPeriod() { return 7 * Math.sqrt(1 / this.params.M); },
  update(dt) { this.Mn = (this.Mn + dt * TAU / this.simPeriod()) % TAU; },
  solve(Mn) {
    const e = this.params.e;
    let E = Mn;
    for (let i = 0; i < 7; i++) E -= (E - e * Math.sin(E) - Mn) / (1 - e * Math.cos(E));
    return E;
  },
  pos(E) { return [this.sx + this.a * (Math.cos(E) - this.params.e), this.sy + this.b * Math.sin(E)]; },
  frame() {
    const e = this.params.e;
    this.a = Math.min(stage.w * 0.38, stage.h * 0.62 / Math.sqrt(1 - e * e) * 0.72, 340);
    this.b = this.a * Math.sqrt(1 - e * e);
    this.sx = stage.x + stage.w * 0.5 + this.a * e;   // star sits at a focus, ellipse stays centred
    this.sy = stage.y + stage.h * 0.5;
    this.E = this.solve(this.Mn);
    [this.ppx, this.ppy] = this.pos(this.E);
    const rN = 1 - e * Math.cos(this.E);              // distance in units of a
    this.rN = rN;
    this.vN = Math.sqrt((2 / rN - 1) / ((1 + e) / (1 - e)));  // speed relative to top speed
    this.kf = this.vN * this.vN;
    this.hist.unshift([this.ppx, this.ppy]);
    if (this.hist.length > 40) this.hist.length = 40;
    this.glowCenter = { x: this.ppx, y: this.ppy, r: 130, a: this.kf * 0.6 };
  },
  place(p, t) {
    const u = (p.ri + 0.5) / p.rn;
    switch (p.role) {
      case 'star': {      // a dense, slowly churning ball: mass, not motion, so it stays graphite
        const r = 24 * Math.cbrt(p.s1);
        const a = p.ri * 2.399963 + t * (0.3 + p.s2 * 0.4);
        p.tx = this.sx + Math.cos(a) * r; p.ty = this.sy + Math.sin(a) * r * 0.96;
        p.ta = a + Math.PI / 2; p.tw = 0.9; p.tg = 0; p.k = 160; break;
      }
      case 'path': {
        const E = u * TAU;
        [p.tx, p.ty] = this.pos(E);
        p.ta = Math.atan2(this.b * Math.cos(E), -this.a * Math.sin(E)); p.tw = 0.36; p.tg = 0; p.k = 80; break;
      }
      case 'radius': {
        p.tx = lerp(this.sx, this.ppx, u); p.ty = lerp(this.sy, this.ppy, u);
        p.ta = Math.atan2(this.ppy - this.sy, this.ppx - this.sx); p.tw = 0.5; p.tg = 0; p.k = 380; break;
      }
      case 'sweep': {     // equal-area wedge: positions from the last 1/12 of an orbit
        const Mb = this.Mn - (p.s1) * TAU / 12;
        const [qx, qy] = this.pos(this.solve(((Mb % TAU) + TAU) % TAU));
        const s = Math.sqrt(p.s2);
        p.tx = lerp(this.sx, qx, s); p.ty = lerp(this.sy, qy, s);
        p.ta = Math.atan2(qy - this.sy, qx - this.sx); p.tw = 0.22; p.tg = this.kf * 0.12; p.k = 260; break;
      }
      case 'planet': {
        const r = 10 * Math.sqrt(u);
        const a = p.ri * 2.399963 + t * 1.2;
        p.tx = this.ppx + Math.cos(a) * r; p.ty = this.ppy + Math.sin(a) * r;
        p.ta = a + Math.PI / 2; p.tw = 0.95; p.tg = 0.25 + this.kf * 0.75; p.k = 480; break;
      }
      case 'trail': {
        const hs = this.hist;
        const h = hs[Math.min(hs.length - 1, Math.floor(u * hs.length))] || [this.ppx, this.ppy];
        p.tx = h[0] + (p.s1 - 0.5) * 8; p.ty = h[1] + (p.s2 - 0.5) * 8;
        p.ta = p.s3 * TAU; p.tw = 0.5 * (1 - u); p.tg = this.kf * 0.5 * (1 - u); p.k = 300; break;
      }
      default: placeDust(p, t);
    }
  },
  phase() {
    // quarters of orbit *time* (mean anomaly), not of position, so the fast close pass isn't a flash
    return Math.floor(((this.Mn + Math.PI / 4) % TAU) / (Math.PI / 2)) % 4;
  },
  seek(i) { this.Mn = i * Math.PI / 2; this.hist.length = 0; },
  readouts() {
    const { e, M } = this.params;
    const v = 29.8 * Math.sqrt(M) * Math.sqrt(2 / this.rN - 1);   // Earth-like orbit at 1 AU
    const T = Math.sqrt(1 / M);
    return {
      dist: `${this.rN.toFixed(2)} AU`,
      speed: `${v.toFixed(1)} km/s`,
      period: `${T.toFixed(2)} yr`,
      live: `A heavier star pulls harder, so the same orbit takes less time. Around ${M.toFixed(2)} Suns this one takes ${T.toFixed(2)} years${e > 0.05 ? `, and its speed varies ${((1 + e) / (1 - e)).toFixed(1)}× from slowest to fastest` : ''}.`,
    };
  },
};
