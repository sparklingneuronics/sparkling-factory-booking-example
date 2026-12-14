// The pieces of the host's evening, built from the server's answer (docs/api.md) and from what the host has open. Nothing here talks to the server or to the page.
//   ui.open      the id of the one opened booking
//   ui.move      null, 'choose', or the tables that wait for "Move anyway"
//   ui.at        null, or whose card "Table 2 is needed" shows the choice for `ui.open`, the next party there. Then that booking isn't opened anywhere else
//   ui.others    the id of the party at the door whose other tables are shown
//   ui.finished  whether the tables that finished earlier are shown
//   away         the marks of the cancellations that the host has put away, see `news`
//   ui.fresh     what has just started to need the host, see `needsYou`
import { html } from '../shared/html.js';
import { count, dateOf, dayName, people, shortDay } from '../shared/words.js';

const PICTURES = {
  booked: html`<circle cx="8" cy="8" r="6"/><path d="M8 4.500V8l2.500 1.500"/>`, due: html`<path d="M2 8h9M7.500 4 11.500 8l-4 4M14 3v10"/>`, seated: html`<path d="m2.500 8.500 3.500 3.500 7.500-8"/>`,
  late: html`<path d="M8 2 14.500 13.500h-13zM8 6.500v3.500M8 11.600v.4"/>`, kept: html`<path d="M4 2h8M4 14h8M5 2c0 4 6 4 6 12M11 2c0 4-6 4-6 12"/>`, decide: html`<circle cx="8" cy="8" r="6.500"/><path d="M8 4.500v4.200M8 11v.4"/>`,
  asked: html`<path d="M5.500 6a2.500 2.500 0 1 1 3.600 2.200c-.8.4-1.100.9-1.100 1.600M8 12.300v.4"/>`, left: html`<path d="M6 3H3v10h3M6 8h8M11 5l3 3-3 3"/>`, given: html`<path d="M3 5h9l-2.500-2.500M13 11H4l2.500 2.500"/>`,
  cancelled: html`<path d="m4 4 8 8M12 4l-8 8"/>`, declined: html`<path d="m4 4 8 8M12 4l-8 8"/>`, window: html`<path d="M3 2h10v12H3zM8 2v12M3 8h10"/>`, says: html`<path d="M2.500 3h11v7.500H8L5 13.500v-3H2.500z"/>`, note: html`<path d="M3.500 2h9v12h-9zM6 5.500h4M6 8.500h4"/>`, door: html`<path d="M4 14V2h8v12M2 14h12M9.500 8v.5"/>`,
};
const icon = name => html`<svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PICTURES[name]}</svg>`;

export const capital = text => text[0].toUpperCase() + text.slice(1);
const plural = (tables, one, more) => (tables.length > 1 ? more : one);
const firstName = one => one.name.split(' ')[0];
const WORDS = {
  booked: () => 'Booked', due: () => 'Due now', late: one => `${one.minutesLate} min late`, kept: one => `Kept until ${one.heldUntil}`, decide: one => (one.timeOver ? 'Time over' : `${one.minutesLate} min late: decide`),
  seated: () => 'Seated', asked: () => 'Waits for your answer', left: () => 'Left', given: () => 'Table given away', cancelled: () => 'Cancelled', declined: () => 'You said no',
};
const chip = one => html`<span class="chip is-${one.state}">${icon(one.state)}${WORDS[one.state](one)}</span>`;

// A button that does something to a booking. The name is in its label, because a list full of "Arrived" says nothing to somebody who can't see the row.
const act = (action, one, label, kind = '') => html`<button data-key="${action}:${one.id}" data-do="${action}" data-id="${one.id}" class="${kind}" aria-label="${label}: ${one.name}">${label}</button>`;

// What Undo takes back, by how the booking stands now. The server is told, so that a second tap never takes back the step before it too.
const UNDOES = { given: ['give', 'Undo'], seated: ['arrived', 'Undo "Arrived"'], left: ['left', 'Undo "They\'ve left"'], declined: ['no', 'Undo'] };
const WAS = { given: '"Give away"', seated: '"Arrived"', left: '"They\'ve left"' };
const undo = (one, label = UNDOES[one.state][1], key = 'undo') => html`<button data-key="${key}:${one.id}" data-do="undo" data-id="${one.id}" data-what="${UNDOES[one.state][0]}" aria-label="${label}: ${one.name}">${label}</button>`;
const givenAway = one => one.state === 'given' && one.can.undo;

