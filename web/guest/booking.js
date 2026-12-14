// The guest's own booking: what has happened to it, "I'm running late", and cancelling. It asks the server every few seconds and shows only buttons that `can` allows.
import { get, keepFresh, post } from '../shared/api.js';
import { $, find, html, tapped } from '../shared/html.js';
import { dayName, people } from '../shared/words.js';
import { forget, past, remember, unknown } from './mine.js';
import { callUs, chip, say, trouble, update } from './parts.js';
import { seen } from './sending.js';
import { tableWords, telling } from './telling.js';

const link = location.pathname.split('/')[2], address = `/api/bookings/${link}`, box = $('booking');
let answer = null;                                         // the newest answer about this booking
let view = 'booking';                                      // or the question 'late' or 'cancel'
let away = '', refusal = '', sending = false, asked = 0, newest = 0;

const when = one => `${dayName(one.day)}, ${one.time}, ${people(one.people)}`;
const waiting = one => one.state === 'asked' && !one.timeOver;
// What has happened to the booking, with the time, the day and how many.
const stands = one => {
  const { title, text, off } = telling(answer), waits = waiting(one), comes = ['booked', 'due', 'late', 'kept', 'decide'].includes(one.state) && !one.timeOver;
  return html`${chip(answer)}
    <h1 tabindex="-1">${title}</h1>
    ${off ? html`<p class="soft num">${when(one)}</p>` : html`<div><p class="when">${one.time}</p><p>${dayName(one.day)}, ${people(one.people)}</p></div>`}
    ${text && html`<p>${text}</p>`}
    ${one.yoursUntil && one.state !== 'decide' && html`<p><b>The table is yours until ${one.yoursUntil}${waits && ', if the restaurant says yes'}.</b></p>`}
    ${one.windowLost && comes && html`<p class="tell late"><b>Your table has changed.</b> It isn't by the window any more: the restaurant had to move you. We're sorry. You still have a table, inside.</p>`}
    ${one.saysLate && comes && html`<p class="tell"><b>The restaurant knows: you're coming about ${one.saysLate.minutes} minutes late, at around ${one.saysLate.about}.</b> ${one.state === 'kept' ? 'We look forward to seeing you.' : "That doesn't guarantee your table. The restaurant decides."}</p>`}
    ${waits && html`<p class="tell ask"><b>Look at this page again.</b> The answer comes here, by itself.</p>`}`;
};
const VIEWS = {
  booking: one => {
    const { off } = telling(answer);
    return html`${stands(one)}
      ${(one.can.late || one.can.cancel || off) && html`<div class="stack">${one.can.late && html`<button type="button" id="late" data-view="late">${one.saysLate ? 'Change how late I am' : "I'm running late"}</button>`}
        ${one.can.cancel && !off && html`<button type="button" id="cancel" class="plain" data-view="cancel">${waiting(one) ? 'Take back my question' : 'Cancel booking'}</button>`}
        ${off && html`<a class="button main" href="/">Book another table</a>`}</div>`}`;
  },
  late: one => html`${stands(one)}<div class="parts choice"><h2 tabindex="-1">How late will you be?</h2>
      <div class="stack">${one.lateChoices.map(({ minutes, about }) => html`<button type="button" id="late-${minutes}" data-late="${minutes}" aria-pressed="${String(one.saysLate?.minutes === minutes)}">${minutes} minutes<small>, about ${about}</small></button>`)}</div>
      <p class="tell"><b>This doesn't guarantee your table.</b> It tells the restaurant that you're coming. We hold the table until ${one.heldUntil}; after that the restaurant decides.</p>
      <button type="button" id="back" class="plain" data-view="booking">Back</button></div>`,
  cancel: one => html`<h1 tabindex="-1">${one.state === 'asked' ? 'Take back your question?' : 'Cancel your booking?'}</h1>
      <p>${when(one)}. The table is then free for somebody else.</p>
      <div class="stack"><button type="button" id="yes" class="stop" data-cancel>${one.state === 'asked' ? 'Yes, take it back' : 'Yes, cancel it'}</button><button type="button" id="no" data-view="booking">${one.state === 'asked' ? 'No, keep asking' : 'No, keep it'}</button></div>`,
};
function show() {
  const one = answer.booking, { label, off, keep } = telling(answer);
  if (view !== 'booking' && (off || !one.can[view])) view = 'booking';        // it stopped being possible while they were thinking
  const problem = refusal || (away && `${away} This is how it stood at ${answer.now.time}.`);
  update(box, html`${VIEWS[view](one)}${problem && html`<p class="tell stop">${problem}</p>`}`);
  update($('facts'), off ? html`` : html`<h2>Your booking</h2>
    <dl class="facts"><dt>Table</dt><dd>${tableWords(one)}</dd><dt>Name</dt><dd>${one.name}</dd><dt>Phone</dt><dd>${one.phone}</dd>${one.note && html`<dt>Note</dt><dd>${one.note}</dd>`}</dl>`);
  $('facts').hidden = off; $('link-box').hidden = !keep; $('keep').hidden = off && !keep;
  document.title = `${label} · ${answer.restaurant}`;
}
function showWithout(error) {                              // nothing to show: a wrong link, or the very first answer didn't come
  $('keep').hidden = true;
  update(box, error.status === 404 ? html`<h1 tabindex="-1">We don't know this link</h1><p>Perhaps a part of it got lost when it was copied. Please open the whole link once more, or ${callUs(error.error.phone)}.</p><a class="button main" href="/">Book a table</a>`
    : html`<h1 tabindex="-1">We can't show your booking just now</h1><p class="tell stop">${trouble(error)} Your booking isn't lost, and we keep trying.</p><button type="button" id="retry" data-retry>Try again</button>`);
}

