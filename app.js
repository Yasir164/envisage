/* Envisage: concepts drawn by a swarm of particles.
 *
 * Every particle has a "role" (part of a pendulum rod, part of the bob, dust...).
 * Each frame the active concept says where each role should be (a target),
 * and every particle chases its target on a critically damped spring.
 * Switching concepts just reassigns roles, so the swarm "transforms" by itself.
 *
 * This file runs the swarm, the panel, the search and the drawing. Each concept has its own file in
 * concepts/, and concepts/index.js explains how to add one.
 */
import { TAU, $, clamp, lerp, rand, reduceMotion, canvas, gpu, BASE_N, MAX_N, N, sides, setN, W, H, DPR, measureWindow, stage, pointer, grain, haloDim, updateGrain, timeScale, setSpeed, syncControl } from './shared.js';
import { home } from './concepts/home.js';
import { CONCEPTS } from './concepts/index.js';
import { openPrediction, closePrediction, tickPrediction } from './predict.js';
import { createPair, pairPanel, updatePair, pairSize } from './compare.js';

const ctx = gpu ? null : canvas.getContext('2d');

// ---------------------------------------------------------------- particles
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
    rigid: false,            // true: never smeared along its motion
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
  measureWindow();
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
  computeStageGoal();
  paintSky();   // cheap enough to always keep ready, so switching theme is instant
}

// ================================================================ morphing between concepts
let current = home;
let view = 'home';
let T = 0;
const SPEEDS = [['Pause', 0], ['¼×', 0.25], ['½×', 0.5], ['1×', 1]];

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
      p.role = role; p.ri = i; p.rn = counts[r]; p.rigid = false;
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
function resizeSwarm(n, s = sides) {
  n = clamp(Math.round(n), BASE_N, MAX_N);
  if (n === N && s === sides) return;
  const before = N / sides;                // dots per picture
  setN(n, s);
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
  for (const c of CONCEPTS) if (c.resized) c.resized(before);
  if (current.both) current.resized(before);
  else if (current.resized) for (const d of current.controls) syncControl(current, d.key);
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

const speedButtons = () => `<div class="seg seg-sm" role="group" aria-label="Playback speed">${SPEEDS.map(([l, v]) =>
  `<button type="button" data-speed="${v}" aria-pressed="${v === timeScale}"${v === 0 ? ' aria-label="Pause"' : ` aria-label="${v} times speed"`}>${l}</button>`).join('')}</div>`;

function buildPanel(c) {
  if (timeScale === 0) setSpeed(0.25);   // a pause belongs to one concept; a newly opened one starts playing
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
    <section class="predict" aria-label="Predict first"></section>
    <p class="lede">${c.lede}</p>
    <button type="button" class="pair-switch" data-pair="open"><span>Side by side</span> Compare ${c.compare.what}</button>
    <div class="formula"><div class="eq">${c.formula}</div><p class="eq-live" data-live></p></div>
    <div class="steps-head"><h2>How it works</h2>${speedButtons()}</div>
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

// Side by side, a control belongs to one of the two pictures; otherwise to the only one
const ownerOf = (el) => (current.both ? current.both.find((s) => s.side === el.dataset.side) : current);

panel.addEventListener('input', (e) => {
  const k = e.target.dataset.k;
  if (!k || current === home) return;
  const c = ownerOf(e.target);
  c.params[k] = parseFloat(e.target.value);
  syncControl(c, k);
});
panel.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || current === home) return;
  if (b.dataset.speed !== undefined) { setSpeed(parseFloat(b.dataset.speed)); return; }
  if (b.dataset.seek !== undefined) { current.seek(+b.dataset.seek); setSpeed(0); return; }
  if (b.dataset.pair) { if (b.dataset.pair === 'open') openPair(); else if (b.dataset.pair === 'close') closePair(); else current.init(); return; }
  if (b.dataset.act) for (const c of current.both || [current]) c.controls[+b.dataset.act].run(c);
  if (b.dataset.k) {
    ownerOf(b).params[b.dataset.k] = parseFloat(b.dataset.v);
    b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }
});

