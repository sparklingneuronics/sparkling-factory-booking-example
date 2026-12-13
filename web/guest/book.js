// The booking page, in a first plain version.
import { get, newRequestId, post } from '/shared/api.js';
import { $, draw, find, html, tapped } from '/shared/html.js';
import { dateOf, dayName, people, shortDay } from '/shared/words.js';

const form = $('form');
const chosen = { people: 2, day: '', time: '', wish: 'any' };
let free, requestId = newRequestId(), problem = '', sending = false;

const day = () => free.days.find(one => one.day === chosen.day), slot = () => day()?.times.find(one => one.time === chosen.time);
async function load() {
  free = await get(`/api/times?people=${chosen.people}`);
  if (!day()?.open) chosen.day = free.days.find(one => one.open).day;
  tidy();
}
function tidy() {                                          // a change never leaves a choice that isn't there
  if (!slot()?.any) chosen.time = '';
  if (chosen.wish === 'window' && !slot()?.window) chosen.wish = 'any';
}
const choice = (name, value, on, label, can = true) => html`<button type="button" data-set="${name}" data-value="${value}" aria-pressed="${String(on)}" ${can ? '' : html`disabled`}>${label}</button>`;
function show() {
  draw($('choices'), html`
    <div class="field"><h3>How many people?</h3><div class="seg">${Array.from({ length: free.limits.people }, (_, i) => choice('people', i + 1, chosen.people === i + 1, i + 1))}</div>
      <p class="soft">For more than ${free.limits.people}, please call us.</p></div>
    <div class="field"><h3>Which day?</h3><div class="seg">${free.days.map(one => choice('day', one.day, one.day === chosen.day, html`<small>${shortDay(one.day, free.now.day)}</small>${dateOf(one.day)}`, one.open))}</div></div>
    <div class="field"><h3>What time?</h3><div class="times num">${day().times.map(one => choice('time', one.time, one.time === chosen.time, one.time, one.any))}</div></div>
    <div class="field"><h3>Where?</h3><div class="where">${choice('wish', 'window', chosen.wish === 'window', 'By the window', !!slot()?.window)}${choice('wish', 'any', chosen.wish === 'any', 'Anywhere')}</div></div>`);
  const it = slot();
  draw($('summary'), html`
    ${it && html`<p class="tell"><b>The table is yours until ${it.yoursUntil}.</b> If you're late, we hold it until ${it.heldUntil}.</p>`}
    ${free.needsAnswer && html`<p class="tell ask">For ${chosen.people} people the restaurant says yes or no first. The answer comes on your booking page, not by text or email.</p>`}
    ${problem && html`<p class="tell stop" role="alert">${problem}</p>`}
    <p><b>${dayName(chosen.day)}${it && html`, ${it.time}`}</b><br>${people(chosen.people)}, ${chosen.wish === 'window' ? 'by the window' : 'anywhere'}</p>`);
  $('book').textContent = free.needsAnswer ? 'Ask for a table' : 'Book table';
  $('book').disabled = sending;
}

$('choices').addEventListener('click', async event => {
  const button = tapped(event, '[data-set]');
  if (!button) return;
  const { set, value } = button.dataset;
  chosen[set] = set === 'people' ? Number(value) : value; problem = '';
  try { if (set === 'people') await load(); else tidy(); } catch (error) { problem = error.message; }
  show();
  find(`[data-set="${set}"][data-value="${value}"]`)?.focus();
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (sending) return;
  if (!chosen.time) { problem = 'Please choose a time.'; return show(); }
  sending = true; problem = ''; show();
  try {
    const { page } = await post('/api/bookings', { requestId, ...chosen, ...Object.fromEntries(new FormData(form)) });
    location.href = page;
  } catch (error) {
    problem = error.message; sending = false;
    if (error.status === 409) { requestId = newRequestId(); await load().catch(() => {}); }      // the free times have changed
    show();
  }
});
load().then(show, error => draw($('choices'), html`<p class="tell stop" role="alert">${error.message}</p>`));
