/* Side by side: the same concept twice, with different settings.
 *
 * createPair(concept) makes two sides. Each is a copy that borrows everything from the concept but has its
 * own settings and its own motion. The pair itself looks like one concept to app.js: it has roles, update(),
 * frame() and place(), and passes the work on to whichever side a dot belongs to. Every other dot is on the left.
 *
 * A concept suggests what to compare with `compare: { what, left, right }`, where left and right are settings.
 */
import { $, N, stage, sides, syncControl } from './shared.js';

const labels = $('#pair-labels');
const LABEL = 30;                                         // room above each picture for its name

// What makes a side different, in words: "Moon", "Mass 2.40 kg"
function describe(side, other) {
  const parts = side.controls.filter((d) => d.key && side.params[d.key] !== other.params[d.key]).map((d) => {
    const v = side.params[d.key];
    if (d.type === 'seg') return d.options.find((o) => o[1] === v)[0];
    const text = d.fmt(v);
    return /\d/.test(text) ? `${d.label} ${text}` : text;
  });
  return parts.join(', ') || 'Same settings';
}

export function createPair(concept) {
  const make = (name) => {
    const side = Object.create(concept);                  // anything not set here is read from the concept itself
    side.side = name;                                     // tells syncControl which column its sliders are in
    side.params = { ...concept.params, ...concept.compare[name] };
    return side;
  };
  const left = make('left'), right = make('right'), both = [left, right];
  left.twin = right; right.twin = left;

  // give one side its half of the stage, do something, and put the whole stage back
  const inHalf = (i, work) => {
    const { x, y, w, h } = stage, half = w / 2;
    stage.x = x + half * i; stage.w = half; stage.y = y + LABEL; stage.h = h - LABEL;
    work(both[i]);
    stage.x = x; stage.y = y; stage.w = w; stage.h = h;
  };

  let held = null;                                        // the side being dragged
  const pair = {
    concept, both, roles: concept.roles,
    init() { for (const s of both) s.init(); },
    update(dt) { for (const s of both) s.update(dt); },
    frame(t) {
      inHalf(0, (s) => s.frame(t)); inHalf(1, (s) => s.frame(t));
      this.glows = both.map((s) => s.glowCenter);
    },
    place(p, t) {
      const { ri, rn } = p, i = ri & 1;
      p.ri = ri >> 1; p.rn = i ? rn >> 1 : (rn + 1) >> 1;   // its place among the dots of its own side
      inHalf(i, (s) => s.place(p, t));
      p.ri = ri; p.rn = rn;
    },
    // where a burst starts when leaving for another concept
    get glowCenter() { return { x: stage.x + stage.w / 2, y: stage.y + stage.h / 2 }; },
    resized(before) {
      for (const s of both) if (s.resized) { s.resized(before); for (const d of s.controls) syncControl(s, d.key); }
    },
  };
  if (concept.hitTest) {
    pair.hitTest = (x, y) => both.some((s) => s.hitTest(x, y));
    pair.drag = (x, y) => { held = held || both.find((s) => s.hitTest(x, y)); if (held) { held.dragging = true; held.drag(x, y); } };
    Object.defineProperty(pair, 'dragging', { set(on) { if (!on && held) { held.dragging = false; held = null; } } });
  }
  pair.init();
  return pair;
}

// ---------------------------------------------------------------- the panel: two columns, matching the two pictures
export function pairPanel(pair, speeds) {
  const { concept: c, both } = pair;
  const control = (d) => {
    if (d.type === 'range') {
      return `<div class="pair-ctl"><span class="pair-name">${d.label}</span>${both.map((s) => `<label>
        <output data-o="${d.key}" data-side="${s.side}">${d.fmt(s.params[d.key])}</output>
        <input type="range" min="${d.min}" max="${d.max}" step="${d.step}" value="${s.params[d.key]}" data-k="${d.key}" data-side="${s.side}" aria-label="${d.label}, ${s.side}"></label>`).join('')}</div>`;
    }
    return `<div class="pair-ctl"><span class="pair-name">${d.label}</span>${both.map((s) => `<div class="seg pair-seg" role="group" aria-label="${d.label}, ${s.side}">${d.options.map(([l, v]) =>
      `<button type="button" data-k="${d.key}" data-v="${v}" data-side="${s.side}" aria-pressed="${v === s.params[d.key]}">${l}</button>`).join('')}</div>`).join('')}</div>`;
  };
  return `
    <h1 class="c-title">${c.name}</h1>
    <button type="button" class="pair-switch" data-pair="close">Back to one</button>
    <div class="steps-head"><h2>Side by side</h2>${speeds}</div>
    <div class="pair-table" role="table" aria-label="Live readings">
      <div role="row" class="pair-heads"><span role="cell"></span>${both.map((s) => `<span role="columnheader" data-name="${s.side}"></span>`).join('')}</div>
      ${c.readoutDefs.map(([k, l]) => `<div role="row"><span role="rowheader">${l}</span>${both.map((s) => `<span role="cell" data-r="${k}" data-side="${s.side}">–</span>`).join('')}</div>`).join('')}
    </div>
    <div class="pair-acts">
      <button type="button" class="act" data-pair="restart">Start both together</button>
      ${c.controls.map((d, i) => (d.both ? `<button type="button" class="act" data-act="${i}">${d.label}</button>` : '')).join('')}
    </div>
    <h2>Change either side</h2>
    <div class="controls">
      <div class="pair-ctl heads" aria-hidden="true">${both.map((s) => `<span data-name="${s.side}"></span>`).join('')}</div>
      ${c.controls.filter((d) => d.key).map(control).join('')}</div>`;
}

export function updatePair(pair, panel) {
  const [left, right] = pair.both;
  for (const s of pair.both) {
    const r = s.readouts(), name = describe(s, s === left ? right : left);
    panel.querySelectorAll(`[data-r][data-side="${s.side}"]`).forEach((el) => { el.textContent = r[el.dataset.r]; });
    for (const el of [...panel.querySelectorAll(`[data-name="${s.side}"]`), labels.querySelector(`.${s.side}`)]) if (el.textContent !== name) el.textContent = name;
  }
}

// How many dots the pair should have: the same number for each side as the concept had, if the browser can take it
export const pairSize = () => (sides === 1 ? N * 2 : N);
