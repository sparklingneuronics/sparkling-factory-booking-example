// What the screens get to see. The guest's view holds one booking and nothing about anybody else; the host's view holds the evening.
import { settings, stayFor } from './settings.ts';
import { Room, tablesText, type Spot } from './room.ts';
import { checkPeople, closeOldEvenings, freeTimes, keptUntil, load, movesFor, promisedWindow, stateOf, timeOver, why, type Booking, type Context } from './rules.ts';
import { dayOf, eveningEnd, eveningOf, minuteOf, timeOf, weekday, type Minute } from './time.ts';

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
export function eveningView(context: Context) {
  const { db, clock } = context, { now, room } = look(context), evening = eveningOf(now);
  const tonight = load(db, "evening = ? AND status IN ('asked', 'booked', 'seated', 'left', 'given')", evening).sort((a, b) => a.start_min - b.start_min || a.tables[0]! - b.tables[0]!);
  // Who cancelled for tonight, the latest first. `mark` is for the screen, which remembers by it what the host has put away: an id alone would come again in a new data file.
  const cancelled = load(db, "evening = ? AND status = 'cancelled'", evening).map(one => ({ one, ms: (db.prepare("SELECT at_ms FROM history WHERE booking_id = ? AND what = 'cancelled'").get(one.id) as { at_ms: number }).at_ms })).sort((a, b) => b.ms - a.ms)
    .map(({ one, ms }) => ({ id: one.id, name: one.name, people: one.people, time: timeOf(one.start_min), tables: one.tables, freed: minuteOf(ms) < one.until ? tablesText(one.tables) : null, mark: `${one.id}-${ms}` }));
  const questions = load(db, "status = 'asked' AND evening >= ?", evening);
  const atDoor = load(db, "evening = ? AND (status = 'waiting' OR (status = 'given' AND door_since IS NOT NULL))", evening).sort((a, b) => a.door_since! - b.door_since! || a.id - b.id);
  const fitsFor = new Map(atDoor.map(one => [one.id, room.choicesNow(one.people)]));

  const spotView = (spot: Spot, from = now, except?: number) => {
    const next = room.nextAt(spot, from, except);
    return { tables: spot, text: tablesText(spot), seats: room.seats(spot), byWindow: room.byWindow(spot), freeUntil: next ? timeOf(next.from) : null };
  };
  const can = (one: Booking) => ({
    arrived: !why.arrived(one, room), keep: !why.keep(one, room), give: !why.give(one, room), undo: !why.undo(one, room), here: !why.here(one, room) && one.door_since === null,
    left: !why.left(one, room), move: !why.move(one, room), answer: !why.answer(one, room), yes: !why.yes(one, room),
  });
  const bookingView = (one: Booking) => {
    const state = stateOf(one, now), seated = state === 'seated', expected = ['booked', 'due', 'late', 'kept', 'decide'].includes(state), windowNow = room.byWindow(one.tables);
    const next = seated ? room.nextAt(one.tables, one.from, one.id) : undefined;
    const sitting = expected && !timeOver(one, now) && one.start_min - now <= settings.host.nextIsNear ? room.whoSitsAt(one.tables, one.id) : undefined;
    return {
      id: one.id, kind: one.kind, state, name: one.name, phone: one.phone, note: one.note, people: one.people, day: one.evening, time: timeOf(one.start_min),
      minutesLate: expected ? Math.max(0, now - one.start_min) : 0, heldUntil: expected ? timeOf(one.held_until) : null, kept: one.kept === 1, keepUntil: why.keep(one, room) ? null : timeOf(keptUntil(one, now)), timeOver: timeOver(one, now), saysLate: saysLate(one),
      tables: one.tables, tablesText: tablesText(one.tables), byWindow: windowNow, from: timeOf(one.from), until: timeOf(one.until),
      wish: one.wish, windowPromise: promisedWindow(one) ? (windowNow ? 'kept' : 'broken') : null, moved: one.moved === 1,
      cameAt: one.came_min === null ? null : timeOf(one.came_min), leftAt: one.left_min === null ? null : timeOf(one.left_min), atDoor: state === 'given' && one.door_since !== null,
      can: can(one), moveTo: movesFor(one, room).map(spot => ({ ...spotView(spot, one.from, one.id), breaksPromise: promisedWindow(one) && !room.byWindow(spot) })),
      pastPlanned: seated && now >= one.until,
      next: next ? { id: next.booking, time: timeOf(next.from), near: next.from - now <= settings.host.nextIsNear } : null,
      stillTakenBy: sitting ? { id: sitting.booking } : null,
      wouldFit: state === 'decide' || (seated && now >= one.until) ? atDoor.filter(who => !fitsFor.get(who.id)!.length && room.choicesNow(who.people, one.id).length).map(who => who.id) : [],
    };
  };
  const doorView = (one: Booking) => {
    const fits = fitsFor.get(one.id)!, booked = one.kind === 'guest';
    return {
      id: one.id, name: one.name, people: one.people, since: timeOf(one.door_since!), bookedFor: booked ? timeOf(one.start_min) : null, phone: one.phone, note: one.note,
      fits: fits.map(spot => spotView(spot)), nextFree: fits.length ? null : nextFree(one.people), can: { seat: fits.length > 0, undo: !why.undo(one, room) },
    };
  };
  // When nothing is free now: the first planned end after which something fits. Those who stay longer than planned don't count, nobody knows when they leave.
  const nextFree = (people: number) => {
    for (const time of [...new Set(room.holds.map(hold => hold.until))].filter(time => time > now && time < eveningEnd(evening)).sort((a, b) => a - b)) {
      const spot = room.choices(people, 'any', time, time + stayFor(people))[0];
      if (spot) return { time: timeOf(time), tables: spot, text: tablesText(spot) };
    }
    return null;
  };

  // Whose booked time is over without coming isn't expected any more, but stays `late` until the host has closed the booking.
  const states = tonight.map(one => [one, stateOf(one, now)] as const), sum = (...kinds: string[]) => states.filter(([one, state]) => kinds.includes(state) && !timeOver(one, now)).reduce((all, [one]) => all + one.people, 0);
  const coming = ['booked', 'due', 'late', 'kept', 'decide'];
  return {
    now: clockText(now), pretendTime: clock.pretend, restaurant: settings.restaurant, evening, open: !settings.opening.closedOn.includes(weekday(evening)),
    sums: { guests: sum(...coming, 'seated', 'left'), seated: sum('seated'), toCome: sum(...coming), late: states.filter(([, state]) => ['late', 'kept', 'decide'].includes(state)).length, waitingForAnswer: questions.length },
    limits: { people: settings.groups.most, name: settings.lengths.name }, keepMinutes: settings.late.keepMore,
    tables: [...room.tables.values()].map(table => ({ ...table, sitting: room.whoSitsAt([table.id])?.booking ?? null, next: room.nextAt([table.id], now)?.booking ?? null })),
    joins: room.joins,
    bookings: tonight.map(bookingView), questions: questions.map(bookingView), door: atDoor.map(doorView), cancelled,
  };
}
