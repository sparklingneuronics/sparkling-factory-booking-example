// The host's evening: asks the server every few seconds, shows the answer, and sends what the host taps. What it looks like is in parts.js.
import { ApiError, get, keepFresh, newRequestId, post } from '../shared/api.js';
import { $, find, html, tapped } from '../shared/html.js';
import { dayName } from '../shared/words.js';
import { backByItself, cancelledNews, dayList, days, dayWords, findBooking, legend, list, needs, needsYou, news, room, sums, wayBack } from './parts.js';
import { patch } from './patch.js';
import { anchor, neighbour } from './still.js';

const ui = { open: null, move: null, at: null, others: null, finished: false, fresh: new Set() };
let evening = null, lost = null, message = null;
// Another day that's open, only to look at (DAYS-1). Tonight's part of the page stays as it was underneath, hidden, and goes on asking the server.
/** @type {{ day: string | null, list: any, lost: boolean, open: number | null }} */
const other = { day: null, list: null, lost: false, open: null };      // `open` is the one opened booking

// The cancellations that the host has put away, on this computer only: their marks, nothing about the guests.
const AWAY = 'cancelled-put-away', away = new Set();
const readAway = () => { try { for (const mark of JSON.parse(localStorage.getItem(AWAY)) ?? []) away.add(mark); } catch { /* then it lasts until the next reload */ } };
readAway();
function putAway(marks) {
  readAway();                                              // another tab may have added some
  for (const mark of marks) away.add(mark);
  const tonight = evening.cancelled.map(one => one.mark).filter(mark => away.has(mark));
  try { localStorage.setItem(AWAY, JSON.stringify(tonight)); } catch { /* as above */ }
  show();
}

// SHOWING
const scroller = () => document.scrollingElement;
const byKey = key => key && find(`[data-key="${CSS.escape(key)}"]`);
const openKey = () => (other.day ? other.open && `o${other.open}` : ui.open === null ? null : ui.at ? `n${ui.at}` : `b${ui.open}`);       // where the opened booking is on the page
const hand = { x: -1, y: -1, moved: 0, down: false };      // where the pointer is, and when it last did something
const movedAt = new WeakMap();                             // when a button came to where it is now
const SETTLED = 500;                                       // ms: somebody who taps sooner was aiming at what stood there before