export const findBooking = (evening, id) => [...evening.bookings, ...evening.questions, ...evening.declined].find(one => one.id === id);

// What needs the host now, the most pressing first. A table just given away keeps its place for its Undo, and so does a group that got a "no", but they need nothing.
export function needsYou(evening) {
  const first = evening.bookings.filter(one => one.state === 'decide' || (givenAway(one) && !one.atDoor));
  const needed = evening.bookings.filter(one => one.pastPlanned && one.next?.near);
  const overdue = evening.bookings.filter(one => one.pastPlanned && !one.next?.near && one.wouldFit.length > 0);      // nobody has booked the table next, but somebody at the door would fit there
  const seats = evening.door.filter(one => one.can.seat && one.behind === null);      // whoever is behind somebody else for that table waits (DOOR-1)
  const keys = [
    ...first.filter(one => one.state === 'decide').map(one => ({ key: `decide:${one.id}`, text: one.timeOver ? `${one.name} didn't come, and the time is over.` : `${one.name} is ${one.minutesLate} minutes late. You decide.` })),
    ...needed.map(one => ({ key: `needed:${one.id}`, text: `${capital(one.tablesText)} ${plural(one.tables, 'is', 'are')} needed for ${one.next.time}, and ${one.name} is still there.` })),
    ...seats.map(one => ({ key: `seat:${one.id}`, text: `${capital(one.fits[0].text)} ${plural(one.fits[0].tables, 'is', 'are')} free for ${one.name}, at the door.` })),
    ...overdue.map(one => ({ key: `overdue:${one.id}`, text: `${one.name} is still at ${one.tablesText}, planned until ${one.until}. ${whoWaits(evening, one)}` })),
    ...evening.questions.map(one => ({ key: `asked:${one.id}`, text: `${one.name} asks for a table for ${one.people}${one.day === evening.evening ? ' tonight' : ` on ${dayName(one.day)}`}, at ${one.time}.` })),
  ];
  return { first, needed, seats, overdue, questions: evening.questions, keys };
}

