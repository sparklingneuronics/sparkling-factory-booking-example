// The host's evening: late guests, giving away and undo, moving, answering, the door, and tables where somebody stays longer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, type App } from './app.ts';

const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const except = (...tables: number[]) => ALL.filter(table => !tables.includes(table));
const code = (reply: { status: number; body: any }) => (reply.status === 200 || reply.status === 201 ? 'ok' : reply.body.error.code);

test('due at the booked time, amber from 10 minutes, the host decides from 15, and the app gives nothing away', async t => {
  const app = await openApp(t), one = await app.book(), state = async (time: string) => { app.setTime(time); const seen = await app.seen(one.id); return [seen.state, seen.minutesLate, (await app.guest(one.link)).state]; };
  assert.deepEqual(await state('19:59'), ['booked', 0, 'booked']);
  assert.deepEqual(await state('20:00'), ['due', 0, 'due']); assert.deepEqual(await state('20:09'), ['due', 9, 'due']);
  assert.deepEqual(await state('20:10'), ['late', 10, 'late']); assert.deepEqual(await state('20:14'), ['late', 14, 'late']);
  assert.deepEqual(await state('20:15'), ['decide', 15, 'decide']); assert.deepEqual(await state('21:29'), ['decide', 89, 'decide']);
  assert.ok((await app.evening()).bookings[0].can.arrived, 'the table is still theirs');
});

test('arrived: the end stays as the guests were told, whenever they come; twice is fine', async t => {
  const app = await openApp(t), one = await app.book(), other = await app.book();
  app.setTime('19:44'); assert.equal(code(await app.act(one.id, 'arrived')), 'too_early');
  app.setTime('19:50');
  const first = await app.act(one.id, 'arrived'), again = await app.act(one.id, 'arrived');
  assert.deepEqual([first.body.done.already, again.status, again.body.done.already], [false, 200, true]);
  assert.deepEqual([(await app.seen(one.id)).from, (await app.seen(one.id)).until, (await app.seen(one.id)).cameAt], ['19:50', '21:30', '19:50']);
  app.setTime('20:20'); await app.act(other.id, 'arrived');
  assert.deepEqual([(await app.guest(other.link)).state, (await app.guest(other.link)).yoursUntil, (await app.guest(other.link)).cameAt], ['seated', '21:30', '20:20']);
});
test('arriving early is refused while the table still belongs to somebody else', async t => {
  const app = await openApp(t);
  app.block(except(1));
  const first = await app.book({ time: '18:00' }), next = await app.book({ time: '19:30' });
  assert.deepEqual([first.tables, next.tables], [[1], [1]]);
  app.setTime('18:00'); await app.act(first.id, 'arrived');
  app.setTime('19:20'); assert.equal(code(await app.act(next.id, 'arrived')), 'table_taken');
  await app.act(first.id, 'left');
  assert.equal(code(await app.act(next.id, 'arrived')), 'ok');
});

test('keep: ten more minutes from the tap, then the host decides again; not before the 15 minutes are over', async t => {
  const app = await openApp(t), one = await app.book();
  app.setTime('20:12'); assert.equal(code(await app.act(one.id, 'keep')), 'still_held');
  app.setTime('20:18');
  assert.equal(code(await app.act(one.id, 'keep')), 'ok');
  assert.equal((await app.act(one.id, 'keep')).body.done.already, true);
  assert.deepEqual([(await app.seen(one.id)).state, (await app.seen(one.id)).heldUntil, (await app.guest(one.link)).heldUntil, (await app.seen(one.id)).until], ['kept', '20:28', '20:28', '21:30']);
  app.setTime('20:27'); assert.equal(code(await app.act(one.id, 'give')), 'still_held', 'the guests read that it is kept');
  app.setTime('20:28'); assert.equal((await app.seen(one.id)).state, 'decide');
  assert.equal(code(await app.act(one.id, 'keep')), 'ok'); assert.equal((await app.seen(one.id)).heldUntil, '20:38');
});

