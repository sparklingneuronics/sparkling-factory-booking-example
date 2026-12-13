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
