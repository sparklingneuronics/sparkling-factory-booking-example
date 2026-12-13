// Guests book: when, for how long, at which table, and what's refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FRIDAY, newId, openApp } from './app.ts';

test('seven days are offered, Monday is closed, and bookings start every half hour from 17:30 to 21:30', async t => {
  const app = await openApp(t), { days, now } = (await app.send('GET', '/api/times?people=2')).body;
  assert.deepEqual(now, { day: FRIDAY, time: '12:00' });
  assert.deepEqual(days.map((one: any) => [one.day.slice(8), one.open, one.times.length]), [['18', true, 9], ['19', true, 9], ['20', true, 9], ['21', false, 0], ['22', true, 9], ['23', true, 9], ['24', true, 9]]);
  assert.deepEqual(days[0].times.map((one: any) => one.time), ['17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30']);
});

test('refused: Mondays, the past, the eighth day, odd times and days that do not exist', async t => {
  const app = await openApp(t, '19:10');
  const code = async (more: object) => { const { status, body } = await app.tryBook(more); return [status, body.error?.code]; };
  assert.deepEqual(await code({ day: '2026-12-21' }), [409, 'closed']);
  assert.deepEqual(await code({ time: '19:00' }), [409, 'past']);
  assert.deepEqual(await code({ day: '2026-12-17' }), [409, 'past']);
  assert.deepEqual(await code({ day: '2026-12-25' }), [409, 'too_far']);
  for (const more of [{ time: '19:15' }, { time: '17:00' }, { time: '22:00' }, { time: 1930 }, { day: '2026-12-32' }, { day: '2027-02-29' }, { day: 'today' }, { day: null }]) assert.deepEqual(await code(more), [400, 'invalid'], JSON.stringify(more));
  assert.deepEqual(await code({ time: '19:30' }), [201, undefined]);
  assert.deepEqual(await code({ day: '2026-12-24', time: '17:30' }), [201, undefined]);
  const offered = (await app.times(2)).filter(one => one.any).map(one => one.time);
  assert.deepEqual(offered, ['19:30', '20:00', '20:30', '21:00', '21:30'], 'times that are over are not offered');
});

test('the table is theirs for 90 minutes (1-2), 120 (3-4) or 150 (5 and more), and is held for 15', async t => {
  const app = await openApp(t);
  for (const [people, until] of [[1, '21:30'], [2, '21:30'], [3, '22:00'], [4, '22:00'], [5, '22:30'], [7, '22:30'], [8, '22:30']] as const) {
    assert.equal((await app.times(people)).find(one => one.time === '20:00')!.yoursUntil, until, `${people} before booking`);
    const { link } = await app.book({ people, day: `2026-12-${people === 8 ? 24 : 18 + [0, 1, 2, 4, 5, 6][people % 6]!}` }), one = await app.guest(link);
    assert.equal(one.yoursUntil, until, `${people} on the booking page`);
    assert.equal(one.heldUntil, '20:15');
  }
});

