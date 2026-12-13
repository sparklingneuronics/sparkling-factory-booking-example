// What the booking page says, for every state in docs/api.md. Words only, so that the tests can read them.
// Never a word about having to leave (TIME-1), and never a promise the restaurant hasn't made.
import { dayName, people } from '../shared/words.js';

/** @returns {{ label: string, icon: string, title: string, text: string, off: boolean, keep: boolean }} off: there's no table any more; keep: news may still come */
export function telling({ now, booking: one }) {
  const hello = one.name.split(' ')[0], held = one.heldUntil, past = now.day > one.day;
  const say = (label, icon, title, text, more = {}) => ({ label, icon, title, text, off: false, keep: true, ...more }), OFF = { off: true, keep: false };
  switch (one.state) {
    case 'asked': return say('Waiting', 'question', 'Waiting for an answer', `You've asked for a table for ${one.people}. It isn't booked yet: the restaurant says yes or no.`);
    case 'booked': return say('Booked', 'clock', `${one.needsAnswer ? 'The restaurant said yes' : "You're booked"}, ${hello}`, `If you're late, we hold your table until ${held}.`);
    case 'due': return say('Expected', 'coming', `We're expecting you, ${hello}`, `We hold your table until ${held}.`);
    case 'late': return say('Expected', 'coming', `We're expecting you, ${hello}`, `We hold your table until ${held}. After that the restaurant may give it away.`);
    case 'kept': return say(`Kept until ${held}`, 'kept', 'Your table is kept a little longer', `The restaurant keeps it until ${held}.`);
    case 'decide': return say('Not promised', 'careful', `We held your table until ${held}`, "Nobody else has it yet, but we can't promise it any more: the restaurant decides now. If you're still coming, tell us at the door.");
    case 'seated': return say("You're here", 'check', `Enjoy your evening, ${hello}`, one.cameAt ? `You came at ${one.cameAt}.` : '');
    case 'left': return say('Over', 'check', `Thank you, ${hello}`, 'We hope to see you again.', OFF);
    case 'given': return say('Not held', 'gone', 'Your table is no longer held', past ? `We held it until ${held}. That evening is over now.` : `We held it until ${held} and can't promise it any more. Come anyway if you like: if a table is free, it's yours.`, { off: true, keep: !past });
    case 'cancelled': return say('Cancelled', 'gone', 'Your booking is cancelled', 'Nothing is booked any more.', OFF);
    case 'declined': return say('Not booked', 'gone', "Sorry, we can't seat you then", `The restaurant said no to ${people(one.people)} at ${one.time}. Nothing is booked.`, OFF);
    default: return say('Over', 'clock', 'That evening is over', `This was for ${dayName(one.day)}. You can book another one.`, OFF);
  }
}
export function tableWords(one) {
  if (one.windowLost) return 'Inside, not by the window';
  if (one.wish === 'window') return one.twoTables ? 'By the window, two tables pushed together' : 'By the window, held for you';
  return one.twoTables ? 'Two tables, pushed together' : 'Anywhere: we picked one that fits';
}
