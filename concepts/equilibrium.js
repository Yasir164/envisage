/* Equilibrium: a reaction that runs both ways at once */
import { TAU, clamp, rand, BASE_N, BOX_ASPECT, fitBox, placeBoxEdge, placeOutsideBox } from '../shared.js';

// Atoms in a box bond into pairs (2A → A₂) when a collision carries enough energy over the barrier,
// and pairs break apart (A₂ → 2A) when jostled hard enough. Both run all the time: equilibrium is
// simply when they happen equally often. Collision energies follow the Boltzmann spread, so the
// share of collisions that react comes out as e^(−barrier / temperature) without being written in.
const ATOM_SHARE = 0.42;
const ATOM_MAX = Math.floor(Math.floor(BASE_N * ATOM_SHARE) / 6);   // 6 dots per atom at the starting size
const RA = 0.016;                                       // atom radius, in box widths
const BOND = 1.5 * RA;                                  // distance between the two atoms of a molecule
const RM = RA + BOND / 2;                               // a molecule's reach when it hits something
const S0 = 0.3;                                         // thermal speed scale at temperature 1, box widths per second
const BOND_E = 3.5;                                     // energy a bond holds, in units of room-temperature kT
const NU = 27;                                          // how often a molecule's jostling could break it, per second
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(TAU * Math.random());

