// The page where a guest books. What's possible comes from the server, every few seconds; what's typed stays in the form and is never touched.
import { get, keepFresh } from '../shared/api.js';
import { $, find, html, tapped } from '../shared/html.js';
import { dateOf, dayName, people, shortDay } from '../shared/words.js';
import { dayIn, fitsWindow, instead, slotIn, tidy, windowTimes } from './choices.js';
import { look, remember } from './mine.js';
import { callUs, chip, icon, say, trouble, update } from './parts.js';
import { oneBooking } from './sending.js';
import { telling } from './telling.js';

const form = $('form'), chosen = { people: 2, day: '', time: '', wish: '' };
let free = null;                                           // the newest answer of /api/times
let lost = null;                                           // a choice that stopped being possible, see tidy()
let wrong = {};                                            // what's missing or wrong, by field, in the server's words
let problem = null, away = '';                             // why booking didn't work; why the free times can't be asked just now
let old = false;                                           // shown again by the browser as it was left: nothing is called free until the server has been asked
let sending = false, arrived = false;                      // arrived: the page has said that an earlier try is a booking already
let opens = '';                                            // the booking page that was just asked for. The way there may be slow or fail, so this page stays usable
let ours = false, tries = 0;                               // ours: since the newest answer the guest has booked or changed the number, so a time that's gone isn't somebody else's doing
const booking = oneBooking(), buttonFor = many => (many > free.limits.atOnceUpTo ? 'Ask for a table' : 'Book table');

async function load() {
  const asked = chosen.people, before = tries, answer = await get(`/api/times?people=${asked}`).catch(error => {
    away = `${trouble(error)} We keep trying.${free ? ' What you typed stays here.' : ''}`;
  });
  const first = answer ? await booking.recall() : {};      // after the times: if it's their own booking that made one full, it's found here
  if (first.arrived) foundFirst(first.arrived);
  if (answer && asked === chosen.people && before === tries) {     // otherwise the guest has changed the number or tapped "Book table" meanwhile: "full" may be their own booking, and a newer answer comes
    free = answer; away = ''; old = false;
    const there = dayIn(free, chosen);                     // not on a new page, and not after midnight: then tidy() chooses a day, whatever else isn't known
    if (!there && booking.unsure()) problem = null;        // "tap again" would be for a day that's over
    const now = (booking.unsure() || first.unsure) && !ours && there ? null : tidy(free, chosen, ours);      // the same when the answer to their booking got lost
    ours = false;
    if (now) { lost = now; say(now.text); }
  }
  show();
}

// THE PAGE
const nothingOn = day => !day.times.some(one => one.any);
const nothingText = () => `Nothing is free for ${people(chosen.people)} on ${dayName(chosen.day)}${chosen.day === free.now.day ? ' any more' : ''}. Please try another day.`;
const choice = (set, value, label, can = true, name = '') => html`<button type="button" id="${set}-${value}" data-set="${set}" data-value="${value}" aria-pressed="${String(chosen[set] === value)}" ${can ? '' : html`disabled`} aria-label="${name || label}">${label}</button>`;
const jump = (place, { time, wish }, label) => html`<button type="button" id="${place}-${time}-${wish}" data-set="instead" data-value="${time} ${wish}">${label}</button>`;
const missing = field => wrong[field] && html`<p class="wrong" id="${field}-wrong">${wrong[field]}</p>`;
const group = (field, title, more, inside, canChoose = true) => html`<div class="field" role="group" aria-labelledby="${field}-title" aria-describedby="${field}-wrong"><div class="title"><h2 id="${field}-title">${title}</h2>${more && html`<span>${more}</span>`}</div>${inside}${canChoose && missing(field)}</div>`;

