/* Projectile: a thrown ball, tracing a parabola */
import { TAU, DEG, clamp, lerp, stage, syncControl, placeDust } from '../shared.js';

// Draws an arrow out of particles: most along the shaft, the last 15% as a two-pronged head.
function placeArrow(p, u, x0, y0, dx, dy) {
  const len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
  if (u < 0.85) { p.tx = x0 + dx * (u / 0.85); p.ty = y0 + dy * (u / 0.85); p.ta = Math.atan2(dy, dx); return; }
  const k = (u - 0.85) / 0.15, hl = Math.min(9, len * 0.4), side = p.ri % 2 ? 1 : -1;
  p.tx = x0 + dx - ux * hl * k - uy * hl * k * 0.6 * side;
  p.ty = y0 + dy - uy * hl * k + ux * hl * k * 0.6 * side;
  p.ta = Math.atan2(dy, dx) + side * 2.6;
}

export const projectile = {
  id: 'projectile',
  name: 'Projectile',
  aliases: ['projectile', 'cannon', 'throw', 'ball', 'trajectory', 'parabola', 'launch', 'ballistic', 'arc'],
  lede: 'Anything thrown or launched: a ball, a stone, a cannonball. Gravity bends its path into an arc, but only ever pulls it down, never back.',
  formula: '<i>R</i> = <i>v</i>² sin 2<i>θ</i> / <i>g</i>',
  energyLabels: ['Height energy', 'Motion energy'],
  roles: [['ground', 0.07], ['ticks', 0.04], ['path', 0.16], ['peak', 0.04], ['launcher', 0.07], ['ball', 0.11],
    ['trail', 0.12], ['vx', 0.045], ['vy', 0.045], ['dust', 0.29]],
  params: { v: 20, angle: 50, g: 9.81 },
  steps: [
    { title: 'Launch', body: 'It leaves the launcher moving forward and upward at once. From here on, those two parts of its speed behave separately.' },
    { title: 'Rising', body: 'Gravity drains the upward speed bit by bit. The forward speed doesn’t change at all: nothing pushes it sideways.' },
    { title: 'Top of the arc', body: 'The upward speed has run out, so for an instant it only moves forward. It’s the slowest point, but it never stops.' },
    { title: 'Falling', body: 'Gravity now builds speed downward, mirroring the climb. It lands as fast as it was launched.' },
  ],
  readoutDefs: [['height', 'Height'], ['speed', 'Speed'], ['range', 'Lands at']],
  controls: [
    { type: 'range', key: 'v', label: 'Launch speed', min: 5, max: 30, step: 0.5, fmt: (v) => `${v.toFixed(1)} m/s` },
    { type: 'range', key: 'angle', label: 'Launch angle', min: 5, max: 85, step: 1, fmt: (v) => `${v}°` },
    { type: 'seg', key: 'g', label: 'Gravity', options: [['Moon', 1.62], ['Mars', 3.71], ['Earth', 9.81], ['Jupiter', 24.79]] },
    { type: 'action', label: 'Launch again', run: (c) => c.relaunch() },
  ],
  note: 'Watch the two arrows on the ball: the flat one (forward speed) never changes, while the upright one shrinks, flips and grows. Try 30° and then 60°: they land in the same spot, and 45° goes farthest.',
  hint: 'Drag the launcher to aim.',

  compare: { what: 'Mars and Earth', left: { g: 3.71 }, right: { g: 9.81 } },

  predict: {
    question: 'Two throws at the same speed: one at 30°, one at 60°. Which lands farther away?',
    options: ['30°, the flatter throw', '60°, the higher throw', 'Both land in the same spot'],
    answer: 2,
    why: 'The flat throw moves forward fast but lands soon. The high one stays up longer but moves forward slowly. At 30° and 60° the two balance exactly.',
    * run(lab) {
      for (const angle of [30, 60]) {
        const row = lab.row(`Thrown at ${angle}°`);
        lab.set('angle', angle); projectile.relaunch();
        yield 0.1;
        yield () => projectile.landed;
        row.show(projectile.wx, `${projectile.wx.toFixed(1)} m`);
        yield 0.8;
      }
    },
  },

  init() { this.t = 0; this.hold = 0; this.hist = []; this.dragging = false; this.ppm = 0; },
  relaunch() { this.t = 0; this.hold = 0; this.hist.length = 0; },
  flight() {    // everything the formulas say about the current launch
    const { v, angle, g } = this.params, th = angle * DEG;
    const vx = v * Math.cos(th), vy0 = v * Math.sin(th);
    return { vx, vy0, g, T: 2 * vy0 / g, R: (v * v * Math.sin(2 * th)) / g, H: (vy0 * vy0) / (2 * g) };
  },
  update(dt) {
    if (this.dragging) return;
    const { T } = this.flight();
    if (this.t < T) this.t = Math.min(T, this.t + dt);
    else if ((this.hold += dt) > 1.4) this.relaunch();   // rest on the ground for a moment, then fire again
  },
  scale() {     // 60 m of world fits the stage; zoom out only when a launch would leave the screen
    const f = this.flight();
    const base = Math.min(stage.w * 0.84 / 60, stage.h * 0.72 / 30);
    return Math.min(base, stage.w * 0.84 / Math.max(f.R, 1), stage.h * 0.72 / Math.max(f.H, 1));
  },
  frame() {
    const f = this.flight();
    this.f = f;
    const goal = this.twin ? Math.min(this.scale(), this.twin.scale()) : this.scale();   // side by side, both use one scale
    this.ppm = this.ppm ? lerp(this.ppm, goal, 0.08) : goal;
    this.rb = clamp(stage.h * 0.022, 8, 14);
    this.ox = stage.x + stage.w * 0.08;
    this.gy = stage.y + stage.h * 0.86;              // ground
    this.oy = this.gy - this.rb;                     // ball centre height when resting on the ground
    const tt = this.t;
    this.landed = tt >= f.T;
    this.wx = f.vx * tt; this.wy = Math.max(0, f.vy0 * tt - 0.5 * f.g * tt * tt);
    this.bx = this.ox + this.wx * this.ppm;
    this.by = this.oy - this.wy * this.ppm;
    this.vx = this.landed ? 0 : f.vx;
    this.vy = this.landed ? 0 : f.vy0 - f.g * tt;
    const E = 0.5 * this.params.v ** 2;
    this.kf = (0.5 * (this.vx ** 2 + this.vy ** 2)) / E;
    if (!this.landed && !this.dragging) { this.hist.unshift([this.bx, this.by]); if (this.hist.length > 40) this.hist.length = 40; }
    const steps = [5, 10, 20, 50, 100, 200, 500];
    this.tick = steps.find((s) => s * this.ppm >= 45) || 1000;
    this.glowCenter = { x: this.bx, y: this.by, r: this.rb * 10, a: this.kf * 0.6 };
  },
  place(p, t) {
    const u = (p.ri + 0.5) / p.rn;
    const { ox, oy, gy, ppm, f, rb } = this;
    const th = this.params.angle * DEG;
    switch (p.role) {
      case 'ground': {
        p.tx = lerp(stage.x + stage.w * 0.02, stage.x + stage.w * 0.98, u); p.ty = gy + (p.s1 - 0.5) * 2;
        p.ta = 0; p.tw = 0.7; p.tg = 0; p.k = 140; break;
      }
      case 'ticks': {         // distance marks every 5/10/20/50… m, whichever is readable at this zoom
        const n = Math.min(40, Math.floor((stage.x + stage.w * 0.98 - ox) / (this.tick * ppm)) + 1);
        const idx = Math.floor(u * n), within = u * n - idx;
        p.tx = ox + idx * this.tick * ppm; p.ty = gy + 4 + within * 8;
        p.ta = Math.PI / 2; p.tw = 0.45; p.tg = 0; p.k = 140; break;
      }
      case 'path': {          // the arc the formulas predict, drawn before the ball gets there
        const tt = u * f.T;
        p.tx = ox + f.vx * tt * ppm; p.ty = oy - (f.vy0 * tt - 0.5 * f.g * tt * tt) * ppm;
        p.ta = Math.atan2(-(f.vy0 - f.g * tt), f.vx); p.tw = 0.32; p.tg = 0; p.k = 120; break;
      }
      case 'peak': {          // highest point, dropped to the ground
        p.tx = ox + f.vx * (f.T / 2) * ppm; p.ty = lerp(oy - f.H * ppm, gy, u);
        p.ta = Math.PI / 2; p.tw = 0.24; p.tg = 0; p.k = 120; break;
      }
      case 'launcher': {      // barrel pointing along the launch angle, on a half-round base
        if (u < 0.6) {
          const w = u / 0.6, off = (p.s1 - 0.5) * 7;
          p.tx = ox + Math.cos(th) * w * 46 + Math.sin(th) * off; p.ty = oy - Math.sin(th) * w * 46 + Math.cos(th) * off;
          p.ta = -th;
        } else {
          const w = (u - 0.6) / 0.4, r = 18 * Math.sqrt(p.s2), a = Math.PI + w * Math.PI;
          p.tx = ox + Math.cos(a) * r; p.ty = gy + Math.sin(a) * r * 0.9; p.ta = a + Math.PI / 2;
        }
        p.tw = 0.9; p.tg = 0; p.k = 300; break;
      }
      case 'ball': {
        const r = rb * Math.sqrt(u), a = p.ri * 2.399963 + t * 2;
        p.tx = this.bx + Math.cos(a) * r; p.ty = this.by + Math.sin(a) * r;
        p.ta = a + Math.PI / 2; p.tw = 0.95; p.tg = this.kf * (0.4 + 0.6 * (1 - r / rb)); p.k = 480; break;
      }
      case 'trail': {
        const h = this.hist[Math.min(this.hist.length - 1, Math.floor(u * this.hist.length))] || [this.bx, this.by];
        p.tx = h[0] + (p.s1 - 0.5) * rb; p.ty = h[1] + (p.s2 - 0.5) * rb;
        p.ta = p.s3 * TAU; p.tw = this.hist.length ? 0.5 * (1 - u) : 0; p.tg = this.kf * 0.5 * (1 - u); p.k = 300; break;
      }
      case 'vx':
      case 'vy': {            // velocity split into its forward and upward parts
        const scale = ppm * 0.5;   // arrow = distance covered in 0.5 s at that speed, so it zooms with the world
        const dx = p.role === 'vx' ? this.vx * scale : 0, dy = p.role === 'vy' ? -this.vy * scale : 0;
        const show = !this.landed && !this.dragging && Math.hypot(dx, dy) > 6;
        placeArrow(p, u, this.bx, this.by, show ? dx : 0.01, show ? dy : 0.01);
        p.tw = show ? 0.8 : 0; p.tg = 0; p.k = 480; break;
      }
      default: placeDust(p, t);
    }
  },
  phase() {
    if (this.dragging) return -1;
    if (this.landed) return 3;
    const fr = this.t / this.f.T;      // top of the arc sits exactly halfway through the flight
    return fr < 0.18 ? 0 : fr < 0.4 ? 1 : fr < 0.6 ? 2 : 3;
  },
  seek(i) { this.t = this.flight().T * [0.09, 0.29, 0.5, 0.8][i]; this.hold = 0; this.hist.length = 0; },
  readouts() {
    const { v, angle } = this.params, f = this.f;
    return {
      height: `${this.wy.toFixed(1)} m`,
      speed: `${Math.hypot(this.vx, this.vy).toFixed(1)} m/s`,
      range: `${f.R.toFixed(1)} m`,
      live: `At ${v.toFixed(1)} m/s and ${angle}°, it flies for ${f.T.toFixed(2)} s, peaks at ${f.H.toFixed(1)} m and lands ${f.R.toFixed(1)} m away.`,
      kf: this.kf, pf: 1 - this.kf,
    };
  },
  hitTest(x, y) { return Math.hypot(x - this.ox, y - this.oy) < 64; },
  drag(x, y) {
    this.params.angle = Math.round(clamp(Math.atan2(this.oy - y, x - this.ox) / DEG, 5, 85));
    this.relaunch();
    syncControl(this, 'angle');
  },
};
