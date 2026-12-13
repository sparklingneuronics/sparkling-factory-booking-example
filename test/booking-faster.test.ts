// "Somebody was faster" is never said about the guest's own booking, and the page where they book can be used again after a booking, however they come back to it.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { FRIDAY, openApp } from './app.ts';
import { phone } from './phone.ts';

const SATURDAY = '2026-12-19', tables = (count: number) => Array.from({ length: count }, (_, i) => i + 1);
const FASTER = /somebody was faster/, BOOKED = /Your table is booked: Friday 18 December, 21:00, 2 people\./;
const gate = () => { let open = () => {}; const opened = new Promise<void>(done => { open = done; }); return { open, opened }; };

/** The start page, with one table left on Friday at 21:00. */
async function lastTable(t: TestContext) {
  const app = await openApp(t), mine = phone(t, app), free = async () => (await app.times(2)).find(one => one.time === '21:00')!.any;
  for (const table of tables(50)) { if (!app.db.prepare('SELECT 1 FROM tables WHERE id = ?').get(table) || table === 10) continue; app.block([table], '21:00'); }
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
