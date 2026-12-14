// THE RULES. Everything that can happen to a booking happens here, each action as one transaction. The server calls these, and nothing else writes bookings.
// The codes (BK-1, LATE-1, ...) are the owner's decisions, in docs/factory/decisions.md.
import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { settings, stayFor } from './settings.ts';
import { transaction } from './database.ts';
import { capital, Room, same, tablesText, type Spot, type Wish } from './room.ts';
import { invalid, no, Refusal } from './refusal.ts';
import { addDays, at, dayOf, eveningOf, isDay, minuteOf, startTimes, timeOf, weekday, type Clock, type Minute } from './time.ts';

export type Context = { db: DatabaseSync; clock: Clock };
export type Status = 'asked' | 'booked' | 'seated' | 'left' | 'given' | 'cancelled' | 'declined' | 'waiting' | 'gone';
export type State = Status | 'due' | 'late' | 'kept' | 'decide' | 'over';
export type Booking = {
  id: number; kind: 'guest' | 'door'; status: Status; link: string | null; request_id: string; attempt: number; name: string; phone: string; note: string; people: number; wish: Wish;
  evening: string; start_min: Minute; held_until: Minute; kept: 0 | 1; says_late: number | null; moved: 0 | 1; door_since: Minute | null; came_min: Minute | null; left_min: Minute | null;
  no_ms: number | null;                                  // when the host said no to a group of 8 that stands declined
  tables: Spot; from: Minute; until: Minute;             // the table it has, or had last; people still waiting at the door have []
};

// READING
export function load(db: DatabaseSync, where: string, ...values: (string | number)[]): Booking[] {
  const rows = db.prepare(`SELECT *, CASE status WHEN 'declined' THEN (SELECT max(at_ms) FROM history WHERE booking_id = bookings.id AND what = 'no') END AS no_ms FROM bookings WHERE ${where} ORDER BY start_min, id`).all(...values) as unknown as Booking[];
  const holds = db.prepare(`SELECT booking_id, table_id, from_min, until_min FROM holds WHERE booking_id IN (SELECT id FROM bookings WHERE ${where}) ORDER BY table_id`).all(...values) as
    { booking_id: number; table_id: number; from_min: number; until_min: number }[];
  return rows.map(row => {
    const mine = holds.filter(hold => hold.booking_id === row.id);
    return { ...row, tables: mine.map(hold => hold.table_id), from: mine[0]?.from_min ?? row.start_min, until: mine[0]?.until_min ?? row.start_min };
  });
}
// Who waits at the door this evening, the longest first: people who came without booking, and guests whose table was given away.
export const waitingAtDoor = (db: DatabaseSync, evening: string) =>
  load(db, "evening = ? AND (status = 'waiting' OR (status = 'given' AND door_since IS NOT NULL))", evening).sort((a, b) => a.door_since! - b.door_since! || a.id - b.id);
const byId = (db: DatabaseSync, id: number) => load(db, 'id = ?', id)[0]!;

// Where a booking stands now (LATE-1). Time alone never changes what's stored: the app never gives a table away by itself.
export function stateOf(one: Booking, now: Minute): State {
  if (['asked', 'booked'].includes(one.status) && one.evening < eveningOf(now)) return 'over';
  if (one.status !== 'booked') return one.status;
  if (now >= one.held_until) return 'decide';
  if (one.kept) return 'kept';
  return now < one.start_min ? 'booked' : now - one.start_min < settings.late.amberAfter ? 'due' : 'late';
}

// The time they booked is over and nobody came, or nobody answered: there's no table to promise any more, and others may have it.
export const timeOver = (one: Booking, now: Minute) => ['asked', 'booked'].includes(one.status) && now >= one.until;
// Holding a table longer never reaches past the time it was booked for.
const holdFor = (one: Booking, now: Minute, minutes: number) => Math.min(now + minutes, one.until);
export const keptUntil = (one: Booking, now: Minute) => holdFor(one, now, settings.late.keepMore);

