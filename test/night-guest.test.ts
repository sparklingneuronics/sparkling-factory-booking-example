// What was left on the guest's pages: what's missing is shown at the first tap, old free times can't be tapped, nothing is promised to a group of 8 before the yes,
// and a lost answer doesn't become a second booking when the page is loaded anew.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, type App } from './app.ts';
import { phone } from './phone.ts';

const web = (file: string) => import(new URL(`../web/guest/${file}`, import.meta.url).href);
const bookings = (app: App) => (app.db.prepare("SELECT name, note, attempt FROM bookings WHERE kind = 'guest' ORDER BY id").all()) as { name: string; note: string; attempt: number }[];
const says = (page: any) => `${page.words('choices')} ${page.words('summary')}`;
const ARRIVED = /Your first try did arrive: Friday 18 December, 20:00, 2 people\. Nothing else is booked\./;

// 3 and 4: GROUPS OF 8
test('a group of 8 is told nothing about its tables before the restaurant has said yes', async t => {
  const app = await openApp(t), { open } = phone(t, app), { tableWords } = await web('telling.js'), { id, link } = await app.book({ people: 8 });
  assert.doesNotMatch(tableWords(await app.guest(link)), /two tables|pushed|held|picked/i);
  await app.act(id, 'yes'); assert.equal(tableWords(await app.guest(link)), 'Two tables, pushed together');
  const page = await open('/'); await page.tap('form', { set: 'people', value: '8' }); await page.tap('form', { set: 'day', value: '2026-12-19' }); await page.tap('form', { set: 'time', value: '20:00' });
  assert.match(says(page), /If the restaurant says yes, we hold your table for 15 minutes, until 20:15\./); assert.doesNotMatch(says(page), /We hold your table|We find the room/);
});
test('a group of 8 that nobody answered in time reads it on the start page, until that evening is past', async t => {
  const app = await openApp(t), { open, stored } = phone(t, app), { link } = await app.book({ people: 8 });
  await open(`/b/${link}`); app.setTime('23:30'); const page = await open('/');
  assert.equal(page.mine(), 'Your booking Not booked Friday 18 December, 20:00 8 people Sorry, nobody answered in time. Open');
  app.setTime('12:00', '2026-12-19'); await page.comeBack(); assert.equal(page.mine(), ''); assert.equal(stored().includes(link), false);
});

// 1. WHAT'S MISSING, at the first tap
test('"Book table" on a day with nothing free: the guest is taken to the days and hears to choose another one, at the first tap', async t => {
  const app = await openApp(t), { open } = phone(t, app), page = await open('/'), went: string[] = [], day = page.part('day-2026-12-18');
  app.block([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]); await page.comeBack();
  day.focus = () => { went.push('focus'); }; day.closest = () => ({ scrollIntoView: () => { went.push('scroll'); } });
  await page.submit(); t.mock.timers.tick(200);
  assert.deepEqual(went, ['focus', 'scroll']); assert.match(page.part('said').textContent, /^Nothing is free for 2 people on Friday 18 December any more\. Please try another day\. Please choose the window, or anywhere\.$/);
  assert.doesNotMatch(says(page), /one of the times/); await page.tap('form', { set: 'day', value: '2026-12-19' }); assert.match(says(page), /Please choose one of the times/);
});