export const equilibrium = {
  id: 'equilibrium',
  name: 'Equilibrium',
  aliases: ['equilibrium', 'chemical equilibrium', 'dynamic equilibrium', 'reversible reaction', 'reaction', 'chemical reaction', 'chemistry', 'chemical', 'reaction rate', 'activation energy', 'catalyst', 'le chatelier', 'collision theory', 'bond', 'molecule'],
  lede: 'Many reactions run both ways at once. Atoms join into molecules while molecules break back into atoms, until both happen equally often and the mix stops changing.',
  formula: '2<i>A</i> ⇌ <i>A</i>₂',
  energyLabels: ['Single atoms', 'In molecules'],
  roles: [['box', 0.07], ['atom', ATOM_SHARE], ['dust', 0.51]],
  params: { n: Math.min(60, ATOM_MAX - (ATOM_MAX % 2)), temp: 1, ea: 2 },
  steps: [
    { title: 'Single atoms', body: 'The box starts with single atoms flying around. When two collide hard enough, they bond into a molecule, A₂.' },
    { title: 'Molecules form', body: 'Most collisions are too gentle to get over the energy barrier, so the atoms just bounce off. The few hard ones form bonds, and with so many free atoms, molecules pile up fast.' },
    { title: 'Molecules break', body: 'Molecules get jostled too, and now and then one gets enough energy to split. The more molecules there are, the more often that happens.' },
    { title: 'Balance', body: 'Molecules now form and break equally often. Both reactions keep going, but the totals stop changing. That is equilibrium.' },
  ],
  readoutDefs: [['single', 'Single atoms'], ['pairs', 'Molecules'], ['rates', 'Formed : broken']],
  controls: [
    { type: 'range', key: 'n', label: 'Atoms', min: 20, max: ATOM_MAX - (ATOM_MAX % 2), step: 2, fmt: (v) => `${v}` },
    { type: 'range', key: 'temp', label: 'Temperature', min: 0.6, max: 1.8, step: 0.05, fmt: (v) => (v < 0.85 ? 'Cool' : v < 1.25 ? 'Room' : 'Hot') },
    { type: 'range', key: 'ea', label: 'Energy barrier', min: 0.5, max: 4, step: 0.1, fmt: (v) => (v < 1.4 ? 'Low' : v < 2.6 ? 'Medium' : 'High') },
    { type: 'action', label: 'Start over', run: (c) => c.reset() },
  ],
  note: 'Lower the energy barrier, the way a catalyst does: balance comes sooner, but the final mix is the same. Heat is different. It helps breaking more than forming, so a hot mixture settles with fewer molecules.',
  hint: 'Atoms glow when they move fast enough to bond.',

  compare: { what: 'a cool mix and a hot one', left: { temp: 0.7 }, right: { temp: 1.7 } },

  predict: {
    question: 'Atoms here keep pairing into molecules and breaking apart, in balance. What happens if you heat them?',
    options: ['More molecules form', 'The balance stays the same', 'Fewer molecules are left'],
    answer: 2,
    why: 'Heat speeds up both directions, but breaking apart speeds up more. The mix finds a new balance, with fewer molecules.',
    setup() { equilibrium.seek(3); for (let k = 0; k < 600; k++) equilibrium.update(1 / 60); },   // well settled
    * run(lab) {
      const average = function* (seconds) {                                 // it jitters from moment to moment, so average
        const until = lab.time + seconds;
        let sum = 0, n = 0;
        yield () => { sum += equilibrium.pairs; n++; return lab.time >= until; };
        return sum / n;
      };
      const cool = lab.row('Molecules at room temperature'), hot = lab.row('Molecules when hot');
      lab.speed(2);
      lab.say('Counting molecules at room temperature.');
      const a = yield* average(6);
      cool.show(a, `about ${Math.round(a)}`);
      lab.set('temp', 1.8);
      lab.say('Heating up.');
      yield* average(5);
      lab.say('Counting again, now that it’s hot.');
      const b = yield* average(8);
      hot.show(b, `about ${Math.round(b)}`);
      yield 0.8;
    },
  },

  init() { this.reset(); },
  reset() {
    const n = this.params.n;
    this.mn = n;
    this.X = new Float64Array(ATOM_MAX); this.Y = new Float64Array(ATOM_MAX);
    this.VX = new Float64Array(ATOM_MAX); this.VY = new Float64Array(ATOM_MAX);
    this.ANG = new Float64Array(ATOM_MAX); this.OM = new Float64Array(ATOM_MAX);   // a molecule's angle and spin
    this.AX = new Float64Array(ATOM_MAX); this.AY = new Float64Array(ATOM_MAX);    // where each atom is drawn
    this.G = new Float64Array(ATOM_MAX);                                           // flash when a bond forms or breaks
    this.mate = new Int16Array(ATOM_MAX).fill(-1);                                 // bonded partner, or -1
    const s = S0 * Math.sqrt(this.params.temp);
    for (let i = 0; i < ATOM_MAX; i++) {
      let x, y, tries = 0;
      do { x = rand(RA * 1.5, 1 - RA * 1.5); y = rand(RA * 1.5, BOX_ASPECT - RA * 1.5); }
      while (i < n && tries++ < 80 && this.crowded(x, y, i));
      this.X[i] = x; this.Y[i] = y;
      this.VX[i] = gauss() * s; this.VY[i] = gauss() * s;
    }
    this.rf = 0; this.rb = 0; this.nf = 0; this.nb = 0;   // forming / breaking rates (smoothed) and event counts
    this.formed = 0; this.pairs = 0; this.latch = 0;
  },
  crowded(x, y, upto) {
    for (let j = 0; j < upto; j++) if ((this.X[j] - x) ** 2 + (this.Y[j] - y) ** 2 < (2.4 * RA) ** 2) return true;
    return false;
  },
  bond(a, b) {            // a < b: a carries the molecule's motion from now on
    const { X, Y, VX, VY } = this;
    this.ANG[a] = Math.atan2(Y[b] - Y[a], X[b] - X[a]);
    this.OM[a] = rand(-1.5, 1.5);
    X[a] = (X[a] + X[b]) / 2; Y[a] = (Y[a] + Y[b]) / 2;
    VX[a] = (VX[a] + VX[b]) / 2; VY[a] = (VY[a] + VY[b]) / 2;               // momentum is kept
    this.mate[a] = b; this.mate[b] = a;
    this.G[a] = this.G[b] = 1; this.nf++; this.formed++;
  },
  unbond(a) {
    const { X, Y, VX, VY } = this, b = this.mate[a];
    const c = Math.cos(this.ANG[a]), s = Math.sin(this.ANG[a]);
    const cx = X[a], cy = Y[a], vx = VX[a], vy = VY[a];
    const vs = 2 * S0 * Math.sqrt(this.params.temp) * rand(0.8, 1.4);        // the two fly apart
    X[a] = cx - c * RA * 1.05; Y[a] = cy - s * RA * 1.05; X[b] = cx + c * RA * 1.05; Y[b] = cy + s * RA * 1.05;
    VX[a] = vx - c * vs / 2; VY[a] = vy - s * vs / 2; VX[b] = vx + c * vs / 2; VY[b] = vy + s * vs / 2;
    this.mate[a] = this.mate[b] = -1;
    this.G[a] = this.G[b] = 1; this.nb++;
  },
  step(h) {
    const n = this.mn, { X, Y, VX, VY, mate } = this;
    const T = this.params.temp, barrier = this.params.ea * S0 * S0;
    const rider = (i) => mate[i] >= 0 && mate[i] < i;                      // second atom of a molecule: moves with the first
    for (let i = 0; i < n; i++) {
      if (rider(i)) continue;
      const r = mate[i] < 0 ? RA : RM;
      X[i] += VX[i] * h; Y[i] += VY[i] * h;
      if (mate[i] >= 0) this.ANG[i] += this.OM[i] * h;
      if (X[i] < r) { X[i] = 2 * r - X[i]; VX[i] = Math.abs(VX[i]); }
      if (X[i] > 1 - r) { X[i] = 2 * (1 - r) - X[i]; VX[i] = -Math.abs(VX[i]); }
      if (Y[i] < r) { Y[i] = 2 * r - Y[i]; VY[i] = Math.abs(VY[i]); }
      if (Y[i] > BOX_ASPECT - r) { Y[i] = 2 * (BOX_ASPECT - r) - Y[i]; VY[i] = -Math.abs(VY[i]); }
    }
    for (let i = 0; i < n; i++) {
      if (rider(i)) continue;
      for (let j = i + 1; j < n; j++) {
        if (rider(j)) continue;
        const fi = mate[i] < 0, fj = mate[j] < 0;
        const rr = (fi ? RA : RM) + (fj ? RA : RM);
        const dx = X[j] - X[i], dy = Y[j] - Y[i], d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
        const vn = (VX[j] - VX[i]) * nx + (VY[j] - VY[i]) * ny;
        if (vn >= 0) continue;                                             // already moving apart
        // head-on energy of the collision (reduced mass ½): enough to cross the barrier?
        if (fi && fj && 0.25 * vn * vn > barrier) { this.bond(i, j); break; }
        const wi = fi ? 1 : 2, wj = fj ? 1 : 2;                            // otherwise an elastic bounce
        const J = (2 * vn) / (1 / wi + 1 / wj);
        VX[i] += (J / wi) * nx; VY[i] += (J / wi) * ny;
        VX[j] -= (J / wj) * nx; VY[j] -= (J / wj) * ny;
      }
    }
    const pBreak = NU * Math.exp(-(this.params.ea + BOND_E) / T) * h;      // breaking must climb the barrier plus the bond
    for (let i = 0; i < n; i++) if (mate[i] > i && Math.random() < pBreak) this.unbond(i);
    // thermostat: the box sits in surroundings at the chosen temperature, so nudge the average energy there
    let ke = 0, count = 0;
    for (let i = 0; i < n; i++) if (!rider(i)) { ke += (mate[i] < 0 ? 0.5 : 1) * (VX[i] ** 2 + VY[i] ** 2); count++; }
    const target = count * T * S0 * S0;
    const lam = clamp(Math.sqrt(1 + (h / 0.4) * (target / Math.max(ke, 1e-9) - 1)), 0.9, 1.1);
    for (let i = 0; i < n; i++) if (!rider(i)) { VX[i] *= lam; VY[i] *= lam; }
    this.rf += (this.nf - this.rf * h) / 2.5; this.nf = 0;                // rates per second, smoothed over ~2.5 s
    this.rb += (this.nb - this.rb * h) / 2.5; this.nb = 0;
  },
  track() {
    let pairs = 0;
    for (let i = 0; i < this.mn; i++) if (this.mate[i] > i) pairs++;
    this.pairs = pairs;
    const imb = (this.rf - this.rb) / (this.rf + this.rb + 1e-9);
    const now = this.formed < Math.max(2, this.mn * 0.05) ? 0 : imb > 0.5 ? 1 : imb > 0.15 ? 2 : 3;
    this.latch = Math.max(this.latch, now);                                // the story only moves forward
  },
  update(dt) {
    if (this.params.n !== this.mn) this.reset();
    const subs = Math.max(1, Math.ceil(dt / 0.008));                       // small steps so fast atoms can't tunnel
    for (let s = 0; s < subs; s++) this.step(dt / subs);
    for (let i = 0; i < this.mn; i++) this.G[i] = Math.max(0, this.G[i] - dt * 1.6);
    this.track();
  },
  frame() {
    fitBox(this);
    this.glowCenter = null;
    const { X, Y, mate } = this;
    for (let i = 0; i < this.mn; i++) {
      const m = mate[i];
      if (m < 0) { this.AX[i] = X[i]; this.AY[i] = Y[i]; }
      else if (m > i) {
        const c = Math.cos(this.ANG[i]) * BOND / 2, s = Math.sin(this.ANG[i]) * BOND / 2;
        this.AX[i] = X[i] - c; this.AY[i] = Y[i] - s; this.AX[m] = X[i] + c; this.AY[m] = Y[i] + s;
      }
    }
  },
  place(p, t) {
    p.rigid = false;
    if (p.role === 'box') { placeBoxEdge(p, (p.ri + 0.5) / p.rn, this); return; }
    // a bigger swarm draws each atom with more dots; dealing them out in turn keeps every dot on its own atom
    const dots = Math.floor(p.rn / ATOM_MAX), i = p.ri % ATOM_MAX, slot = Math.floor(p.ri / ATOM_MAX);
    if (p.role !== 'atom' || i >= this.mn || slot >= dots) { placeOutsideBox(p, t, this); return; }
    p.rigid = true;         // part of a solid ring: it keeps its angle however fast the atom flies
    const s = this.bw, m = this.mate[i], lead = m < 0 ? i : Math.min(i, m);
    const cx = this.bx + this.AX[i] * s, cy = this.by + this.AY[i] * s;
    // how close this atom comes to having enough energy to bond in a head-on hit
    const q = (this.VX[lead] ** 2 + this.VY[lead] ** 2) / (4 * this.params.ea * S0 * S0);
    const hot = clamp((q - 0.3) / 0.7, 0, 1) * (m < 0 ? 1 : 0.35);
    p.tg = Math.max(this.G[i], hot) * 0.95; p.k = 700;
    if (slot === 0) { p.tx = cx; p.ty = cy; p.ta = this.ANG[lead]; p.tw = 0.5; return; }
    const rim = Math.min(dots - 1, 14), spin = m < 0 ? i : this.ANG[lead];
    if (slot > rim) {       // past a full rim, extra dots fill the inside evenly (sunflower spacing)
      const f = slot - rim, a = f * 2.39996 + spin, rr = RA * s * 0.58 * Math.sqrt(f / (dots - 1 - rim));
      p.tx = cx + Math.cos(a) * rr; p.ty = cy + Math.sin(a) * rr; p.ta = a + Math.PI / 2; p.tw = 0.26; return;
    }
    const a = (slot / rim) * TAU + spin;
    const rr = RA * s * 0.8;
    p.tx = cx + Math.cos(a) * rr; p.ty = cy + Math.sin(a) * rr; p.ta = a + Math.PI / 2; p.tw = 0.9;
  },
  phase() { return this.latch; },
  seek(i) {   // replay from the start, fast-forwarding to the requested stage
    this.reset();
    for (let k = 0; k < 3600 && this.latch < i; k++) this.update(1 / 60);
  },
  readouts() {
    const n = this.mn, pairs = this.pairs, f = this.rf, b = this.rb;
    const imb = (f - b) / (f + b + 1e-9);
    const band = this.latch === 3 ? 0.35 : 0.15;                           // once balanced, ignore everyday jitter
    const r1 = (v) => v.toFixed(1);
    const { ea, temp } = this.params;
    let live;
    if (!this.formed) live = `No molecules yet. Right now ${Math.round(100 * Math.exp(-ea / temp))}% of collisions carry enough energy to form a bond.`;
    else if (imb > band) live = `Each second about ${r1(f)} molecules form and ${r1(b)} break apart. Forming is ahead, so the number of molecules is still rising.`;
    else if (imb < -band) live = `Each second about ${r1(f)} molecules form and ${r1(b)} break apart. Breaking is ahead, so the number of molecules is falling.`;
    else live = `Each second about ${r1(f)} molecules form and about as many break apart. They cancel out, so the mix holds steady near ${pairs} molecules.`;
    return {
      single: `${n - 2 * pairs}`, pairs: `${pairs}`, rates: `${r1(f)} : ${r1(b)} /s`, live,
      kf: (2 * pairs) / n, pf: 1 - (2 * pairs) / n,
    };
  },
};
