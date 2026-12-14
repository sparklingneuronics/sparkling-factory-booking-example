// "Somebody was faster" is never said about the guest's own booking, and the page where they book can be used again after a booking, however they come back to it.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { FRIDAY, openApp } from './app.ts';
import { phone } from './phone.ts';

const SATURDAY = '2026-12-19';
const FASTER = /somebody was faster/, BOOKED = /Your table is booked: Friday 18 December, 21:00, 2 people\./;
const gate = () => { let open = () => {}; const opened = new Promise<void>(done => { open = done; }); return { open, opened }; };

/** The start page, with one table left on Friday at 21:00. */
async function lastTable(t: TestContext) {
  const app = await openApp(t), mine = phone(t, app), free = async () => (await app.times(2)).find(one => one.time === '21:00')!.any;
  app.block([1, 2, 3, 4, 5, 6, 7, 8, 9], '21:00');
  assert.equal(await free(), true);
  const page = await mine.open('/');
  const bookings = () => (app.db.prepare("SELECT evening, start_min FROM bookings WHERE kind <> 'door' ORDER BY id").all()).length;
  return { app, page, bookings, free, ...mine, says: () => `${page.words('choices')} ${page.words('summary')}`, pressed: () => [...(page.part('choices').innerHTML as string).matchAll(/id="([\w:-]+)"[^>]*aria-pressed="true"/g)].map(match => match[1]) };
}

test('back from the booking page, which the browser shows as it was left: nobody was faster, and Saturday can be booked', async t => {
  const { page, says, pressed, bookings, free } = await lastTable(t);
  await page.book('21:00'); assert.equal(await free(), false);
  const first = page.place.href;
  await page.restored(); assert.doesNotMatch(says(), FASTER); assert.deepEqual(pressed(), ['people-2', `day-${FRIDAY}`]);
  await page.comeBack(); assert.doesNotMatch(says(), FASTER);
  await page.tap('form', { set: 'day', value: SATURDAY }); assert.deepEqual(pressed(), ['people-2', `day-${SATURDAY}`]);
  assert.notEqual(await page.book('21:00'), first); assert.equal(bookings(), 2);
});
test('the booking page doesn\'t open: the guest reads that the table is booked, can open it, can\'t book it twice, and can go on', async t => {
  const { page, says, pressed, bookings } = await lastTable(t);
  const first = await page.book('21:00');
  assert.match(says(), BOOKED); assert.equal(page.part('book').textContent, 'Open your booking');
  await page.comeBack(); assert.match(says(), BOOKED); assert.doesNotMatch(says(), FASTER);
  page.place.href = ''; await page.submit(); assert.equal(page.place.href, first); assert.equal(bookings(), 1);
  await page.tap('form', { set: 'day', value: SATURDAY });
  assert.deepEqual(pressed(), ['people-2', `day-${SATURDAY}`]); assert.doesNotMatch(says(), BOOKED); assert.equal(page.part('book').textContent, 'Book table');
  await page.book('21:00'); assert.equal(bookings(), 2);
});
test('a refresh that was on its way when "Book table" was tapped says nothing about the guest\'s own booking', async t => {
  const { page, net, says } = await lastTable(t), times = gate(), answer = gate();
  await page.tap('form', { set: 'time', value: '21:00' }); await page.tap('form', { set: 'wish', value: 'any' });
  net.slow = (method, path) => (path.startsWith('/api/times') ? { there: times.opened } : method === 'POST' ? { back: answer.opened } : {});
  await page.comeBack();                                   // the refresh is on its way
  const sent = page.submit(); await page.settled();
  times.open(); await page.settled(); assert.doesNotMatch(says(), FASTER, 'while the answer to the booking is on its way');
  answer.open(); await sent; assert.doesNotMatch(says(), FASTER); assert.match(says(), BOOKED);
});
test('the same when that refresh is later than the booking\'s own answer', async t => {
  const { page, net, says } = await lastTable(t), times = gate();
  net.slow = (_, path) => (path.startsWith('/api/times') ? { there: times.opened } : {});
  await page.comeBack(); await page.book('21:00');
  times.open(); await page.settled(); assert.doesNotMatch(says(), FASTER); assert.match(says(), BOOKED);
});
test('whoever quickly picks the same time again after a booking isn\'t told that somebody was faster', async t => {
  const { page, says, net } = await lastTable(t), times = gate();
  await page.book('21:00'); net.slow = (_, path) => (path.startsWith('/api/times') ? { back: times.opened } : {});
  await page.restored(); await page.tap('form', { set: 'time', value: '21:00' });       // the page still shows it as free
  times.open(); await page.settled();
  assert.match(says(), /21:00 on Friday 18 December isn't free for 2 people\./); assert.doesNotMatch(says(), FASTER);
});
test('a first try that did arrive isn\'t somebody else, when the guest has chosen another time since', async t => {
  const { page, says, net, bookings } = await lastTable(t);
  net.slow = method => ({ lost: method === 'POST' });
  await page.tap('form', { set: 'time', value: '21:00' }); await page.tap('form', { set: 'wish', value: 'any' });
  await page.submit(); assert.match(says(), /We don't know if your booking arrived/);
  net.slow = () => ({}); await page.tap('form', { set: 'time', value: '21:30' }); await page.submit();
  assert.match(says(), /Your first try did arrive: Friday 18 December, 21:00/); await page.comeBack();
  assert.match(says(), /21:30 on Friday 18 December isn't free for 2 people/); assert.doesNotMatch(says(), FASTER); assert.equal(bookings(), 1);
});
test('a double tap makes one booking, also when the second tap comes after the answer', async t => {
  const { page, bookings } = await lastTable(t);
  await page.tap('form', { set: 'time', value: '20:30' }); await page.tap('form', { set: 'wish', value: 'any' });
  await Promise.all([page.submit(), page.submit()]); await page.submit(); assert.equal(bookings(), 1);
});
test('a booking cancelled on its own page isn\'t called booked any more on the way back', async t => {
  const { page, says, app } = await lastTable(t), opened = await page.book('21:00');
  await page.restored(); assert.match(says(), BOOKED);
  await app.send('POST', `/api/bookings/${opened.slice(3)}/cancel`, {});
  await page.restored(); assert.doesNotMatch(says(), /is booked/); assert.equal(page.part('book').textContent, 'Book table');
});
for (const [how, find] of [['while they look', (page: any) => page.comeBack()], ['when they tap "Book table"', (page: any) => page.submit()]] as const) {
  test(`somebody else really was faster, ${how}: the guest is told, with the day, until they pick another day`, async t => {
    const { page, says, app, bookings } = await lastTable(t);
    await page.tap('form', { set: 'time', value: '21:00' }); await page.tap('form', { set: 'wish', value: 'any' });
    await app.book({ time: '21:00', name: 'Priya Raman' }); await find(page);
    assert.match(says(), /21:00 on Friday 18 December isn't free any more: somebody was faster\./); assert.equal(bookings(), 1);
    await page.tap('form', { set: 'day', value: SATURDAY }); assert.doesNotMatch(says(), FASTER); await page.comeBack(); assert.doesNotMatch(says(), FASTER);
  });
}