// The page stays where the host is: what's being typed, under the pointer, in use or open stays where it is on the screen, whatever comes or goes above it. What to hold is chosen in still.js.
function holdStill(work) {
  const body = $(other.day ? 'other' : 'list'), busy = performance.now() - hand.moved < 5000 || openKey() !== null || body.contains(document.activeElement), line = Math.max(0, $('top').getBoundingClientRect().bottom) + 8;
  const focused = /** @type {any} */ (document.activeElement), point = document.elementFromPoint(hand.x, hand.y), under = point?.closest('main article, #adding'), button = under && point.closest('button[data-key]'), used = focused?.closest('main article, #adding'), typing = focused?.matches('input') && used;
  const place = (/** @type {any} */ one) => { const { top, bottom } = one.getBoundingClientRect(); return { one, key: one.dataset.key, top, inSight: bottom > line && top < innerHeight }; };
  const places = (/** @type {any[]} */ list) => (busy || scroller().scrollTop > 0 ? list.filter(Boolean).map(place).filter(one => one.inSight) : []);
  const inUse = places([typing, button, under, used, byKey(openKey())]), seen = places([...body.querySelectorAll('h2, article'), $('room')]), articles = [...body.querySelectorAll('article')];
  const focusKey = focused?.dataset?.key, home = focused?.closest('main article');
  work();
  const open = openKey(), held = anchor({ used: inUse, seen, open, find: byKey, line });
  if (held) {
    const by = held.now.getBoundingClientRect().top - held.top;
    if (Math.abs(by) >= 1) window.scrollBy({ top: by, behavior: 'instant' });
  }
  if (focused && focused !== document.body && !focused.isConnected) {       // never to a button that sends something and wasn't chosen: a second Enter would do that too
    const now = home?.isConnected ? home : home && home.dataset.key === open ? byKey(open) : null, table = focusKey?.startsWith('to-') ? byKey(focusKey.slice(3)) : null;      // "Move here" in the room
    const to = now ? find(`[data-key="${CSS.escape(focusKey ?? '')}"], [data-do="open"]`, now) ?? now : neighbour(articles, articles.indexOf(home)) ?? table ?? seen.find(({ one }) => one.matches('article') && one.isConnected)?.one ?? $(other.day ? 'other-title' : 'needs-title');
    to.focus({ preventScroll: true });
  }
}
// Remembers which buttons have come to another place, or out from under a message.
function watchButtons(work) {
  const over = $('news').getBoundingClientRect();
  const before = new Map([...document.querySelectorAll('button')].map(one => [one, { marks: one.dataset.marks, top: one.getBoundingClientRect().top, left: one.getBoundingClientRect().left }]));
  work();
  const cleared = $('news').getBoundingClientRect().height < over.height;
  for (const one of document.querySelectorAll('button')) {
    const was = before.get(one), is = one.getBoundingClientRect();
    if (!was || Math.abs(was.top - is.top) > 6 || Math.abs(was.left - is.left) > 6 || was.marks !== one.dataset.marks || (cleared && is.bottom > over.top && is.top < over.bottom)) movedAt.set(one, performance.now());
  }
}
function show(still = true) {
  watchButtons(() => (still && $('days').children.length ? holdStill(drawAll) : drawAll()));      // the first time there's nothing yet that could be held
}
function drawAll() {
  patch($('news'), evening ? news(evening, { message, lost, away, day: other.day }) : html`${lost && html`<p class="news stop"><span>${lost.offline ? "There's no connection to the app." : 'The app has a problem.'} We keep trying.</span></p>`}`);
  if (!evening) return;
  const { keys } = needsYou(evening), many = keys.length, { now, pretendTime } = evening;
  $('practice').hidden = !pretendTime;
  $('practice').textContent = pretendTime ? `Practice: the time is pretended. It isn't really ${now.time} on ${dayName(now.day)}.` : '';
  $('day').textContent = `Tonight, ${dayName(evening.evening)}`;
  $('clock').textContent = now.time; $('clock').parentElement.classList.toggle('old', !!lost);
  $('clock-note').hidden = !lost && !pretendTime; $('clock-note').textContent = lost ? 'not up to date' : 'pretended';
  patch($('sums'), sums(evening));
  $('jump').hidden = many === 0; $('jump').textContent = `${many} ${many === 1 ? 'needs' : 'need'} you`;
  $('jump').className = `jump ${keys.some(one => /^(decide|needed)/.test(one.key)) ? 'is-decide' : 'is-asked'} ${keys.some(one => ui.fresh.has(one.key)) ? 'fresh' : ''}`;
  document.title = `${many ? `(${many}) ` : ''}${other.day ? dayName(other.day) : 'Tonight'} · The Restaurant`;
  patch($('days'), days(evening, other.day));
  $('list').hidden = $('map').hidden = !!other.day; $('other').hidden = !other.day;
  if (other.day) showOther();
  $('needs-title').textContent = many ? 'Needs you now' : 'Nothing needs you now';
  $('add').hidden = false;
  patch($('needs'), needs(evening, ui)); patch($('evening'), list(evening, ui));
  $('room-time').textContent = `At ${now.time}`; patch($('room'), room(evening, ui));
  if (!$('legend').children.length) patch($('legend'), legend());
  showAdding();
}
function showOther() {
  const { day, list: known, lost: broken } = other;
  $('other-title').textContent = dayName(day);
  patch($('back'), wayBack(evening, $('jump').className.replace('jump', '')));
  patch($('other-words'), known ? html`${broken && html`<b class="warn">This is how it was at ${known.now.time}, and it may have changed. We keep trying.</b> `}${dayWords(known)}` : html`${broken ? "We can't show this day just now. We keep trying." : 'One moment...'}`);
  patch($('other-list'), known ? dayList(known, other.open) : html``);
}
// What comes by itself waits until the hand is still: a list that changes on the way to a button is as bad as one that changes under the finger.
let waiting;
function showSoon(since = performance.now()) {
  clearTimeout(waiting);
  const now = performance.now(), moving = hand.down || now - hand.moved < SETTLED;
  if (moving && now - since < 6000) waiting = setTimeout(() => showSoon(since), 200); else show();
}
addEventListener('pointermove', event => { if (event.pointerType !== 'mouse') return; if (event.clientX !== hand.x || event.clientY !== hand.y) touched = Date.now(); Object.assign(hand, { x: event.clientX, y: event.clientY, moved: performance.now() }); }, { passive: true });
addEventListener('pointerdown', event => Object.assign(hand, { x: event.clientX, y: event.clientY, moved: performance.now(), down: true }), true);
for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => Object.assign(hand, { moved: performance.now(), down: false }), true);

