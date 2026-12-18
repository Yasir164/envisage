/* The home page: the orb cluster, which breathes in and bursts when a concept opens */
import { TAU, lerp, reduceMotion, W, H, pointer, grain } from '../shared.js';

export const home = {
  id: 'home',
  roles: [['shell', 0.84], ['core', 0.16]],
  init() { this.squeeze = this.squeeze ?? 0.4; this.inhaling = false; this.spin = this.spin ?? 0; },
  update(dt) {
    const goal = this.inhaling ? 0.45 : 1;
    this.squeeze = lerp(this.squeeze, goal, 1 - Math.exp(-dt * (this.inhaling ? 7 : 2.2)));
    this.spin += dt * (reduceMotion ? 0.05 : 0.2) * (this.inhaling ? 5 : 1);
  },
  frame(t) {
    this.cx = W / 2;
    this.cy = H * 0.44;
    this.R = Math.min(W, H) * 0.22 * this.squeeze * (1 + 0.018 * Math.sin(t * 1.25));
    this.tilt = 0.42 + 0.06 * Math.sin(t * 0.3);
    this.glowCenter = { x: this.cx, y: this.cy, r: this.R * 1.8, a: this.inhaling ? 0.9 : 0.42 };
  },
  place(p, t) {
    const { cx, cy, R, tilt } = this;
    const golden = 2.399963;
    const i = p.ri, n = p.rn;
    let r, spin, k = 90;
    if (p.role === 'shell') { r = R * (0.93 + p.s1 * 0.12); spin = this.spin; }
    else { r = R * 0.34 * Math.cbrt(p.s1); spin = -this.spin * 2.2; k = 140; }
    // Fibonacci sphere: evenly spread points on a sphere
    const y0 = 1 - 2 * (i + 0.5) / n;
    const rr = Math.sqrt(1 - y0 * y0);
    const phi = i * golden;
    const x0 = Math.cos(phi) * rr, z0 = Math.sin(phi) * rr;
    // rotate around Y (spin), then tilt around X
    const cs = Math.cos(spin), sn = Math.sin(spin);
    const x1 = x0 * cs - z0 * sn, z1 = x0 * sn + z0 * cs;
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    const y2 = y0 * ct - z1 * st, z2 = y0 * st + z1 * ct;
    let X = cx + x1 * r, Y = cy + y2 * r;
    const depth = (z2 + 1) / 2;          // 0 = back, 1 = front
    // dash direction = direction the point travels as the sphere spins
    p.ta = Math.atan2(-x1 * st, -z1);   // derivative of the projection w.r.t. spin
    // gentle push away from the cursor
    const dx = X - pointer.x, dy = Y - pointer.y, d = Math.hypot(dx, dy);
    if (d < 120 && d > 0.01) { const f = (120 - d) * 0.55; X += dx / d * f; Y += dy / d * f; }
    p.tx = X; p.ty = Y; p.k = k;
    if (p.role === 'shell') { p.tw = 0.18 + 0.72 * depth; p.tg = 0; }
    else {
      p.tw = 0.9 * grain;                // lets the gold through when the core is packed
      p.tg = (this.inhaling ? 1 : 0.55) * (0.55 + 0.45 * Math.sin(t * 2.3 + p.s2 * TAU));
    }
  },
};