// What stands in the way of an action now: null if it's possible. The screens' `can` and the actions themselves both ask here.
type Why = (one: Booking, room: Room) => Refusal | null;
// What Undo can take back (UNDO-1, SLIP-1): how the booking stands after it, and how it stood before.
const UNDOES = { give: ['given', 'booked'], arrived: ['seated', 'booked'], left: ['left', 'seated'], no: ['declined', 'asked'] } as const satisfies Record<string, readonly [Status, Status]>;
type Undoes = keyof typeof UNDOES;
const is = (one: Booking, room: Room, ...states: State[]) => states.includes(stateOf(one, room.now));
function wrongMoment(one: Booking, room: Room): Refusal {
  const state = stateOf(one, room.now), words: Partial<Record<State, string>> = {
    asked: 'This group still waits for a yes or no.', seated: `They already sit at ${tablesText(one.tables)}.`, left: "They've already left.", given: 'This table was given away.',
    cancelled: 'This booking was cancelled.', declined: 'The answer was no already.', waiting: "They're waiting at the door.", gone: "They aren't waiting any more.", over: 'That evening is over.',
  };
  return no('not_possible', words[state] ?? "That isn't possible for this booking now.", { state });
}
export const why: Record<'arrived' | 'keep' | 'give' | 'undo' | 'here' | 'left' | 'move' | 'answer' | 'yes' | 'seat' | 'late' | 'cancel', Why> = {
  arrived: (one, room) => {
    if (one.status !== 'booked' || is(one, room, 'over')) return wrongMoment(one, room);
    if (room.now < one.start_min - settings.host.seatEarly) return no('too_early', `They're booked for ${timeOf(one.start_min)}. They can be seated from ${timeOf(one.start_min - settings.host.seatEarly)}.`);
    if (room.now >= one.until) return no('time_over', 'The time for this table is over. Give it away, then look for a free table with "They\'re here now".');
    if (room.whoSitsAt(one.tables, one.id)) return no('table_taken', `Somebody still sits at ${tablesText(one.tables)}. Wait until they've left, or move this booking.`);
    if (room.now < one.start_min && !room.isFree(one.tables, room.now, one.start_min, one.id)) return no('table_taken', `${capital(tablesText(one.tables))} ${one.tables.length > 1 ? "aren't" : "isn't"} free yet.`);
    return null;
  },
  keep: (one, room) => (is(one, room, 'decide') ? (timeOver(one, room.now) ? no('time_over', `They booked this table until ${timeOf(one.until)}, so it can't be kept any longer. "Give away" closes the booking.`) : null) : is(one, room, 'booked', 'due', 'late') ? no('still_held', `This table is held until ${timeOf(one.held_until)} anyway.`) : wrongMoment(one, room)),
  give: (one, room) => (is(one, room, 'decide') ? null
    : is(one, room, 'booked', 'due', 'late', 'kept') ? no('still_held', `The guests were told that this table is held until ${timeOf(one.held_until)}.`) : wrongMoment(one, room)),
  undo: (one, room) => {                                   // UNDO-1, SLIP-1: the newest of the four things in UNDOES
    const done = Object.values(UNDOES).some(([after]) => after === one.status), tonight = eveningOf(room.now);
    if (!done) return wrongMoment(one, room);
    // People from the door sit down with "Seat at ...", so there's no "Arrived" to take back. Everybody else can go back to how it was while their table is still theirs.
    // Not once their time is over: the table would be free for others although they may still sit there, and "Arrived" couldn't put it right any more.
    if (one.status === 'seated') return one.kind !== 'guest' || one.door_since !== null ? no('not_possible', 'They were seated from the door, so there\'s no "Arrived" to take back.', { state: 'seated' })
      : room.now >= one.until ? no('time_over', 'Their time is over, so "Arrived" can\'t be taken back any more. When nobody sits there, tap "They\'ve left".') : null;
    if ((one.no_ms === null ? one.evening : eveningOf(minuteOf(one.no_ms))) < tonight) return no('time_over', "That evening is over, so this can't be taken back any more.");
    if (one.status !== 'left' && room.now >= one.until) return no('time_over', 'The time for this table is over.');
    // The same two things that the data file itself refuses: somebody has the table for a part of their time, or sits there now. Whoever comes only after their planned end doesn't count: as before the slip, the host is warned.
    return room.isStillOurs(one.tables, one.from, one.until, one.id) && !(one.status === 'left' && room.whoSitsAt(one.tables, one.id)) ? null : no('table_taken', `Somebody else has ${tablesText(one.tables)} now.`);
  },
  here: (one, room) => (one.status === 'given' && one.evening === eveningOf(room.now) ? null : no('not_possible', 'This is for guests whose table was given away this evening.', { state: stateOf(one, room.now) })),
  left: (one, room) => (one.status === 'seated' ? null : wrongMoment(one, room)),
  move: (one, room) => (one.status !== 'booked' || is(one, room, 'over') ? wrongMoment(one, room) : timeOver(one, room.now) ? no('time_over', 'The time of this booking is over.') : null),
  answer: (one, room) => (is(one, room, 'asked') ? null : one.status === 'asked' ? wrongMoment(one, room) : no('answered', 'This group has its answer, or has taken the question back.', { state: stateOf(one, room.now) })),
  yes: (one, room) => why.answer(one, room) ?? (timeOver(one, room.now) ? no('time_over', `They asked for a table until ${timeOf(one.until)}, and that time is over. Only "no" is possible now.`) : null),
  seat: (one, room) => ((one.status === 'waiting' || (one.status === 'given' && one.door_since !== null)) && one.evening === eveningOf(room.now) ? null : no('not_possible', "They aren't waiting at the door.", { state: stateOf(one, room.now) })),
  late: (one, room) => {                                   // as in the mock: only on the day, and not after the 15 minutes
    if (is(one, room, 'decide')) return no('too_late', "We can't promise your table any more. If you're still coming, tell us at the door.");
    if (!is(one, room, 'booked', 'due', 'late', 'kept')) return guestNo(one, room);
    return one.evening === eveningOf(room.now) ? null : no('not_today', 'You can tell us on the day itself.');
  },
  cancel: (one, room) => (is(one, room, 'asked', 'booked', 'due', 'late', 'kept', 'decide') ? null : guestNo(one, room)),
};
const guestNo = (one: Booking, room: Room) => no('not_possible', "That isn't possible for this booking any more.", { state: stateOf(one, room.now) });