function choices() {
  const day = dayIn(free, chosen), slot = slotIn(free, chosen), { time } = chosen, small = fitsWindow(free, chosen), nothing = !old && nothingOn(day);
  const near = !old && time && small && !slot?.window ? windowTimes(free, chosen, time) : [];
  const asking = away ? "We can't ask what's free just now" : "Asking what's free...";
  const atWindow = old ? asking : !small ? `Window tables seat up to ${free.windowSeats}` : !time ? 'Choose a time first' : slot?.window ? `Free at ${time}` : `Full at ${time}`;
  const anywhere = small ? 'We pick the table' : chosen.people > free.limits.atOnceUpTo ? 'We look for room' : 'We find the room';
  return html`
    ${group('people', 'How many people?', '', html`<div class="four">${Array.from({ length: free.limits.people }, (_, i) => choice('people', i + 1, i + 1))}</div>
      <p class="soft">More than ${free.limits.people}? Please ${callUs(free.phone)}.</p>`)}
    ${group('day', 'Which day?', dayName(chosen.day), html`<div class="seg days">${free.days.map(one => choice('day', one.day, html`<small>${one.open ? shortDay(one.day, free.now.day) : 'Closed'}</small>${dateOf(one.day)}`, one.open, dayName(one.day) + (one.open ? '' : ', closed')))}</div>`)}
    ${group('time', 'What time?', old ? asking : day.times.some(one => one.window) && html`${icon('window')} window table free`, html`
      <div class="times num${old && ' asking'}">${day.times.map(one => choice('time', one.time, html`${one.time}${one.window && !old && html` ${icon('window')}`}`, one.any && !old, one.time + (old ? '' : one.window ? ', window table free' : one.any ? '' : ', not free')))}</div>
      ${lost && html`<p class="tell late above"><b>${lost.text}</b></p>`}
      ${nothing && html`<p class="tell">${nothingText()}</p>`}`, !nothing)}
    ${group('wish', 'Where?', '', html`<div class="where">${choice('wish', 'window', html`By the window<small>${atWindow}</small>`, !!slot?.window && !old, `By the window. ${atWindow}`)}${choice('wish', 'any', html`Anywhere<small>${anywhere}</small>`, true, `Anywhere. ${anywhere}`)}</div>
      ${near.length > 0 && html`<div class="stack">${near.map(one => jump('near', { time: one.time, wish: 'window' }, `${one.time} by the window`))}</div>`}`)}`;
}
function summary() {
  const slot = slotIn(free, chosen), asks = chosen.people > free.limits.atOnceUpTo, others = lost && !old ? instead(free, chosen, lost) : [];
  return html`
    ${lost && html`<div class="tell late stack"><p><b>${lost.text}</b>${others.length > 0 && ' Still free:'}</p>${others.map(one => jump('instead', one, `${one.time}${one.wish && (one.wish === 'window' ? ', by the window' : ', anywhere')}`))}</div>`}
    ${asks && html`<p class="tell ask"><b>For ${chosen.people} people the restaurant says yes or no first.</b> The answer comes on your booking page, not by text or email.</p>`}
    <div class="tell stack"><p><b>${asks ? 'If the restaurant says yes, we' : 'We'} hold your table for ${free.heldForMinutes} minutes${slot && `, until ${slot.heldUntil}`}.</b> After that the restaurant may give it away. If you're late, say so on your booking page.</p>
      ${slot && html`<p><b>The table is yours until ${slot.yoursUntil}${asks && ', if the restaurant says yes'}.</b></p>`}</div>
    <p class="num"><b>${dayName(chosen.day)}${chosen.time && `, ${chosen.time}`}</b><br>${people(chosen.people)}${chosen.wish && (chosen.wish === 'window' ? ', by the window' : ', anywhere')}</p>
    ${problem ?? (away && html`<p class="tell stop">${away}</p>`)}`;
}
function show() {
  if (!free) return away && update($('choices'), html`<p class="tell stop">${away}</p><button type="button" id="retry" data-set="retry">Try again</button>`);
  $('details').hidden = false;
  update($('choices'), choices()); update($('summary'), summary());
  const closed = free.days.filter(one => !one.open).map(one => dayName(one.day).split(' ')[0]);
  $('more').textContent = `Dinner from ${free.days.find(one => one.open).times[0].time}${closed.length ? `, every day but ${closed.join(' and ')}` : ''}`;
  for (const field of ['name', 'phone', 'note']) {
    $(field).setAttribute('aria-invalid', String(field in wrong));
    $(`${field}-wrong`).textContent = wrong[field] ?? ''; $(`${field}-wrong`).hidden = !(field in wrong);
  }
  $('book').textContent = sending ? 'One moment...' : opens ? 'Open your booking' : buttonFor(chosen.people);
}

