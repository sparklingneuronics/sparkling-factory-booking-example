// Sending the form so that one form is one booking, whatever gets lost on the way. Nothing about the page is in here, so that the tests can use it.
import { ApiError, newRequestId, post } from '../shared/api.js';

const noAnswer = error => ['offline', 'broken'].includes(error.code);

// book(input) answers with one of:
//   { page }       booked: the address of the booking page
//   { unsure }     no answer, so it may have arrived or not. The next book() can't make a second booking
//   { arrived }    an earlier try did arrive, for another table than the one that's chosen now: that booking. Nothing new was booked
//   { refused }    the server's "no"
export function oneBooking(send = post) {
  let requestId, attempt, tries, unsure;                   // tries: what got no answer. Any of them may have arrived, or may still be on its way
  const startAgain = () => { requestId = newRequestId(); attempt = 0; tries = []; unsure = false; };
  const answerTo = async input => { try { return { answer: await send('/api/bookings', input) }; } catch (error) { if (error instanceof ApiError) return { error }; throw error; } };
  startAgain();

  // The requestId stays the same until a booking is there, also after a "no": otherwise a try that arrives late would become a second booking.
  // `attempt` tells the server which try is the newest, so that it keeps the name, the phone number and the note that were typed last.
  /** @returns {Promise<{ page?: string, unsure?: ApiError, arrived?: any, refused?: ApiError }>} */
  async function book(input) {
    const mine = { ...input, requestId, attempt: ++attempt }, { answer, error } = await answerTo(mine);
    if (answer) { startAgain(); return { page: answer.page }; }
    if (noAnswer(error)) { tries.push(mine); unsure = true; return { unsure: error }; }
    if (error.code === 'request_used') {                   // which one arrived? Asking puts the newest name, phone number and note on it
      let why = error;
      for (const { people, day, time, wish } of tries) {
        const found = await answerTo({ ...mine, people, day, time, wish });
        if (found.answer) { unsure = false; return { arrived: found.answer }; }
        if (noAnswer(found.error)) why = found.error;
      }
      return { unsure: why };
    }
    if (!['invalid', 'call_us'].includes(error.code)) unsure = false;        // those two come before the server looks for an earlier try
    return { refused: error };
  }
  return { book, startAgain, unsure: () => unsure };
}
