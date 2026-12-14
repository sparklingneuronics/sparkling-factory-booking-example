// What the screens get to see. The guest's view holds one booking and nothing about anybody else; the host's view holds the evening.
import { settings } from './settings.ts';
import { Room, same, tablesText, type Spot } from './room.ts';
import { checkPeople, closeOldEvenings, freeTimes, keptUntil, load, movesFor, promisedWindow, stateOf, timeOver, waitingAtDoor, why, type Booking, type Context } from './rules.ts';
import { invalid, no } from './refusal.ts';
import { addDays, dayOf, eveningOf, isDay, minuteOf, timeOf, weekday, type Minute } from './time.ts';

function look({ db, clock }: Context) {
  const ms = clock.ms(), now = minuteOf(ms);
  closeOldEvenings(db, ms);
  return { now, room: new Room(db, now) };
}
const clockText = (now: Minute) => ({ day: dayOf(now), time: timeOf(now) });
const saysLate = (one: Booking) => (one.says_late ? { minutes: one.says_late, about: timeOf(one.start_min + one.says_late) } : null);

// THE GUEST
export function timesView(context: Context, people: unknown) {
  checkPeople(people);
  const { now, room } = look(context), { groups, late, lengths } = settings;
  return {
    now: clockText(now), restaurant: settings.restaurant, phone: settings.phone, people, needsAnswer: people > groups.atOnceUpTo,
    limits: { people: groups.most, atOnceUpTo: groups.atOnceUpTo, name: lengths.name, phone: lengths.phone, note: lengths.note }, heldForMinutes: late.heldFor,
    windowSeats: Math.max(...room.spots.filter(spot => room.byWindow(spot)).map(spot => room.seats(spot))),
    days: freeTimes(room, people),
  };
}
export function guestView(context: Context, one: Booking) {
  const { now, room } = look(context), state = stateOf(one, now), over = timeOver(one, now);
  const has = ['asked', 'booked', 'due', 'late', 'kept', 'decide', 'seated'].includes(state) && !over;      // has a table, or one pencilled in
  return {
    now: clockText(now), restaurant: settings.restaurant, phone: settings.phone,
    booking: {
      state, timeOver: over, name: one.name, phone: one.phone, note: one.note, people: one.people, day: one.evening, time: timeOf(one.start_min), needsAnswer: one.people > settings.groups.atOnceUpTo,
      wish: one.wish, byWindow: has ? room.byWindow(one.tables) : null, twoTables: has ? one.tables.length > 1 : null, windowLost: has && promisedWindow(one) && !room.byWindow(one.tables),
      heldUntil: timeOf(one.held_until), yoursUntil: has && one.until > now ? timeOf(one.until) : null,      // never a time that's over: nobody is told to leave (TIME-1)
      saysLate: saysLate(one), cameAt: one.came_min === null ? null : timeOf(one.came_min),
      can: { late: !why.late(one, room), cancel: !why.cancel(one, room) },
      lateChoices: settings.late.guestCanSay.map(minutes => ({ minutes, about: timeOf(one.start_min + minutes) })),
    },
  };
}

// THE HOST
const isOpen = (day: string) => !settings.opening.closedOn.includes(weekday(day));
const lastDay = (now: Minute) => addDays(dayOf(now), settings.opening.daysAhead);        // the last one that guests can book
// One evening's bookings in order of time, and who cancelled for it, the latest first. `mark` is for the screen, which remembers by it what the host has put away: an id alone would come again in a new data file.
const bookingsOf = ({ db }: Context, evening: string) => load(db, "evening = ? AND status IN ('asked', 'booked', 'seated', 'left', 'given')", evening).sort((a, b) => a.start_min - b.start_min || a.tables[0]! - b.tables[0]!);
const cancelledFor = ({ db }: Context, evening: string) => load(db, "evening = ? AND status = 'cancelled'", evening).map(one => ({ one, ms: (db.prepare("SELECT at_ms FROM history WHERE booking_id = ? AND what = 'cancelled'").get(one.id) as { at_ms: number }).at_ms })).sort((a, b) => b.ms - a.ms)
  .map(({ one, ms }) => ({ id: one.id, name: one.name, people: one.people, time: timeOf(one.start_min), tables: one.tables, freed: minuteOf(ms) < one.until ? tablesText(one.tables) : null, mark: `${one.id}-${ms}` }));