// THE TOP
export function sums({ sums: all }) {
  const of = (many, words) => html`<span><b>${many}</b> ${words}</span>`;
  return html`${of(all.guests, all.guests === 1 ? 'guest tonight' : 'guests tonight')}${of(all.seated, 'at the tables')}${of(all.toCome, 'still to come')}${all.late > 0 && of(all.late, 'late')}${all.waitingForAnswer > 0 && of(all.waitingForAnswer, all.waitingForAnswer === 1 ? 'waits for an answer' : 'wait for an answer')}`;
}
// Who cancelled: one notice for all of them, so that it never grows over what needs the host. Everybody is in the evening's list too.
// The table is free for the time that was booked. Who sits there longer than planned is named, otherwise it would sound free now.
function freed(evening, one) {
  const there = evening.bookings.find(other => other.pastPlanned && one.tables.some(id => other.tables.includes(id)));
  return `${capital(one.freed)} became free for that time${there ? `, but ${there.name} is still there` : ''}`;
}
const cancelledWords = (evening, one) => html`<b>${one.name}</b>, ${one.time}, ${people(one.people)}.${one.freed && ` ${freed(evening, one)}.`} `;
export const cancelledNews = (evening, away) => evening.cancelled.filter(one => !away.has(one.mark));
// `short` when there's another notice: the top has room for one line of them, and the evening's list says the rest.
function cancelledNotice(evening, away, day, short) {
  const all = cancelledNews(evening, away), marks = all.map(one => one.mark).join();
  return all.length > 0 && html`<p class="news ${short && 'short'}" data-key="cancelled">${icon('cancelled')}<span>Cancelled${day && ' tonight'}: ${short ? (all.length > 1 ? html`<b>${all.length} bookings</b>` : html`<b>${all[0].name}</b>, ${all[0].time}`) : html`${all.slice(0, 2).map(one => cancelledWords(evening, one))}${all.length > 2 && `And ${all.length - 2} more, see the evening's list.`}`}</span><button data-key="away" data-do="away" data-marks="${marks}" aria-label="Put away the notice about who cancelled">Put away</button></p>`;
}
// `message.undo` is what the host has just done, { id, what }: its Undo stands beside the words for as long as it's possible. `day` is the other day that's open, if one is: then the notices say that they're about tonight.
export function news(evening, { message, lost, away = new Set(), day = null }) {
  const slip = message?.undo && findBooking(evening, message.undo.id), back = slip?.can.undo && UNDOES[slip.state][0] === message.undo.what, given = evening.bookings.filter(givenAway);
  return html`${lost && html`<p class="news stop" data-key="lost">${icon('decide')}<span><b>${lost.offline ? 'No connection.' : 'The app has a problem.'}</b> This is how it was at ${evening.now.time}, and it may have changed. We keep trying.</span></p>`}${cancelledNotice(evening, away, day, !!(lost || message || given.length))}
    ${message && html`<p class="news ${message.problem ? 'stop' : message.calls && 'calls'}" data-key="message">${icon(message.problem || message.calls ? 'decide' : 'seated')}<span>${message.name && html`<b>${message.name}:</b> `}${message.text}</span>${back && undo(slip, 'Undo', 'undo-top')}</p>`}
    ${given.map(one => html`<p class="news" data-key="given${one.id}">${icon('given')}<span><b>${day && 'Tonight, '}${one.name}:</b> ${one.tablesText} ${plural(one.tables, 'was', 'were')} given away. Nobody has ${plural(one.tables, 'it', 'them')} yet.</span>${undo(one, 'Undo', 'undo-top')}</p>`)}`;
}

// ONE BOOKING
const says = one => one.saysLate && ['booked', 'due', 'late', 'kept', 'decide'].includes(one.state) && html`<span>${icon('says')} Says ${one.saysLate.minutes} min late, about ${one.saysLate.about}</span>`;
const taken = (evening, one) => { const who = one.stillTakenBy && findBooking(evening, one.stillTakenBy.id); return who && html`<span class="warn">${icon('late')} ${who.name} still at ${one.tablesText}</span>`; };

// "Keep" gives less than usual when their booked time ends sooner. Then the button says until when.
const minuteOf = time => { const [hour, minute] = time.split(':').map(Number); return hour * 60 + minute; };
const keepLabel = ({ now, keepMinutes }, { keepUntil }) => ((minuteOf(keepUntil) - minuteOf(now.time) + 1440) % 1440 < keepMinutes ? `Keep until ${keepUntil}` : `Keep ${keepMinutes} more minutes`);

// Only what the server says is possible. What can't be taken back with one tap, or takes something from somebody, stands apart on its own row.
function buttons(evening, one, more = null) {
  const { can } = one;
  const near = [can.yes && act('yes', one, 'Say yes', 'main'), can.arrived && act('arrived', one, 'Arrived', 'main'), can.keep && act('keep', one, keepLabel(evening, one)), can.undo && undo(one), can.here && act('here', one, "They're here now", can.undo ? '' : 'main'), more];
  const apart = [can.answer && act('no', one, 'Say no'), can.give && act('give', one, 'Give away'), can.left && act('left', one, "They've left")];
  return { near: near.some(Boolean) && html`<div class="acts" data-key="near">${near}</div>`, apart: apart.some(Boolean) && html`<div class="apart" data-key="apart">${apart}</div>` };
}
const spotFacts = spot => `${spot.seats} seats, ${spot.byWindow ? 'by the window' : 'inside'}`;
const freeUntil = spot => (spot.freeUntil ? `free until ${spot.freeUntil}` : 'free for the rest of the evening');