function aloud(text) { $('aloud').textContent = $('aloud').textContent === text ? `${text} ` : text; }
function say(name, text, problem = false) {
  message = text ? { name, text, problem, until: Date.now() + (problem ? 60_000 : 30_000) } : null;
  if (text) aloud(`${name ? `${name}: ` : ''}${text}`);
}
setInterval(() => { if (message && message.until < Date.now()) { message = null; showSoon(); } }, 1000);

// ASKING THE SERVER
let known = null;
function take(next, byHost = false) {
  if (evening && !byHost && ui.open !== null && findBooking(evening, ui.open) && !findBooking(next, ui.open)) {     // open a moment ago, and now cancelled by the guest or answered by a colleague
    const { name, time, state } = findBooking(evening, ui.open);
    if (!next.cancelled.some(one => one.id === ui.open)) say(name, state === 'declined' ? 'The "no" can\'t be taken back any more: somebody else has one of the tables now, or the time is over.' : `The booking for ${time} isn't on the list any more. It was cancelled, or a colleague has answered it.`, true);
    ui.open = ui.move = ui.at = null;
  }
  const one = ui.open !== null && findBooking(next, ui.open);
  if (ui.move && !(one && one.can.move)) ui.move = null;
  if (Array.isArray(ui.move) && !one.moveTo.some(spot => String(spot.tables) === String(ui.move))) { ui.move = 'choose'; say(one.name, 'That table has just been taken. These are still free.', true); }
  if (ui.at && !(ui.move && needsYou(next).needed.some(one => one.id === ui.at && one.next.id === ui.open))) ui.open = ui.move = ui.at = null;      // that card has gone, or is about somebody else

  const { keys } = needsYou(next), news = known ? keys.filter(({ key }) => !known.has(key)) : [];
  known = new Set(keys.map(({ key }) => key));
  for (const { key } of news) { ui.fresh.add(key); setTimeout(() => { ui.fresh.delete(key); showSoon(); }, 60_000); }
  const calls = byHost ? '' : news.map(({ text }) => text).join(' ');
  if (calls && message?.undo) aloud(calls);                // the Undo beside what was just done stays for its time; the new card pulses all the same
  else if (calls && !message?.problem) { say('', calls); message.calls = true; }
  if (evening) {                                           // the notice at the top shows it; this is for who can't see it
    const gone = cancelledNews(next, away).filter(one => !evening.cancelled.some(({ mark }) => mark === one.mark));
    if (gone.length) aloud(`${calls && !message?.problem ? `${calls} ` : ''}${gone.map(one => `${one.name}, ${one.time}, has cancelled.`).join(' ')}`);
  }
  evening = next;
}
const within = (work, seconds) => Promise.race([work, new Promise((_, fail) => setTimeout(() => fail(new ApiError(0, { error: { code: 'offline', message: '' } })), seconds * 1000))]);
const signIn = () => location.replace('/host/sign-in');

// An answer that was on its way while the host did something shows how it was before, so it's left out.
let posts = 0, flying = 0, newest = 0;
async function ask() {
  const at = posts;
  if (other.day) askDay();
  try {
    const next = await within(get('/api/host/evening'), 10);
    if (flying || at !== posts) return;
    if (lost) { lost = null; aloud('Connected again.'); }
    take(next);
  } catch (error) {
    if (error.status === 401) return signIn();
    if (!lost) aloud(error.code === 'offline' ? 'No connection.' : 'The app has a problem.');
    lost = { offline: error.code === 'offline' };
  }
  showSoon();
}
// Its own question: if it fails, tonight goes on.
async function askDay() {
  const { day } = other, first = !other.list;
  try {
    const list = await within(get(`/api/host/days/${day}`), 10);
    if (day !== other.day) return;
    other.list = list; other.lost = false;
    if (!list.bookings.some(one => one.id === other.open)) other.open = null;
  } catch (error) {
    if (error.status === 401) return signIn();
    if (day !== other.day) return;
    if (error.status === 409) return visit(null);          // a day that can't be looked at any more
    other.lost = true;
  }
  if (!first) return showSoon();
  show(); aloud(`${dayName(day)}: ${$('other-words').textContent}`);
}
keepFresh(ask);
setInterval(() => { if (document.hidden) ask(); }, 15_000);     // keepFresh rests while another tab is in front, but the number in this tab's title has to stay right

