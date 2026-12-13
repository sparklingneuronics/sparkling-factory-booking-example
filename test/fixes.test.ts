// Faults that an independent review found, each with the steps that showed it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, type App } from './app.ts';

const web = (file: string) => import(new URL(`../web/${file}`, import.meta.url).href);
const bookings = (app: App) => (app.db.prepare('SELECT count(*) AS n FROM bookings').get() as { n: number }).n;
const NUTS = 'Severe nut allergy';

// 1. THE ANSWER GETS LOST, the guest changes something and taps again
test('a note added after a lost answer is on the booking, and it\'s still one booking', async t => {
  const app = await openApp(t), wants = app.wants(), book = (more: object = {}) => app.send('POST', '/api/bookings', { ...wants, ...more }), first = (await book()).body;
  const again = await book({ note: NUTS });
  assert.deepEqual([again.status, again.body.link, again.body.booking.note, bookings(app)], [201, first.link, NUTS, 1]);
  assert.equal((await app.evening()).bookings[0].note, NUTS, 'the host reads it');
  assert.equal((await book({ note: NUTS })).body.booking.note, NUTS, 'the same once more changes nothing');
  assert.deepEqual(app.history((await app.evening()).bookings[0].id), ['booked', 'corrected']);
});
test('an older try that arrives late doesn\'t bring the older note back', async t => {
  const app = await openApp(t), wants = app.wants(), nth = (attempt: unknown, more: object) => app.send('POST', '/api/bookings', { ...wants, attempt, ...more });
  await nth(2, { note: NUTS });
  assert.equal((await nth(1, { note: '' })).body.booking.note, NUTS);
  await nth(4, { note: NUTS });                            // the same words again, but newer than the third try, which is still on its way
  assert.equal((await nth(3, { note: 'Nothing' })).body.booking.note, NUTS);
  assert.equal((await nth(5, { note: '' })).body.booking.note, '', 'taken out again on purpose');
  assert.equal(bookings(app), 1);
  for (const wrong of [0, -1, 1.5, '2', null]) assert.deepEqual(Object.keys((await nth(wrong, {})).body.error.fields), ['attempt'], String(wrong));
});
test('a later try of the same form also corrects the name and the phone number; another table is never booked with it', async t => {
  const app = await openApp(t), wants = app.wants({ attempt: 1 }), book = (more: object) => app.send('POST', '/api/bookings', { ...wants, ...more }), { link } = (await book({})).body;
  const right = (await book({ attempt: 2, name: 'Maya Lindgren-Roy', phone: '07700 900143' })).body;
  assert.deepEqual([right.link, right.booking.name, right.booking.phone], [link, 'Maya Lindgren-Roy', '07700 900143']);
  for (const more of [{ time: '20:30' }, { people: 3 }, { wish: 'window' }, { day: '2026-12-19' }]) assert.equal((await book({ attempt: 3, ...more })).body.error.code, 'request_used', JSON.stringify(more));
  assert.equal(bookings(app), 1);
});