test('give away: only from 15 minutes on; the table is free at once, for the door and for the phone', async t => {
  const app = await openApp(t);
  app.block(except(9));
  const one = await app.book({ people: 4 });
  app.setTime('20:14'); assert.equal(code(await app.act(one.id, 'give')), 'still_held');
  app.setTime('20:15');
  assert.equal((await app.times(4)).find(it => it.time === '20:30')!.any, false);
  assert.equal(code(await app.act(one.id, 'give')), 'ok');
  assert.equal((await app.act(one.id, 'give')).body.done.already, true);
  assert.deepEqual([(await app.guest(one.link)).state, (await app.guest(one.link)).yoursUntil], ['given', null]);
  assert.equal((await app.times(4)).find(it => it.time === '20:30')!.any, true);
  assert.deepEqual((await app.evening()).tables[8], { id: 9, seats: 6, byWindow: false, sitting: null, next: null });
});

// UNDO-1, in every case
const whole = (app: App, id: number) => ({ booking: app.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id), holds: app.db.prepare('SELECT booking_id, table_id, from_min, until_min, active, sitting FROM holds WHERE booking_id = ? ORDER BY table_id').all(id) });
for (const [name, prepare] of Object.entries<(app: App, one: { id: number; link: string }) => Promise<void>>({
  'a plain late table': async app => { app.setTime('20:15'); },
  'a table that was kept, whose guests said they are late': async (app, one) => { app.setTime('20:05'); await app.send('POST', `/api/bookings/${one.link}/late`, { minutes: 30 }); app.setTime('20:16'); await app.act(one.id, 'keep'); app.setTime('20:26'); },
  'a table it was moved to': async (app, one) => { assert.equal((await app.act(one.id, 'move', { tables: [8] })).status, 200); app.setTime('20:40'); },
  'guests already on the list at the door': async app => { app.setTime('20:15'); },
})) test(`undo brings back exactly what was there: ${name}`, async t => {
  const app = await openApp(t), one = await app.book({ people: 4 });
  await prepare(app, one);
  const before = whole(app, one.id), seen = await app.seen(one.id), guest = await app.guest(one.link);
  assert.equal(code(await app.act(one.id, 'give')), 'ok');
  assert.equal((await app.seen(one.id)).can.undo, true);
  if (name.includes('door')) { await app.act(one.id, 'here'); assert.equal((await app.evening()).door[0].can.undo, true); }
  assert.equal(code(await app.act(one.id, 'undo')), 'ok');
  assert.deepEqual(whole(app, one.id), before);
  assert.deepEqual(await app.seen(one.id), seen); assert.deepEqual(await app.guest(one.link), guest);
  assert.deepEqual((await app.evening()).door, []);
  assert.equal((await app.act(one.id, 'undo')).body.done.already, true, 'twice is fine');
});
test('undo brings back two tables pushed together, and is refused when only one of them is taken', async t => {
  const app = await openApp(t), one = await app.book({ people: 7 });
  assert.deepEqual(one.tables, [5, 6]);
  app.setTime('20:15');
  await app.act(one.id, 'give'); assert.equal(code(await app.act(one.id, 'undo')), 'ok'); assert.deepEqual((await app.seen(one.id)).tables, [5, 6]);
  await app.act(one.id, 'give');
  await app.act(await app.door(4), 'seat', { tables: [6] });
  assert.deepEqual([code(await app.act(one.id, 'undo')), (await app.seen(one.id)).can.undo], ['table_taken', false]);
  assert.equal((await app.guest(one.link)).state, 'given');
});
test('no undo once people from the door sit there, or a guest on the phone has booked it; but again when they are gone', async t => {
  const app = await openApp(t);
  app.block(except(9));
  const one = await app.book({ people: 4 });
  app.setTime('20:15'); await app.act(one.id, 'give');
  const phone = await app.book({ people: 4, time: '20:30', name: 'Nora Vance' });
  assert.deepEqual([phone.tables, code(await app.act(one.id, 'undo'))], [[9], 'table_taken']);
  await app.send('POST', `/api/bookings/${phone.link}/cancel`, {});
  assert.equal((await app.seen(one.id)).can.undo, true);
  const priya = await app.door(4); await app.act(priya, 'seat');
  assert.deepEqual([code(await app.act(one.id, 'undo')), (await app.seen(one.id)).can.undo], ['table_taken', false]);
  app.setTime('20:20'); await app.act(priya, 'left');
  assert.equal(code(await app.act(one.id, 'undo')), 'ok');
  assert.equal((await app.seen(one.id)).state, 'decide');
});
test('undo also works when the party before them has not left yet: nobody new has the table', async t => {
  const app = await openApp(t);
  app.block(except(1));
  const first = await app.book({ time: '18:00' }), next = await app.book({ time: '19:30' });
  app.setTime('18:00'); await app.act(first.id, 'arrived');
  app.setTime('19:50'); assert.equal(code(await app.act(next.id, 'give')), 'ok');
  assert.equal(code(await app.act(next.id, 'undo')), 'ok');
});
test('undo is only for a table given away, and not after its time is over', async t => {
  const app = await openApp(t), one = await app.book();
  assert.equal(code(await app.act(one.id, 'undo')), 'not_possible');
  app.setTime('20:15'); await app.act(one.id, 'give');
  app.setTime('21:30'); assert.equal(code(await app.act(one.id, 'undo')), 'time_over');
});