test('the table can be booked again from the minute its time is over, not earlier', async t => {
  const app = await openApp(t);
  app.block([2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual((await app.book({ time: '18:00' })).tables, [1]);              // until 19:30
  assert.equal((await app.tryBook({ time: '19:00' })).body.error.code, 'full');
  assert.equal((await app.tryBook({ time: '17:30' })).body.error.code, 'full');
  assert.deepEqual((await app.book({ time: '19:30' })).tables, [1]);
});

test('the app takes the smallest fit, and pushes two tables together only for groups that fit at neither', async t => {
  const app = await openApp(t), take = async (people: number, more = {}) => (await app.book({ people, ...more })).tables.join('+');
  assert.equal(await take(2), '1'); assert.equal(await take(1), '2'); assert.equal(await take(2), '3');
  assert.equal(await take(2), '5', 'the twos are gone: the next smallest, not at the window');
  assert.equal(await take(5), '9'); assert.equal(await take(6), '10');
  assert.equal(await take(7), '7+8'); assert.equal((await app.tryBook({ people: 7 })).body.error.code, 'full');
  assert.equal(await take(4), '6'); assert.equal(await take(3), '4', 'the window, when nothing else is left');
  assert.equal((await app.tryBook()).body.error.code, 'full');
});
test('four people get 1+2 pushed together when no single table is left; two people never do', async t => {
  const app = await openApp(t);
  app.block([4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual((await app.book({ people: 4 })).tables, [1, 2]);
  const other = await openApp(t);
  other.block([1, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal((await other.tryBook({ people: 4 })).body.error.code, 'full', 'half of a pair is not enough');
});

test('"anywhere" leaves the window to others when the fit is equally small', async t => {
  const app = await openApp(t);
  assert.deepEqual((await app.book({ people: 4 })).tables, [5]);
  assert.deepEqual((await app.book({ people: 4, wish: 'window' })).tables, [4]);
});

test('"by the window" only while a window table is free, then it is held; a refusal brings the free times', async t => {
  const app = await openApp(t), first = await app.book({ wish: 'window' });
  assert.deepEqual(first.tables, [1]);
  assert.equal((await app.guest(first.link)).byWindow, true);
  for (let i = 0; i < 3; i++) await app.book({ wish: 'window' });                  // 2, 3 and 4
  assert.equal((await app.times(2)).find(one => one.time === '20:00')!.window, false);
  assert.equal((await app.times(2)).find(one => one.time === '20:00')!.any, true);
  const { status, body } = await app.tryBook({ wish: 'window' });
  assert.deepEqual([status, body.error.code], [409, 'window_full']);
  assert.deepEqual(body.error.free.find((one: any) => one.time === '20:00'), { time: '20:00', any: true, window: false, heldUntil: '20:15', yoursUntil: '21:30' });
  assert.ok(body.error.free.some((one: any) => one.window));
  assert.equal((await app.tryBook({ people: 5, wish: 'window', day: '2026-12-19' })).body.error.code, 'window_full', 'no window table seats five');
});

test('full: refused, with the times still free on that day', async t => {
  const app = await openApp(t);
  app.block([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], '19:00', '22:30');
  const { status, body } = await app.tryBook({ people: 2 });
  assert.deepEqual([status, body.error.code, body.error.free.map((one: any) => one.time)], [409, 'full', ['17:30']]);
});

test('exactly 8 wait for an answer with their tables pencilled in; more than 8 are asked to call', async t => {
  const app = await openApp(t), eight = await app.tryBook({ people: 8, time: '19:30' });
  assert.deepEqual([eight.status, eight.body.booking.state, eight.body.booking.needsAnswer, eight.body.booking.twoTables], [201, 'asked', true, true]);
  assert.equal((await app.tryBook({ people: 7 })).body.booking.state, 'booked');
  assert.equal((await app.tryBook({ people: 7 })).body.error.code, 'full', 'the pencilled tables are not given to others');
  for (const people of [9, 20]) {
    const { status, body } = await app.tryBook({ people });
    assert.deepEqual([status, body.error.code], [409, 'call_us']);
    assert.match(body.error.message, /please call us/);
    assert.equal((await app.send('GET', `/api/times?people=${people}`)).body.error.code, 'call_us');
  }
});

test('name and phone are required, the note is optional, and all have a sensible length', async t => {
  const app = await openApp(t), wrong = async (more: object) => Object.keys((await app.tryBook(more)).body.error?.fields ?? {});
  assert.deepEqual(await wrong({ name: '  ' }), ['name']); assert.deepEqual(await wrong({ name: undefined }), ['name']); assert.deepEqual(await wrong({ name: '​' }), ['name']);
  assert.deepEqual(await wrong({ name: 'x'.repeat(81) }), ['name']); assert.deepEqual(await wrong({ name: { a: 1 } }), ['name']);
  assert.deepEqual(await wrong({ phone: '' }), ['phone']); assert.deepEqual(await wrong({ phone: 'call me' }), ['phone']); assert.deepEqual(await wrong({ phone: '123' }), ['phone']); assert.deepEqual(await wrong({ phone: '1'.repeat(31) }), ['phone']);
  assert.deepEqual(await wrong({ note: 'x'.repeat(301) }), ['note']);
  assert.deepEqual(await wrong({ name: '', phone: '', wish: 'roof' }), ['wish', 'name', 'phone']);
  for (const people of [0, -1, 2.5, '2', null, 1e99]) assert.notEqual((await app.tryBook({ people })).status, 201);
  assert.deepEqual(await wrong({ requestId: '1' }), ['requestId']);
  const ok = await app.tryBook({ name: '  Anneliese   Konstantinopoulou-Featherstonehaugh ', phone: '+44 (0)7700 900-142', note: undefined });
  assert.equal(ok.body.booking.name, 'Anneliese Konstantinopoulou-Featherstonehaugh');
  assert.equal(ok.body.booking.note, '');
});

test('tapping twice is one booking with the same answer; the same requestId for something else is refused', async t => {
  const app = await openApp(t), wants = app.wants();
  const answers = await Promise.all(Array.from({ length: 6 }, () => app.send('POST', '/api/bookings', wants)));
  assert.equal(new Set(answers.map(one => `${one.status} ${one.body.link}`)).size, 1);
  assert.equal((app.db.prepare('SELECT count(*) AS n FROM bookings').get() as { n: number }).n, 1);
  const other = await app.send('POST', '/api/bookings', { ...wants, name: 'Somebody Else' });
  assert.deepEqual([other.status, other.body.error.code, other.text.includes(answers[0]!.body.link)], [409, 'request_used', false]);
  app.setTime('20:30');
  assert.equal((await app.send('POST', '/api/bookings', wants)).body.link, answers[0]!.body.link, 'also when the answer was lost and the time is over');
});

test('the guest cancels: the table is free at once, the booking stays on record, and twice is fine', async t => {
  const app = await openApp(t);
  app.block([2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const one = await app.book(), cancel = () => app.send('POST', `/api/bookings/${one.link}/cancel`, {});
  assert.equal((await app.tryBook()).status, 409);
  const [first, second] = [await cancel(), await cancel()];
  assert.deepEqual([first.status, first.body.booking.state, second.status, second.body.booking.state], [200, 'cancelled', 200, 'cancelled']);
  assert.deepEqual([first.body.booking.yoursUntil, first.body.booking.can.cancel], [null, false]);
  assert.deepEqual((await app.book({ requestId: newId() })).tables, [1]);
  assert.deepEqual(app.history(one.id), ['booked', 'cancelled']);
});
test('a question for eight can be taken back', async t => {
  const app = await openApp(t), one = await app.book({ people: 8 });
  assert.equal((await app.send('POST', `/api/bookings/${one.link}/cancel`, {})).body.booking.state, 'cancelled');
  assert.equal((await app.act(one.id, 'yes')).body.error.code, 'answered');
});

test('"I\'m running late" tells the host, extends nothing, and works on the day until the 15 minutes are over', async t => {
  const app = await openApp(t), one = await app.book(), say = (minutes: unknown, link = one.link) => app.send('POST', `/api/bookings/${link}/late`, { minutes });
  for (const minutes of [5, 40, '20', null]) assert.equal((await say(minutes)).status, 400);
  const before = await app.guest(one.link), { status, body } = await say(20);
  assert.equal(status, 200);
  assert.deepEqual(body.booking.saysLate, { minutes: 20, about: '20:20' });
  assert.deepEqual([body.booking.heldUntil, body.booking.yoursUntil], [before.heldUntil, before.yoursUntil]);
  assert.deepEqual((await app.seen(one.id)).saysLate, { minutes: 20, about: '20:20' });
  assert.deepEqual((await say(30)).body.booking.saysLate, { minutes: 30, about: '20:30' }, 'it can be changed');
  app.setTime('20:15');
  assert.equal((await app.guest(one.link)).state, 'decide', 'the 15 minutes are the same');
  assert.deepEqual([(await say(10)).body.error.code, (await app.guest(one.link)).can.late], ['too_late', false]);
  const tomorrow = await app.book({ day: '2026-12-19' });
  assert.deepEqual([(await say(10, tomorrow.link)).body.error.code, (await app.guest(tomorrow.link)).can.late], ['not_today', false]);
});
