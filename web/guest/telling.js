// What the booking page says, for every state in docs/api.md. Words only, so that the tests can read them.
// Never a word about having to leave (TIME-1), and never a promise the restaurant hasn't made.
import { people } from '../shared/words.js';

/** @returns {{ label: string, icon: string, title: string, text: string, off: boolean, keep: boolean }} off: there's no table any more; keep: news may still come */
export function telling({ now, booking: one }) {
  const hello = one.name.split(' ')[0], held = one.heldUntil, past = now.day > one.day, invited = past ? ' That evening is over now.' : " Come anyway if you like: if a table is free, it's yours.";
  const say = (label, icon, title, text, more = {}) => ({ label, icon, title, text, off: false, keep: true, ...more }), OFF = { off: true, keep: false };
  if (one.timeOver && one.state === 'asked') return say('Not booked', 'gone', 'Sorry, nobody answered in time', `You asked for a table for ${one.people}, and that time is over now. Nothing is booked.`, OFF);
  if (one.timeOver && one.state === 'decide') return say('Time over', 'clock', `We held your table until ${held}`, past ? 'That evening is over now.' : `The time you booked it for is over now.${invited}`, { off: true, keep: !past });
  switch (one.state) {
    case 'asked': return say('Waiting', 'question', 'Waiting for an answer', `You've asked for a table for ${one.people}. It isn't booked yet: the restaurant says yes or no.`);
    case 'booked': return say('Booked', 'clock', `${one.needsAnswer ? 'The restaurant said yes' : "You're booked"}, ${hello}`, `If you're late, we hold your table until ${held}.`);
    case 'due': return say('Expected', 'coming', `We're expecting you, ${hello}`, `We hold your table until ${held}.`);
    case 'late': return say('Expected', 'coming', `We're expecting you, ${hello}`, `We hold your table until ${held}. After that the restaurant may give it away.`);
    case 'kept': return say(`Kept until ${held}`, 'kept', 'Your table is kept a little longer', `The restaurant keeps it until ${held}.`);
    case 'decide': return say('Not promised', 'careful', `We held your table until ${held}`, "It's still yours now, but we can't promise for how long: the restaurant decides. If you're still coming, tell us at the door.");
    case 'seated': return say("You're here", 'check', `Enjoy your evening, ${hello}`, one.cameAt ? `You came at ${one.cameAt}.` : '');
    case 'left': return say('Over', 'check', `Thank you, ${hello}`, 'We hope to see you again.', OFF);
    case 'given': return say('Not held', 'gone', 'Your table is no longer held', `We held it until ${held}${past ? '.' : " and can't promise it any more."}${invited}`, { off: true, keep: !past });
    case 'cancelled': return say('Cancelled', 'gone', 'Your booking is cancelled', 'Nothing is booked any more.', OFF);
    case 'declined': return say('Not booked', 'gone', "Sorry, we can't seat you then", `The restaurant said no to ${people(one.people)} at ${one.time}. Nothing is booked.`, { off: true, keep: !past });        // the restaurant can still take its "no" back
    default: return say('Over', 'clock', 'That evening is over', 'You can book a table for another day.', OFF);
  }
}
export function tableWords(one) {
  if (one.state === 'asked') return 'None yet: the restaurant answers first';       // some are pencilled in, but that sounds like a promise
  if (one.windowLost) return 'Inside, not by the window';
  if (one.wish === 'window') return one.twoTables ? 'By the window, two tables pushed together' : 'By the window, held for you';
  return one.twoTables ? 'Two tables, pushed together' : 'Anywhere: we picked one that fits';
}
