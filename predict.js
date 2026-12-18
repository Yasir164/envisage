/* Predict first: a question before each concept, answered by running the experiment.
 *
 * The first time a concept opens, the swarm waits and the panel shows only the question, because the
 * explanation would give the answer away. After a guess, the concept runs its own experiment and the card
 * fills in what the model measured. A question holds the page back once; after that it waits as one line.
 *
 * A concept's experiment is `predict: { question, options, answer, why, setup(), *run(lab) }`.
 * run is a generator: it can stop in the middle and carry on many frames later. Each `yield` says what to
 * wait for: a number of seconds, or a function that returns true when it's time to go on.
 */
import { $, reduceMotion, timeScale, setSpeed, syncControl } from './shared.js';

const panel = $('#panel'), hint = $('#hint');
const defaults = new Map();          // each concept's starting values, so every experiment is a fair one
let now = null;                      // the open concept's question: { c, card, locked, state, run, wait, guess, time }

// ---------------------------------------------------------------- which questions have been answered or skipped
const KEY = 'envisage-predicted';
let seen = new Set();
try { seen = new Set(JSON.parse(localStorage.getItem(KEY)) || []); } catch (e) { /* private mode, or nothing saved yet */ }
function unlock() {
  now.locked = false;
  panel.classList.remove('asking');
  seen.add(now.c.id);
  try { localStorage.setItem(KEY, JSON.stringify([...seen])); } catch (e) { /* it will just be asked again */ }
}

// ---------------------------------------------------------------- the card's states
export function openPrediction(c) {
  closePrediction();
  const card = panel.querySelector('.predict');
  if (!c.predict || !card) return;
  if (!defaults.has(c)) defaults.set(c, { ...c.params });
  now = { c, card, locked: !seen.has(c.id) };
  if (now.locked) ask(); else shut();
}

export function closePrediction() {
  now = null;
  panel.classList.remove('asking');
}

function ask() {
  const { c, card, locked } = now, p = c.predict;
  now.state = 'ask'; now.run = null;
  for (const [k, v] of Object.entries(defaults.get(c))) if (k !== 'n') set(k, v);   // how many dots to show is the visitor's choice
  c.init();
  if (p.setup) p.setup();
  setSpeed(0);
  panel.classList.toggle('asking', locked);
  panel.scrollTop = 0;
  hint.textContent = 'Paused until you guess.';
  card.innerHTML = `
    <h2 id="predict-q">${p.question}</h2>
    <div class="guesses" role="group" aria-labelledby="predict-q">${p.options.map((o, i) =>
      `<button type="button" class="guess" data-guess="${i}"><span class="ring"></span><span>${o}</span><span class="tag"></span></button>`).join('')}</div>
    <dl class="evidence"></dl>
    <div class="verdict" role="status"></div>
    <button type="button" class="quiet" data-predict="skip">Skip the question</button>`;
}

function shut() {
  if (now.state) setSpeed(0.25);                       // back from the question's pause, or its experiment
  now.state = 'shut'; now.run = null;
  hint.textContent = now.c.hint || '';
  now.card.innerHTML = `<p class="predict-line"><span>${now.c.predict.question}</span><button type="button" class="quiet" data-predict="ask">Guess</button></p>`;
}

function guess(i) {
  const { c, card } = now;
  now.state = 'run'; now.guess = i; now.time = 0; now.wait = 0.5;
  card.querySelectorAll('.guess').forEach((b, k) => {
    b.setAttribute('aria-disabled', 'true');
    b.classList.toggle('mine', k === i);
    if (k === i) b.querySelector('.tag').textContent = 'Your guess';
  });
  card.querySelector('[data-predict]').remove();
  hint.textContent = 'Watch the swarm.';
  setSpeed(1);
  now.run = c.predict.run(lab);
}