test('"they\'re here now": the smallest table free for their whole time from now, or none', async t => {
  const app = await openApp(t);
  app.block(except(9, 10)); app.block([10], '21:00');
  const one = await app.book({ people: 4 });
  assert.deepEqual(one.tables, [9]);
  app.setTime('20:15');
  assert.equal(code(await app.act(one.id, 'here')), 'not_possible', 'their table is still theirs');
  await app.act(one.id, 'give');
  const priya = await app.door(4), [waiting] = (await app.evening()).door;
  assert.deepEqual(waiting.fits.map((spot: any) => spot.tables), [[9]], 'table 10 is booked at 21:00');
  await app.act(priya, 'seat');
  app.setTime('20:34');
  const here = await app.act(one.id, 'here');
  assert.equal(here.status, 200);
  assert.deepEqual([here.body.evening.door[0].id, here.body.evening.door[0].bookedFor, here.body.evening.door[0].fits, here.body.evening.door[0].can.seat], [one.id, '20:00', [], false]);
  assert.equal((await app.act(one.id, 'here')).body.done.already, true);
  assert.equal(code(await app.act(one.id, 'seat')), 'table_taken', 'nothing is free for two hours');
  app.setTime('20:50'); await app.act(priya, 'left');
  assert.equal(code(await app.act(one.id, 'seat')), 'ok');
  assert.deepEqual([(await app.seen(one.id)).tables, (await app.seen(one.id)).from, (await app.seen(one.id)).until, (await app.guest(one.link)).yoursUntil, (await app.seen(one.id)).time], [[9], '20:50', '22:50', '22:50', '20:00']);
  assert.equal(code(await app.act(one.id, 'undo')), 'not_possible', 'they sit at another table now');
});

test('a seated table stays taken after its planned end, until "they\'ve left"', async t => {
  const app = await openApp(t);
  app.block(except(1));
  const first = await app.book({ time: '18:00' }), next = await app.book({ time: '20:00' });
  app.setTime('18:00'); await app.act(first.id, 'arrived');
  app.setTime('19:29'); assert.deepEqual([(await app.seen(first.id)).pastPlanned, (await app.times(2)).find(one => one.time === '21:30')!.any], [false, true]);
  app.setTime('19:40');
  let seen = await app.seen(first.id);
  assert.deepEqual([seen.state, seen.pastPlanned, seen.next], ['seated', true, { id: next.id, time: '20:00', near: false }]);
  assert.equal((await app.times(2)).find(one => one.time === '21:30')!.any, false, 'not offered to guests');
  assert.equal((await app.tryBook({ time: '21:30' })).body.error.code, 'full');
  assert.equal((await app.times(2, '2026-12-19')).find(one => one.time === '21:30')!.any, true, 'the next day is open');
  const door = await app.door(2);
  assert.deepEqual([(await app.evening()).door[0].fits, (await app.evening()).door[0].nextFree.tables, code(await app.act(door, 'seat'))], [[], [2], 'table_taken'], 'nobody knows when table 1 gets free');
  app.setTime('19:45'); assert.equal((await app.seen(first.id)).next.near, true, 'the host is warned');
  app.setTime('20:05');
  assert.deepEqual([(await app.seen(next.id)).stillTakenBy, (await app.seen(next.id)).can.arrived, code(await app.act(next.id, 'arrived'))], [{ id: first.id }, false, 'table_taken']);
  assert.equal((await app.guest(first.link)).yoursUntil, null, 'and the guests are never told that their time is over');
  assert.equal(code(await app.act(first.id, 'left')), 'ok'); assert.equal((await app.act(first.id, 'left')).body.done.already, true);
  assert.equal(code(await app.act(next.id, 'arrived')), 'ok');
});
test('leaving early frees the table at once', async t => {
  const app = await openApp(t);
  app.block(except(1));
  const one = await app.book({ time: '18:00' });
  app.setTime('18:00'); await app.act(one.id, 'arrived');
  assert.equal((await app.times(2)).find(it => it.time === '18:30')!.any, false);
  app.setTime('18:20'); await app.act(one.id, 'left');
  assert.equal((await app.times(2)).find(it => it.time === '18:30')!.any, true);
  assert.equal((await app.guest(one.link)).state, 'left');
  const door = await app.door(2); assert.equal(code(await app.act(door, 'seat')), 'ok');
});

