/* Envisage: concepts drawn by a swarm of particles.
 *
 * Every particle has a "role" (part of a pendulum rod, part of the bob, dust...).
 * Each frame the active concept says where each role should be (a target),
 * and every particle chases its target on a critically damped spring.
 * Switching concepts just reassigns roles, so the swarm "transforms" by itself.
 */
(() => {
  'use strict';

  const TAU = Math.PI * 2;
  const DEG = Math.PI / 180;
  const $ = (s) => document.querySelector(s);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const canvas = $('#stage');
  const gpu = window.createRenderer ? window.createRenderer(canvas) : null;   // render.js; null without WebGL 2
  const ctx = gpu ? null : canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1;

  // ---------------------------------------------------------------- particles
  // The swarm's size is adjustable (the Dots slider). BASE_N is the starting size the visuals were tuned for.
  const BASE_N = innerWidth < 700 ? 950 : 1600, MAX_N = gpu ? 8000 : 4000;
  let N = BASE_N;
  try { N = clamp(parseInt(localStorage.getItem('envisage-dots'), 10) || BASE_N, BASE_N, MAX_N); } catch (e) { /* private mode */ }
  const P = [];
  function makeParticle() {
    return {
      x: rand(0, innerWidth), y: rand(0, innerHeight), vx: 0, vy: 0,
      tx: 0, ty: 0, ta: 0,     // target position and resting dash angle
      tg: 0, g: 0,             // target glow and current glow (gold = energy of motion)
      tw: 0, a: 0,             // target opacity and current opacity
      k: 120,                  // spring stiffness for the role
      thick: Math.random() < 0.28,
      len: rand(1.6, 5.2),
      s1: Math.random(), s2: Math.random(), s3: Math.random(),
      role: '', ri: 0, rn: 1, born: 0, delay: 0,
    };
  }
  for (let i = 0; i < N; i++) P.push(makeParticle());

  // Soft gold halo, pre-rendered once and stamped with drawImage (much cheaper than gradients per particle)
  const halo = document.createElement('canvas');
  halo.width = halo.height = 64;
  {
    const h = halo.getContext('2d');
    const g = h.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,240,205,1)');
    g.addColorStop(0.22, 'rgba(255,196,110,.8)');
    g.addColorStop(0.55, 'rgba(235,150,50,.22)');
    g.addColorStop(1, 'rgba(235,150,50,0)');
    h.fillStyle = g;
    h.fillRect(0, 0, 64, 64);
  }

  // ---------------------------------------------------------------- Space theme: asteroid atlas
  // Every rock shape is pre-drawn at ROCK_ROT rotations, with the light fixed top-left (a distant sun),
  // so a tumbling asteroid just picks a different frame: no rotation or shading work per particle.
  // Row layout: shape s uses row 2s (cold rock) and row 2s+1 (the same rock glowing with energy).
  const ROCK_SHAPES = 10, ROCK_ROT = 24, ROCK_PX = 32;
  const rocks = document.createElement('canvas');
  rocks.width = ROCK_ROT * ROCK_PX;
  rocks.height = ROCK_SHAPES * 2 * ROCK_PX;
  {
    const r = rocks.getContext('2d');
    const R = ROCK_PX * 0.4;
    const palettes = [
      ['#d2c9bc', '#80776c', '#25211d'],   // cold: sunlit dust, rock, shadow
      ['#fff4d2', '#f2a240', '#6a280a'],   // hot: same rock glowing with motion energy
    ];
    for (let s = 0; s < ROCK_SHAPES; s++) {
      const n = 7 + (s % 4);
      const elong = rand(0.66, 1);                       // some are potato-shaped
      const pts = Array.from({ length: n }, (_, i) => {
        const a = (i / n) * TAU + rand(-0.25, 0.25);
        const rr = R * rand(0.62, 1);
        return [Math.cos(a) * rr, Math.sin(a) * rr * elong];
      });
      const craters = Array.from({ length: 2 + (s % 3) }, () => [rand(-0.45, 0.45) * R, rand(-0.4, 0.4) * R * elong, rand(0.12, 0.24) * R]);
      for (let hot = 0; hot < 2; hot++) {
        const [c0, c1, c2] = palettes[hot];
        for (let f = 0; f < ROCK_ROT; f++) {
          const rot = (f / ROCK_ROT) * TAU, cs = Math.cos(rot), sn = Math.sin(rot);
          const ox = f * ROCK_PX + ROCK_PX / 2, oy = (s * 2 + hot) * ROCK_PX + ROCK_PX / 2;
          const T2 = ([x, y]) => [ox + x * cs - y * sn, oy + x * sn + y * cs];
          const q = pts.map(T2);
          const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          r.save();
          r.beginPath();                                  // lumpy outline: curves through edge midpoints
          let m = mid(q[n - 1], q[0]);
          r.moveTo(m[0], m[1]);
          for (let i = 0; i < n; i++) { m = mid(q[i], q[(i + 1) % n]); r.quadraticCurveTo(q[i][0], q[i][1], m[0], m[1]); }
          r.closePath();
          const g = r.createRadialGradient(ox - R * 0.45, oy - R * 0.45, 0, ox - R * 0.2, oy - R * 0.2, R * 1.45);
          g.addColorStop(0, c0); g.addColorStop(0.45, c1); g.addColorStop(1, c2);
          r.fillStyle = g;
          r.fill();
          r.clip();
          for (const c of craters) {                     // craters: dark pit, lit lower-right rim
            const [cx, cy] = T2(c);
            r.fillStyle = hot ? 'rgba(90,30,0,.35)' : 'rgba(0,0,0,.32)';
            r.beginPath(); r.arc(cx, cy, c[2], 0, TAU); r.fill();
            r.fillStyle = hot ? 'rgba(255,230,170,.25)' : 'rgba(255,245,230,.13)';
            r.beginPath(); r.arc(cx + c[2] * 0.35, cy + c[2] * 0.35, c[2] * 0.55, 0, TAU); r.fill();
          }
          r.restore();
        }
      }
    }
  }

  if (gpu) gpu.setSheets([{ image: halo, cols: 1, rows: 1 }, { image: rocks, cols: ROCK_ROT, rows: ROCK_SHAPES * 2 }]);

  // ---------------------------------------------------------------- Space theme: star field (painted once per resize)
  const sky = $('#sky');
  const sctx = sky.getContext('2d');
  function paintSky() {
    sky.width = Math.round(W * DPR); sky.height = Math.round(H * DPR);
    sctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    sctx.clearRect(0, 0, W, H);
    const wash = (x, y, rad, color) => {
      const g = sctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
      sctx.fillStyle = g; sctx.fillRect(0, 0, W, H);
    };
    wash(W * 0.8, H * 0.18, Math.max(W, H) * 0.5, 'rgba(70,82,150,.11)');   // faint cold nebula
    wash(W * 0.12, H * 0.9, Math.max(W, H) * 0.42, 'rgba(130,72,52,.07)');  // faint warm dust
    const tints = ['255,255,255', '205,218,255', '255,232,205'];
    const count = Math.round((W * H) / 2100);
    for (let i = 0; i < count; i++) {
      const m = Math.random() ** 3;                      // most stars faint, a few bright
      const x = Math.random() * W, y = Math.random() * H;
      const rad = 0.3 + m * 1.15;
      const tint = tints[(Math.random() * tints.length) | 0];
      if (m > 0.55) {                                    // soft glow around the brightest
        const g = sctx.createRadialGradient(x, y, 0, x, y, rad * 5);
        g.addColorStop(0, `rgba(${tint},${0.22 * m})`); g.addColorStop(1, `rgba(${tint},0)`);
        sctx.fillStyle = g; sctx.fillRect(x - rad * 5, y - rad * 5, rad * 10, rad * 10);
      }
      sctx.fillStyle = `rgba(${tint},${0.16 + m * 0.8})`;
      sctx.beginPath(); sctx.arc(x, y, rad, 0, TAU); sctx.fill();
    }
  }

  // ---------------------------------------------------------------- theme
  let theme = document.body.dataset.theme === 'space' ? 'space' : 'silver';
  const themeButtons = document.querySelectorAll('[data-theme-set]');
  function setTheme(t) {
    theme = t;
    document.body.dataset.theme = t;
    themeButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === t)));
    try { localStorage.setItem('envisage-theme', t); } catch (e) { /* private mode: theme just won't persist */ }
  }
  themeButtons.forEach((b) => b.addEventListener('click', () => setTheme(b.dataset.themeSet)));
  setTheme(theme);

  // ---------------------------------------------------------------- stage rect (where the visual lives)
  const stage = { x: 0, y: 0, w: 1, h: 1 };
  const stageGoal = { x: 0, y: 0, w: 1, h: 1 };
  const narrow = () => W <= 860;

  function computeStageGoal() {
    if (view === 'concept') {
      if (narrow()) Object.assign(stageGoal, { x: 0, y: 56, w: W, h: H * 0.54 - 56 - 40 });
      else {
        const panelW = clamp(W * 0.36, 340, 460) + 24;
        Object.assign(stageGoal, { x: 24, y: 72, w: W - panelW - 48, h: H - 72 - 70 });
      }
    } else {
      Object.assign(stageGoal, { x: 0, y: 0, w: W, h: H });
    }
  }

  function resize() {
    DPR = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    computeStageGoal();
    paintSky();   // cheap enough to always keep ready, so switching theme is instant
  }

  // ---------------------------------------------------------------- pointer
  const pointer = { x: -1e4, y: -1e4, down: false };

  // ================================================================ CONCEPTS
  // Each concept: roles (share of particles), init(), update(dt), frame(t), place(p, t),
  // and, for real concepts, panel content plus phase()/readouts() for the live UI.

  // ---------------------------------------------------------------- home: the orb cluster
  const home = {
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

  // Shared helper: ambient dust that drifts slowly inside the stage
  function placeDust(p, t) {
    p.tx = stage.x + stage.w * (0.5 + 0.47 * Math.sin(p.s1 * 40 + t * 0.05 * (0.4 + p.s2)));
    p.ty = stage.y + stage.h * (0.5 + 0.46 * Math.sin(p.s2 * 40 + t * 0.04 * (0.4 + p.s3)));
    p.ta = p.s3 * TAU; p.tw = (0.1 + p.s3 * 0.1) * dustDim; p.tg = 0; p.k = 12;
  }

  // ---------------------------------------------------------------- pendulum
  const pendulum = {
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
      { type: 'action', label: 'Release from 35°', run: () => pendulum.release() },
    ],
    note: 'The mass of the bob is missing from the formula. A heavy bob and a light one, on the same string, swing in step.',
    hint: 'Drag the bob to choose where it starts.',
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
      const ppm = stage.h * 0.78 / 3;               // pixels per metre (3 m string fills the stage)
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

  // ---------------------------------------------------------------- orbit
  const orbit = {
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

  // ---------------------------------------------------------------- wave
  const wave = {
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

  // ---------------------------------------------------------------- spring
  const spring = {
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
      { type: 'action', label: 'Release from 30 cm', run: () => { spring.x = 0.3; spring.v = 0; } },
    ],
    note: 'Pull it twice as far and each bounce still takes the same time: a bigger bounce is also a faster one. The trace on the right is the mass’s height over time, and it draws a wave.',
    hint: 'Drag the mass to stretch the spring.',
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

  // ---------------------------------------------------------------- projectile
  // Draws an arrow out of particles: most along the shaft, the last 15% as a two-pronged head.
  function placeArrow(p, u, x0, y0, dx, dy) {
    const len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    if (u < 0.85) { p.tx = x0 + dx * (u / 0.85); p.ty = y0 + dy * (u / 0.85); p.ta = Math.atan2(dy, dx); return; }
    const k = (u - 0.85) / 0.15, hl = Math.min(9, len * 0.4), side = p.ri % 2 ? 1 : -1;
    p.tx = x0 + dx - ux * hl * k - uy * hl * k * 0.6 * side;
    p.ty = y0 + dy - uy * hl * k + ux * hl * k * 0.6 * side;
    p.ta = Math.atan2(dy, dx) + side * 2.6;
  }

  const projectile = {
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
      { type: 'action', label: 'Launch again', run: () => projectile.relaunch() },
    ],
    note: 'Watch the two arrows on the ball: the flat one (forward speed) never changes, while the upright one shrinks, flips and grows. Try 30° and then 60°: they land in the same spot, and 45° goes farthest.',
    hint: 'Drag the launcher to aim.',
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
    frame() {
      const f = this.flight();
      this.f = f;
      // 60 m of world fits the stage; zoom out (smoothly) only when a launch would leave the screen
      const base = Math.min(stage.w * 0.84 / 60, stage.h * 0.72 / 30);
      const fit = Math.min(stage.w * 0.84 / Math.max(f.R, 1), stage.h * 0.72 / Math.max(f.H, 1));
      const goal = Math.min(base, fit);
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
      syncControl('angle');
    },
  };

  // ---------------------------------------------------------------- entropy
  // An ideal gas (molecules bounce off the walls but not each other), so its motion is exactly
  // reversible: that's what lets "Reverse every molecule" un-mix it.
  const gasMax = () => Math.floor(N * 0.4);               // molecules the current swarm can show
  const gasDefault = () => Math.floor((Math.min(400, BASE_N * 0.4) * N) / BASE_N);
  const GAS_CAP = Math.floor(MAX_N * 0.4);                // all of these are simulated, so a bigger swarm reveals
                                                          // molecules that already share the gas's whole history
  const LOG_FACT = [0];                                   // ln(k!) for counting arrangements
  for (let k = 1; k <= GAS_CAP; k++) LOG_FACT[k] = LOG_FACT[k - 1] + Math.log(k);
  const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  const sup = (n) => String(n).split('').map((d) => SUPERSCRIPT[d]).join('');
  const BOX_ASPECT = 0.62;                                // box height ÷ width, in the gas's own units
  const REWIND_SECS = 4;                                  // a reversal replays the whole history in at most this long

  // Shared by the concepts that show particles in a box (entropy, equilibrium)
  function fitBox(b) {
    b.bw = Math.min(stage.w * 0.88, (stage.h * 0.72) / BOX_ASPECT);
    b.bh = b.bw * BOX_ASPECT;
    b.bx = stage.x + (stage.w - b.bw) / 2;
    b.by = stage.y + (stage.h - b.bh) / 2;
  }
  function placeBoxEdge(p, u, b) {    // the container's outline, walked around its perimeter
    const { bx, by, bw, bh } = b;
    let d = u * 2 * (bw + bh);
    if (d < bw) { p.tx = bx + d; p.ty = by; p.ta = 0; }
    else if ((d -= bw) < bh) { p.tx = bx + bw; p.ty = by + d; p.ta = Math.PI / 2; }
    else if ((d -= bh) < bw) { p.tx = bx + bw - d; p.ty = by + bh; p.ta = 0; }
    else { d -= bw; p.tx = bx; p.ty = by + bh - d; p.ta = Math.PI / 2; }
    p.tw = 0.85; p.tg = 0; p.k = 160;
  }
  function placeOutsideBox(p, t, b) { // ambient dust, kept out of the box so it never looks like what's inside
    placeDust(p, t);
    const { bx, by, bw, bh } = b;
    if (p.tx > bx - 12 && p.tx < bx + bw + 12 && p.ty > by - 12 && p.ty < by + bh + 12) {
      p.ty = by + bh + 26 + p.s3 * Math.max(10, stage.y + stage.h - (by + bh + 30));
    }
  }

  const entropy = {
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
      { type: 'action', label: 'Start over', run: () => entropy.reset() },
      { type: 'action', label: 'Reverse every molecule', run: () => entropy.reverse() },
    ],
    note: 'Nothing pushes the gas to spread; there are just vastly more spread-out arrangements. Reverse every molecule and it un-mixes, so the laws of motion allow it, but only if every single one is flipped exactly. Try 10 molecules: now and then they all drift back by pure luck.',
    hint: 'Faster molecules glow brighter.',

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
    resized(wasDefault) {   // the swarm changed size: show more or fewer molecules without restarting
      this.params.n = wasDefault ? gasDefault() : Math.min(this.params.n, gasMax());
      this.mn = this.params.n;
    },
    isDefault() { return this.params.n === gasDefault(); },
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

  // ---------------------------------------------------------------- chemical equilibrium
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

  const equilibrium = {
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
      { type: 'action', label: 'Start over', run: () => equilibrium.reset() },
    ],
    note: 'Lower the energy barrier, the way a catalyst does: balance comes sooner, but the final mix is the same. Heat is different. It helps breaking more than forming, so a hot mixture settles with fewer molecules.',
    hint: 'Atoms glow when they move fast enough to bond.',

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
      if (p.role === 'box') { placeBoxEdge(p, (p.ri + 0.5) / p.rn, this); return; }
      // a bigger swarm draws each atom with more dots; dealing them out in turn keeps every dot on its own atom
      const dots = Math.floor(p.rn / ATOM_MAX), i = p.ri % ATOM_MAX, slot = Math.floor(p.ri / ATOM_MAX);
      if (p.role !== 'atom' || i >= this.mn || slot >= dots) { placeOutsideBox(p, t, this); return; }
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

  // ---------------------------------------------------------------- cell division (mitosis)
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

  const mitosis = {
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
      { type: 'action', label: 'Start from one cell', run: () => { Object.assign(mitosis, { gen: 0, ph: 0 }); } },
    ],
    note: 'Real cells pause with the chromosomes lined up until every one is hooked from both ends, so each new cell gets a full set. Doubling adds up fast: 10 rounds make 1,024 cells, and about 45 would make the tens of trillions in a human body.',
    hint: 'Each X is one chromosome: two identical copies joined at the middle.',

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

  const CONCEPTS = [pendulum, orbit, wave, spring, projectile, entropy, equilibrium, mitosis];

  // ================================================================ morphing between concepts
  let current = home;
  let view = 'home';
  let T = 0;
  // Playback speed for the concept's physics (0 = paused). Readouts stay in real units;
  // only the clock is slowed, so each phase stays lit long enough to read.
  const SPEEDS = [['Pause', 0], ['¼×', 0.25], ['½×', 0.5], ['1×', 1]];
  let timeScale = 0.25;

  function roleCounts(c) {
    const counts = c.roles.map(([, f]) => Math.floor(f * N));
    counts[counts.length - 1] += N - counts.reduce((a, b) => a + b, 0);
    return counts;
  }

  function assignRoles(c, burstFrom) {
    const order = P.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [order[i], order[j]] = [order[j], order[i]]; }
    const counts = roleCounts(c);
    let idx = 0;
    c.roles.forEach(([role], r) => {
      for (let i = 0; i < counts[r]; i++) {
        const p = P[order[idx++]];
        p.role = role; p.ri = i; p.rn = counts[r];
        p.born = T; p.delay = reduceMotion ? 0 : rand(0, 0.55);
        if (burstFrom && !reduceMotion) {   // explode outward with a little swirl
          const dx = p.x - burstFrom.x, dy = p.y - burstFrom.y, d = Math.hypot(dx, dy) || 1;
          const f = rand(160, 520);
          p.vx += dx / d * f - dy / d * f * 0.35;
          p.vy += dy / d * f + dx / d * f * 0.35;
        }
      }
    });
  }

  // Grow or shrink the swarm in place. Every dot keeps its role and its order in it, so shapes just get
  // denser or sparser; new dots split off from ones already there.
  function resizeSwarm(n) {
    n = clamp(Math.round(n), BASE_N, MAX_N);
    if (n === N) return;
    const gasWasDefault = entropy.isDefault();
    N = n;
    const groups = new Map(current.roles.map(([role]) => [role, []]));
    for (const p of P) groups.get(p.role).push(p);
    const counts = roleCounts(current), spare = [];
    current.roles.forEach(([role], r) => {
      const g = groups.get(role).sort((a, b) => a.ri - b.ri);
      while (g.length > counts[r]) spare.push(g.pop());
    });
    P.length = 0;
    current.roles.forEach(([role], r) => {
      const g = groups.get(role), had = g.length;
      while (g.length < counts[r]) {
        let p = spare.pop();
        if (!p) {
          p = makeParticle();
          const from = g[(Math.random() * had) | 0], a = Math.random() * TAU, v = reduceMotion ? 0 : rand(20, 120);
          if (from) { p.x = from.x; p.y = from.y; p.vx = from.vx + Math.cos(a) * v; p.vy = from.vy + Math.sin(a) * v; }
        }
        p.born = T; p.delay = 0;
        g.push(p);
      }
      g.forEach((p, i) => { p.role = role; p.ri = i; p.rn = g.length; P.push(p); });
    });
    entropy.resized(gasWasDefault);
    if (current === entropy) syncControl('n');
  }

  function morphTo(c) {
    const from = current.glowCenter || { x: W / 2, y: H / 2 };
    current = c;
    c.init();
    computeStageGoal();
    assignRoles(c, from);
  }

  // ================================================================ panel UI
  const panel = $('#panel');
  const hint = $('#hint');
  let ui = null;

  function buildPanel(c) {
    if (timeScale === 0) timeScale = 0.25;   // a pause belongs to one concept; a newly opened one starts playing
    const ctl = c.controls.map((d, i) => {
      if (d.type === 'range') {
        const v = c.params[d.key];
        return `<label class="ctl"><span class="ctl-top"><span>${d.label}</span><output data-o="${d.key}">${d.fmt(v)}</output></span>
          <input type="range" min="${d.min}" max="${d.max}" step="${d.step}" value="${v}" data-k="${d.key}"></label>`;
      }
      if (d.type === 'seg') {
        return `<div class="ctl"><span class="ctl-top"><span>${d.label}</span></span>
          <div class="seg" role="group" aria-label="${d.label}">${d.options.map(([l, v]) =>
            `<button type="button" data-k="${d.key}" data-v="${v}" aria-pressed="${v === c.params[d.key]}">${l}</button>`).join('')}</div></div>`;
      }
      return `<button type="button" class="act" data-act="${i}">${d.label}</button>`;
    }).join('');

    panel.innerHTML = `
      <h1 class="c-title">${c.name}</h1>
      <p class="lede">${c.lede}</p>
      <div class="formula"><div class="eq">${c.formula}</div><p class="eq-live" data-live></p></div>
      <div class="steps-head"><h2>How it works</h2>
        <div class="seg seg-sm" role="group" aria-label="Playback speed">${SPEEDS.map(([l, v]) =>
          `<button type="button" data-speed="${v}" aria-pressed="${v === timeScale}"${v === 0 ? ' aria-label="Pause"' : ` aria-label="${v} times speed"`}>${l}</button>`).join('')}</div></div>
      <ol class="steps">${c.steps.map((s, i) => `<li data-step="${i}"><button type="button" class="step" data-seek="${i}" title="Pause here">
        <span class="n">${i + 1}</span><span><span class="st">${s.title}</span><span class="sb">${s.body}</span></span></button></li>`).join('')}</ol>
      <p class="steps-tip">Click a step to pause the motion there.</p>
      <dl class="readouts">${c.readoutDefs.map(([k, l]) => `<div><dt>${l}</dt><dd data-r="${k}">–</dd></div>`).join('')}</dl>
      ${c.energyLabels ? `<div class="energy"><div class="bar"><span class="pe"></span><span class="ke"></span></div>
        <div class="elabels"><span>${c.energyLabels[0]}</span><span>${c.energyLabels[1]}</span></div></div>` : ''}
      <h2>Try it</h2>
      <div class="controls">${ctl}</div>
      ${c.note ? `<p class="note">${c.note}</p>` : ''}`;
    panel.scrollTop = 0;
    panel.setAttribute('aria-label', `${c.name} explained`);
    hint.textContent = c.hint || '';

    ui = {
      steps: [...panel.querySelectorAll('.steps li')],
      reads: Object.fromEntries([...panel.querySelectorAll('[data-r]')].map((el) => [el.dataset.r, el])),
      live: panel.querySelector('[data-live]'),
      pe: panel.querySelector('.pe'), ke: panel.querySelector('.ke'),
      phase: -2, lastText: 0,
    };
  }

  panel.addEventListener('input', (e) => {
    const k = e.target.dataset.k;
    if (!k || current === home) return;
    const v = parseFloat(e.target.value);
    current.params[k] = v;
    const def = current.controls.find((d) => d.key === k);
    const out = panel.querySelector(`[data-o="${k}"]`);
    if (out && def) out.textContent = def.fmt(v);
  });
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || current === home) return;
    if (b.dataset.speed !== undefined) { setSpeed(parseFloat(b.dataset.speed)); return; }
    if (b.dataset.seek !== undefined) { current.seek(+b.dataset.seek); setSpeed(0); return; }
    if (b.dataset.act) current.controls[+b.dataset.act].run();
    if (b.dataset.k) {
      current.params[b.dataset.k] = parseFloat(b.dataset.v);
      b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }
  });

  // Keep a slider in step when the visual changes a value (e.g. aiming by dragging the launcher)
  function syncControl(key) {
    const input = panel.querySelector(`input[data-k="${key}"]`);
    const def = current.controls && current.controls.find((d) => d.key === key);
    if (!input || !def) return;
    input.max = def.max;                     // the molecule limit follows the swarm's size
    input.value = current.params[key];
    const out = panel.querySelector(`[data-o="${key}"]`);
    if (out) out.textContent = def.fmt(current.params[key]);
  }

  function setSpeed(v) {
    timeScale = v;
    panel.querySelectorAll('[data-speed]').forEach((x) => x.setAttribute('aria-pressed', String(parseFloat(x.dataset.speed) === v)));
  }

  function updatePanel() {
    if (!ui || current === home) return;
    const ph = current.phase();
    if (ph !== ui.phase) {
      ui.steps.forEach((li, i) => li.classList.toggle('on', i === ph));
      ui.phase = ph;
    }
    if (T - ui.lastText < 0.25) return;      // 4 updates a second: fast enough to follow, slow enough to read
    ui.lastText = T;
    const r = current.readouts();
    for (const k in ui.reads) ui.reads[k].textContent = r[k];
    if (ui.live.textContent !== r.live) ui.live.textContent = r.live;
    if (ui.pe && r.kf !== undefined) {
      ui.pe.style.width = `${(r.pf * 100).toFixed(1)}%`;
      ui.ke.style.width = `${(r.kf * 100).toFixed(1)}%`;
    }
  }

  // ================================================================ swarm size
  const dots = $('#dots'), dotsOut = $('#dots-out');
  function showDots() {
    dots.value = N;
    dotsOut.textContent = N.toLocaleString('en');
    dots.setAttribute('aria-valuetext', `${N} dots`);
  }
  dots.min = BASE_N; dots.max = MAX_N;
  showDots();
  dots.addEventListener('input', () => {
    resizeSwarm(parseFloat(dots.value));
    showDots();
    try { localStorage.setItem('envisage-dots', String(N)); } catch (e) { /* private mode: size just won't persist */ }
  });

  // ================================================================ search + routing
  const form = $('#search'), q = $('#q'), miss = $('#miss'), chips = $('#chips');
  chips.innerHTML = CONCEPTS.map((c) => `<button type="button" class="chip" data-go="${c.id}">${c.name}</button>`).join('');
  chips.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); });

  const norm = (s) => s.toLowerCase().trim().replace(/\s+/g, ' ');
  function find(query) {
    const s = norm(query);
    if (!s) return null;
    return CONCEPTS.find((c) => c.aliases.some((a) => a.startsWith(s) || s.includes(a))) || null;
  }
  q.addEventListener('input', () => {
    miss.textContent = '';
    const s = norm(q.value);
    chips.querySelectorAll('.chip').forEach((b) => {
      const c = CONCEPTS.find((x) => x.id === b.dataset.go);
      b.dataset.dim = String(!!s && !c.aliases.some((a) => a.startsWith(s) || s.includes(a)));
    });
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const c = find(q.value);
    if (c) go(c.id);
    else if (norm(q.value)) {
      // built from the concept list, so adding a concept never means editing this message
      const names = new Intl.ListFormat('en', { type: 'disjunction' }).format(CONCEPTS.map((c) => c.name.toLowerCase()));
      miss.textContent = `No visual for “${q.value.trim()}” yet. Try ${names}.`;
    }
  });

  function go(id) { if (location.hash !== `#${id}`) location.hash = id; else route(); }
  $('#back').addEventListener('click', () => { location.hash = ''; });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && view === 'concept') location.hash = ''; });

  let routeToken = 0;
  function route() {
    const id = location.hash.slice(1);
    const c = CONCEPTS.find((x) => x.id === id);
    const token = ++routeToken;
    if (!c) {
      view = 'home'; document.body.dataset.view = 'home';
      home.inhaling = false;
      if (current !== home) { home.squeeze = 0.35; morphTo(home); }
      q.value = ''; q.dispatchEvent(new Event('input'));
      return;
    }
    if (current === home) {
      // inhale: the cluster pulls in and spins up, then bursts into the concept
      home.inhaling = true;
      view = 'transit'; document.body.dataset.view = 'transit';
      setTimeout(() => {
        if (token !== routeToken) return;
        view = 'concept'; document.body.dataset.view = 'concept';
        buildPanel(c); morphTo(c);
      }, reduceMotion ? 0 : 480);
    } else {
      view = 'concept'; document.body.dataset.view = 'concept';
      buildPanel(c); morphTo(c);
    }
  }
  addEventListener('hashchange', route);

  // ================================================================ pointer on the canvas
  let dragging = false;
  canvas.addEventListener('pointermove', (e) => {
    pointer.x = e.clientX; pointer.y = e.clientY;
    if (dragging) current.drag(e.clientX, e.clientY);
    else canvas.style.cursor = current.hitTest && current.hitTest(e.clientX, e.clientY) ? 'grab' : '';
  });
  canvas.addEventListener('pointerleave', () => { pointer.x = pointer.y = -1e4; });
  canvas.addEventListener('pointerdown', (e) => {
    if (current.hitTest && current.hitTest(e.clientX, e.clientY)) {
      dragging = true; current.dragging = true; canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing'; current.drag(e.clientX, e.clientY);
    }
  });
  const endDrag = () => { if (dragging) { dragging = false; current.dragging = false; canvas.style.cursor = ''; } };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  // ================================================================ render loop
  const ALPHAS = [0.12, 0.26, 0.45, 0.68, 0.92];
  const paths = ALPHAS.map(() => [new Path2D(), new Path2D()]);
  let last = performance.now();

  function tick(now) {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now; T += dt;

    // ease the stage rectangle toward its goal so layouts glide instead of jumping
    const sk = 1 - Math.exp(-dt * 4);
    for (const key of ['x', 'y', 'w', 'h']) stage[key] = lerp(stage[key], stageGoal[key], sk);

    current.update(current === home ? dt : dt * timeScale);   // the idle cluster always runs at full speed
    current.frame(T);

    // --- simulate particles
    // A stiff spring with a big time step overshoots more every frame until it blows up.
    // Cap stiffness so the damping per step (2√k·dt) stays below ~1.2: always stable, even at low frame rates.
    const kSafe = (0.6 / dt) ** 2;
    for (const p of P) {
      current.place(p, T);
      const age = T - p.born - p.delay;
      const e = clamp(age / 1.1, 0, 1);
      const k = Math.min(kSafe, lerp(4, p.k, e * e * (3 - 2 * e)));
      const c = 2 * Math.sqrt(k);                     // critical damping: no wobble once settled
      p.vx += ((p.tx - p.x) * k - p.vx * c) * dt;
      p.vy += ((p.ty - p.y) * k - p.vy * c) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) { p.x = p.tx; p.y = p.ty; p.vx = p.vy = 0; }   // never lose a particle
      p.g += (p.tg - p.g) * Math.min(1, dt * 9);
      p.a += (p.tw - p.a) * Math.min(1, dt * 3.5);
    }

    draw();
    updatePanel();
    requestAnimationFrame(tick);
  }

  // A bigger swarm is drawn with finer dots and fainter halos and dust, so shapes gain detail instead of turning solid
  let grain = 1, haloDim = 1, dustDim = 1;

  function draw() {
    grain = (BASE_N / N) ** 0.25; haloDim = (BASE_N / N) ** 0.7; dustDim = (BASE_N / N) ** 0.55;
    if (gpu) { drawOnGpu(); return; }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // warm light thrown onto the background by the energy centre (like the reference's golden floor glow)
    // On grey, 'screen' lightens toward warm white; on black, 'lighter' adds light like a real glow.
    const space = theme === 'space';
    const gc = current.glowCenter;
    if (gc && gc.a > 0.01) {
      ctx.globalCompositeOperation = space ? 'lighter' : 'screen';
      const g = ctx.createRadialGradient(gc.x, gc.y, 0, gc.x, gc.y, gc.r);
      g.addColorStop(0, space ? `rgba(255,150,60,${0.32 * gc.a})` : `rgba(255,190,100,${0.42 * gc.a})`);
      g.addColorStop(1, 'rgba(255,170,80,0)');
      ctx.fillStyle = g;
      ctx.fillRect(gc.x - gc.r, gc.y - gc.r, gc.r * 2, gc.r * 2);
    }

    if (space) drawAsteroids(); else drawDashes();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  // Which picture in the atlas shows this rock right now, and how big it is
  function rockSize(p) { return (2.6 + (p.len - 1.6) * 1.5 + (p.thick ? 3.4 : 0)) * grain; }   // about 3–11 px across, finer in a big swarm
  function rockFrame(p) {
    const spin = p.s3 * TAU + T * (p.s1 - 0.5) * 1.6;                             // each rock tumbles at its own rate
    return Math.floor((((spin % TAU) + TAU) % TAU) / TAU * ROCK_ROT) % ROCK_ROT;
  }

  // The same picture as the 2D code below, sent to the GPU in a few big batches (see render.js)
  function drawOnGpu() {
    const space = theme === 'space', light = space ? 'lighter' : 'screen';
    gpu.begin(W, H, DPR);

    const gc = current.glowCenter;
    if (gc && gc.a > 0.01) {
      if (space) gpu.push(gc.x, gc.y, gc.r, gc.r, 1, 0, 1, 0.6, 0.25, 0.32 * gc.a, 0, 0);
      else gpu.push(gc.x, gc.y, gc.r, gc.r, 1, 0, 1, 0.73, 0.38, 0.42 * gc.a, 0, 0);
      gpu.flush('glow', light);
    }

    for (const p of P) {
      if (p.a < 0.03 || p.g <= 0.05) continue;
      const half = space ? 5 + 15 * p.g : 4 + 12 * p.g;
      gpu.push(p.x, p.y, half, half, 1, 0, 1, 1, 1, Math.min(1, p.g * p.a * (space ? 0.45 : 0.5) * haloDim), 0, 0);
    }
    gpu.flush('sprite', light, 0);

    if (space) {
      for (const p of P) {
        const v2 = p.vx * p.vx + p.vy * p.vy;
        if (p.a < 0.03 || v2 <= 140 * 140) continue;
        const v = Math.sqrt(v2);
        gpu.push(p.x - p.vx * 0.0175, p.y - p.vy * 0.0175, v * 0.0175 + 0.5, 0.5, p.vx / v, p.vy / v, 0.84, 0.8, 0.737, 0.22, 0, 0);
      }
      gpu.flush('dash', light);
      for (const p of P) {
        if (p.a < 0.03) continue;
        const half = rockSize(p) / 2, f = rockFrame(p), row = ((p.s2 * ROCK_SHAPES) | 0) * 2;
        gpu.push(p.x, p.y, half, half, 1, 0, 1, 1, 1, p.a, f, row);
        if (p.g > 0.08) gpu.push(p.x, p.y, half, half, 1, 0, 1, 1, 1, p.a * Math.min(1, p.g * 1.3), f, row + 1);
      }
      gpu.flush('sprite', 'over', 1);
      return;
    }

    for (const hot of [false, true]) {                                            // glowing dashes go on top
      for (const p of P) {
        if (p.a < 0.03 || (p.g > 0.6) !== hot) continue;
        const sp = Math.hypot(p.vx, p.vy), ang = sp > 60 ? Math.atan2(p.vy, p.vx) : p.ta;
        const r = (hot ? 2 : p.thick ? 2.1 : 1.35) * grain / 2, half = (p.len + Math.min(sp * 0.018, 12)) * grain / 2 + r;
        if (hot) gpu.push(p.x, p.y, half, r, Math.cos(ang), Math.sin(ang), 0.788, 0.478, 0.11, 1, 0, 0);
        else gpu.push(p.x, p.y, half, r, Math.cos(ang), Math.sin(ang), 0.137, 0.141, 0.153, Math.min(0.92, p.a), 0, 0);
      }
      if (hot) gpu.flush('dash', 'over'); else gpu.flushFlat();
    }
  }

  // ---------------------------------------------------------------- 2D fallback
  // Space theme: tumbling rocks, motion streaks while flying, embers when carrying energy
  function drawAsteroids() {
    // streaks behind fast rocks (mostly visible during the burst), one batched stroke
    ctx.globalCompositeOperation = 'lighter';
    const streaks = new Path2D();
    let ns = 0;
    for (const p of P) {
      if (p.a < 0.03) continue;
      if (p.vx * p.vx + p.vy * p.vy > 140 * 140) { streaks.moveTo(p.x, p.y); streaks.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); ns++; }
      if (p.g > 0.05) {
        const s = 10 + 30 * p.g;
        ctx.globalAlpha = Math.min(1, p.g * p.a * 0.45 * haloDim);
        ctx.drawImage(halo, p.x - s / 2, p.y - s / 2, s, s);
      }
    }
    if (ns) {
      ctx.globalAlpha = 0.22; ctx.strokeStyle = 'rgb(214,204,188)'; ctx.lineWidth = 1; ctx.lineCap = 'round';
      ctx.stroke(streaks);
    }

    ctx.globalCompositeOperation = 'source-over';
    for (const p of P) {
      if (p.a < 0.03) continue;
      const size = rockSize(p), f = rockFrame(p);
      const row = ((p.s2 * ROCK_SHAPES) | 0) * 2;
      const dx = p.x - size / 2, dy = p.y - size / 2;
      ctx.globalAlpha = p.a;
      ctx.drawImage(rocks, f * ROCK_PX, row * ROCK_PX, ROCK_PX, ROCK_PX, dx, dy, size, size);
      if (p.g > 0.08) {                                                            // fade in the glowing version
        ctx.globalAlpha = p.a * Math.min(1, p.g * 1.3);
        ctx.drawImage(rocks, f * ROCK_PX, (row + 1) * ROCK_PX, ROCK_PX, ROCK_PX, dx, dy, size, size);
      }
    }
  }

  // Silver theme: graphite pencil dashes
  function drawDashes() {
    // graphite dashes, batched by opacity and thickness: 10 strokes instead of 1600
    for (const pair of paths) { pair[0] = new Path2D(); pair[1] = new Path2D(); }
    const hot = new Path2D();
    let hotCount = 0;

    ctx.globalCompositeOperation = 'screen';
    for (const p of P) {
      if (p.a < 0.03) continue;
      const sp = Math.hypot(p.vx, p.vy);
      const ang = sp > 60 ? Math.atan2(p.vy, p.vx) : p.ta;
      const len = (p.len + Math.min(sp * 0.018, 12)) * grain;
      const hx = Math.cos(ang) * len * 0.5, hy = Math.sin(ang) * len * 0.5;
      if (p.g > 0.05) {
        // halos overlap heavily inside dense shapes, so each one stays faint
        const s = 8 + 24 * p.g;
        ctx.globalAlpha = Math.min(1, p.g * p.a * 0.5 * haloDim);
        ctx.drawImage(halo, p.x - s / 2, p.y - s / 2, s, s);
      }
      if (p.g > 0.6) { hot.moveTo(p.x - hx, p.y - hy); hot.lineTo(p.x + hx, p.y + hy); hotCount++; continue; }
      let bi = 0;
      for (let b = 1; b < ALPHAS.length; b++) if (Math.abs(ALPHAS[b] - p.a) < Math.abs(ALPHAS[bi] - p.a)) bi = b;
      const path = paths[bi][p.thick ? 1 : 0];
      path.moveTo(p.x - hx, p.y - hy); path.lineTo(p.x + hx, p.y + hy);
    }

    ctx.globalCompositeOperation = 'source-over';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#232427';
    ALPHAS.forEach((a, i) => {
      ctx.globalAlpha = a;
      ctx.lineWidth = 1.35 * grain; ctx.stroke(paths[i][0]);
      ctx.lineWidth = 2.1 * grain; ctx.stroke(paths[i][1]);
    });
    if (hotCount) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#c97a1c';
      ctx.lineWidth = 2 * grain;
      ctx.stroke(hot);
    }
  }

  // ================================================================ start
  addEventListener('resize', resize);
  resize();
  Object.assign(stage, stageGoal);
  home.init();
  assignRoles(home, null);
  P.forEach((p) => { p.delay = rand(0, 0.9); });   // first load: particles gather from a scattered field
  if (location.hash.length > 1) route();
  requestAnimationFrame(tick);
})();