export const movesFor = (one: Booking, room: Room): Spot[] => (why.move(one, room) ? [] : room.choices(one.people, 'any', one.from, one.until, one.id).filter(spot => !same(spot, one.tables)));
export const promisedWindow = (one: Booking) => one.kind === 'guest' && one.wish === 'window';

// WRITING
type Moment = { db: DatabaseSync; ms: number; now: Minute; room: Room };
function change<T>({ db, clock }: Context, work: (moment: Moment) => T): T {
  try {
    return transaction(db, () => {
      const ms = clock.ms(), now = minuteOf(ms);
      closeOldEvenings(db, ms);
      return work({ db, ms, now, room: new Room(db, now) });
    });
  } catch (error) {                                        // the data file's own guard, should a rule above it ever miss something
    if (error instanceof Error && /table_taken|holds\.table_id/.test(error.message)) throw no('table_taken', 'Somebody else has this table now.');
    throw error;
  }
}
const note = ({ db, ms }: Pick<Moment, 'db' | 'ms'>, booking: number, who: 'guest' | 'host' | 'app', what: string, detail = '') =>
  db.prepare('INSERT INTO history (booking_id, at_ms, who, what, detail) VALUES (?, ?, ?, ?, ?)').run(booking, ms, who, what, detail);
function set(db: DatabaseSync, id: number, values: Partial<Record<keyof Booking, string | number | null>>) {
  const keys = Object.keys(values);
  db.prepare(`UPDATE bookings SET ${keys.map(key => `${key} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(values) as (string | number | null)[], id);
}
function hold(db: DatabaseSync, id: number, spot: Spot, from: Minute, until: Minute, sitting = false) {
  db.prepare('DELETE FROM holds WHERE booking_id = ?').run(id);       // one booking has one spot; where it was before stands in the history
  for (const table of spot) db.prepare('INSERT INTO holds (booking_id, table_id, from_min, until_min, active, sitting) VALUES (?, ?, ?, ?, 1, ?)').run(id, table, from, until, Number(sitting));
}
const release = (db: DatabaseSync, id: number) => db.prepare('UPDATE holds SET active = 0, sitting = 0 WHERE booking_id = ?').run(id);