// WHAT THEY'VE BOOKED ALREADY. Others may hold this phone: no name, number or note here, they're one tap away on the booking's own page.
function mine({ bookings, away: why, hidden }) {
  const before = bookings.find(one => one.old), day = one => `${dayName(one.day)}, ${one.time}`;
  return html`<h2 id="mine-title">${bookings.length > 1 ? 'Your bookings' : 'Your booking'}</h2>
    ${bookings.map(({ link, answer }) => { const one = answer.booking, { off, title } = telling(answer); return html`<div class="mine">
      <div>${chip(answer)}<p class="num"><b>${day(one)}</b><br>${people(one.people)}</p>${off && html`<p>${title}.</p>`}</div>
      <a class="button" id="open-${link}" href="/b/${link}" aria-label="Open your booking, ${day(one)}">Open</a></div>`; })}
    ${(hidden || before) && html`<p class="tell">${why} ${hidden ? "So we can't show what you've booked. It isn't lost, and we keep trying." : `We keep trying. This is how it stood at ${before.answer.now.time}.`}</p>`}`;
}
async function showMine() {
  const found = await look();
  $('mine').hidden = !found.bookings.length && !found.hidden;
  update($('mine'), mine(found));
}

// WHAT THE GUEST DOES
form.addEventListener('click', async event => {
  const button = tapped(event, '[data-set]');
  if (!button || sending) return;
  const { set, value } = button.dataset;
  if (set === 'retry') return load();
  if (set === 'another') { booking.startAgain(); return form.requestSubmit(); }
  if (set === 'instead') [chosen.time, chosen.wish] = value.split(' ');
  else chosen[set] = set === 'people' ? Number(value) : value;
  lost = problem = null; opens = ''; delete wrong[set];
  if (set === 'instead') { delete wrong.time; delete wrong.wish; }
  if (set === 'people') { ours = true; show(); return load(); }     // other times are free for another number
  if (old) ours = true; else lost = tidy(free, chosen, true);        // while the answer is old, the next one says whether that's possible
  show();
  const slot = !old && slotIn(free, chosen);
  say(lost?.text ?? (slot && set !== 'wish' ? `${slot.time}. ${slot.window ? 'A window table is free.' : 'No window table is free.'} The table is yours until ${slot.yoursUntil}${chosen.people > free.limits.atOnceUpTo ? ', if the restaurant says yes' : ''}.` : ''));
});
form.addEventListener('input', event => {
  const { name } = event.target;
  if (name in wrong) { delete wrong[name]; show(); }
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (sending || !free) return;
  if (opens) { location.href = opens; return; }            // nothing was chosen since: a second tap never books again
  const input = { ...chosen, ...Object.fromEntries(new FormData(form)) };
  sending = true; tries++; arrived = false; problem = lost = null; wrong = {}; show();
  try {
    const result = await booking.book(input), page = result.page ?? result.arrived?.page;
    if (page) { remember(page.split('/').pop()); ours = true; }
    if (result.page) booked(result.page, input); else await refused(result, input);
  } finally { sending = false; show(); }
  if (opens) { location.href = opens; return; }
  if (Object.keys(wrong).length) focusFirstWrong(); else find('.tell.stop, .tell.late', $('summary'))?.scrollIntoView({ block: 'nearest' });
});