function reveal() {
  const { c, card } = now, p = c.predict, right = now.guess === p.answer;
  now.state = 'done'; now.run = null;
  card.querySelectorAll('.guess').forEach((b, k) => {
    b.classList.toggle('right', k === p.answer);
    b.classList.toggle('wrong', k === now.guess && !right);
    if (k === p.answer) b.querySelector('.tag').textContent = right ? 'Your guess, and right' : 'What happened';
  });
  card.querySelector('.verdict').innerHTML = `<strong>${right ? 'You called it.' : 'Not this time.'}</strong> ${p.why}`;
  card.insertAdjacentHTML('beforeend', '<button type="button" class="quiet" data-predict="ask">Ask me again</button>');
  hint.textContent = c.hint || '';
  setSpeed(0.25);
  unlock();
  follow(card.lastElementChild);
}

// On a phone the results land below the fold: scroll just far enough to show `last`, but keep the evidence in view
function follow(last) {
  const box = panel.getBoundingClientRect(), first = now.card.querySelector('.evidence').getBoundingClientRect();
  const by = Math.min(last.getBoundingClientRect().bottom - box.bottom + 18, first.top - box.top - 18);
  if (by > 0) panel.scrollBy({ top: by, behavior: reduceMotion ? 'auto' : 'smooth' });
}

// ---------------------------------------------------------------- what an experiment can do
function set(key, value) {
  now.c.params[key] = value;
  syncControl(now.c, key);
  panel.querySelectorAll(`.seg [data-k="${key}"]`).forEach((b) => b.setAttribute('aria-pressed', String(parseFloat(b.dataset.v) === value)));
}

const lab = {
  set,
  speed: setSpeed,
  get time() { return now.time; },                   // seconds that have passed in the model
  say(text) { hint.textContent = text; },

  // a line of evidence: it waits with a label, then show() fills in what was measured
  row(label) {
    const box = now.card.querySelector('.evidence'), el = document.createElement('div');
    el.innerHTML = '<dt></dt><dd>measuring…</dd><span class="ev-bar"><span></span></span>';
    el.firstChild.textContent = label;
    box.append(el);
    follow(el);
    return {
      show(value, text) {
        el.dataset.value = value;
        el.children[1].textContent = text;
        const all = [...box.children], max = Math.max(...all.map((r) => +r.dataset.value || 0)) || 1;
        for (const r of all) if (r.dataset.value) r.querySelector('.ev-bar span').style.width = `${(r.dataset.value / max) * 100}%`;
      },
    };
  },

  // time one there-and-back of something that starts at its highest value: until it has risen and turned again
  * cycle(read) {
    const start = now.time;
    let last = read(), rose = false;
    yield () => {
      const v = read(), turned = rose && v < last;
      if (v > last) rose = true;
      last = v;
      return turned;
    };
    return now.time - start;
  },
};

// Called once per frame, after the concept has moved
export function tickPrediction(dt) {
  if (!now || !now.run) return;
  if (now.c.dragging) { if (now.locked) ask(); else shut(); return; }   // grabbed mid-experiment: it no longer measures anything
  now.time += dt * timeScale;
  if (typeof now.wait === 'function') { if (!now.wait()) return; }
  else if (timeScale > 0) { now.wait -= dt; if (now.wait > 0) return; } else return;
  const { value, done } = now.run.next();
  if (done) reveal(); else now.wait = value;
}

// ---------------------------------------------------------------- clicks
panel.addEventListener('click', (e) => {
  const b = e.target.closest('.predict button');
  if (!b || !now) return;
  if (b.dataset.guess !== undefined) { if (now.state === 'ask') guess(+b.dataset.guess); return; }
  if (b.dataset.predict === 'skip') { unlock(); now.c.init(); shut(); now.card.querySelector('button').focus(); }
  if (b.dataset.predict === 'ask') { ask(); now.card.querySelector('.guess').focus(); }
});

// Using the controls below takes over from the question. This listens on the way down ("capture"),
// so the question has let go before the control does its work.
const takeOver = (e) => {
  if (!now || (now.state !== 'ask' && now.state !== 'run') || now.card.contains(e.target)) return;
  if (!e.target.closest('button, input') || (now.state === 'run' && e.target.closest('[data-speed]'))) return;
  shut();
};
panel.addEventListener('click', takeOver, true);
panel.addEventListener('input', takeOver, true);