const COMING = ['booked', 'due', 'late', 'kept', 'decide'];
// How many people. Whose booked time is over without coming isn't expected any more, but stays `late` until the host has closed the booking.
const peopleIn = (all: Booking[], now: Minute, ...states: string[]) => all.filter(one => states.includes(stateOf(one, now)) && !timeOver(one, now)).reduce((sum, one) => sum + one.people, 0);
const allGuests = (all: Booking[], now: Minute) => peopleIn(all, now, ...COMING, 'seated', 'left');
// What can be read about a booking, on any day. What can be done comes on top of it, only in the evening's own answer.
const toRead = (one: Booking, now: Minute, room: Room) => {
  const state = stateOf(one, now), expected = COMING.includes(state), byWindow = room.byWindow(one.tables);
  return {
    id: one.id, kind: one.kind, state, name: one.name, phone: one.phone, note: one.note, people: one.people, day: one.evening, time: timeOf(one.start_min),
    minutesLate: expected ? Math.max(0, now - one.start_min) : 0, heldUntil: expected ? timeOf(one.held_until) : null, kept: one.kept === 1, timeOver: timeOver(one, now), saysLate: saysLate(one),
    tables: one.tables, tablesText: tablesText(one.tables), byWindow, from: timeOf(one.from), until: timeOf(one.until),
    wish: one.wish, windowPromise: promisedWindow(one) ? (byWindow ? 'kept' : 'broken') : null, moved: one.moved === 1,
    cameAt: one.came_min === null ? null : timeOf(one.came_min), leftAt: one.left_min === null ? null : timeOf(one.left_min), atDoor: state === 'given' && one.door_since !== null,
  };
};
// DAYS-1: who comes on one of the coming days, only to look at.
export function dayView(context: Context, day: unknown) {
  const { now, room } = look(context);
  if (!isDay(day)) throw invalid({ day: 'Please choose a day, such as 2026-12-19.' });
  if (day < eveningOf(now)) throw no('past', 'That day is over.');
  if (day > lastDay(now)) throw no('too_far', `Guests can book up to ${settings.opening.daysAhead + 1} days ahead, today included.`);
  if (!isOpen(day)) throw no('closed', "We're closed on that day.");
  const all = bookingsOf(context, day);
  return { now: clockText(now), evening: day, sums: { guests: allGuests(all, now), waitingForAnswer: all.filter(one => one.status === 'asked').length }, bookings: all.map(one => toRead(one, now, room)), cancelled: cancelledFor(context, day) };
}
export function eveningView(context: Context) {
  const { db, clock } = context, { now, room } = look(context), evening = eveningOf(now), tonight = bookingsOf(context, evening);
  const questions = load(db, "status = 'asked' AND evening >= ?", evening);
  const declined = load(db, "status = 'declined' AND evening >= ?", evening).filter(one => !why.undo(one, room));        // only for their Undo
  const atDoor = waitingAtDoor(db, evening), advice = room.adviseDoor(atDoor);
  // Who at the door is offered nothing now, and would fit if this party weren't there.
  const wouldFit = (one: Booking) => atDoor.filter(who => { const { fits, offered } = advice.get(who.id)!; return !offered && room.choicesNow(who.people, one.id).some(spot => !fits.some(other => same(other, spot))); }).map(who => who.id);

  const spotView = (spot: Spot, from = now, except?: number) => {
    const next = room.nextAt(spot, from, except);
    return { tables: spot, text: tablesText(spot), seats: room.seats(spot), byWindow: room.byWindow(spot), freeUntil: next ? timeOf(next.from) : null };
  };
  const can = (one: Booking) => ({
    arrived: !why.arrived(one, room), keep: !why.keep(one, room), give: !why.give(one, room), undo: !why.undo(one, room), here: !why.here(one, room) && one.door_since === null,
    left: !why.left(one, room), move: !why.move(one, room), answer: !why.answer(one, room), yes: !why.yes(one, room),
  });
  // Why a slip can't be taken back any more, for the host: with the name of who has the table now. `null` if it can be, or if there never was anything to take back.
  const noUndo = (one: Booking) => {
    const refusal = ['given', 'seated', 'left'].includes(one.status) ? why.undo(one, room) : null;
    if (refusal?.code === 'time_over') return 'their time is over';
    if (refusal?.code !== 'table_taken') return null;
    const others = room.holds.filter(hold => hold.booking !== one.id && one.tables.includes(hold.table)), who = (one.status === 'left' && others.find(hold => hold.sitting)) || others.find(hold => hold.from < one.until && hold.planned > one.from);
    if (!who) return `somebody else has ${tablesText(one.tables)} now`;
    return `${load(db, 'id = ?', who.booking)[0]!.name} has ${tablesText([who.table])} ${who.from > now ? `from ${timeOf(who.from)}` : 'now'}`;
  };
  const bookingView = (one: Booking) => {
    const read = toRead(one, now, room), { state } = read, seated = state === 'seated', expected = COMING.includes(state);
    const next = seated ? room.nextAt(one.tables, one.from, one.id) : undefined;
    const sitting = expected && !timeOver(one, now) && one.start_min - now <= settings.host.nextIsNear ? room.whoSitsAt(one.tables, one.id) : undefined;
    return {
      ...read, keepUntil: why.keep(one, room) ? null : timeOf(keptUntil(one, now)),
      can: can(one), noUndo: noUndo(one), moveTo: movesFor(one, room).map(spot => ({ ...spotView(spot, one.from, one.id), breaksPromise: promisedWindow(one) && !room.byWindow(spot) })),
      pastPlanned: seated && now >= one.until,
      next: next ? { id: next.booking, time: timeOf(next.from), near: next.from - now <= settings.host.nextIsNear } : null,
      stillTakenBy: sitting ? { id: sitting.booking } : null,
      wouldFit: state === 'decide' || (seated && now >= one.until) ? wouldFit(one) : [],
    };
  };
  const doorView = (one: Booking) => {
    const { fits, next, behind } = advice.get(one.id)!, booked = one.kind === 'guest';
    return {
      id: one.id, name: one.name, people: one.people, since: timeOf(one.door_since!), bookedFor: booked ? timeOf(one.start_min) : null, phone: one.phone, note: one.note,
      fits: fits.map(spot => spotView(spot)), nextFree: next && { time: timeOf(next.time), tables: next.spot, text: tablesText(next.spot) }, behind, can: { seat: fits.length > 0, undo: !why.undo(one, room) },
    };
  };

  // Tonight and the days that guests can book: between midnight and 05:00 that's one more.
  const days: { day: string; open: boolean; guests: number }[] = [];
  for (let day = evening; day <= lastDay(now); day = addDays(day, 1)) days.push({ day, open: isOpen(day), guests: allGuests(day === evening ? tonight : bookingsOf(context, day), now) });
  return {
    now: clockText(now), pretendTime: clock.pretend, restaurant: settings.restaurant, evening, open: isOpen(evening), days,
    sums: { guests: allGuests(tonight, now), seated: peopleIn(tonight, now, 'seated'), toCome: peopleIn(tonight, now, ...COMING), late: tonight.filter(one => ['late', 'kept', 'decide'].includes(stateOf(one, now))).length, waitingForAnswer: questions.length },
    limits: { people: settings.groups.most, name: settings.lengths.name }, keepMinutes: settings.late.keepMore,
    tables: [...room.tables.values()].map(table => ({ ...table, sitting: room.whoSitsAt([table.id])?.booking ?? null, next: room.nextAt([table.id], now)?.booking ?? null })),
    joins: room.joins,
    bookings: tonight.map(bookingView), questions: questions.map(bookingView), declined: declined.map(bookingView), door: atDoor.map(doorView), cancelled: cancelledFor(context, evening),
  };
}
