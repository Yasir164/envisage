/* What the concepts and the app have in common: small maths helpers, the size of the window and the
 * swarm, where the visual lives on screen, playback speed, and a few ways of placing dots.
 *
 * Other files can read the "let" values below but not change them (that is how imports work in
 * JavaScript), so each one has a function here that does.
 */
import { createRenderer } from './render.js';

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
export const $ = (s) => document.querySelector(s);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a, b) => a + Math.random() * (b - a);
export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';
export const sup = (n) => String(n).split('').map((d) => SUPERSCRIPT[d]).join('');

export const canvas = $('#stage');
export const gpu = createRenderer(canvas);               // null without WebGL 2, and app.js draws in 2D instead

// ---------------------------------------------------------------- the window
export let W = 0, H = 0, DPR = 1;
export function measureWindow() { DPR = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; }

// ---------------------------------------------------------------- particles
// The swarm's size is adjustable (the Dots slider). BASE_N is the starting size the visuals were tuned for.
export const BASE_N = innerWidth < 700 ? 950 : 1600, MAX_N = gpu ? 8000 : 4000;
export let N = BASE_N;
try { N = clamp(parseInt(localStorage.getItem('envisage-dots'), 10) || BASE_N, BASE_N, MAX_N); } catch (e) { /* private mode */ }
export let sides = 1;                                    // 2 when the swarm is split between two pictures
export function setN(n, s = sides) { N = n; sides = s; }

// A bigger swarm is drawn with finer dots and fainter halos and dust, so shapes gain detail instead of turning solid
export let grain = 1, haloDim = 1, dustDim = 1;
export function updateGrain() {
  grain = (BASE_N / N) ** 0.25; haloDim = (BASE_N / N) ** 0.7; dustDim = (BASE_N / N) ** 0.55;
}

// ---------------------------------------------------------------- where the visual lives, and the pointer
export const stage = { x: 0, y: 0, w: 1, h: 1 };
export const pointer = { x: -1e4, y: -1e4, down: false };

// ---------------------------------------------------------------- playback and controls
// Playback speed for the concept's physics (0 = paused). Readouts stay in real units;
// only the clock is slowed, so each phase stays lit long enough to read.
export let timeScale = 0.25;
export function setSpeed(v) {
  timeScale = v;
  document.querySelectorAll('#panel [data-speed]').forEach((x) => x.setAttribute('aria-pressed', String(parseFloat(x.dataset.speed) === v)));
}

// Keep a slider in step when the visual changes a value (e.g. aiming by dragging the launcher)
export function syncControl(concept, key) {
  const panel = $('#panel');
  const at = concept.side ? `[data-side="${concept.side}"]` : '';   // side by side, each picture has its own column
  const input = panel.querySelector(`input[data-k="${key}"]${at}`);
  const def = concept.controls && concept.controls.find((d) => d.key === key);
  if (!input || !def) return;
  input.max = def.max;                     // the molecule limit follows the swarm's size
  input.value = concept.params[key];
  const out = panel.querySelector(`[data-o="${key}"]${at}`);
  if (out) out.textContent = def.fmt(concept.params[key]);
}

// ---------------------------------------------------------------- placing dots
// Ambient dust that drifts slowly inside the stage
export function placeDust(p, t) {
  p.tx = stage.x + stage.w * (0.5 + 0.47 * Math.sin(p.s1 * 40 + t * 0.05 * (0.4 + p.s2)));
  p.ty = stage.y + stage.h * (0.5 + 0.46 * Math.sin(p.s2 * 40 + t * 0.04 * (0.4 + p.s3)));
  p.ta = p.s3 * TAU; p.tw = (0.1 + p.s3 * 0.1) * dustDim; p.tg = 0; p.k = 12;
}

// Shared by the concepts that show particles in a box (entropy, equilibrium)
export const BOX_ASPECT = 0.62;                                // box height ÷ width, in the gas's own units
export function fitBox(b) {
  b.bw = Math.min(stage.w * 0.88, (stage.h * 0.72) / BOX_ASPECT);
  b.bh = b.bw * BOX_ASPECT;
  b.bx = stage.x + (stage.w - b.bw) / 2;
  b.by = stage.y + (stage.h - b.bh) / 2;
}
export function placeBoxEdge(p, u, b) {    // the container's outline, walked around its perimeter
  const { bx, by, bw, bh } = b;
  let d = u * 2 * (bw + bh);
  if (d < bw) { p.tx = bx + d; p.ty = by; p.ta = 0; }
  else if ((d -= bw) < bh) { p.tx = bx + bw; p.ty = by + d; p.ta = Math.PI / 2; }
  else if ((d -= bh) < bw) { p.tx = bx + bw - d; p.ty = by + bh; p.ta = 0; }
  else { d -= bw; p.tx = bx; p.ty = by + bh - d; p.ta = Math.PI / 2; }
  p.tw = 0.85; p.tg = 0; p.k = 160;
}
export function placeOutsideBox(p, t, b) { // ambient dust, kept out of the box so it never looks like what's inside
  placeDust(p, t);
  const { bx, by, bw, bh } = b;
  if (p.tx > bx - 12 && p.tx < bx + bw + 12 && p.ty > by - 12 && p.ty < by + bh + 12) {
    p.ty = by + bh + 26 + p.s3 * Math.max(10, stage.y + stage.h - (by + bh + 30));
  }
}