// Sends one thing the host did. Gives back the server's answer, or the refusal; both are on the screen already.
async function send(path, input, name) {
  const mine = ++posts; flying++;
  const took = body => { if (body && mine > newest) { newest = mine; lost = null; take(body, true); } };
  try {
    const { done, evening: next } = await within(post(path, input), 10);
    took(next); say(name, done.message);
    return { done };
  } catch (error) {
    if (error.status === 401) { signIn(); return { error }; }
    took(error.evening);
    if (error.code === 'offline') lost = { offline: true };
    if (error.code !== 'window_promise') say(name, error.code === 'offline' ? "No answer came, so it may not be done. Look again when the connection is back." : error.message, true);
    return { error };
  } finally { flying--; }
}

// WHAT THE HOST DOES
const sending = new Set();
async function act(button, action, id, input = {}) {
  if (sending.has(id)) return;
  const name = (findBooking(evening, id) ?? evening.door.find(one => one.id === id))?.name ?? '';
  sending.add(id); button.setAttribute('aria-busy', 'true');
  const { error } = await send(`/api/host/bookings/${id}/${action}`, input, name);
  sending.delete(id); button.removeAttribute('aria-busy');
  if (!error) {
    if (ui.open === id || ui.at) ui.open = null;
    ui.move = ui.at = ui.others = null;                            // whatever was done, choosing a table for somebody is over: perhaps it isn't needed any more
    if (action === 'give') message = null;                 // "given away" stands beside its Undo already
    if (['arrived', 'left', 'no'].includes(action)) message.undo = { id, what: action };
  }
  else if (error.code === 'window_promise' && ui.open === id) ui.move = input.tables;
  show();
}
const bring = () => byKey(openKey())?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
function open(id, move = null, at = null) {
  Object.assign(ui, { open: id, move, at });
  show(); bring();
}
function stay() {                                          // no other table after all
  const { open: id, at } = ui;
  open(at ? null : id); byKey(at ? `move-next:${id}` : 'choose')?.focus({ preventScroll: true });
}
// To another day, or with null back to tonight, where the page was.
let tonightAt = 0;
function visit(day) {
  if (day === other.day) return;
  if (!other.day) tonightAt = scroller().scrollTop;
  const inside = $('other').contains(document.activeElement);
  Object.assign(other, { day, list: null, lost: false, open: null });
  show(false);
  if (day) return askDay();
  scroller().scrollTo({ top: tonightAt, behavior: 'instant' });
  if (inside) $('needs-title').focus({ preventScroll: true });
}
function toNeeds() { visit(null); $('list').scrollIntoView({ block: 'start', behavior: 'instant' }); $('needs-title').focus({ preventScroll: true }); }
let touched = Date.now();                                  // when the host last did anything here
for (const kind of ['pointerdown', 'click', 'keydown', 'wheel']) addEventListener(kind, () => { touched = Date.now(); }, { capture: true, passive: true });
setInterval(() => {
  if (!other.day || !backByItself(evening, other.day, Date.now() - touched)) return;
  visit(null);
  if (!message) { say('', 'This is tonight again.'); show(); }
}, 1000);
const HERE = {
  day: (_, { day }) => visit(day === evening.evening ? null : day),
  tonight: () => (needsYou(evening).keys.length ? toNeeds() : visit(null)),
  look: id => { other.open = other.open === id ? null : id; show(); bring(); },
  open: id => open(ui.open === id && !ui.at ? null : id),
  show: id => { open(id); byKey(`open:${id}`)?.focus({ preventScroll: true }); },                                     // from the room to the list
  'move-next': (id, { at }) => { open(id, 'choose', Number(at)); byKey('choices')?.querySelector('button')?.focus({ preventScroll: true }); },
  choose: () => open(ui.open, 'choose'), stay,
  others: id => { ui.others = ui.others === id ? null : id; show(); },
  finished: () => { ui.finished = !ui.finished; show(); },
};
const tooSoon = (event, button) => event.detail > 0 && performance.now() - (movedAt.get(button) ?? -Infinity) < SETTLED;      // this button has only just come under the finger
document.addEventListener('click', event => {
  const button = tapped(event, 'button[data-do]');
  if (!button || !evening) return;
  const { do: what, id, tables, anyway } = button.dataset;
  if (HERE[what]) return HERE[what](Number(id), button.dataset);
  if (tooSoon(event, button)) return;
  if (what === 'away') return putAway(button.dataset.marks.split(','));
  const spot = tables && { tables: tables.split(',').map(Number) };
  if (what === 'undo') return act(button, what, Number(id), { what: button.dataset.what });
  if (what !== 'move') return act(button, what, Number(id), spot || {});
  const one = findBooking(evening, ui.open), choice = one?.moveTo.find(other => String(other.tables) === tables);
  if (choice?.breaksPromise && !anyway) open(ui.open, spot.tables, ui.at);                                                   // the warning; the server asks for it too
  else act(button, 'move', ui.open, anyway ? { ...spot, breakPromise: true } : spot);
});
addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (other.day) { const was = other.open; other.open = null; show(); return was !== null && byKey(`look:${was}`)?.focus({ preventScroll: true }); }
  if (document.activeElement?.closest('#adding')) return closeAdding();
  if (ui.open === null) return;
  if (ui.move) return stay();
  const id = ui.open;
  open(null); (byKey(`open:${id}`) ?? $('needs-title')).focus({ preventScroll: true });
});
$('jump').addEventListener('click', toNeeds);
$('sign-out').addEventListener('click', async () => { await post('/api/host/sign-out').catch(() => {}); signIn(); });
// What always stays in sight: the whole bar at the top, or on a phone only the messages, at the bottom.
const bar = new ResizeObserver(() => { const { style } = document.documentElement, top = $('top').offsetHeight; style.setProperty('--top', `${top}px`); style.setProperty('--below', `${top ? 0 : $('news').offsetHeight}px`); });
bar.observe($('top')); bar.observe($('news'));