/** The table is booked: that choice is over, and the page says so for as long as the booking page isn't there. @param {string} page @param {any} input */
function booked(page, { day, time, people: many }) {
  const what = `${dayName(day)}, ${time}, ${people(many)}.`, text = many > free.limits.atOnceUpTo ? `You've asked for a table: ${what} The restaurant says yes or no on your booking page.` : `Your table is booked: ${what}`;
  opens = page; chosen.time = chosen.wish = '';
  problem = html`<p class="tell"><b>${text}</b></p>`; say(text);
}
/** A booking that a page before this one sent, and whose answer got lost. It's told before anything can be booked. @param {any} answer */
function foundFirst(answer) {
  remember(answer.link); ours = true; showMine();
  if (telling(answer).off) return booking.startAgain();    // it's over, or got its "no": it stands above the form for as long as it matters
  arrived = true; tellFirst(answer);
}
function tellFirst({ page, booking: { day, time, people: many, state } }, another = null) {
  tell(`Your first try did arrive: ${dayName(day)}, ${time}, ${people(many)}. Nothing else is ${state === 'asked' ? 'asked for' : 'booked'}.`, html`<p>To change it, cancel it on its own page first, then book again.</p>
    <a class="button" href="${page}">See that booking</a>${another}`);
}
function tell(text, more = null) { problem = html`<div class="tell stop stack"><p><b>${text}</b></p>${more}</div>`; say(text); }
/** Says why there's no booking page yet. @param {any} result what sending.js answered @param {any} input */
function refused({ unsure, arrived: earlier, refused: no }, input) {
  if (unsure) return tell(`${trouble(unsure)} We don't know if your booking arrived. Please tap "${buttonFor(input.people)}" again in a moment: it can't be booked twice. What you typed stays here.`);
  if (earlier) {                                           // and the guest has chosen another table since
    arrived = true;
    return tellFirst(earlier, html`<button type="button" id="another" data-set="another">Book this one as well</button>`);
  }
  if (no.error.fields) { wrong = no.error.fields; return; }
  return load().then(() => { if (!lost) tell(no.message, no.error.phone && html`<p>Please ${callUs(no.error.phone)}.</p>`); });      // somebody was faster: load() says what was lost, and what's still free
}
function focusFirstWrong() {
  const field = ['people', 'day', 'time', 'wish', 'name', 'phone', 'note'].find(one => one in wrong);
  if (field === 'time' && nothingOn(dayIn(free, chosen))) {            // no time can be chosen: another day comes first, and the page says so under the times
    const day = $(`day-${chosen.day}`);
    day.focus({ preventScroll: true }); day.closest('.field').scrollIntoView({ block: 'start' });
    return say(`${nothingText()} ${Object.entries(wrong).filter(([one]) => one !== 'time').map(([, text]) => text).join(' ')}`);
  }
  const target = field && ($(field) ?? find(`[data-set="${field}"]:not(:disabled)`));
  target?.focus({ preventScroll: true }); target?.closest('.field, div')?.scrollIntoView({ block: 'center' });
  say(Object.values(wrong).join(' '));
}

// Back from the booking page with the browser's own button: what was typed is still there, and the next tap is a new booking.
addEventListener('pageshow', async event => {
  if (!event.persisted) return;
  if (arrived) booking.startAgain();
  arrived = false; if (!opens) problem = null;
  old = true; tries++;                                     // tries: an answer that was on its way when they left is old, too
  show();
  if (!sending) load();
  const page = opens, answer = page && await get(`/api/bookings/${page.split('/').pop()}`).catch(() => null);
  if (answer && page === opens && telling(answer).off) { opens = ''; problem = null; show(); }      // cancelled there: "booked" isn't true any more
});
keepFresh(() => sending ? null : load());
keepFresh(showMine);