// Nobody sits there at five in the morning: whoever wasn't marked as left is, so that the next evening starts with an empty room.
export function closeOldEvenings(db: DatabaseSync, ms: number) {
  const old = db.prepare("SELECT id FROM bookings WHERE status IN ('seated', 'waiting') AND evening < ?").all(eveningOf(minuteOf(ms))) as { id: number }[];
  if (old.length) transaction(db, () => {
    for (const { id } of old) {
      release(db, id);
      db.prepare("UPDATE bookings SET status = CASE status WHEN 'seated' THEN 'left' ELSE 'gone' END WHERE id = ?").run(id);
      note({ db, ms }, id, 'app', 'evening over');
    }
  });
}

// Checking what people typed
const text = (value: unknown) => (typeof value === 'string' ? value.replace(/[‪-‮⁦-⁩]/g, '').normalize('NFC') : '');   // no signs that turn the writing direction around
const line = (value: unknown) => text(value).replace(/[\p{Cc}\s]+/gu, ' ').trim();
const lines = (value: unknown) => text(value).replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]/gu, ' ').trim();
const tooLong = (most: number) => `Please use at most ${most} characters`;
function check(fields: Record<string, string | false>) {
  const wrong = Object.fromEntries(Object.entries(fields).filter((field): field is [string, string] => !!field[1]));
  if (Object.keys(wrong).length) throw invalid(wrong);
}
const badRequestId = (id: unknown) => (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id)) && 'requestId must be 32 random characters, 0-9 and a-f.';
const badName = (name: string) => (!/[\p{L}\p{N}]/u.test(name) ? 'Please fill in a name.' : name.length > settings.lengths.name && `${tooLong(settings.lengths.name)} for the name.`);
export function checkPeople(people: unknown): asserts people is number {
  check({ people: (!Number.isInteger(people) || (people as number) < 1) && 'Please choose how many people.' });
  if ((people as number) > settings.groups.most) throw no('call_us', `For more than ${settings.groups.most} people, please call us.`, { phone: settings.phone });
}
// The same phone number, however it's written: 07700 900142, +44 (0)7700 900142, 0044 7700 900142. Only for comparing, the host sees what was typed.
// After its 0 a number from here has at most 10 digits, so a longer one that begins with the country code was typed with it.
export function plainPhone(phone: string): string {
  const home = settings.countryCode, all = phone.replace(/\(\s*0\s*\)/, '').replace(/\D/g, ''), digits = all.replace(/^0+/, '');
  const whole = phone.startsWith('+') || all.startsWith('00') || (digits.startsWith(home) && digits.length > 10) ? digits : home + digits;
  return whole.startsWith(home) ? home + whole.slice(home.length).replace(/^0+/, '') : whole;
}
function checkTables(tables: unknown, room: Room): asserts tables is Spot {
  check({ tables: (!Array.isArray(tables) || !tables.every(Number.isInteger) || !room.isSpot(tables)) && 'tables must be one table, or two that can be pushed together, such as [5, 6].' });
}

// THE GUEST
// The seven days and their times: free or not, and nothing more.
export function freeTimes(room: Room, people: number) {
  const stay = stayFor(people);
  return Array.from({ length: settings.opening.daysAhead + 1 }, (_, i) => addDays(dayOf(room.now), i)).map(day => {
    const open = !settings.opening.closedOn.includes(weekday(day));
    return { day, open, times: !open ? [] : startTimes.map(time => {
      const from = at(day, time), can = (wish: Wish) => from >= room.now && room.choices(people, wish, from, from + stay).length > 0;
      return { time, any: can('any'), window: can('window'), heldUntil: timeOf(from + settings.late.heldFor), yoursUntil: timeOf(from + stay) };
    }) };
  });
}