function moving(one, move) {
  const spot = Array.isArray(move) && one.moveTo.find(other => String(other.tables) === String(move));
  if (spot) {
    const other = one.moveTo.find(choice => choice.byWindow);
    return html`<div class="tell stop field" role="alert" data-key="warning"><h3>${icon('late')} ${one.name} was promised the window</h3>
      <p>${capital(spot.text)} ${plural(spot.tables, "isn't", "aren't")} by the window. ${other ? `${capital(other.text)} ${plural(other.tables, "is, and it's", "are, and they're")} free.` : `No other window table is free at ${one.time}.`}</p>
      <div class="acts"><button data-key="back" data-do="stay">Go back</button><button class="stop" data-key="anyway" data-do="move" data-tables="${spot.tables.join()}" data-anyway="yes">Move anyway</button></div></div>`;
  }
  return html`<div class="field" data-key="choices"><h3>Move ${one.name} to which table?</h3><p class="soft">${one.moveTo.length ? `Free from ${one.from} to ${one.until}, and big enough for ${one.people}:` : `No other table for ${one.people} is free from ${one.from} to ${one.until}.`}</p>
    <div class="choices">${one.moveTo.map(choice => html`<button data-key="to:${choice.tables.join()}" data-do="move" data-tables="${choice.tables.join()}">${capital(choice.text)}<small>${spotFacts(choice)}</small></button>`)}</div>
    <button class="plain" data-key="stay" data-do="stay">Stay at ${one.tablesText}</button></div>`;
}
function facts(evening, one) {
  const gone = ['given', 'declined'].includes(one.state), was = gone || one.state === 'left', door = one.kind === 'door';
  const list = [
    ['People', one.people],
    ['Day', one.day !== evening.evening && dayName(one.day)],
    [door ? 'Sat down' : 'Booked for', one.time],
    ['Table', gone ? `None now, it was ${one.tablesText}` : `${capital(one.tablesText)}, ${one.byWindow ? 'by the window' : 'inside'}`],
    ['Theirs until', !was && one.until],
    ['Held until', one.heldUntil && `${one.heldUntil}${one.kept ? ', you kept it longer' : ''}`],
    ['Asked for', door ? 'A table, at the door' : one.wish === 'window' ? { kept: 'The window, promised', broken: 'The window, but moved away from it' }[one.windowPromise] : 'Anywhere'],
    ['Late', one.saysLate && `Said ${one.saysLate.minutes} minutes, about ${one.saysLate.about}`],
    ['Came', !door && one.cameAt], ['Left', one.leftAt],
    ['Moved', one.moved && 'Yes, the app had picked another table'],
    ['Phone', one.phone], ['Note', one.note],
  ];
  return html`<dl class="facts num" data-key="facts">${list.filter(([, text]) => text).map(([what, text]) => html`<dt>${what}</dt><dd>${text}</dd>`)}</dl>`;
}
const wouldFit = (evening, one, where) => one.wouldFit.length > 0 && html`<p class="soft strong" data-key="wouldfit">${icon('door')} ${whoWaits(evening, one, where)}</p>`;
function opened(evening, one, ui, more) {
  const { near, apart } = buttons(evening, one, more), choosing = ui.move && one.can.move;
  return html`${choosing ? moving(one, ui.move) : near}${one.noUndo && html`<p class="soft" data-key="noundo">${WAS[one.state]} can't be taken back: ${one.noUndo}.</p>`}${facts(evening, one)}
    ${!choosing && one.can.move && html`<div data-key="move"><button data-key="choose" data-do="choose">Move to another table</button></div>`}${!choosing && apart}`;
}

// WHAT NEEDS YOU NOW
const isOpen = (one, ui) => ui.open === one.id && !ui.at;
function card(evening, one, ui) {
  const open = isOpen(one, ui), other = one.day !== evening.evening, fresh = ui.fresh.has(`${one.state}:${one.id}`);
  const more = html`<button class="plain" data-key="open:${one.id}" data-do="open" data-id="${one.id}" aria-expanded="${String(open)}" aria-label="${open ? 'Less' : 'More'} about ${one.name}">${open ? 'Less' : 'More'}</button>`, { near, apart } = buttons(evening, one, more);
  return html`<article tabindex="-1" class="need is-${one.state}-line ${open && 'opened'} ${fresh && 'fresh'}" data-key="b${one.id}">
    <div class="first"><div><h3 class="name">${one.name}</h3><p class="soft num">${other && html`<b>${dayName(one.day)}</b>, `}${one.time}, ${people(one.people)}${one.state !== 'declined' && html`, ${one.state === 'given' && 'had '}${one.tablesText}`}</p></div>${chip(one)}</div>
    ${says(one) && html`<p data-key="says">${says(one)}</p>`}${taken(evening, one) && html`<p data-key="taken">${taken(evening, one)}</p>`}${!open && one.note && one.state === 'asked' && html`<p data-key="note">${icon('note')} ${one.note}</p>`}${wouldFit(evening, one, 'here')}
    ${open ? opened(evening, one, ui, more) : html`${near}${apart}`}</article>`;
}
// Who at the door would fit at this table, and is offered no other one now: all of them, the host chooses.
function whoWaits(evening, one, where = 'there') {
  const who = evening.door.filter(other => one.wouldFit.includes(other.id)).map(other => `${other.name}, ${people(other.people)}`);
  return who.length === 1 ? `${who[0]} at the door, would fit ${where}.` : `At the door, each of these would fit ${where}: ${who.join('; ')}.`;
}
const leftApart = one => one.can.left && html`<div class="apart" data-key="apart"><button data-key="left-needed:${one.id}" data-do="left" data-id="${one.id}">They've left: ${one.name}</button></div>`;
// Somebody sits longer than planned while people wait who would fit there. Only for the host to know: the guests are told nothing (TIME-1).
function overdueCard(evening, one, ui) {
  return html`<article tabindex="-1" class="need is-late-line ${ui.fresh.has(`overdue:${one.id}`) && 'fresh'}" data-key="n${one.id}">
    <div class="first"><div><h3 class="name">${one.name} is still at ${one.tablesText}</h3><p class="num">${people(one.people)}, planned until ${one.until}.</p></div></div>
    ${wouldFit(evening, one)}${leftApart(one)}</article>`;
}
// Somebody sits longer than planned, and the next party is near.
function neededCard(evening, one, ui) {
  const next = findBooking(evening, one.next.id), here = next && next.state !== 'booked', choosing = ui.at === one.id && ui.open === next?.id && ui.move && next.can.move;
  return html`<article tabindex="-1" class="need is-late-line ${choosing && 'opened'} ${ui.fresh.has(`needed:${one.id}`) && 'fresh'}" data-key="n${one.id}">
    <div class="first"><div><h3 class="name">${capital(one.tablesText)} ${plural(one.tables, 'is', 'are')} needed ${here ? 'now' : `at ${one.next.time}`}</h3>
      <p class="num">${one.name}, ${people(one.people)}, still there. Planned until ${one.until}.${next && html`<br>Next: ${next.name}, ${people(next.people)}, at ${next.time}.${next.can.move && !next.moveTo.length && ' No other table is free for them.'}`}</p></div></div>
    ${choosing ? moving(next, ui.move) : next?.can.move && next.moveTo.length > 0 && html`<div class="acts" data-key="near"><button data-key="move-next:${next.id}" data-do="move-next" data-id="${next.id}" data-at="${one.id}">Move ${next.name}</button></div>`}
    ${wouldFit(evening, one)}${leftApart(one)}</article>`;
}
function doorEntry(evening, one, ui) {
  const [spot, ...more] = one.fits, showMore = ui.others === one.id, first = evening.door.find(other => other.id === one.behind);
  const seat = (choice, label, kind) => html`<button class="${kind}" data-key="seat:${one.id}:${choice.tables.join()}" data-do="seat" data-id="${one.id}" data-tables="${choice.tables.join()}" aria-label="${label}: ${one.name}">${label}${choice !== spot && html`<small>${spotFacts(choice)}</small>`}</button>`;
  const back = one.can.undo && undo({ ...one, state: 'given' }), others = more.length > 0 && html`<button class="plain" data-key="others:${one.id}" data-do="others" data-id="${one.id}" aria-expanded="${String(showMore)}">${showMore ? 'Fewer tables' : `${count(more.length, 'other table')} free`}</button>`;
  return html`<div class="first"><div><h3 class="name">${one.name}</h3><p class="soft num">${people(one.people)}, ${one.bookedFor ? `booked for ${one.bookedFor}, the table was given away. Here since ${one.since}` : `waiting since ${one.since}`}${one.phone && `, ${one.phone}`}</p></div>${act('remove', one, 'Take off the list', 'plain quiet')}</div>
    ${one.note && html`<p data-key="note">${icon('note')} ${one.note}</p>`}
    ${spot && !first ? html`<p class="soft num" data-key="spot">${capital(spot.text)}: ${spotFacts(spot)}, ${freeUntil(spot)}</p><div class="acts" data-key="near">${seat(spot, `Seat at ${spot.text}`, 'main')}${back}${others}</div>`
    : html`<p class="soft num" data-key="nextfree">${icon('booked')} ${first ? `${capital(spot.text)} ${plural(spot.tables, 'is', 'are')} free, but ${first.name} has waited longer.` : `No table for ${one.people} is free now.`} ${one.nextFree ? `As planned, the next one is ${one.nextFree.text} at ${one.nextFree.time}.` : `We can't say when ${first ? 'another one' : 'one'} will be.`}</p>${(back || first) && html`<div class="acts" data-key="near">${first && seat(spot, `Seat at ${spot.text}`, '')}${back}${others}</div>`}`}
    ${showMore && more.length > 0 && html`<div class="choices" data-key="others">${more.map(choice => seat(choice, capital(choice.text), ''))}</div>`}`;
}
export function needs(evening, ui) {
  const { first, needed, seats, overdue, questions, keys } = needsYou(evening), waiting = evening.door.filter(one => !seats.includes(one));
  const answers = [...questions, ...evening.declined].sort((a, b) => `${a.day} ${a.time}`.localeCompare(`${b.day} ${b.time}`) || a.id - b.id);
  return html`${keys.length + first.length + answers.length > 0 && html`<div class="needs" data-key="needs">${first.map(one => card(evening, one, ui))}${needed.map(one => neededCard(evening, one, ui))}
      ${seats.map(one => html`<article tabindex="-1" class="need ${ui.fresh.has(`seat:${one.id}`) && 'fresh'}" data-key="d${one.id}">${doorEntry(evening, one, ui)}</article>`)}${overdue.map(one => overdueCard(evening, one, ui))}${answers.map(one => card(evening, one, ui))}</div>`}
    ${waiting.length > 0 && html`<div class="door" data-key="door"><h2>${icon('door')} Waiting at the door</h2>${waiting.map(one => html`<article tabindex="-1" data-key="d${one.id}">${doorEntry(evening, one, ui)}</article>`)}</div>`}`;
}

// THE EVENING, in order of time. What stands above isn't repeated.
const who = (evening, one, what, open) => html`<button class="who" data-key="${what}:${one.id}" data-do="${what}" data-id="${one.id}" aria-expanded="${String(open)}"><b class="num">${one.time}</b> <span class="name">${one.name}</span>
      <span class="num">${chip(one)} <span>${people(one.people)}</span> <span>${one.state === 'given' ? 'No table' : capital(one.tablesText)}${one.byWindow && one.state !== 'given' && html`, window ${icon('window')}`}</span>
        ${one.state === 'seated' && html`<span class="${one.pastPlanned && 'warn'}">${one.pastPlanned ? 'planned until' : 'until'} ${one.until}</span>`} ${one.windowPromise === 'broken' && html`<span>was promised the window</span>`} ${one.note && html`<span>${icon('note')} Note</span>`} ${says(one)} ${taken(evening, one)}</span></button>`;
function line(evening, one, ui) {
  const open = isOpen(one, ui), quick = !open && ['due', 'late', 'kept', 'given'].includes(one.state) && buttons(evening, one).near;
  return html`<article tabindex="-1" class="line ${one.state} ${open && 'opened'}" data-key="b${one.id}">${who(evening, one, 'open', open)}
    ${quick}${open && html`<div class="more" data-key="more">${opened(evening, one, ui)}</div>`}</article>`;
}
const cancelledLine = (evening, one) => html`<article tabindex="-1" class="line cancelled" data-key="c${one.id}"><p class="who"><b class="num">${one.time}</b> <span class="name">${one.name}</span>
      <span class="num">${chip({ ...one, state: 'cancelled' })} <span>${people(one.people)}</span>${one.freed && html` <span>${freed(evening, one)}</span>`}</span></p></article>`;
const byTime = lines => lines.sort((a, b) => inEvening(a.one) - inEvening(b.one)).map(({ piece }) => piece);
const inEvening = one => (minuteOf(one.time) + 1440 - 300) % 1440;      // after midnight it's still the same evening, until 05:00
export function list(evening, ui) {
  const { first } = needsYou(evening), left = evening.bookings.filter(one => one.state === 'left');
  const rest = evening.bookings.filter(one => !first.includes(one) && one.state !== 'asked' && !(one.state === 'given' && one.atDoor) && (one.state !== 'left' || ui.finished || isOpen(one, ui)));
  return html`${!evening.open && html`<p class="tell" data-key="closed">Closed today.</p>`}
    ${left.length > 0 && html`<button class="plain" data-key="finished" data-do="finished" aria-expanded="${String(ui.finished)}">${ui.finished ? 'Hide' : 'Show'} ${count(left.length, 'table')} that finished earlier</button>`}
    ${byTime([...rest.map(one => ({ one, piece: line(evening, one, ui) })), ...evening.cancelled.map(one => ({ one, piece: cancelledLine(evening, one) }))])}${evening.open && evening.bookings.length + evening.cancelled.length === 0 && html`<p class="soft" data-key="nobody">Nobody has booked for tonight yet.</p>`}`;
}

// THE COMING DAYS (DAYS-1), only to look at: `list` is the server's answer for one day, `day` the day that's open, or null for tonight.
export const days = (evening, day) => html`${evening.days.map(one => {
  const tonight = one.day === evening.evening, guests = one.open ? count(one.guests, 'guest') : 'Closed';
  return html`<button data-key="day:${one.day}" data-do="day" data-day="${one.day}" aria-current="${String(one.day === (day ?? evening.evening))}" aria-label="${tonight ? 'Tonight' : dayName(one.day)}, ${guests}" ${!one.open && !tonight && html`disabled`}><b>${tonight ? 'Tonight' : `${shortDay(one.day)} ${dateOf(one.day)}`}</b><small class="num">${guests}</small></button>`;
})}`;
export const dayWords = ({ sums: { guests, waitingForAnswer: waiting } }) => html`<b>${count(guests, 'guest')} booked.</b> ${waiting > 0 && `${count(waiting, 'group')} ${waiting === 1 ? 'waits' : 'wait'} for your answer: the yes and no ${waiting === 1 ? 'is' : 'are'} on tonight's page. `}You can only look at this day, not change anything.`;
export function dayList(list, open) {
  return html`${byTime([...list.bookings.map(one => ({ one, piece: html`<article tabindex="-1" class="line ${one.id === open && 'opened'}" data-key="o${one.id}">${who(list, one, 'look', one.id === open)}
    ${one.id === open && html`<div class="more" data-key="more">${one.state === 'asked' && html`<p class="soft">Your yes or no is on tonight's page, under "Needs you now".</p>`}${facts(list, one)}</div>`}</article>` })), ...list.cancelled.map(one => ({ one, piece: cancelledLine(list, one) }))])}
    ${list.bookings.length + list.cancelled.length === 0 && html`<p class="soft" data-key="nobody">Nobody has booked for this day yet.</p>`}`;
}
// `look` is how pressing it is, the classes of the button at the top that says the same; on a phone that one scrolls away.
export function wayBack(evening, look = '') {
  const many = needsYou(evening).keys.length;
  return html`Back to tonight${many > 0 && html` <span class="chip ${look}">${many} ${many === 1 ? 'needs' : 'need'} you</span>`}`;
}
// The host who went to see to somebody finds tonight again when they come back.
const ALONE = 3 * 60_000;                                  // ms without a touch
export const backByItself = (evening, day, untouched) => untouched >= ALONE || day === evening.evening || !evening.days.some(one => one.day === day && one.open);

// THE ROOM (BK-4, the made-up one): where each table stands, in percent: from the left, from the top, how wide
const PLACE = { 1: [4, 9, 15], 2: [21, 9, 15], 3: [44, 9, 15], 4: [70, 9, 25], 5: [4, 40, 21], 6: [27, 40, 21], 7: [52, 40, 21], 8: [75, 40, 21], 9: [4, 71, 30], 10: [38, 71, 30] };

// What every table is doing now: who sits there, otherwise who comes next. Two tables that show the same party are one. While the host moves somebody, the tables to choose from.
export function roomPlan(evening, ui) {
  const moved = ui.move && findBooking(evening, ui.open), choices = moved?.can.move && moved.day === evening.evening ? moved.moveTo : [], done = new Set(), drawn = [];
  const on = id => { const table = evening.tables.find(one => one.id === id); return findBooking(evening, table.sitting ?? table.next); }, choiceOf = id => choices.find(spot => spot.tables.includes(id));
  for (const { id } of evening.tables) {
    if (done.has(id)) continue;
    const choice = choiceOf(id), one = choice ? undefined : on(id), tables = choice ? choice.tables : one && one.tables.includes(id) && one.tables.every(other => !choiceOf(other) && on(other) === one) ? one.tables : [id];
    tables.forEach(table => done.add(table));
    drawn.push({ tables, one, choice });
  }
  return drawn;
}
const SHORT = { booked: one => `at ${one.time}`, decide: one => (one.timeOver ? 'Time over' : `${one.minutesLate} min late`), asked: one => `Asks, ${one.time}`, kept: one => `Kept to ${one.heldUntil}`, seated: one => (one.pastPlanned ? (one.next?.near ? `Next ${one.next.time}` : `Past ${one.until}`) : `until ${one.until}`) };
export function room(evening, ui) {
  const mine = findBooking(evening, ui.open), seatsOf = tables => tables.reduce((sum, id) => sum + evening.tables.find(one => one.id === id).seats, 0);
  return html`<i class="glass"></i><span class="pane">The window</span>${roomPlan(evening, ui).map(({ tables, one, choice }) => {
    const first = PLACE[tables[0]], last = PLACE[tables.at(-1)], name = plural(tables, `table ${tables[0]}`, `tables ${tables.join(' and ')}`), number = tables.join(' + '), key = `t${tables.join('-')}`;
    if (!first || !last) return null;
    const place = html`style="--x:${first[0]};--y:${first[1]};--w:${last[0] + last[2] - first[0]}"`, seats = `${seatsOf(tables)} seats`;
    if (choice) return html`<button class="seat can" data-key="to-${key}" data-do="move" data-tables="${tables.join()}" ${place} aria-label="Move to ${name}, ${spotFacts(choice)}"><b class="num">${number}</b><span>Move here</span><small>${seats}</small></button>`;
    if (!one) return html`<div class="seat free" data-key="${key}" ${place}><b class="num">${number}</b><span>Free</span><small>${seats}</small></div>`;
    const open = mine && mine.day === evening.evening && !['given', 'declined'].includes(mine.state) && mine.tables.some(id => tables.includes(id)), words = SHORT[one.state] ?? WORDS[one.state];
    return html`<button class="seat is-${one.state} ${one.pastPlanned && one.next?.near && 'needed'} ${open && 'open'}" data-key="${key}" data-do="show" data-id="${one.id}" ${place} aria-label="${capital(name)}: ${one.name}, ${WORDS[one.state](one)}, ${words(one)}"><b class="num">${icon(one.state)}${number}</b><span>${firstName(one)}</span><small class="num">${words(one)}</small></button>`;
  })}<span class="way">${icon('door')} Door</span>`;
}
export const legend = () => html`${[['booked', 'Booked'], ['due', 'Due now'], ['seated', 'Seated'], ['late', 'Late'], ['kept', 'Kept longer'], ['decide', 'Late: decide'], ['asked', 'Waits for an answer']].map(([state, text]) => html`<span class="chip is-${state}">${icon(state)}${text}</span>`)}`;