test('move: only to a table that is free for their whole time and big enough', async t => {
  const app = await openApp(t), one = await app.book({ people: 4 }), other = await app.book({ people: 4, time: '21:30' });
  assert.deepEqual([one.tables, other.tables], [[5], [6]]);
  assert.deepEqual((await app.seen(one.id)).moveTo.map((spot: any) => spot.tables), [[7], [8], [4], [1, 2], [9], [10]]);
  assert.equal(code(await app.act(one.id, 'move', { tables: [6] })), 'table_taken');
  assert.equal(code(await app.act(one.id, 'move', { tables: [1] })), 'wrong_size');
  for (const tables of [[2, 3], [11], [], 'x', null, [7, 7], [1.5]]) assert.equal((await app.act(one.id, 'move', { tables })).status, 400, JSON.stringify(tables));
  assert.equal(code(await app.act(one.id, 'move', { tables: [9] })), 'ok');
  assert.equal((await app.act(one.id, 'move', { tables: [9] })).body.done.already, true);
  assert.deepEqual([(await app.seen(one.id)).tables, (await app.seen(one.id)).moved, (await app.seen(one.id)).until], [[9], true, '22:00']);
  assert.ok((await app.times(4)).find(it => it.time === '20:00')!.any);
  app.setTime('20:00'); await app.act(one.id, 'arrived');
  assert.equal(code(await app.act(one.id, 'move', { tables: [10] })), 'not_possible', 'nobody who sits is moved');
});
test('move: a promised window is not given up without the host saying so', async t => {
  const app = await openApp(t), one = await app.book({ wish: 'window' });
  const refused = await app.act(one.id, 'move', { tables: [5] });
  assert.deepEqual([refused.status, refused.body.error.code, refused.body.error.windowTables], [409, 'window_promise', [[2], [3], [4]]]);
  assert.deepEqual([(await app.seen(one.id)).tables, (await app.seen(one.id)).windowPromise], [[1], 'kept']);
  assert.equal(code(await app.act(one.id, 'move', { tables: [5], breakPromise: 'yes' })), 'window_promise', 'only true counts');
  assert.equal(code(await app.act(one.id, 'move', { tables: [2] })), 'ok', 'another window table needs no warning');
  assert.equal((await app.guest(one.link)).windowLost, false);
  assert.equal(code(await app.act(one.id, 'move', { tables: [5], breakPromise: true })), 'ok');
  assert.deepEqual([(await app.guest(one.link)).windowLost, (await app.seen(one.id)).windowPromise], [true, 'broken']);
  const any = await app.book(); assert.equal(code(await app.act(any.id, 'move', { tables: [7] })), 'ok', '"anywhere" was promised nothing');
});

test('a group of 8: yes, or no; also on another day; and the answer stays', async t => {
  const app = await openApp(t), tonight = await app.book({ people: 8 }), tomorrow = await app.book({ people: 8, day: '2026-12-19' });
  assert.deepEqual((await app.evening()).questions.map((one: any) => [one.id, one.day, one.tables, one.can.answer]), [[tonight.id, '2026-12-18', [5, 6], true], [tomorrow.id, '2026-12-19', [5, 6], true]]);
  assert.equal(code(await app.act(tonight.id, 'arrived')), 'not_possible');
  assert.equal(code(await app.act(tonight.id, 'yes')), 'ok'); assert.equal((await app.act(tonight.id, 'yes')).body.done.already, true);
  assert.equal(code(await app.act(tonight.id, 'no')), 'answered');
  assert.deepEqual([(await app.guest(tonight.link)).state, (await app.guest(tonight.link)).yoursUntil], ['booked', '22:30']);
  assert.equal(code(await app.act(tomorrow.id, 'no')), 'ok'); assert.equal((await app.act(tomorrow.id, 'no')).body.done.already, true);
  assert.equal(code(await app.act(tomorrow.id, 'yes')), 'answered');
  assert.equal((await app.guest(tomorrow.link)).state, 'declined');
  assert.deepEqual((await app.book({ people: 8, day: '2026-12-19' })).tables, [5, 6], 'the tables can be booked again');
  const two = await app.book(); assert.equal(code(await app.act(two.id, 'no')), 'answered', 'only questions are answered');
});

