/* Envisage: liquid glass for the concept panel.
 *
 * Self-contained: it watches the DOM that app.js builds and reacts to it, so app.js
 * doesn't need to know this file exists.
 *  - Refraction: an SVG displacement map, generated to the panel's exact size, bends
 *    whatever is behind the glass near its rounded rim (Chromium only; others keep a blur).
 *  - Liquid motion: the active step's droplet and the segmented-control thumbs move on two
 *    springs, one per edge. The leading edge is stiff and the trailing edge soft, so the
 *    shape stretches as it travels and wobbles a little as it settles.
 *  - Opening: the refraction ripples and a sheen sweeps across once.
 */
(() => {
  'use strict';

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const glass = document.querySelector('.panel-glass');
  const panel = document.getElementById('panel');
  if (!glass || !panel) return;

  // ---------------------------------------------------------------- two-edge spring
  class EdgeSpring {
    constructor() { this.a = this.b = this.ta = this.tb = this.va = this.vb = 0; this.ready = false; }
    to(ta, tb, snap) {
      this.ta = ta; this.tb = tb;
      if (snap || !this.ready || reduceMotion) { this.a = ta; this.b = tb; this.va = this.vb = 0; this.ready = true; }
    }
    step(dt) {
      const travel = (this.ta + this.tb) - (this.a + this.b);     // which way the shape is heading
      const LEAD = 520, TRAIL = 150, ZETA = 0.62;                 // ζ < 1 leaves a small, liquid overshoot
      const ka = travel < 0 ? LEAD : TRAIL, kb = travel > 0 ? LEAD : TRAIL;
      const h = dt / 2;
      for (let i = 0; i < 2; i++) {
        this.va += ((this.ta - this.a) * ka - this.va * 2 * ZETA * Math.sqrt(ka)) * h; this.a += this.va * h;
        this.vb += ((this.tb - this.b) * kb - this.vb * 2 * ZETA * Math.sqrt(kb)) * h; this.b += this.vb * h;
      }
    }
    get moving() {
      return Math.abs(this.ta - this.a) + Math.abs(this.tb - this.b) + Math.abs(this.va) + Math.abs(this.vb) > 0.05;
    }
  }

  // ---------------------------------------------------------------- animation loop (runs only while something moves)
  const items = new Set();
  let running = false, last = 0, ripple = null;

  function kick() {
    if (running) return;
    running = true; last = performance.now();
    requestAnimationFrame(loop);
  }
  function loop(now) {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    let busy = false;
    for (const it of items) {
      if (!it.el.isConnected) { items.delete(it); continue; }
      if (!it.s.moving) continue;
      it.s.step(dt); it.render(); busy = true;
    }
    if (ripple) busy = stepRipple(now) || busy;
    if (busy) requestAnimationFrame(loop); else running = false;
  }

  // ---------------------------------------------------------------- sliding thumbs for segmented controls
  const thumbs = new WeakMap();
  const segSizes = new ResizeObserver((entries) => entries.forEach((e) => retargetSeg(e.target, true)));

  function setupSeg(seg) {
    if (thumbs.has(seg)) return;
    const el = document.createElement('span');
    el.className = 'seg-thumb';
    el.setAttribute('aria-hidden', 'true');
    seg.prepend(el);
    seg.classList.add('has-thumb');
    const s = new EdgeSpring();
    const item = { el, s, render() { el.style.transform = `translateX(${s.a}px)`; el.style.width = `${Math.max(0, s.b - s.a)}px`; } };
    thumbs.set(seg, item);
    items.add(item);
    segSizes.observe(seg);
    retargetSeg(seg, true);
  }
  function retargetSeg(seg, snap) {
    const it = thumbs.get(seg);
    if (!it) return;
    const b = seg.querySelector('button[aria-pressed="true"]');
    it.el.style.opacity = b ? '1' : '0';
    if (!b) return;
    it.s.to(b.offsetLeft, b.offsetLeft + b.offsetWidth, snap);
    it.render(); kick();
  }

  // ---------------------------------------------------------------- the active step's droplet
  let blob = null;
  const blobSpring = new EdgeSpring();
  const layout = new ResizeObserver(() => retargetBlob(true));   // something above the steps grew or shrank: stay with them

  function setupBlob() {
    if (!panel.querySelector('.steps')) return;
    blob = document.createElement('div');
    blob.className = 'lg-blob';
    blob.setAttribute('aria-hidden', 'true');
    panel.appendChild(blob);
    blobSpring.ready = false;
    layout.disconnect();
    for (const el of panel.children) if (el !== blob) layout.observe(el);
    const s = blobSpring, el = blob;
    items.add({
      el, s,
      render() {
        const h = Math.max(0, s.b - s.a), rest = s.tb - s.ta;
        const squeeze = rest > 0 ? clamp(1 - (h / rest - 1) * 0.12, 0.93, 1.03) : 1;   // thinner while stretched
        el.style.transform = `translateY(${s.a}px) scaleX(${squeeze})`;
        el.style.height = `${h}px`;
      },
    });
    retargetBlob(true);
  }
  function retargetBlob(snap) {
    const ol = panel.querySelector('.steps');
    if (!blob || !ol) return;
    const on = ol.querySelector('li.on');
    blob.style.left = `${ol.offsetLeft}px`;
    blob.style.width = `${ol.offsetWidth}px`;
    if (!on) { blob.classList.remove('show'); return; }
    const appearing = !blob.classList.contains('show');
    blob.classList.add('show');
    const top = ol.offsetTop + on.offsetTop;
    blobSpring.to(top, top + on.offsetHeight, snap || appearing);
    [...items].find((it) => it.el === blob).render();
    kick();
  }
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // ---------------------------------------------------------------- watch what app.js does
  const isOurs = (n) => n.nodeType === 1 && (n.classList.contains('lg-blob') || n.classList.contains('seg-thumb'));

  function initPanel() {
    setupBlob();
    panel.querySelectorAll('.seg').forEach(setupSeg);
  }

  new MutationObserver((records) => {
    let rebuilt = false, steps = false;
    for (const r of records) {
      if (r.type === 'childList') {
        if (r.target === panel && [...r.addedNodes].some((n) => n.nodeType === 1 && !isOurs(n))) rebuilt = true;
      } else if (r.attributeName === 'aria-pressed') {
        const seg = r.target.closest('.seg');
        if (seg) retargetSeg(seg, false);
      } else if (r.attributeName === 'class' && r.target.matches('.steps li')) {
        steps = true;
      }
    }
    if (rebuilt) initPanel();
    else if (steps) retargetBlob(false);
  }).observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'class'] });

  const themeSeg = document.querySelector('.theme');
  if (themeSeg) {
    setupSeg(themeSeg);
    new MutationObserver(() => retargetSeg(themeSeg, false))
      .observe(themeSeg, { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
  }

  addEventListener('resize', () => {
    retargetBlob(true);
    document.querySelectorAll('.seg.has-thumb').forEach((seg) => retargetSeg(seg, true));
  });

  // ---------------------------------------------------------------- refraction (Chromium)
  const brands = (navigator.userAgentData && navigator.userAgentData.brands) || [];
  const canRefract = brands.some((b) => /Chromium/i.test(b.brand));
  const mapImage = document.getElementById('lg-map');
  const disp = document.getElementById('lg-disp');
  const BASE_SCALE = 70;

  // Red = sideways shift, green = vertical shift, 128 = none. Near the rim every pixel is
  // told to sample from further inside, so the edge acts like the thick rim of a lens.
  function buildMap() {
    const w = glass.offsetWidth, h = glass.offsetHeight;
    if (!w || !h) return;
    const radius = parseFloat(getComputedStyle(glass).borderTopLeftRadius) || 24;
    const bevel = Math.min(34, w * 0.09, h * 0.09);
    const k = 0.5;                                    // half resolution: the filter scales it up smoothly
    const cw = Math.ceil(w * k), ch = Math.ceil(h * k);
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const g = c.getContext('2d');
    const img = g.createImageData(cw, ch);
    const d = img.data;
    const hw = w / 2, hh = h / 2;
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const px = (x + 0.5) / k, py = (y + 0.5) / k;
        // signed distance to the rounded rectangle (negative inside)
        const qx = Math.abs(px - hw) - (hw - radius), qy = Math.abs(py - hh) - (hh - radius);
        const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
        const depth = -(Math.min(Math.max(qx, qy), 0) + Math.hypot(ox, oy) - radius);
        let r = 128, gr = 128;
        if (depth >= 0 && depth < bevel) {
          let nx, ny;                                 // outward direction of the nearest edge
          if (qx > 0 && qy > 0) { const l = Math.hypot(ox, oy) || 1; nx = ox / l; ny = oy / l; }
          else if (qx > qy) { nx = 1; ny = 0; } else { nx = 0; ny = 1; }
          nx *= Math.sign(px - hw) || 1; ny *= Math.sign(py - hh) || 1;
          const t = 1 - depth / bevel, amt = t * t;   // strongest right at the rim
          r = 128 - nx * amt * 127; gr = 128 - ny * amt * 127;
        }
        const i = (y * cw + x) * 4;
        d[i] = r; d[i + 1] = gr; d[i + 2] = 128; d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    mapImage.setAttribute('href', c.toDataURL());
    mapImage.setAttribute('width', w);
    mapImage.setAttribute('height', h);
  }

  if (canRefract && mapImage && disp) {
    document.documentElement.classList.add('lg-refract');
    new ResizeObserver(buildMap).observe(glass);
  }

  // ---------------------------------------------------------------- opening: ripple + sheen
  function stepRipple(now) {
    const t = (now - ripple) / 1000;
    if (t > 1.6) { disp && disp.setAttribute('scale', BASE_SCALE); ripple = null; return false; }
    const s = BASE_SCALE + 130 * Math.exp(-t * 3.2) * Math.cos(t * 13);   // a damped wobble, like jelly settling
    disp && disp.setAttribute('scale', s.toFixed(1));
    return true;
  }
  let lastView = document.body.dataset.view;
  new MutationObserver(() => {
    const v = document.body.dataset.view;
    if (v === 'concept' && lastView !== 'concept') {
      glass.classList.remove('lg-open');
      void glass.offsetWidth;                         // restart the sheen animation
      glass.classList.add('lg-open');
      if (!reduceMotion && canRefract) { ripple = performance.now(); kick(); }
    }
    lastView = v;
  }).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
  glass.addEventListener('animationend', () => glass.classList.remove('lg-open'));

  // ---------------------------------------------------------------- the glint that follows the pointer
  glass.addEventListener('pointermove', (e) => {
    const r = glass.getBoundingClientRect();
    glass.style.setProperty('--mx', `${e.clientX - r.left}px`);
    glass.style.setProperty('--my', `${e.clientY - r.top}px`);
  });

  initPanel();
})();