const news = () => { const { title, text } = telling(answer), one = answer.booking; return `${title}. ${text}${one.windowLost ? " Your table isn't by the window any more." : ''}`; };
function accept(got, number, words) {
  if (number < newest) return;                             // a newer answer is already there
  newest = number;
  const before = answer && news(), was = away;
  answer = got; away = ''; show();
  seen(link);
  const found = past(got) ? forget(link) : remember(link);
  $('found').hidden = !found; $('not-found').hidden = !!found;
  if (words || (before && before !== news())) say(words ?? news()); else if (was) say('The connection is back.');
}
async function refresh() {
  const number = ++asked, got = await get(address).catch(error => {
    if (unknown(error)) forget(link);
    if (!answer || error.status === 404) { answer = null; return showWithout(error); }
    const was = away;
    away = `${trouble(error)} We keep trying.`; show();    // what was there stays
    if (!was) say(away);
  });
  if (got) accept(got, number);
}
async function tell(action, input, words) {
  if (sending) return;
  sending = true;
  const number = ++asked, got = await post(`${address}/${action}`, input).catch(error => {
    const refused = error.status === 409;                  // a rule says no: something has changed meanwhile
    refusal = refused ? error.message : `${trouble(error)} Please try again in a moment.`;
    if (refused) view = 'booking';
    show(); say(refusal);
    if (refused) refresh();
  });
  sending = false;
  if (!got) return;
  view = 'booking'; refusal = '';
  accept(got, number, words); find('h1', box).focus();
}

// WHAT THE GUEST DOES
box.addEventListener('click', event => {
  const button = tapped(event, 'button');
  if (!button) return;
  const { view: to, late } = button.dataset;
  if (to) {                                                // how late: its choice stands under what they booked, and only as much is scrolled as it needs
    view = to; refusal = ''; show();
    const choice = find('.choice', box);
    if (choice) find('h2', choice).focus({ preventScroll: true }); else find('h1', box).focus();
    (choice ?? box).scrollIntoView({ block: 'nearest' });
  }
  if (late) tell('late', { minutes: Number(late) }, `The restaurant knows: you're coming about ${late} minutes late. That doesn't guarantee your table.`);
  if ('cancel' in button.dataset) tell('cancel', {}, 'Your booking is cancelled.');
  if ('retry' in button.dataset) refresh();
});
$('link').textContent = location.host + location.pathname;
$('copy').addEventListener('click', async () => {
  const done = await (async () => navigator.clipboard.writeText(location.origin + location.pathname))().then(() => true, () => false);      // at a plain http address there's no clipboard at all: that's a "no" too
  $('by-hand').hidden = done;
  if (!done) { getSelection().selectAllChildren($('link')); return say($('by-hand').textContent); }
  $('copy').textContent = 'Copied'; say('The link is copied.');
  setTimeout(() => { $('copy').textContent = 'Copy link'; }, 5000);
});
keepFresh(refresh);
