// The bookings this browser knows: the links of those made here, and of booking pages opened here.
// Only the link is kept, never who or what: everything else is asked of the server each time, so that nobody finds a name on somebody's phone.
import { ApiError, get } from '../shared/api.js';
import { trouble } from './parts.js';
import { telling } from './telling.js';

const KEY = 'booking-links';                               // a list of links. A storage that's blocked, full or spoilt is the same as an empty one
export function links() {
  try { return JSON.parse(localStorage.getItem(KEY)).filter(link => /^[\w-]+$/.test(link)); } catch { return []; }
}
function keep(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; } }
/** Answers whether the booking will be found again. @param {string} link */
export const remember = link => { const known = links(); return known.includes(link) || keep([...known, link]); };
export const forget = link => { const known = links(); if (known.includes(link)) keep(known.filter(one => one !== link)); };

// Forgotten only when the server says that there's no such booking (by its code: a 404 can also come from something in between), or when it's finished and its day is past.
export const unknown = error => error.code === 'not_found';
export const past = answer => !telling(answer).keep && answer.now.day > answer.booking.day;
// Shown is what news may still come for, and a group of 8 that got a "no" or no answer in time: we send no messages, so this is the only way they learn of it.
const matters = answer => telling(answer).keep || answer.booking.state === 'declined' || (answer.booking.state === 'asked' && answer.booking.timeOver);

const newest = new Map();                                  // what the server said last, by link, for as long as the page is open
// What to show above the form: the bookings that still matter, by date. `old`: how it stood before the connection was lost. `hidden`: there's one we know nothing about yet.
export async function look() {
  let away = '';
  const found = await Promise.all(links().map(async link => {
    let old = false;
    const answer = await get(`/api/bookings/${link}`).catch(error => {
      if (error instanceof ApiError && unknown(error)) return null;
      away = trouble(error); old = true;
      return newest.get(link);
    });
    if (answer === null || (answer && past(answer))) { forget(link); return null; }
    newest.set(link, answer);
    return { link, answer, old };
  }));
  const known = found.filter(Boolean), when = ({ answer: { booking } }) => `${booking.day} ${booking.time}`;
  return { away, hidden: known.some(one => !one.answer), bookings: known.filter(one => one.answer && matters(one.answer)).sort((a, b) => when(a).localeCompare(when(b))) };
}