// The guest's page: what it sends reaches the real server, and `lose` decides which answers never come back.
async function guestPage(app: App) {
  const { oneBooking } = await web('guest/sending.js'), { ApiError } = await web('shared/api.js'), net = { lose: false, held: null as unknown[] | null };
  const post = async (path: string, input: unknown) => {
    const offline = () => new ApiError(0, { error: { code: 'offline', message: '' } });
    if (net.held) { net.held.push(input); throw offline(); }                       // still on its way when the page stops waiting
    const { status, body } = await app.send('POST', path, input);
    if (net.lose) throw offline();
    if (status >= 400) throw new ApiError(status, body);
    return body;
  };
  return { net, form: oneBooking(post), wants: (more: object = {}) => { const { requestId, ...input } = app.wants(more); return input; } };
}
test('the guest\'s page: after a lost answer the next tap leads to the one booking, with what was typed last', async t => {
  const app = await openApp(t), { net, form, wants } = await guestPage(app);
  net.lose = true; assert.ok((await form.book(wants())).unsure); assert.equal(form.unsure(), true);
  net.lose = false; const { page } = await form.book(wants({ note: NUTS, phone: '07700 900143' }));
  assert.equal(bookings(app), 1);
  const got = await app.guest(page.slice(3)); assert.deepEqual([got.note, got.phone], [NUTS, '07700 900143']);
  assert.notEqual((await form.book(wants())).page, page, 'and the next booking is a new one');
});
test('the guest\'s page: another time after a lost answer is never a second booking, however often they tap; only when they say so', async t => {
  const app = await openApp(t), { net, form, wants } = await guestPage(app);
  net.lose = true; await form.book(wants());
  net.lose = false;
  for (let tap = 0; tap < 3; tap++) {
    const { arrived } = await form.book(wants({ time: '20:30', note: NUTS }));
    assert.deepEqual([arrived.booking.time, arrived.booking.note, bookings(app)], ['20:00', NUTS, 1], 'told which one arrived, with the newest note on it');
  }
  form.startAgain(); assert.ok((await form.book(wants({ time: '20:30' }))).page); assert.equal(bookings(app), 2);
});
test('the guest\'s page: a try that is still on its way can\'t become a second booking later', async t => {
  const app = await openApp(t), { net, form, wants } = await guestPage(app);
  app.block([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], '20:30', '22:00');
  const held: unknown[] = []; net.held = held; await form.book(wants({ time: '18:00' }));
  net.held = null;
  assert.deepEqual(Object.keys((await form.book(wants({ time: '' }))).refused.error.fields), ['time']); assert.equal(form.unsure(), true, 'that says nothing about the first try');
  assert.equal((await form.book(wants({ time: '20:30' }))).refused.code, 'full'); assert.equal(form.unsure(), false);
  const before = bookings(app); assert.ok((await form.book(wants({ time: '17:30' }))).page);
  assert.equal((await app.send('POST', '/api/bookings', held[0])).body.error.code, 'request_used'); assert.equal(bookings(app), before + 1);
});

// 2. NOBODY IS PROMISED A TABLE BEYOND THE TIME THEY BOOKED IT FOR
const code = (reply: { status: number; body: any }) => (reply.status < 300 ? 'ok' : reply.body.error.code);
const ONLY_TABLE_1 = [2, 3, 4, 5, 6, 7, 8, 9, 10];
const tells = async (app: App, link: string) => { const { telling } = await web('guest/telling.js'), got = (await app.send('GET', `/api/bookings/${link}`)).body, { title, text, off } = telling(got); return { all: `${title}. ${text}`, off, booking: got.booking }; };

