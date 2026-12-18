/* Cell division: one cell becoming eight */
import { TAU, clamp, lerp, stage, dustDim, placeDust } from '../shared.js';

// A timeline rather than a simulation. One cell divides, then both daughters divide together, then all
// four: 1 → 2 → 4 → 8. Then the camera closes in on one of the eight, which becomes the next first cell.
// Particles are shared out by the low bits of their index: in round g a particle belongs to cell
// (index mod 2^g), and the next bit decides which daughter it goes to. So a cell's particles always split
// cleanly between its two daughters, and each daughter already holds exactly the particles it needs.
const CHROMO_MAX = 6;
const MITO_PERIOD = 8;                                  // seconds per round of division at 1×
const MITO_ROUNDS = 3;                                  // 1 → 2 → 4 → 8
const RD = 0.64;                                        // a newborn daughter's radius, as a share of the parent's
const NUC = 0.4;                                        // nucleus radius
const CELL_GAP = 2.16;                                  // centre to centre, for grown neighbours
const AXES = [0, Math.PI / 2, 0];                       // each round divides across the one before
const OFFS = [CELL_GAP, CELL_GAP / 2, CELL_GAP / 2];   // where each round's daughters settle: a 4 × 2 grid at the end
const within = (x, a, b) => clamp((x - a) / (b - a), 0, 1);
const smoothstep = (x) => x * x * (3 - 2 * x);
const ease = (x, a, b) => smoothstep(within(x, a, b));
const turn = (from, to, f) => from + (((((to - from) % TAU) + 3 * Math.PI) % TAU) - Math.PI) * f;   // the short way round
const wrapPi = (a) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
const wrap2Pi = (a) => ((a % TAU) + TAU) % TAU;
const even16 = (n) => n - (n % 16);                     // particle counts that halve cleanly, round after round
function cellCentre(c, g) {   // where cell c of round g sits once grown
  let x = 0, y = 0;
  for (let k = 0; k < g; k++) {
    const s = (c >> k) & 1 ? 1 : -1;
    x += Math.cos(AXES[k]) * OFFS[k] * s; y += Math.sin(AXES[k]) * OFFS[k] * s;
  }
  return [x, y];
}