// PEOPLE AT THE DOOR. The form stands in index.html, so nothing that comes from outside touches what's being typed.
const form = { open: false, people: null, requestId: newRequestId(), problem: '', busy: false };
function showAdding() {
  $('adding').hidden = !form.open; $('add').textContent = form.open ? 'Close' : 'Add people at the door'; $('add').setAttribute('aria-expanded', String(form.open));
  patch($('door-people'), html`${Array.from({ length: evening.limits.people }, (_, i) => i + 1).map(many => html`<button type="button" data-key="people:${many}" data-people="${many}" aria-pressed="${String(form.people === many)}">${many}</button>`)}`);
  $('door-name').maxLength = evening.limits.name;
  $('door-problem').textContent = form.problem; $('door-problem').hidden = !form.problem;
  $('door-name').setAttribute('aria-invalid', String(form.problem !== '' && !$('door-name').value.trim()));
}
function closeAdding() { form.open = false; form.problem = ''; show(); $('add').focus(); }
$('add').addEventListener('click', event => { if (tooSoon(event, $('add'))) return; if (form.open) return closeAdding(); form.open = true; show(false); $('door-name').focus(); });
$('door-people').addEventListener('click', event => { const many = tapped(event, '[data-people]')?.dataset.people; if (many) { form.people = Number(many); form.problem = ''; show(); } });
$('adding').addEventListener('submit', async event => {
  event.preventDefault();
  if (form.busy) return;
  const name = $('door-name').value.trim();
  form.problem = !name ? 'Please fill in a name.' : !form.people ? 'Please choose how many people.' : '';
  if (form.problem) { show(); return (name ? find('#door-people button') : $('door-name')).focus(); }
  form.busy = true;
  const { error } = await send('/api/host/door', { requestId: form.requestId, name, people: form.people }, name);
  form.busy = false;
  if (!error || error.code !== 'offline') form.requestId = newRequestId();                                           // without an answer the same one goes again, so that nobody is on the list twice
  if (error) form.problem = error.code === 'offline' ? 'No answer came. Please try again: nobody will be on the list twice.' : error.code === 'request_used' ? 'The first try did arrive: please look at the list.' : Object.values(error.error.fields ?? {})[0] ?? error.message;
  else { $('door-name').value = ''; form.people = null; form.open = false; form.problem = ''; }
  show();
  if (!error) $('add').focus({ preventScroll: true });
});