test('keep never reaches past the booked time, and both sides read the same time', async t => {
  const app = await openApp(t, '17:00'); app.block(ONLY_TABLE_1);
  const one = await app.book({ time: '17:30' });           // theirs until 19:00
  app.setTime('18:55'); assert.equal((await app.seen(one.id)).keepUntil, '19:00');
  assert.match((await app.act(one.id, 'keep')).body.done.message, /^Table 1 is kept until 19:00\.$/);
  assert.deepEqual([(await app.seen(one.id)).heldUntil, (await app.guest(one.link)).heldUntil], ['19:00', '19:00']);
  assert.match((await tells(app, one.link)).all, /until 19:00/);
  assert.deepEqual((await app.book({ time: '19:00', name: 'Nora Vance' })).tables, [1]);
  app.setTime('19:00'); assert.equal((await app.seen(one.id)).state, 'decide', 'kept, and over when it was said');
  const early = await app.book({ time: '20:00', day: '2026-12-19' }); app.setTime('20:20', '2026-12-19');
  assert.equal((await app.seen(early.id)).keepUntil, '20:30', 'ten minutes when there is time');
});
test('the booked time is over and nobody came: no keep, no move, true words for both, and the host can close it', async t => {
  const app = await openApp(t, '17:00'); app.block(ONLY_TABLE_1);
  const one = await app.book({ time: '17:30', wish: 'window' });
  app.setTime('18:59'); assert.match((await tells(app, one.link)).all, /still yours/);
  app.setTime('19:02'); const nora = await app.door(2, 'Nora Vance'); assert.equal(code(await app.act(nora, 'seat', { tables: [1] })), 'ok');
  app.setTime('19:05'); const seen = await app.seen(one.id);
  assert.deepEqual([seen.state, seen.timeOver, seen.keepUntil, seen.stillTakenBy, seen.moveTo], ['decide', true, null, null, []]);
  assert.deepEqual(Object.entries(seen.can).filter(([, can]) => can).map(([name]) => name), ['give'], 'closing it is what is left');
  assert.deepEqual([code(await app.act(one.id, 'keep')), code(await app.act(one.id, 'move', { tables: [2] })), code(await app.act(one.id, 'arrived'))], ['time_over', 'time_over', 'time_over']);
  const { sums } = await app.evening(); assert.deepEqual([sums.toCome, sums.seated, sums.guests], [9, 2, 11], 'the nine blocked ones; nobody waits for these two any more');

  const said = await tells(app, one.link);
  assert.ok(!/still yours|kept|is yours now|we hold/i.test(said.all), said.all); assert.match(said.all, /We held your table until 17:45/); assert.equal(said.off, true);
  assert.deepEqual([said.booking.timeOver, said.booking.yoursUntil, said.booking.byWindow, said.booking.windowLost, said.booking.can.late], [true, null, null, false, false]);

  assert.equal(code(await app.act(one.id, 'give')), 'ok');
  assert.deepEqual([(await app.seen(one.id)).state, (await app.seen(one.id)).can.undo, (await app.seen(nora)).state], ['given', false, 'seated']);
  assert.equal(code(await app.act(one.id, 'here')), 'ok', 'and if they come after all, they can wait for another table');
});
test('a group of 8 that nobody answered: after their time only "no" is possible, and the guest is told', async t => {
  const app = await openApp(t), one = await app.book({ people: 8, time: '19:30' });
  app.setTime('21:59'); assert.deepEqual([(await app.seen(one.id)).can.answer, (await app.seen(one.id)).can.yes], [true, true]);
  app.setTime('22:00');
  assert.deepEqual([(await app.seen(one.id)).can.answer, (await app.seen(one.id)).can.yes, code(await app.act(one.id, 'yes'))], [true, false, 'time_over']);
  const said = await tells(app, one.link); assert.match(said.all, /nobody answered/i); assert.ok(!/says yes or no/.test(said.all));
  assert.equal(code(await app.act(one.id, 'no')), 'ok');
});

// 3. A LATE YES
test('a yes after the booked time holds the table for 15 minutes from the yes, within the booked time', async t => {
  const app = await openApp(t), [one, two] = [await app.book({ people: 8, time: '19:30' }), await app.book({ people: 8, time: '19:30' })];
  app.setTime('19:46'); assert.equal(code(await app.act(one.id, 'yes')), 'ok');
  const seen = await app.seen(one.id); assert.deepEqual([seen.state, seen.heldUntil, seen.can.arrived, seen.can.give, seen.until], ['late', '20:01', true, false, '22:00']);
  assert.match((await tells(app, one.link)).all, /We hold your table until 20:01/);
  app.setTime('20:00'); assert.equal((await app.seen(one.id)).state, 'late'); app.setTime('20:01'); assert.equal((await app.seen(one.id)).state, 'decide');
  app.setTime('21:50'); await app.act(two.id, 'yes'); assert.equal((await app.seen(two.id)).heldUntil, '22:00');
  const early = await app.book({ people: 8, time: '19:30', day: '2026-12-19' }); await app.act(early.id, 'yes'); assert.equal((await app.guest(early.link)).heldUntil, '19:45', 'a yes in time changes nothing');
});
