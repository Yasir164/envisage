/* Entropy: a gas spreading through a box */
import { TAU, clamp, rand, sup, BASE_N, MAX_N, N, sides, timeScale, setSpeed, BOX_ASPECT, fitBox, placeBoxEdge, placeOutsideBox } from '../shared.js';

// An ideal gas (molecules bounce off the walls but not each other), so its motion is exactly
// reversible: that's what lets "Reverse every molecule" un-mix it.
const gasMax = () => Math.floor((N / sides) * 0.4);     // molecules the current swarm can show
const gasDefault = (dots = N / sides) => Math.floor((Math.min(400, BASE_N * 0.4) * dots) / BASE_N);
const GAS_CAP = Math.floor(MAX_N * 0.4);                // all of these are simulated, so a bigger swarm reveals
                                                        // molecules that already share the gas's whole history
const LOG_FACT = [0];                                   // ln(k!) for counting arrangements
for (let k = 1; k <= GAS_CAP; k++) LOG_FACT[k] = LOG_FACT[k - 1] + Math.log(k);
const REWIND_SECS = 4;                                  // a reversal replays the whole history in at most this long

export const entropy = {
  id: 'entropy',
  name: 'Entropy',
  aliases: ['entropy', 'disorder', 'second law', 'thermodynamics', 'mixing', 'diffusion', 'gas', 'arrow of time', 'boltzmann', 'heat death'],
  lede: 'Why things spread out and never unspread. Entropy counts how many ways the tiny parts of something can be arranged and still look the same from outside.',
  formula: '<i>S</i> = <i>k</i> ln <i>W</i>',
  energyLabels: ['Ordered', 'Spread out'],
  roles: [['box', 0.07], ['wall', 0.03], ['mid', 0.02], ['gas', 0.4], ['dust', 0.48]],
  params: { n: gasDefault(), temp: 1 },
  steps: [
    { title: 'Held on one side', body: 'All the gas starts in the left half, behind a wall. There is only one way to have every molecule on the left, so W = 1 and the entropy is zero.' },
    { title: 'Wall removed', body: 'The molecules keep moving at random. Nothing pulls them to the right, but nothing stops them either, so some wander across.' },
    { title: 'Spreading out', body: 'Far more arrangements have the gas spread out than bunched up, so random motion almost always heads that way.' },
    { title: 'Evenly mixed', body: 'About half on each side. The molecules still move, but the overall picture stops changing: entropy is at its maximum.' },
  ],
  readoutDefs: [['spread', 'Spread'], ['split', 'Left : right'], ['chance', 'Back by luck']],
  controls: [
    { type: 'range', key: 'n', label: 'Molecules', min: 10, get max() { return gasMax(); }, step: 1, fmt: (v) => `${v}` },
    { type: 'range', key: 'temp', label: 'Temperature', min: 0.4, max: 2.5, step: 0.05, fmt: (v) => (v < 0.8 ? 'Cool' : v < 1.4 ? 'Room' : 'Hot') },
    { type: 'action', label: 'Start over', run: (c) => c.reset() },
    { type: 'action', label: 'Reverse every molecule', both: true, run: (c) => c.reverse() },
  ],
  note: 'Nothing pushes the gas to spread; there are just vastly more spread-out arrangements. Reverse every molecule and it un-mixes, so the laws of motion allow it, but only if every single one is flipped exactly. Try 10 molecules: now and then they all drift back by pure luck.',
  hint: 'Faster molecules glow brighter.',

  compare: { what: 'a cool gas and a hot one', left: { temp: 0.5 }, right: { temp: 2.2 } },

  predict: {
    question: 'This gas is evenly mixed. What if every molecule turned around and went back the way it came?',
    options: ['It stays evenly mixed', 'It all gathers on the left again', 'It mixes even more'],
    answer: 1,
    why: 'The laws of motion work just as well backwards. You never see it happen because every single molecule would have to turn around at the same instant.',
    setup() { entropy.seek(3); },
    * run(lab) {
      const left = () => entropy.counts().L, text = (n) => `${n} of ${entropy.mn}`;
      const before = lab.row('On the left before'), after = lab.row('On the left after');
      before.show(left(), text(left()));
      yield 1.2;
      lab.say('Every molecule has just turned around.');
      entropy.reverse();
      yield () => entropy.wallUp;
      after.show(left(), text(left()));
      yield 1;
    },
  },

  init() { this.reset(); },
  reset() {
    const n = this.params.n;
    this.mn = n; this.mt = this.params.temp;
    this.X = new Float64Array(GAS_CAP); this.Y = new Float64Array(GAS_CAP);
    this.VX = new Float64Array(GAS_CAP); this.VY = new Float64Array(GAS_CAP);
    const sigma = 0.16 * Math.sqrt(this.params.temp);
    for (let i = 0; i < GAS_CAP; i++) {
      this.X[i] = rand(0.02, 0.48); this.Y[i] = rand(0.02, BOX_ASPECT - 0.02);
      const speed = sigma * Math.sqrt(-2 * Math.log(1 - Math.random()));   // 2D Maxwell (Rayleigh) speeds
      const a = Math.random() * TAU;
      this.VX[i] = Math.cos(a) * speed; this.VY[i] = Math.sin(a) * speed;
    }
    this.sigma = sigma;
    this.wallUp = true; this.lift = 0; this.wait = 0;
    this.age = 0; this.dir = 1; this.boost = 1; this.rewound = false; this.flashAt = -1e9;
  },
  removeWall() {          // remember the ordered state, so a rewind can land on it exactly
    this.wallUp = false; this.age = 0; this.dir = 1; this.rewound = false;
    this.X0 = this.X.slice(); this.Y0 = this.Y.slice();
  },
  reverse() {
    for (let i = 0; i < GAS_CAP; i++) { this.VX[i] = -this.VX[i]; this.VY[i] = -this.VY[i]; }
    this.flashAt = performance.now();
    if (timeScale === 0) setSpeed(0.25);                                   // a reversal you can't see isn't one
    if (this.wallUp) return;                                               // still ordered: nothing to undo yet
    this.dir = -this.dir;
    // Going back takes exactly as long as coming here did, which can be minutes. Replay it faster.
    this.boost = this.dir < 0 ? Math.max(1, this.age / (REWIND_SECS * Math.max(timeScale, 0.25))) : 1;
  },
  landHome() {            // the rewind reached the moment the wall lifted: put it back
    this.X.set(this.X0); this.Y.set(this.Y0);                              // erase rounding drift
    this.wallUp = true; this.wait = -1.5;                                  // hold the ordered state a little longer
    this.age = 0; this.dir = 1; this.boost = 1; this.rewound = true;
  },
  resized(before) {       // the swarm changed size: show more or fewer molecules without restarting
    const untouched = this.params.n === gasDefault(before);                // a count picked by hand is kept
    this.params.n = untouched ? gasDefault() : Math.min(this.params.n, gasMax());
    this.mn = this.params.n;
  },
  step(dt) {
    for (let i = 0; i < GAS_CAP; i++) {
      let x = this.X[i] + this.VX[i] * dt, y = this.Y[i] + this.VY[i] * dt;
      if (x < 0) { x = -x; this.VX[i] = -this.VX[i]; }
      if (x > 1) { x = 2 - x; this.VX[i] = -this.VX[i]; }
      if (y < 0) { y = -y; this.VY[i] = -this.VY[i]; }
      if (y > BOX_ASPECT) { y = 2 * BOX_ASPECT - y; this.VY[i] = -this.VY[i]; }
      if (this.wallUp && x > 0.5) { x = 1 - x; this.VX[i] = -this.VX[i]; }   // bounce off the partition
      this.X[i] = x; this.Y[i] = y;
    }
  },
  update(dt) {
    if (this.params.n !== this.mn) this.reset();                          // a new number of molecules starts over
    if (this.params.temp !== this.mt) {                                    // speeds scale with √temperature
      const f = Math.sqrt(this.params.temp / this.mt);
      for (let i = 0; i < GAS_CAP; i++) { this.VX[i] *= f; this.VY[i] *= f; }
      this.sigma *= f; this.mt = this.params.temp; this.age /= f;          // same paths, walked faster
    }
    if (this.wallUp && (this.wait += dt) > 1.5) this.removeWall();         // give the ordered state a moment first
    this.lift = this.wallUp ? Math.max(0, this.lift - dt * 1.6) : Math.min(1, this.lift + dt * 1.6);
    if (this.wallUp) { this.step(dt); return; }
    if (this.dir > 0) { this.step(dt); this.age += dt; return; }
    const d = dt * this.boost;
    if (d < this.age) { this.step(d); this.age -= d; return; }
    this.step(this.age);                                                   // stop exactly at the start, not past it
    this.landHome();
  },
  counts() {
    let L = 0;
    for (let i = 0; i < this.mn; i++) if (this.X[i] < 0.5) L++;
    const n = this.mn, f = L / n;
    const h = (q) => (q > 0 ? -q * Math.log2(q) : 0);
    const lnW = LOG_FACT[n] - LOG_FACT[L] - LOG_FACT[n - L];             // ways to choose which ones are on the left
    return { L, R: n - L, spread: h(f) + h(1 - f), lnW };
  },
  frame() {
    fitBox(this);
    this.c = this.counts();
    this.glowCenter = null;
    this.flash = clamp(1 - (performance.now() - this.flashAt) / 700, 0, 1);   // a flare marks the instant of reversal
  },
  place(p, t) {
    const u = (p.ri + 0.5) / p.rn;
    const { bx, by, bw, bh } = this;
    const s = bw;                                                          // pixels per box unit
    switch (p.role) {
      case 'box': placeBoxEdge(p, u, this); break;
      case 'wall': {          // the partition, which lifts out when removed
        const off = (p.s1 - 0.5) * 3;
        p.tx = bx + bw / 2 + off; p.ty = by + u * bh - this.lift * bh * 1.08;
        p.ta = Math.PI / 2; p.tw = 0.9 * (1 - this.lift); p.tg = 0; p.k = 220; break;
      }
      case 'mid': {           // small marks showing where "halfway" is, after the wall has gone
        const top = u < 0.5, w = top ? u / 0.5 : (u - 0.5) / 0.5;
        p.tx = bx + bw / 2; p.ty = top ? by - 16 + w * 10 : by + bh + 6 + w * 10;
        p.ta = Math.PI / 2; p.tw = 0.5; p.tg = 0; p.k = 160; break;
      }
      case 'gas': {
        const i = p.ri;
        if (i >= this.mn) { placeOutsideBox(p, t, this); break; }
        p.tx = bx + this.X[i] * s; p.ty = by + this.Y[i] * s;
        p.ta = Math.atan2(this.VY[i], this.VX[i]);
        const v2 = this.VX[i] ** 2 + this.VY[i] ** 2;
        p.tw = 0.92; p.tg = Math.max(Math.min(1, v2 / (6 * this.sigma * this.sigma)) * 0.95, this.flash * 0.9);
        p.k = 700; break;
      }
      default: placeOutsideBox(p, t, this);
    }
  },
  phase() {
    if (this.wallUp) return 0;
    const s = this.c.spread;
    return s < 0.5 ? 1 : s < 0.97 ? 2 : 3;
  },
  seek(i) {   // replay from the start, fast-forwarding to the requested stage
    this.reset();
    if (i === 0) return;
    this.removeWall(); this.lift = 1;
    const goal = [0, 0.08, 0.75, 0.985][i];
    for (let k = 0; k < 3600 && this.counts().spread < goal; k++) { this.step(1 / 60); this.age += 1 / 60; }
  },
  readouts() {
    const { L, R, spread, lnW } = this.c;
    const n = this.mn;
    const chance = n <= 13 ? `1 in ${(2 ** n).toLocaleString('en')}` : `1 in 10${sup(Math.round(n * Math.log10(2)))}`;
    const log10W = lnW / Math.LN10;
    const W = log10W < 6 ? Math.round(Math.exp(lnW)).toLocaleString('en') : `about 10${sup(Math.round(log10W))}`;
    const live = this.dir < 0
      ? `Every molecule is retracing its exact path, so the gas un-mixes on its own. Right now ${W} ${W === '1' ? 'arrangement gives' : 'arrangements give'} this ${L} : ${R} split.`
      : this.rewound && this.wallUp
        ? `Back to all ${n} on the left: 1 arrangement, so S = 0 again. It only worked because every molecule was flipped at once.`
        : `Right now ${W} ${W === '1' ? 'arrangement gives' : 'arrangements give'} this ${L} : ${R} split. With all ${n} on the left there is exactly 1, so S = k ln 1 = 0.`;
    return {
      spread: `${Math.round(spread * 100)}%`,
      split: `${L} : ${R}`,
      chance,
      live,
      kf: spread, pf: 1 - spread,
    };
  },
};