export function book(context: Context, input: Record<string, unknown>): Booking {
  const { requestId, attempt, people, day, time, wish } = input, name = line(input.name), phone = line(input.phone), words = lines(input.note), { lengths, groups, opening, late, onePhone } = settings;
  checkPeople(people);
  check({
    requestId: badRequestId(requestId), day: !isDay(day) && 'Please choose a day.', time: !startTimes.includes(time as string) && 'Please choose one of the times.',
    wish: wish !== 'window' && wish !== 'any' && 'Please choose the window, or anywhere.', name: badName(name),
    phone: !phone ? 'Please fill in a phone number.' : phone.length > lengths.phone ? `${tooLong(lengths.phone)} for the phone number.`
      : (!/^\+?[\d ()./-]+$/.test(phone) || phone.replace(/\D/g, '').length < 6) && "This doesn't look like a phone number.",
    note: words.length > lengths.note && `${tooLong(lengths.note)} for the note.`,
    attempt: attempt !== undefined && !(Number.isSafeInteger(attempt) && (attempt as number) > 0) && 'attempt must be 1, 2, 3 and so on.',
  });
  return change(context, ({ db, ms, now, room }) => {
    const start = at(day as string, time as string), stay = stayFor(people), where = wish as Wish;
    const before = load(db, 'request_id = ?', requestId as string)[0];
    if (before) {                                          // a double tap, or the answer got lost on the way: the same booking again, never a second one
      const sameTable = before.kind === 'guest' && before.people === people && before.start_min === start && before.wish === where;
      // Only `attempt` says that it's the same form sent again. Then the name and the phone number may have been corrected too, not only the note.
      if (!sameTable || (attempt === undefined && (before.name !== name || before.phone !== phone))) throw no('request_used', 'This requestId belongs to another booking. Use a new one.');
      const nth = (attempt as number | undefined) ?? before.attempt;
      if (nth < before.attempt) return before;             // sent earlier, arrived later: what the guest typed last is there already
      const newest = { name, phone, note: words }, corrected = (Object.keys(newest) as (keyof typeof newest)[]).filter(key => newest[key] !== before[key]);
      if (corrected.length || nth > before.attempt) set(db, before.id, { ...newest, attempt: nth });
      if (corrected.length) note({ db, ms }, before.id, 'guest', 'corrected', corrected.join(', '));        // which fields, never what's in them
      return byId(db, before.id);
    }
    if (opening.closedOn.includes(weekday(day as string))) throw no('closed', "We're closed on that day.");
    if (start < now) throw no('past', 'That time is over. Please choose a later one.');
    if ((day as string) > addDays(dayOf(now), opening.daysAhead)) throw no('too_far', `You can book up to ${opening.daysAhead + 1} days ahead, today included.`);

    const spot = room.choices(people, where, start, start + stay)[0];
    if (!spot) {
      const free = freeTimes(room, people).find(one => one.day === day)!.times.filter(one => one.any), any = free.some(one => one.time === time);
      throw any ? no('window_full', people > 4 ? 'Our window tables are too small for your group.' : 'No window table is free then.', { free }) : no('full', 'No table is free then.', { free });
    }
    const asks = people > groups.atOnceUpTo, link = randomBytes(24).toString('base64url');          // 192 bits
    // One phone number, a few tables (GUARD-2). Anybody can type anybody's number, so the answer doesn't say what that number has, and a full time is called full first, whoever asks.
    const coming = load(db, "kind = 'guest' AND status IN ('asked', 'booked') AND evening >= ?", eveningOf(now)).filter(one => !timeOver(one, now) && plainPhone(one.phone) === plainPhone(phone));
    if (coming.length >= onePhone.coming || (asks && coming.filter(one => one.status === 'asked').length >= onePhone.unanswered))
      throw no('call_for_more', "We take only a few bookings here for one phone number. For more tables we're glad to help you on the phone.", { phone: settings.phone });
    const { lastInsertRowid } = db.prepare(`INSERT INTO bookings (kind, status, link, request_id, attempt, name, phone, note, people, wish, evening, start_min, held_until, made_ms)
      VALUES ('guest', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(asks ? 'asked' : 'booked', link, requestId as string, (attempt as number | undefined) ?? 1, name, phone, words, people, where, day as string, start, start + late.heldFor, ms);
    const id = Number(lastInsertRowid);
    hold(db, id, spot, start, start + stay);
    note({ db, ms }, id, 'guest', asks ? 'asked' : 'booked', tablesText(spot));
    return byId(db, id);
  });
}

export function findByLink(db: DatabaseSync, link: string): Booking {
  const one = /^[\w-]{32}$/.test(link) && load(db, 'link = ?', link)[0];
  if (!one) throw new Refusal(404, 'not_found', "We can't find this booking. Please check the link.", { phone: settings.phone });
  return one;
}
// For a page that sent a booking and never learned the answer. The requestId is as hard to guess as the link, and only the browser that made it knows it.
export function findByRequest(db: DatabaseSync, requestId: unknown): Booking {
  check({ requestId: badRequestId(requestId) });
  const one = load(db, "kind = 'guest' AND request_id = ?", requestId as string)[0];
  if (!one) throw new Refusal(404, 'not_found', 'No booking has arrived with this requestId.');
  return one;
}
function guestChange(context: Context, link: string, work: (one: Booking, moment: Moment) => void): Booking {
  return change(context, moment => {
    const one = findByLink(moment.db, link);
    work(one, moment);
    return byId(moment.db, one.id);
  });
}
const must = (refusal: Refusal | null) => { if (refusal) throw refusal; };

export function sayLate(context: Context, link: string, minutes: unknown) {
  check({ minutes: !settings.late.guestCanSay.includes(minutes as number) && `minutes must be one of ${settings.late.guestCanSay.join(', ')}.` });
  return guestChange(context, link, (one, { db, ms, room }) => {
    must(why.late(one, room));
    if (one.says_late === minutes) return;
    set(db, one.id, { says_late: minutes as number });     // tells the host, and extends nothing
    note({ db, ms }, one.id, 'guest', 'says late', `${minutes} minutes`);
  });
}
export const cancel = (context: Context, link: string) => guestChange(context, link, (one, { db, ms, room }) => {
  if (one.status === 'cancelled') return;                  // tapped twice
  must(why.cancel(one, room));
  set(db, one.id, { status: 'cancelled' });
  release(db, one.id);
  note({ db, ms }, one.id, 'guest', 'cancelled', tablesText(one.tables));
});

// THE HOST
// Each action answers with a message; `already` means that it was done before, by a double tap or by somebody else, and nothing has changed now.
export type Done = { id: number; already: boolean; message: string };
type Act = (one: Booking, moment: Moment, input: Record<string, unknown>) => string | { already: string };

const isAre = (spot: Spot) => (spot.length > 1 ? 'are' : 'is');
const lastByHost = (db: DatabaseSync, id: number) => (db.prepare("SELECT what FROM history WHERE booking_id = ? AND who = 'host' ORDER BY id DESC LIMIT 1").get(id) as { what: string } | undefined)?.what;

export const hostActions = {
  arrived: (one, { db, ms, now, room }) => {
    if (one.status === 'seated') return { already: `They already sit at ${tablesText(one.tables)}.` };
    must(why.arrived(one, room));
    set(db, one.id, { status: 'seated', came_min: now });
    hold(db, one.id, one.tables, Math.min(now, one.from), one.until, true);     // the end stays as the guests were told
    note({ db, ms }, one.id, 'host', 'arrived', tablesText(one.tables));
    return `Seated at ${tablesText(one.tables)}.`;
  },
  keep: (one, { db, ms, now, room }) => {
    if (stateOf(one, now) === 'kept') return { already: `${capital(tablesText(one.tables))} ${isAre(one.tables)} kept until ${timeOf(one.held_until)} already.` };
    must(why.keep(one, room));
    const until = keptUntil(one, now);
    set(db, one.id, { held_until: until, kept: 1 });
    note({ db, ms }, one.id, 'host', 'keep', `until ${timeOf(until)}`);
    return `${capital(tablesText(one.tables))} ${isAre(one.tables)} kept until ${timeOf(until)}.`;
  },
  give: (one, { db, ms, room }) => {
    const text = `${capital(tablesText(one.tables))} ${one.tables.length > 1 ? 'were' : 'was'} given away`;
    if (one.status === 'given') return { already: `${text} already.` };
    must(why.give(one, room));
    set(db, one.id, { status: 'given' });                  // only the status and the hold change, so Undo brings everything back as it was
    release(db, one.id);
    note({ db, ms }, one.id, 'host', 'give', tablesText(one.tables));
    return `${text}.`;
  },
  undo: (one, { db, ms, room }, { what = 'give' }) => {    // `what` names the step, so that a second tap never takes back the one before it too
    check({ what: (typeof what !== 'string' || !Object.hasOwn(UNDOES, what)) && `what must be one of ${Object.keys(UNDOES).join(', ')}.` });
    const step = what as Undoes, [after, before] = UNDOES[step], spot = tablesText(one.tables), word = step === 'give' ? 'undo' : `undo ${step}`;
    if (one.status === before && lastByHost(db, one.id) === word) return { already: { give: `They have ${spot} again already.`, arrived: 'That was taken back already.', left: `They sit at ${spot} again already.`, no: 'The question is open again already.' }[step] };
    if (one.status !== after) throw wrongMoment(one, room);
    must(why.undo(one, room));
    // Each slip has changed only this, so everything is as it was. The holds' own guard in the data file has the last word.
    set(db, one.id, { status: before, ...{ give: { door_since: null }, arrived: { came_min: null }, left: { left_min: null }, no: {} }[step] });
    if (step === 'arrived') db.prepare('UPDATE holds SET sitting = 0, from_min = ? WHERE booking_id = ?').run(one.start_min, one.id);
    else db.prepare('UPDATE holds SET active = 1, sitting = ? WHERE booking_id = ?').run(Number(step === 'left'), one.id);
    note({ db, ms }, one.id, 'host', word, spot);
    return { give: `They have ${spot} again, as before.`, arrived: "Taken back: they haven't arrived yet.", left: `They sit at ${spot} again, as before.`, no: `The question is open again, with ${spot} pencilled in. Their booking page says that they're waiting.` }[step];
  },
  here: (one, { db, ms, now, room }) => {
    if (one.status === 'given' && one.door_since !== null) return { already: "They're on the list at the door already." };
    must(why.here(one, room));
    set(db, one.id, { door_since: now });
    note({ db, ms }, one.id, 'host', 'here');
    const { fits: [spot], offered } = room.adviseDoor(waitingAtDoor(db, one.evening)).get(one.id)!;
    return !spot ? "No table is free for them now. They're on the list at the door."
      : offered ? `${capital(tablesText(spot))} ${isAre(spot)} free for them.` : `${capital(tablesText(spot))} ${isAre(spot)} free, but somebody at the door has waited longer. They're on the list now.`;
  },
  seat: (one, { db, ms, now, room }, { tables }) => {
    if (one.status === 'seated') return { already: `They already sit at ${tablesText(one.tables)}.` };
    must(why.seat(one, room));
    const free = room.choicesNow(one.people);
    if (tables !== undefined) checkTables(tables, room);
    const spot = tables === undefined ? free[0] : free.find(other => same(other, tables));
    if (!spot) throw no('table_taken', tables === undefined ? `No table for ${one.people} is free for their whole time now.` : `${capital(tablesText(tables))} ${isAre(tables)} not free for them now.`, { fits: free });
    set(db, one.id, { status: 'seated', came_min: now, ...(one.kind === 'door' ? { start_min: now } : {}) });
    hold(db, one.id, spot, now, now + stayFor(one.people), true);
    note({ db, ms }, one.id, 'host', 'seat', tablesText(spot));
    return `Seated at ${tablesText(spot)}.`;
  },
  remove: (one, { db, ms, room }) => {
    if (one.status === 'gone' || (one.status === 'given' && one.door_since === null)) return { already: "They aren't on the list at the door any more." };
    must(why.seat(one, room));
    set(db, one.id, one.kind === 'door' ? { status: 'gone' } : { door_since: null });
    note({ db, ms }, one.id, 'host', 'remove');
    return 'Taken off the list at the door.';
  },
  left: (one, { db, ms, now, room }) => {
    if (one.status === 'left') return { already: `${capital(tablesText(one.tables))} ${isAre(one.tables)} free already.` };
    must(why.left(one, room));
    set(db, one.id, { status: 'left', left_min: now });
    release(db, one.id);
    note({ db, ms }, one.id, 'host', 'left', tablesText(one.tables));
    return `${capital(tablesText(one.tables))} ${isAre(one.tables)} free again.`;
  },
  move: (one, { db, ms, room }, { tables, breakPromise }) => {
    checkTables(tables, room);
    must(why.move(one, room));
    if (same(tables, one.tables)) return { already: `They have ${tablesText(tables)} already.` };
    const free = movesFor(one, room);
    if (!room.fits(tables, one.people, 'any')) throw no('wrong_size', `${capital(tablesText(tables))} ${isAre(tables)} not right for ${one.people}.`, { moveTo: free });
    if (!free.some(spot => same(spot, tables))) throw no('table_taken', `${capital(tablesText(tables))} ${isAre(tables)} not free for their whole time.`, { moveTo: free });
    if (promisedWindow(one) && !room.byWindow(tables) && breakPromise !== true)
      throw no('window_promise', `They were promised the window, and ${tablesText(tables)} ${isAre(tables)} not by the window.`, { windowTables: free.filter(spot => room.byWindow(spot)) });
    hold(db, one.id, tables, one.from, one.until);
    set(db, one.id, { moved: 1 });
    note({ db, ms }, one.id, 'host', 'move', `${tablesText(one.tables)} to ${tablesText(tables)}`);
    return `Moved from ${tablesText(one.tables)} to ${tablesText(tables)}.`;
  },
  yes: (one, { db, ms, now, room }) => {
    if (one.status === 'booked' && one.people > settings.groups.atOnceUpTo) return { already: 'The answer was yes already.' };
    must(why.yes(one, room));
    // Its tables were pencilled in, so a yes is always possible (BK-1). After a late yes they get their 15 minutes too, from now.
    set(db, one.id, { status: 'booked', held_until: Math.max(one.held_until, holdFor(one, now, settings.late.heldFor)) });
    note({ db, ms }, one.id, 'host', 'yes', tablesText(one.tables));
    return `You said yes. ${capital(tablesText(one.tables))} ${isAre(one.tables)} theirs, and the answer is on their booking page.`;
  },
  no: (one, { db, ms, room }) => {
    if (one.status === 'declined') return { already: 'The answer was no already.' };
    must(why.answer(one, room));
    set(db, one.id, { status: 'declined' });
    release(db, one.id);
    note({ db, ms }, one.id, 'host', 'no', tablesText(one.tables));
    return `You said no. ${capital(tablesText(one.tables))} can be booked again.`;
  },
} satisfies Record<string, Act>;
export type HostAction = keyof typeof hostActions;

export function hostAct(context: Context, id: number, action: HostAction, input: Record<string, unknown> = {}): Done {
  return change(context, moment => {
    const one = load(moment.db, 'id = ?', id)[0];
    if (!one) throw new Refusal(404, 'not_found', 'There is no such booking.');
    const answer = (hostActions[action] as Act)(one, moment, input);
    return typeof answer === 'string' ? { id, already: false, message: answer } : { id, already: true, message: answer.already };
  });
}

export function addAtDoor(context: Context, input: Record<string, unknown>): Done {
  const { requestId, people } = input, name = line(input.name);
  checkPeople(people);
  check({ requestId: badRequestId(requestId), name: badName(name) });
  return change(context, ({ db, ms, now }) => {
    const before = load(db, 'request_id = ?', requestId as string)[0];
    if (before) {
      if (before.kind === 'door' && before.name === name && before.people === people) return { id: before.id, already: true, message: "They're on the list at the door already." };
      throw no('request_used', 'This requestId was used for something else. Use a new one.');
    }
    const { lastInsertRowid } = db.prepare(`INSERT INTO bookings (kind, status, request_id, name, people, wish, evening, start_min, held_until, door_since, made_ms)
      VALUES ('door', 'waiting', ?, ?, ?, 'any', ?, ?, ?, ?, ?)`).run(requestId as string, name, people, eveningOf(now), now, now, now, ms);
    note({ db, ms }, Number(lastInsertRowid), 'host', 'at the door');
    return { id: Number(lastInsertRowid), already: false, message: 'On the list at the door.' };
  });
}