// 2. BACK, to the page as it was left
test('back to the page as it was left: the free times are asked again at once, and nothing can be tapped until the answer is there', async t => {
  const app = await openApp(t), { open, net } = phone(t, app), page = await open('/'), can = () => [...(page.part('choices').innerHTML as string).matchAll(/id="time-([\d:]+)"[^>]*aria-pressed="\w+"  ?aria-label/g)].map(match => match[1]);
  assert.equal(can().length, 9); app.block([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], '17:30', '20:30');
  let answers = () => {}; const held = new Promise<void>(done => { answers = done; }); net.slow = (_, path) => (path.startsWith('/api/times') ? { back: held } : {});
  await page.restored(); assert.deepEqual(can(), []); assert.match(says(page), /Asking what's free/);
  net.slow = () => ({}); net.fails = 'offline'; await page.restored(); assert.deepEqual(can(), []); assert.match(says(page), /We can't ask what's free just now/);
  net.fails = ''; answers(); await page.settled(); await page.restored(); assert.deepEqual(can(), ['20:30', '21:00', '21:30']); assert.doesNotMatch(says(page), /ask/i);
});

// 5. THE ANSWER GETS LOST, and the page is loaded anew
test('a booking whose answer got lost is found when the app is opened again, and another table is booked only when the guest says so', async t => {
  const app = await openApp(t), { open, net } = phone(t, app), page = await open('/');
  net.slow = method => ({ lost: method === 'POST' }); await page.book('20:00'); assert.match(says(page), /We don't know if your booking arrived/); net.slow = () => ({});
  for (let reload = 0; reload < 2; reload++) {
    const again = await open('/'); assert.match(again.mine(), /^Your booking Booked Friday 18 December, 20:00/); assert.match(says(again), ARRIVED);
    for (let tap = 0; tap < 2; tap++) { assert.equal(await again.book('20:00'), ''); assert.match(says(again), ARRIVED); assert.equal(bookings(app).length, 1); }
    if (reload) { await again.tap('form', { set: 'time', value: '21:00' }); again.part('form').requestSubmit = again.submit; await again.tap('form', { set: 'another' }); await again.settled(); }
  }
  assert.equal(bookings(app).length, 2); assert.doesNotMatch(says(await open('/')), ARRIVED);
});
/** A page that sent a booking for 20:00 on Friday and never got an answer. `arrives()` brings it to the restaurant afterwards. */
async function lostTry(t: Parameters<typeof openApp>[0]) {
  const app = await openApp(t), mine = phone(t, app), sends = mine.net, page = await mine.open('/');
  sends.fails = 'offline'; await page.book('20:00'); sends.fails = '';
  const { id, attempt } = JSON.parse(mine.kept.get('booking-try')!) as { id: string; attempt: number };
  return { app, ...mine, id, arrives: () => app.tryBook({ requestId: id, attempt, note: 'An older note' }) };
}
test('until the answer is known the browser keeps the id of the try and nothing else; after a booking, or a plain "no", not even that', async t => {
  const { app, open, kept } = await lostTry(t); assert.match(kept.get('booking-try')!, /^\{"id":"[0-9a-f]{32}","attempt":1\}$/);
  const page = await open('/'), opened = await page.book('20:00'); assert.match(opened, /^\/b\//); assert.deepEqual([...kept.values()], [JSON.stringify([opened.slice(3)])]);
  const next = await open('/'); app.block([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], '21:30'); await next.book('21:30'); assert.deepEqual([...kept.keys()], ['booking-links']);
  await next.submit(); assert.match(says(next), /Please choose one of the times/); assert.deepEqual([...kept.keys()], ['booking-links']);
});
test('a try that arrives only after the page was loaded anew is still the same booking, with what was typed last', async t => {
  const { app, open, arrives } = await lostTry(t), page = await open('/'); assert.equal(page.mine(), '');
  await page.book('20:00'); assert.equal((await arrives()).status, 201);
  assert.deepEqual(bookings(app).map(({ note, attempt }) => [note, attempt]), [['No nuts', 2]]);
});
test('the same for another table: the guest is asked, and the note on the first booking stays', async t => {
  const { app, open, arrives } = await lostTry(t), page = await open('/'); await arrives();
  await page.book('21:00'); assert.match(says(page), ARRIVED); assert.match(says(page), /Book this one as well/);
  assert.deepEqual(bookings(app).map(one => one.note), ['An older note']);
});
test('it took the last table, after the page was loaded anew: nobody was faster', async t => {
  const { app, open, arrives, net } = await lostTry(t); app.block([1, 2, 3, 4, 5, 6, 7, 8, 9], '20:00', '21:30');
  const page = await open('/'); await page.tap('form', { set: 'time', value: '20:00' }); await arrives();
  net.slow = (_, path) => ({ lost: path.endsWith('/sent') }); await page.comeBack(); assert.doesNotMatch(says(page), /faster/);
  net.slow = () => ({}); await page.comeBack(); assert.match(says(page), ARRIVED); assert.doesNotMatch(says(page), /faster/);
});
test('whoever has opened the booking that was found isn\'t asked again, and a group of 8 that got its "no" isn\'t either', async t => {
  const { app, open, arrives, kept } = await lostTry(t), { link } = (await arrives()).body;
  await open('/'); await open(`/b/${link}`); assert.deepEqual([...kept.keys()], ['booking-links']);
  const page = await open('/'); assert.doesNotMatch(says(page), /first try/); assert.match(await page.book('21:00'), /^\/b\//); assert.equal(bookings(app).length, 2);
  const eight = await app.book({ people: 8, day: '2026-12-19' }); await app.act(eight.id, 'no');
  kept.set('booking-try', JSON.stringify({ id: (app.db.prepare('SELECT request_id FROM bookings WHERE id = ?').get(eight.id) as any).request_id, attempt: 1 }));
  const last = await open('/'); assert.match(last.mine(), /we can&#39;t seat you then/); assert.doesNotMatch(says(last), /first try/); assert.equal(kept.has('booking-try'), false);
});
test('a storage that\'s blocked or spoilt stops no booking', async t => {
  const app = await openApp(t), { open, storage, kept, typed } = phone(t, app); let guests = 0;
  for (const spoilt of ['{', 'null', '7', '[]', '{"id":"x","attempt":1}', `{"id":"${'a'.repeat(32)}","attempt":-1}`]) { typed.phone = `07700 90020${guests++}`; kept.set('booking-try', spoilt); assert.match(await (await open('/')).book('20:00'), /^\/b\//, spoilt); kept.clear(); }
  storage.fails = 'blocked'; assert.match(await (await open('/')).book('18:00'), /^\/b\//);
});
test('asking for a booking by its requestId tells nothing to whoever guesses, and nothing about people at the door', async t => {
  const app = await openApp(t), wants = app.wants(), booked = (await app.send('POST', '/api/bookings', wants)).body, sent = (requestId: unknown) => app.send('POST', '/api/bookings/sent', { requestId });
  const found = await sent(wants.requestId); assert.equal(found.status, 200); assert.deepEqual(found.body, booked);
  await app.door(2); const { request_id: door } = app.db.prepare("SELECT request_id FROM bookings WHERE kind = 'door'").get() as { request_id: string };
  for (const id of ['0'.repeat(32), door]) { const no = await sent(id); assert.deepEqual([no.status, no.body.error.code, Object.keys(no.body)], [404, 'not_found', ['error']]); }
  for (const id of [undefined, '%', 7, '', [wants.requestId]]) assert.equal((await sent(id)).status, 400);
  assert.equal((await app.send('GET', '/api/bookings/sent')).status, 404); assert.equal(bookings(app)[0]!.attempt, 1);
});
