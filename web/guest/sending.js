// Sending the form so that one form is one booking, whatever gets lost on the way, also when the page is closed before the answer is there.
// Nothing about the page is in here, so that the tests can use it.
import { ApiError, newRequestId, post } from '../shared/api.js';

const noAnswer = error => ['offline', 'broken'].includes(error.code);

// Kept in this browser from the moment something is sent until the server's answer is known: { id, attempt }, and the `link` once the booking is found. Never who or what.
// Every page here goes on with the same id, so whatever is still on its way can't become a second booking. A storage that's blocked or spoilt is the same as an empty one.
const KEY = 'booking-try';
function kept() {
  try { const one = JSON.parse(localStorage.getItem(KEY)); return /^[0-9a-f]{32}$/.test(one.id) && Number.isSafeInteger(one.attempt) && one.attempt > 0 ? one : null; } catch { return null; }
}
const keep = one => { try { localStorage.setItem(KEY, JSON.stringify(one)); } catch { /* then a new page begins a new form */ } };
const drop = id => { try { if (kept()?.id === id) localStorage.removeItem(KEY); } catch { /* the same */ } };
/** The guest has opened this booking's own page, so they know of it. @param {string} link */
export const seen = link => { const one = kept(); if (one?.link === link) drop(one.id); };

// book(input) answers with one of:
//   { page }       booked: the address of the booking page
//   { unsure }     no answer, so it may have arrived or not. The next book() can't make a second booking
//   { arrived }    an earlier try did arrive, for another table than the one that's chosen now, or from a page before this one: that booking. Nothing new was booked
//   { refused }    the server's "no"
export function oneBooking(send = post) {
  let requestId, attempt, tries, unsure;                   // tries: what got no answer. Any of them may have arrived, or may still be on its way
  let before, found;                                       // before: a page before this one has sent this id and never learned the answer; found: the booking that came of it
  const start = () => { const one = kept(); requestId = one?.id ?? newRequestId(); attempt = one?.attempt ?? 0; tries = []; unsure = false; before = !!one; found = null; };
  const startAgain = () => { drop(requestId); start(); };
  const ask = async (path, input) => { try { return { answer: await send(path, input) }; } catch (error) { if (error instanceof ApiError) return { error }; throw error; } };
  const answerTo = input => ask('/api/bookings', input), sent = () => ask('/api/bookings/sent', { requestId });
  const arrived = answer => { unsure = false; keep({ id: requestId, attempt, link: answer.link }); return { arrived: answer }; };
  start();

  // The requestId stays the same until a booking is there, also after a "no": otherwise a try that arrives late would become a second booking.
  // `attempt` tells the server which try is the newest, so that it keeps the name, the phone number and the note that were typed last.
  /** @returns {Promise<{ page?: string, unsure?: ApiError, arrived?: any, refused?: ApiError }>} */
  async function book(input) {
    if (!attempt) start();                                 // another page in this browser may be waiting for an answer
    if (found) return { arrived: found };                  // nothing is sent: what's in the form now may be for another table, so it isn't put on that booking
    const mine = { ...input, requestId, attempt: ++attempt };
    keep({ id: requestId, attempt });
    const { answer, error } = await answerTo(mine);
    if (answer) { startAgain(); return { page: answer.page }; }
    if (noAnswer(error)) { tries.push(mine); unsure = true; return { unsure: error }; }
    if (error.code === 'request_used') {                   // which one arrived? Asking puts the newest name, phone number and note on it
      let why = error;
      for (const { people, day, time, wish } of tries) {
        const again = await answerTo({ ...mine, people, day, time, wish });
        if (again.answer) return arrived(again.answer);
        if (noAnswer(again.error)) why = again.error;
      }
      if (why !== error) return { unsure: why };
      const other = await sent();                          // none of this page's: a page before this one sent it
      if (!other.answer) return { unsure: other.error };
      found = other.answer; return arrived(found);
    }
    if (!['invalid', 'call_us'].includes(error.code)) unsure = false;        // those two come before the server looks for an earlier try
    if (!before && !tries.length) drop(requestId);         // nothing can be on its way
    return { refused: error };
  }
  // Has the try of a page before this one arrived? { arrived } if it has, told once; { unsure } if there's no answer to that; {} if not, or if there was none.
  /** @returns {Promise<{ unsure?: ApiError, arrived?: any }>} */
  async function recall() {
    if (!before || found || unsure) return {};
    const id = requestId, nth = attempt, { answer, error } = await sent();
    if (id !== requestId || nth !== attempt || found) return {};                // "Book table" was tapped meanwhile, and its answer counts
    if (answer) { found = answer; return arrived(found); }
    return error.code === 'not_found' ? {} : { unsure: error };
  }
  return { book, recall, startAgain, unsure: () => unsure };
}