export const mitosis = {
  id: 'mitosis',
  name: 'Cell division',
  aliases: ['cell division', 'mitosis', 'cell', 'cell cycle', 'chromosome', 'dna', 'biology', 'division', 'cytokinesis', 'spindle', 'cell growth', 'doubling'],
  lede: 'How one cell becomes two, then four, then eight. Each time, a cell copies its chromosomes and shares them out so that every new cell gets exactly one full set.',
  formula: '1 → 2 → 4 → 8',
  roles: [['membrane', 0.17], ['envelope', 0.07], ['chromatid', 0.3], ['pole', 0.04], ['fibre', 0.14], ['cyto', 0.12], ['dust', 0.16]],
  params: { c: 4 },
  steps: [
    { title: 'Copy and coil', body: 'The cell has copied its DNA. Each chromosome coils up tight, and its two identical copies stay joined at the middle in an X. The wall around the nucleus breaks down.' },
    { title: 'Line up', body: 'Fibres grow out from both ends of the cell, hook onto each chromosome at its middle, and tug it into a line across the centre.' },
    { title: 'Pull apart', body: 'The copies let go of each other and are dragged to opposite ends, so each side gets one of every chromosome.' },
    { title: 'Split in two', body: 'The cell pinches in the middle and a new nucleus forms on each side. Two cells with the full set, and both can divide again.' },
  ],
  readoutDefs: [['stage', 'Stage'], ['count', 'Chromosomes'], ['cells', 'Cells']],
  controls: [
    { type: 'range', key: 'c', label: 'Chromosomes', min: 2, max: CHROMO_MAX, step: 1, fmt: (v) => `${v}` },
    { type: 'action', label: 'Start from one cell', run: (c) => { Object.assign(c, { gen: 0, ph: 0 }); } },
  ],
  note: 'Real cells pause with the chromosomes lined up until every one is hooked from both ends, so each new cell gets a full set. Doubling adds up fast: 10 rounds make 1,024 cells, and about 45 would make the tens of trillions in a human body.',
  hint: 'Each X is one chromosome: two identical copies joined at the middle.',

  compare: { what: 'two chromosomes and six', left: { c: 2 }, right: { c: 6 } },

  predict: {
    question: 'This cell has four chromosomes and is about to split in two. How many will each new cell have?',
    options: ['Two', 'Four', 'Eight'],
    answer: 1,
    why: 'The cell copied every chromosome first. When the copies part, each new cell gets one of everything: a full set.',
    * run(lab) {
      const first = lab.row('The first cell'), left = lab.row('New cell on the left'), right = lab.row('New cell on the right');
      const C = mitosis.params.c;
      first.show(C, `${C}`);
      yield () => mitosis.ph >= 0.86;                                        // split, with a nucleus on each side
      const onLeft = mitosis.cenX.slice(0, C * 2).filter((x) => x < 0).length;   // count the copies on each side
      left.show(onLeft, `${onLeft}`); right.show(C * 2 - onLeft, `${C * 2 - onLeft}`);
      yield 1;
    },
  },

  init() {
    this.gen = 0; this.ph = 0;
    this.tl = {}; this.cells = []; this.cam = null; this.lastT = null;
    this.pole = [[0, 0], [0, 0]];
    this.cenX = new Float64Array(CHROMO_MAX * 2); this.cenY = new Float64Array(CHROMO_MAX * 2);   // per chromatid, cell-local
    this.armX = new Float64Array(CHROMO_MAX * 4); this.armY = new Float64Array(CHROMO_MAX * 4);
  },
  update(dt) {
    this.ph += dt / (this.gen === MITO_ROUNDS ? MITO_PERIOD * 0.6 : MITO_PERIOD);
    if (this.ph < 1) return;
    this.ph -= 1;
    if (this.gen < MITO_ROUNDS) { this.gen++; return; }
    // the camera is on cell 0 of the eight: it becomes the new first cell, re-centred on the origin
    const [x, y] = cellCentre(0, MITO_ROUNDS);
    if (this.cam) { this.cam.x -= x; this.cam.y -= y; }
    this.gen = 0;
  },
  chromatin(k, s, u, t) {   // a loose chromosome thread in the nucleus; copy s lies alongside copy 0
    const b = k * 2.39996 + 1.1, c = 0.16 + 0.04 * ((k * 0.37) % 1);
    return [
      Math.cos(b) * c + 0.1 * Math.sin(u * 9.1 + k * 1.3) + 0.05 * Math.sin(u * 23 + k * 2.2) + s * 0.025 + 0.006 * Math.sin(t * 1.1 + u * 30 + k),
      Math.sin(b) * c + 0.1 * Math.cos(u * 7.3 + k * 2.1) + 0.05 * Math.cos(u * 19 + k * 0.7) + s * 0.02 + 0.006 * Math.cos(t * 0.9 + u * 26 + k),
    ];
  },
  frame(t) {
    const g = this.gen, f = this.ph, C = this.params.c, tl = this.tl;
    const rest = g === MITO_ROUNDS;                                        // the eight, before the loop restarts
    const div = (a, b) => (rest ? 0 : ease(f, a, b));
    Object.assign(tl, {
      cond: div(0.10, 0.24), dis: div(0.12, 0.22), sep: div(0.10, 0.28), reach: div(0.20, 0.32),
      line: div(0.30, 0.42), pull: div(0.50, 0.66), elong: div(0.50, 0.70), pinch: div(0.64, 0.84),
      reform: div(0.70, 0.84), decon: div(0.72, 0.88), fade: div(0.66, 0.76), home: div(0.70, 0.86),
      slide: div(0.12, 0.40), copy: div(0, 0.09),
      D: RD * (1 + 0.12 * div(0.80, 0.88)),
      tug: rest ? 0 : 0.95 * Math.sin(Math.PI * within(f, 0.50, 0.66)),
      size: rest ? ease(f, 0, 0.2) : g ? ease(f, 0, 0.12) : 1,            // newborn cells grow and drift apart
      // the ending: seven cells fade, their particles regroup unseen inside cell 0 and fade in as the camera closes in
      fadeOut: rest ? ease(f, 0.3, 0.5) : 0, join: rest && f >= 0.5, merge: rest ? ease(f, 0.55, 0.8) : 0,
      zoom: rest ? ease(f, 0.5, 1) : 0,
    });
    tl.move = (rest ? 0 : 0.45 * Math.sin(Math.PI * within(f, 0.30, 0.42))) + tl.tug;   // gold while chromosomes are hauled
    tl.ex = 1 + 0.22 * tl.elong; tl.ey = 1 - 0.1 * tl.elong;
    const beta = rest ? 0 : AXES[g];
    tl.ca = Math.cos(beta); tl.sa = Math.sin(beta); tl.beta = beta; tl.rest = rest; tl.n = 1 << g;

    // every cell of this round: centre and radius, in world units
    for (let c = 0; c < tl.n; c++) {
      const [px, py] = cellCentre(c, g);
      let cell = { x: px, y: py, r: 1 };
      if (g > 0) {        // born beside its parent, then grows and moves to its own place
        const [qx, qy] = cellCentre(c & ((1 << (g - 1)) - 1), g - 1), s = (c >> (g - 1)) & 1 ? 1 : -1, a = AXES[g - 1];
        const bx = qx + Math.cos(a) * s * RD * 1.12, by = qy + Math.sin(a) * s * RD * 1.12;
        cell = { x: lerp(bx, px, tl.size), y: lerp(by, py, tl.size), r: lerp(RD, 1, tl.size) };
      }
      this.cells[c] = cell;
    }

    // camera: frame every cell, or close in on cell 0 at the end
    const box = (list) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const c of list) {
        const ax = c.r * (1.05 + 0.35 * Math.abs(tl.ca)), ay = c.r * (1.05 + 0.35 * Math.abs(tl.sa));   // room to stretch along the axis
        x0 = Math.min(x0, c.x - ax); x1 = Math.max(x1, c.x + ax); y0 = Math.min(y0, c.y - ay); y1 = Math.max(y1, c.y + ay);
      }
      return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, s: Math.min((stage.w * 0.9) / (x1 - x0), (stage.h * 0.86) / (y1 - y0)) };
    };
    const all = box(this.cells.slice(0, tl.n));
    const goal = tl.zoom > 0 ? (() => { const one = box([this.cells[0]]); return { x: lerp(all.x, one.x, tl.zoom), y: lerp(all.y, one.y, tl.zoom), s: Math.exp(lerp(Math.log(all.s), Math.log(one.s), tl.zoom)) }; })() : all;
    const dtr = this.lastT === null ? 1 : Math.min(0.1, t - this.lastT);
    this.lastT = t;
    if (!this.cam) this.cam = { ...goal };
    const k = tl.zoom > 0 ? 1 : 1 - Math.exp(-dtr * 3);                   // the closing zoom is exact, so the loop lands seamlessly
    for (const key of ['x', 'y', 's']) this.cam[key] = lerp(this.cam[key], goal[key], k);
    this.sx = stage.x + stage.w / 2; this.sy = stage.y + stage.h / 2;

    // centrosomes, in cell-local units (the same for every cell, since they divide in step)
    const stretch = (x, y) => {
      const al = (x * tl.ca + y * tl.sa) * tl.ex, pe = (-x * tl.sa + y * tl.ca) * tl.ey;
      return [al * tl.ca - pe * tl.sa, al * tl.sa + pe * tl.ca];
    };
    tl.stretch = stretch;
    for (let b = 0; b < 2; b++) {
      const side = b ? 1 : -1;
      const ang = turn(-Math.PI / 2, b ? beta : beta + Math.PI, tl.sep), rad = lerp(0.55, 0.8, tl.sep);
      const [mx, my] = stretch(Math.cos(ang) * rad + side * 0.05 * (1 - tl.sep), Math.sin(ang) * rad);
      const dx = tl.ca * side * tl.D, dy = tl.sa * side * tl.D - 0.55 * RD;   // the same spot inside a daughter
      this.pole[b] = [lerp(mx, dx, tl.home), lerp(my, dy, tl.home)];
    }

    // chromosomes: worked out along the division axis, then turned to match it
    const spread = Math.min(1.2, 0.28 * C), rot = (x, y) => [x * tl.ca - y * tl.sa, x * tl.sa + y * tl.ca];
    for (let k = 0; k < C; k++) {
      const bt = k * 2.39996 + 0.5, rr = 0.16 + 0.12 * ((k * 0.618) % 1);
      const yk = ((k + 0.5) / C - 0.5) * spread;                           // its place on the middle line
      const cx = lerp(Math.cos(bt) * rr, 0, tl.line), cy = lerp(Math.sin(bt) * rr, yk, tl.line);
      const ang = turn(k * 1.9 + 0.3, Math.PI / 2, tl.line);
      const Ax = Math.cos(ang), Ay = Math.sin(ang), Px = Math.sin(ang), Py = -Math.cos(ang);
      for (let s = 0; s < 2; s++) {
        const q = k * 2 + s, sd = s ? 1 : -1;
        [this.cenX[q], this.cenY[q]] = rot(lerp(cx + sd * Px * 0.015, sd * 0.74 * tl.ex, tl.pull), lerp(cy + sd * Py * 0.015, yk * 0.4, tl.pull));
        for (let o = 0; o < 2; o++) {                                      // the two arms: an X, then a V trailing behind
          const sig = o ? 1 : -1;
          const dx = lerp(sig * Ax + sd * Px * 0.28, -sd * 0.75, tl.pull), dy = lerp(sig * Ay + sd * Py * 0.28, sig * 0.66, tl.pull);
          const l = Math.hypot(dx, dy) || 1;
          [this.armX[q * 2 + o], this.armY[q * 2 + o]] = rot(dx / l, dy / l);
        }
      }
    }
    const gs = this.toScreen(all.x, all.y);
    this.glowCenter = { x: gs[0], y: gs[1], r: Math.max(stage.w, stage.h) * 0.45, a: tl.move * 0.5 };
  },
  toScreen(wx, wy) { return [this.sx + (wx - this.cam.x) * this.cam.s, this.sy + (wy - this.cam.y) * this.cam.s]; },
  put(p, c, x, y) {         // cell-local units → world → screen
    const cell = this.cells[c];
    [p.tx, p.ty] = this.toScreen(cell.x + cell.r * x, cell.y + cell.r * y);
    if (p.joined && this.tl.merge < 0.05) { p.x = p.tx; p.y = p.ty; p.vx = p.vy = 0; }   // regroup unseen
  },
  alpha(p, c) {
    const tl = this.tl;
    return p.joined ? tl.merge : tl.rest && c !== 0 ? 1 - tl.fadeOut : 1;
  },
  // At the end every particle takes the place it will hold in the next first cell (round 0's layout,
  // inside cell 0). The other seven cells' particles regroup there unseen and fade in; cell 0's own
  // particles glide there from their places among the eight. So nothing moves when the loop restarts.
  place(p, t) {
    const tl = this.tl;
    p.joined = false;
    if (!tl.join) { this.lay(p, t, this.gen, p.ri & (tl.n - 1)); return; }
    if (p.ri & ((1 << MITO_ROUNDS) - 1)) { p.joined = true; this.lay(p, t, 0, 0); return; }
    this.lay(p, t, this.gen, 0);
    const x = p.tx, y = p.ty, a = p.ta;
    this.lay(p, t, 0, 0);
    p.tx = lerp(x, p.tx, tl.merge); p.ty = lerp(y, p.ty, tl.merge); p.ta = turn(a, p.ta, tl.merge);
  },
  placeCyto(p, t, g, c) {
    const tl = this.tl, b = (p.ri >> g) & 1, sd = b ? 1 : -1;
    const r = 0.9 * Math.sqrt(p.s1), a = tl.beta + (b ? -Math.PI / 2 : Math.PI / 2) + p.s2 * Math.PI;   // the half it will go to
    const e = a - tl.beta, d = tl.beta + (b ? 2 * wrapPi(e) : Math.PI + 2 * (wrap2Pi(e) - Math.PI));
    const jx = 0.02 * Math.sin(t * 0.6 + p.s3 * 40), jy = 0.02 * Math.cos(t * 0.5 + p.s1 * 40);
    const [mx, my] = tl.stretch(r * Math.cos(a), r * Math.sin(a));
    this.put(p, c, lerp(mx + jx, tl.ca * sd * tl.D + RD * (r * Math.cos(d) + jx), tl.pinch), lerp(my + jy, tl.sa * sd * tl.D + RD * (r * Math.sin(d) + jy), tl.pinch));
    p.ta = p.s3 * TAU; p.tw = 0.16 * dustDim * this.alpha(p, c); p.tg = 0; p.k = 30;
  },
  lay(p, t, g, c) {         // place particle p as part of cell c of round g
    const tl = this.tl, C = this.params.c, li = p.ri >> g, b = li & 1, j = li >> 1, sd = b ? 1 : -1;
    switch (p.role) {
      case 'membrane': {
        const use = even16(p.rn);
        if (p.ri >= use) { placeDust(p, t); break; }
        const m = (use >> g) >> 1;
        const th0 = b ? (j / m) * TAU : ((j + 0.5) / m) * TAU;           // the two future daughters' dashes interleave
        let x, y, vx, vy;
        if (tl.rest) { x = Math.cos(th0); y = Math.sin(th0); vx = -y; vy = x; }
        else {
          // where this dash will sit on its daughter (next round's th0), and the point on this outline that the
          // pinch carries there: the outline splits across the axis, each half becoming a daughter's whole outline
          const m2 = m >> 1, d = j & 1 ? ((j >> 1) / m2) * TAU : (((j >> 1) + 0.5) / m2) * TAU;
          const e = d - tl.beta, rel = b ? wrapPi(e) / 2 : Math.PI + (wrap2Pi(e) - Math.PI) / 2;
          const th = turn(th0, rel + tl.beta, tl.slide);
          const [mx, my] = tl.stretch(Math.cos(th), Math.sin(th)), [mvx, mvy] = tl.stretch(-Math.sin(th), Math.cos(th));
          x = lerp(mx, tl.ca * sd * tl.D + RD * Math.cos(d), tl.pinch); y = lerp(my, tl.sa * sd * tl.D + RD * Math.sin(d), tl.pinch);
          vx = lerp(mvx, -Math.sin(d), tl.pinch); vy = lerp(mvy, Math.cos(d), tl.pinch);
        }
        const jit = 1 + (p.s1 - 0.5) * 0.025;
        this.put(p, c, x * jit, y * jit);
        p.ta = Math.atan2(vy, vx); p.tw = 0.85 * this.alpha(p, c); p.tg = 0; p.k = 200; break;
      }
      case 'envelope': {      // the nucleus wall: breaks up, then re-forms around each new set
        const use = even16(p.rn);
        if (p.ri >= use) { placeDust(p, t); break; }
        const m = (use >> g) >> 1, tm = ((j + b * 0.5) / m) * TAU, td = (j / m) * TAU;
        const rm = NUC * (1 + 0.3 * tl.dis) + (p.s1 - 0.5) * 0.12 * tl.dis;
        this.put(p, c, lerp(Math.cos(tm) * rm, tl.ca * sd * tl.D + RD * NUC * Math.cos(td), tl.reform), lerp(Math.sin(tm) * rm, tl.sa * sd * tl.D + RD * NUC * Math.sin(td), tl.reform));
        p.ta = (tl.reform < 0.5 ? tm : td) + Math.PI / 2;
        p.tw = 0.62 * Math.max(1 - tl.dis, tl.reform) * this.alpha(p, c); p.tg = 0; p.k = 160; break;
      }
      case 'chromatid': {
        const per0 = (Math.floor(p.rn / (CHROMO_MAX * 2)) >> 3) << 3, per = per0 >> g;   // halves cleanly each round
        const k = per ? Math.floor(j / per) : C;
        if (p.ri >= per0 * CHROMO_MAX * 2 || k >= C) { this.placeCyto(p, t, g, c); break; }
        const u = ((j % per) + 0.5) / per, o = u < 0.5 ? 0 : 1, w = Math.abs(u - 0.5) * 2;
        const q = k * 2 + b, L = 0.14 - 0.01 * k;                          // copy b goes to daughter b; sizes differ
        const ax = this.armX[q * 2 + o], ay = this.armY[q * 2 + o];
        const [hx, hy] = this.chromatin(k, b * tl.copy, u, t);             // copying: the thread doubles beside itself
        let x = lerp(hx, this.cenX[q] + w * L * ax, tl.cond), y = lerp(hy, this.cenY[q] + w * L * ay, tl.cond);
        const [h0x, h0y] = this.chromatin(k, 0, u, t);
        x = lerp(x, tl.ca * sd * tl.D + RD * h0x, tl.decon); y = lerp(y, tl.sa * sd * tl.D + RD * h0y, tl.decon);   // unwinds in its new nucleus
        this.put(p, c, x, y);
        const [hx2, hy2] = this.chromatin(k, 0, u + 0.02, t);
        p.ta = tl.cond > 0.5 && tl.decon < 0.5 ? Math.atan2(ay, ax) : Math.atan2(hy2 - h0y, hx2 - h0x);
        p.tw = 0.92 * this.alpha(p, c); p.tg = tl.move * 0.95; p.k = 260; break;
      }
      case 'pole': {          // centrosomes: little stars of radiating dashes
        const use = even16(p.rn);
        if (p.ri >= use) { placeDust(p, t); break; }
        const half = (use >> g) >> 1, a = (j / half) * TAU + t * 0.2, r = 0.02 + 0.05 * p.s1;
        this.put(p, c, this.pole[b][0] + Math.cos(a) * r, this.pole[b][1] + Math.sin(a) * r);
        p.ta = a; p.tw = 0.75 * this.alpha(p, c); p.tg = tl.move * 0.3; p.k = 220; break;
      }
      case 'fibre': {         // spindle fibres: from a centrosome to the middle of one chromatid
        const per = Math.floor((even16(p.rn) >> g) / (CHROMO_MAX * 2)), q = per ? Math.floor(li / per) : C * 2;
        if (tl.rest || q >= C * 2) { this.placeCyto(p, t, g, c); break; }
        const [px, py] = this.pole[q & 1], ex = this.cenX[q], ey = this.cenY[q];
        const f = (((li % per) + 0.5) / per) * tl.reach;
        this.put(p, c, lerp(px, ex, f), lerp(py, ey, f));
        p.ta = Math.atan2(ey - py, ex - px); p.tw = 0.34 * tl.reach * (1 - tl.fade); p.tg = tl.tug * 0.35; p.k = 200; break;
      }
      case 'cyto': this.placeCyto(p, t, g, c); break;
      default: placeDust(p, t);
    }
  },
  phase() { const f = this.ph; return this.gen === MITO_ROUNDS ? 3 : f < 0.30 ? 0 : f < 0.50 ? 1 : f < 0.66 ? 2 : 3; },
  seek(i) { if (this.gen === MITO_ROUNDS) this.gen = MITO_ROUNDS - 1; this.ph = [0.24, 0.44, 0.6, 0.8][i]; },
  readouts() {
    const g = this.gen, f = this.ph, C = this.params.c, rest = g === MITO_ROUNDS, n = 2 ** g;
    const cells = !rest && f >= 0.84 ? n * 2 : n;
    const name = rest || f < 0.1 ? 'Interphase' : f < 0.3 ? 'Prophase' : f < 0.5 ? 'Metaphase' : f < 0.66 ? 'Anaphase' : 'Telophase';
    const count = rest ? `${C} in each` : f < 0.1 ? `${C}, copying` : f < 0.5 ? `${C}, copied` : `${C} + ${C}`;
    const all = g ? `all ${n} cells` : 'the cell';
    const live = rest ? `${n} cells from one, after ${g} rounds of division. Every one holds the same ${C} chromosomes as the first.`
      : f < 0.1 ? (g ? `The ${n} new cells grow and copy their DNA: all ${C} chromosomes, still loose threads.` : `Before dividing, the cell copies its DNA: all ${C} chromosomes, still loose threads inside the nucleus.`)
        : f < 0.3 ? `In ${all}, each chromosome coils up tight. Its two identical copies stay joined at the middle, which makes the X shape.`
          : f < 0.5 ? `Fibres from both ends hook every chromosome and tug it to the middle. Each cell waits until all ${C} are attached.`
            : f < 0.66 ? 'The copies split and are dragged to opposite ends, one of each to each side.'
              : `Each cell pinches in two, so ${n} ${n === 1 ? 'cell becomes' : 'cells become'} ${n * 2}. Every new cell gets the same ${C} chromosomes.`;
    return { stage: name, count, cells: `${cells}`, live };
  },
};