test('the door: add with name and size, see what fits, seat, remove', async t => {
  const app = await openApp(t, '19:00');
  assert.equal((await app.host('POST', 'door', { requestId: '0'.repeat(32), people: 2 })).status, 400, 'a name is needed');
  assert.equal(code(await app.host('POST', 'door', { requestId: '0'.repeat(32), name: 'Many', people: 9 })), 'call_us');
  const twice = { requestId: 'a'.repeat(32), name: 'Priya Raman', people: 4 };
  const [a, b] = [await app.host('POST', 'door', twice), await app.host('POST', 'door', twice)];
  assert.deepEqual([a.body.done.already, b.body.done.already, a.body.done.id === b.body.done.id, b.body.evening.door.length], [false, true, true, 1]);
  const [priya] = a.body.evening.door;
  assert.deepEqual([priya.since, priya.fits[0].tables, priya.fits[0].freeUntil, priya.bookedFor], ['19:00', [5], null, null]);
  assert.equal(code(await app.act(priya.id, 'seat', { tables: [7] })), 'ok', 'the host may choose another one that fits');
  assert.equal((await app.act(priya.id, 'seat', { tables: [7] })).body.done.already, true);
  assert.deepEqual([(await app.seen(priya.id)).tables, (await app.seen(priya.id)).until, (await app.evening()).door], [[7], '21:00', []]);
  const other = await app.door(2); assert.equal(code(await app.act(other, 'seat', { tables: [7] })), 'table_taken');
  assert.equal(code(await app.act(other, 'remove')), 'ok'); assert.equal((await app.act(other, 'remove')).body.done.already, true);
  assert.equal(code(await app.act(other, 'seat')), 'not_possible'); assert.deepEqual((await app.evening()).door, []);
});
test('the door: a table booked soon is not offered; the host reads when one gets free, and who would fit where somebody is late', async t => {
  const app = await openApp(t);
  app.block(except(9));
  const one = await app.book({ people: 4, time: '20:00' });
  app.setTime('18:30'); const door = await app.door(3);
  let [waiting] = (await app.evening()).door;
  assert.deepEqual([waiting.fits, waiting.nextFree], [[], { time: '22:00', tables: [9], text: 'table 9' }]);
  app.setTime('20:15'); assert.deepEqual((await app.seen(one.id)).wouldFit, [door]);
});

test('after midnight it is still the same evening; at five in the morning the room is empty', async t => {
  const app = await openApp(t), one = await app.book({ time: '21:30' });
  app.setTime('21:30'); await app.act(one.id, 'arrived');
  const late = await app.book({ time: '21:30', name: 'Nora Vance', day: '2026-12-18' });
  app.setTime('00:30', '2026-12-19');
  const evening = await app.evening();
  assert.deepEqual([evening.evening, evening.now, evening.bookings.length, evening.bookings[0].state], ['2026-12-18', { day: '2026-12-19', time: '00:30' }, 2, 'seated']);
  app.setTime('05:00', '2026-12-19');
  assert.deepEqual([(await app.evening()).evening, (await app.evening()).bookings], ['2026-12-19', []]);
  assert.deepEqual([(await app.guest(one.link)).state, (await app.guest(late.link)).state], ['left', 'over']);
  assert.deepEqual([app.history(one.id).at(-1), code(await app.act(late.id, 'arrived'))], ['evening over', 'not_possible']);
});

test('actions on a booking that does not exist, and actions that do not exist', async t => {
  const app = await openApp(t), one = await app.book();
  assert.equal((await app.act(999, 'arrived')).status, 404); assert.equal((await app.act(one.id, 'toString')).status, 404); assert.equal((await app.act(one.id, 'delete')).status, 404);
});