function updatePanel() {
  if (!ui || current === home) return;
  if (current.both) {
    if (T - ui.lastText >= 0.25) { ui.lastText = T; updatePair(current, panel); }
    return;
  }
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

// ================================================================ side by side
let dotsBefore = 0;                       // the swarm's size before it split, to go back to

function openPair() {
  const c = current;
  if (!c.compare) return;
  closePrediction();
  dotsBefore = N;
  const size = pairSize();
  current = createPair(c);                // the dots keep their roles, so the swarm simply divides in two
  resizeSwarm(size, 2);
  showDots();
  document.body.dataset.pair = 'on';
  setSpeed(1);                            // a comparison is about pace, so it plays at full speed
  panel.innerHTML = pairPanel(current, speedButtons());
  panel.scrollTop = 0;
  hint.textContent = current.hitTest ? 'Both started together. Drag either one.' : 'Both started together.';
  ui = { lastText: -1 };
  panel.querySelector('[data-pair]').focus({ preventScroll: true });
}

// leave side by side; `stay` is false when another page is about to open anyway
function closePair(stay = true) {
  if (!current.both) return;
  const c = current.concept;
  current = c;
  resizeSwarm(dotsBefore || N, 1);
  showDots();
  delete document.body.dataset.pair;
  setSpeed(0.25);
  if (!stay) return;
  buildPanel(c); openPrediction(c);
  panel.querySelector('[data-pair]').focus({ preventScroll: true });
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
  dotsBefore = 0;                         // a size chosen by hand stays, also after leaving side by side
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

function openConcept(c) {
  view = 'concept'; document.body.dataset.view = 'concept';
  buildPanel(c); morphTo(c); openPrediction(c);
}

let routeToken = 0;
function route() {
  const id = location.hash.slice(1);
  const c = CONCEPTS.find((x) => x.id === id);
  const token = ++routeToken;
  closePair(false);
  if (!c) {
    view = 'home'; document.body.dataset.view = 'home';
    home.inhaling = false;
    closePrediction();
    if (current !== home) { home.squeeze = 0.35; morphTo(home); }
    q.value = ''; q.dispatchEvent(new Event('input'));
    return;
  }
  if (current === home) {
    // inhale: the cluster pulls in and spins up, then bursts into the concept
    home.inhaling = true;
    view = 'transit'; document.body.dataset.view = 'transit';
    setTimeout(() => {
      if (token === routeToken) openConcept(c);
    }, reduceMotion ? 0 : 480);
  } else openConcept(c);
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
  tickPrediction(dt);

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

function draw() {
  updateGrain();
  if (gpu) { drawOnGpu(); return; }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);

  // warm light thrown onto the background by the energy centre (like the reference's golden floor glow)
  // On grey, 'screen' lightens toward warm white; on black, 'lighter' adds light like a real glow.
  const space = theme === 'space';
  for (const gc of current.glows || [current.glowCenter]) {
    if (!gc || gc.a <= 0.01) continue;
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

  for (const gc of current.glows || [current.glowCenter]) {
    if (!gc || gc.a <= 0.01) continue;
    if (space) gpu.push(gc.x, gc.y, gc.r, gc.r, 1, 0, 1, 0.6, 0.25, 0.32 * gc.a, 0, 0);
    else gpu.push(gc.x, gc.y, gc.r, gc.r, 1, 0, 1, 0.73, 0.38, 0.42 * gc.a, 0, 0);
  }
  gpu.flush('glow', light);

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
      const sp = p.rigid ? 0 : Math.hypot(p.vx, p.vy), ang = sp > 60 ? Math.atan2(p.vy, p.vx) : p.ta;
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
    const sp = p.rigid ? 0 : Math.hypot(p.vx, p.vy);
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
