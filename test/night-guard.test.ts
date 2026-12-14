// Strangers can't keep the host out, and one person can't fill the week.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase, openDatabase } from '../src/database.ts';
import { addressesFrom, createApp } from '../src/server.ts';
import { setPassword } from '../src/sign-in.ts';
import { plainPhone } from '../src/rules.ts';
import { openApp, PASSWORD, type App, type Reply } from './app.ts';
import { phone } from './phone.ts';

// GUARD-1: THE SIGN-IN
const cookies = (reply: Reply) => [reply.headers['set-cookie'] ?? []].flat();
const markIn = (reply: Reply) => cookies(reply).find(one => one.startsWith('known_8509='))?.split(';')[0] ?? '';
async function signInPage(t: TestContext) {
  const app = await openApp(t), tries = (password: unknown, cookie = '', headers = {}) => app.send('POST', '/api/host/sign-in', { password }, { ...(cookie ? { cookie } : {}), ...headers });
  const useUp = async (cookie = '') => { for (let i = 0; i < 5; i++) assert.equal((await tries('wrong', cookie)).status, 401); assert.equal((await tries('wrong', cookie)).status, 429); };
  return { app, tries, useUp, marked: async () => markIn(await tries(PASSWORD)) };
}

test('strangers\' wrong passwords never block a browser where the host has signed in before; everybody else waits', async t => {
  const { app, tries, useUp, marked } = await signInPage(t), laptop = await marked(); assert.match(laptop, /^known_8509=[\w-]{43}$/);
  for (let round = 0; round < 3; round++) {
    await useUp(); const stranger = await tries(PASSWORD); assert.deepEqual([stranger.status, markIn(stranger)], [429, '']);
    const host = await tries(PASSWORD, laptop); assert.equal(host.status, 200); assert.equal((await app.send('GET', '/api/host/evening', undefined, { cookie: cookies(host)[0]!.split(';')[0]! })).status, 200);
    assert.equal((await tries(PASSWORD)).status, 429, 'the host\'s own sign-in doesn\'t give strangers new tries');
    app.waitReal(5.1);
  }
});
test('a marked browser\'s own wrong passwords are limited too, also all at once, and count for nobody else', async t => {
  const { app, tries, useUp, marked } = await signInPage(t), laptop = await marked(), tablet = await marked(); assert.notEqual(laptop, tablet);
  const many = await Promise.all(Array.from({ length: 30 }, (_, i) => tries(`wrong ${i}`, laptop))); assert.deepEqual([401, 429].map(status => many.filter(one => one.status === status).length), [5, 25]);
  const right = await tries(PASSWORD, laptop); assert.deepEqual([right.status, right.body.error.code], [429, 'too_many_tries']); assert.ok(right.body.error.seconds > 200);
  assert.equal((await tries(PASSWORD, tablet)).status, 200); assert.equal((await tries(PASSWORD)).status, 200);
  app.waitReal(5.1); assert.equal((await tries(PASSWORD, laptop)).status, 200);
  for (let i = 0; i < 4; i++) assert.equal((await tries('wrong', laptop)).status, 401);
  assert.equal((await tries(PASSWORD, laptop)).status, 200); await useUp(laptop);
});
test('a mark that\'s made up, changed, too old or from another copy of the app is the same as none', async t => {
  const { app, tries, useUp, marked } = await signInPage(t), laptop = await marked(), value = laptop.split('=')[1]!;
  const none = [`known_8509=${'A'.repeat(43)}`, `known_8509=${value.slice(0, 42)}${value.endsWith('A') ? 'E' : 'A'}`, `known_8509=${value.slice(1)}`, `known_8509=${value}A`, `known_8500=${value}`, `host_8509=${value}`, 'known_8509='];
  await useUp(none[0]); for (const cookie of none) assert.equal((await tries(PASSWORD, cookie)).status, 429, cookie);
  assert.equal((await tries(PASSWORD, laptop, { 'x-forwarded-for': '203.0.113.9' })).status, 200); assert.equal((await tries(PASSWORD, '', { 'x-forwarded-for': '203.0.113.9', 'x-real-ip': '203.0.113.9', forwarded: 'for=203.0.113.9' })).status, 429);
  app.waitReal(89 * 24 * 60); await useUp(); assert.equal((await tries(PASSWORD, laptop)).status, 200, 'each sign-in makes it last longer');
  app.waitReal(89 * 24 * 60); await useUp(); assert.equal((await tries(PASSWORD, laptop)).status, 200);
  app.waitReal(90 * 24 * 60 + 1); await useUp(); assert.equal((await tries(PASSWORD, laptop)).status, 429);
  app.waitReal(5.1); const fresh = markIn(await tries(PASSWORD, laptop)); assert.match(fresh, /^known_8509=[\w-]{43}$/); assert.notEqual(fresh, laptop);
});
test('the mark alone opens nothing, stays after signing out, and is kept on the server only as a hash, until there\'s a new password', async t => {
  const { app, tries, useUp } = await signInPage(t), reply = await tries(PASSWORD), [session, mark] = cookies(reply) as [string, string], laptop = markIn(reply), value = laptop.split('=')[1]!;
  assert.equal(cookies(reply).length, 2); assert.match(session, /^host_8509=/);
  assert.match(mark, /^known_8509=[\w-]{43}; Path=\/api\/host\/sign-in; HttpOnly; SameSite=Strict; Max-Age=7776000$/); assert.ok(!reply.text.includes(value));
  for (const cookie of [laptop, `host_8509=${value}`]) assert.equal((await app.send('GET', '/api/host/evening', undefined, { cookie })).status, 401);
  assert.equal((await tries('', laptop)).status, 400); assert.equal((await tries('wrong', laptop)).status, 401);
  const out = await app.send('POST', '/api/host/sign-out', {}, { cookie: `${session.split(';')[0]}; ${laptop}` }); assert.deepEqual(cookies(out).map(one => one.split('=')[0]), ['host_8509']);
  await useUp(); assert.equal((await tries(PASSWORD, laptop)).status, 200);
  for (const { name } of app.db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all() as { name: string }[]) assert.ok(!JSON.stringify(app.db.prepare(`SELECT * FROM ${name}`).all()).includes(value), name);
  await setPassword(app.db, PASSWORD, 2 ** 10); assert.equal((await tries(PASSWORD, laptop)).status, 429, 'whoever knew the old password has no tries of their own');
});

test('at an https address the mark is Secure like the session, and it works there and at localhost', async t => {
  const app = await openApp(t), socketPath = `${app.socketPath}.extra`, server = createApp({ db: app.db, clock: { ms: () => Date.now(), pretend: false }, port: 8509, addresses: addressesFrom('https://tables.example.com', 8509) });
  server.listen(socketPath); await once(server, 'listening'); t.after(() => { server.close(); server.closeAllConnections(); });
  const tries = (host: string, password: string, cookie = '') => new Promise<{ status: number; set: string[] }>((done, fail) => {
    request({ socketPath, method: 'POST', path: '/api/host/sign-in', agent: false, headers: { host, origin: host.startsWith('localhost') ? `http://${host}` : `https://${host}`, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) } }, res => { res.resume().on('end', () => done({ status: res.statusCode!, set: res.headers['set-cookie'] ?? [] })); }).on('error', fail).end(JSON.stringify({ password }));
  });
  const laptops: [string, string][] = [];
  for (const [host, secure] of [['tables.example.com', true], ['localhost:8509', false]] as const) {
    const { set } = await tries(host, PASSWORD); assert.deepEqual(set.map(one => /; Secure$/.test(one)), [secure, secure], host); laptops.push([host, set[1]!.split(';')[0]!]);
  }
  for (let i = 0; i < 5; i++) assert.equal((await tries('tables.example.com', 'wrong')).status, 401);
  for (const [host, mark] of laptops) assert.deepEqual([(await tries(host, PASSWORD)).status, (await tries(host, PASSWORD, mark)).status], [429, 200], host);
});

// GUARD-2: HOW MANY TABLES FOR ONE PHONE NUMBER
const MAYA = '07700 900142', many = (app: App) => (app.db.prepare("SELECT count(*) AS n FROM bookings WHERE kind = 'guest'").get() as { n: number }).n;
const days = ['2026-12-19', '2026-12-20', '2026-12-22', '2026-12-23', '2026-12-24'];
/** Books for one number on other days, and answers with the status or the refusal's code. */
const booksFor = (app: App) => async (more: object = {}) => { const { status, body } = await app.tryBook({ phone: MAYA, ...more }); return body.error?.code ?? status; };

test('the fourth coming booking of one phone number is refused, with the number to call, and nothing about the three', async t => {
  const app = await openApp(t), book = booksFor(app);
  for (const day of days.slice(0, 3)) assert.equal(await book({ day }), 201);
  const { status, body, text } = await app.tryBook({ phone: MAYA, name: 'Somebody Else', day: days[3] });
  assert.deepEqual([status, body], [409, { error: { code: 'call_for_more', message: body.error.message, phone: '020 7946 0100' } }]); assert.match(body.error.message, /For more tables/);
  assert.doesNotMatch(text, /Maya|900142|\b3\b|three|already|2026|December/i); assert.equal(many(app), 3);
  assert.equal(await book({ phone: '07700 900143', day: days[3] }), 201, 'another number');
});
test('one unanswered group of 8 for one number; after the yes another one can be asked, and the refusal says the same as for a fourth booking', async t => {
  const app = await openApp(t), book = booksFor(app), first = await app.book({ phone: MAYA, people: 8 });
  const no = await app.tryBook({ phone: MAYA, people: 8, day: days[0] }); assert.equal(no.body.error.code, 'call_for_more');
  assert.equal(await book({ day: days[0] }), 201, 'a small table is possible'); await app.act(first.id, 'yes');
  assert.equal(await book({ people: 8, day: days[1] }), 201); assert.deepEqual((await app.tryBook({ phone: MAYA, day: days[2] })).body, no.body);
});
test('the same number written differently is the same number; other numbers aren\'t', async t => {
  for (const phone of ['07700900142', '(07700) 900-142', '+44 7700 900142', '+44 (0)7700 900142', '+44 ( 0 ) 7700.900.142', '0044 7700 900142', '0044 (0)7700 900142', '+44 07700 900142', '44 7700 900142', '7700 900142', '(0)7700 900142'])
    assert.equal(plainPhone(phone), plainPhone(MAYA), phone);
  const others = [MAYA, '07700 900143', '07700 9001422', '+49 7700 900142', '+1 7700 900142', '+33 (0)7 70 09 00 14', '020 7946 0100', '+39 06 6982', '+39 6 6982', '0441 234 567', '123456'];
  assert.equal(new Set(others.map(plainPhone)).size, others.length); assert.equal(plainPhone('+49 (0)170 1234567'), plainPhone('0049 170 1234567'));
  const app = await openApp(t), book = booksFor(app);
  for (const [i, phone] of [MAYA, '+44 (0)7700 900142', '0044 7700-900142'].entries()) assert.equal(await book({ phone, day: days[i] }), 201);
  assert.equal(await book({ phone: '(07700) 900 142', day: days[3] }), 'call_for_more');
});
test('what is cancelled, declined, given away, over, or here already doesn\'t count; late guests and those the host keeps a table for do', async t => {
  const app = await openApp(t), book = booksFor(app), tonight = async (time: string, people = 2) => app.book({ phone: MAYA, time, people });
  const [comes, late] = [await tonight('18:00'), await tonight('18:30')], third = await app.book({ phone: MAYA, day: days[0] }); assert.equal(await book(), 'call_for_more');
  await app.send('POST', `/api/bookings/${third.link}/cancel`, {}); const eight = await app.book({ phone: MAYA, people: 8, day: days[0] }); assert.equal(await book(), 'call_for_more');
  await app.act(eight.id, 'no'); assert.equal(await book({ day: days[1] }), 201); assert.equal(await book({ day: days[2] }), 'call_for_more');
  app.setTime('18:01'); await app.act(comes.id, 'arrived'); assert.equal(await book({ day: days[2] }), 201, 'they sit there');
  app.setTime('18:46'); assert.equal((await app.guest(late.link)).state, 'decide'); assert.equal(await book({ day: days[3] }), 'call_for_more'); await app.act(late.id, 'keep'); assert.equal(await book({ day: days[3] }), 'call_for_more');
  app.setTime('20:00'); assert.equal(await book({ day: days[3] }), 201, 'their time is over, and nobody came'); assert.equal(await book({ day: days[4] }), 'call_for_more');
  app.setTime('12:00', days[2]); assert.equal(await book({ day: days[4] }), 201, 'the 20th is past'); assert.equal(await book({ day: days[4], time: '18:00' }), 'call_for_more', 'today\'s still counts');
  app.setTime('21:30', days[2]); assert.equal(await book({ day: days[4], time: '18:00' }), 201);
  const given = await openApp(t), again = booksFor(given), one = await given.book({ phone: MAYA }); for (const day of days.slice(0, 2)) await again({ day });
  given.setTime('20:15'); assert.equal(await again({ day: days[2] }), 'call_for_more'); await given.act(one.id, 'give'); assert.equal(await again({ day: days[2] }), 201);
});
test('the same form sent again is never refused by it: a double tap, a lost answer, a changed note', async t => {
  const app = await openApp(t), book = booksFor(app); for (const day of days.slice(0, 2)) await book({ day });
  const third = app.wants({ phone: MAYA, day: days[2] }), send = (more: object = {}) => app.send('POST', '/api/bookings', { ...third, ...more });
  const taps = await Promise.all([send(), send(), send()]); assert.deepEqual(new Set(taps.map(one => `${one.status} ${one.body.link}`)).size, 1); assert.equal(taps[0]!.status, 201);
  for (const more of [{}, { note: 'No nuts' }, { attempt: 2, note: 'No nuts at all', name: 'Maya Lindgren-Roy' }]) assert.equal((await send(more)).status, 201);
  assert.equal((await app.guest(taps[0]!.body.link)).note, 'No nuts at all'); assert.equal(many(app), 3); assert.equal(await book({ day: days[3] }), 'call_for_more');
});
test('40 tries in the same moment for one number: three bookings; and a full time is full, whoever asks', async t => {
  const app = await openApp(t), book = booksFor(app), all = await Promise.all(Array.from({ length: 40 }, (_, i) => book({ day: days[i % 5], time: i % 2 ? '18:00' : '20:00', people: 1 + i % 7 })));
  assert.deepEqual([201, 'call_for_more'].map(what => all.filter(one => one === what).length), [3, 37]);
  app.block([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]); assert.deepEqual([await book(), await book({ phone: '07700 900143' })], ['full', 'full']);
});
test('people at the door aren\'t counted', async t => {
  const app = await openApp(t); app.setTime('18:00'); for (let i = 0; i < 5; i++) await app.act(await app.door(2), 'seat');
  assert.equal((await app.evening()).sums.seated, 10);
});
test('on the page: the guest is asked kindly to call, with the number as a link, and can still take another number\'s table', async t => {
  const app = await openApp(t), { open, typed } = phone(t, app), book = booksFor(app); for (const day of days.slice(0, 3)) await book({ day });
  const page = await open('/'); assert.equal(await page.book('20:00'), ''); t.mock.timers.tick(200);
  assert.match(page.words('summary'), /For more tables.* Please call us on 020 7946 0100 \./); assert.match(page.part('summary').innerHTML, /href="tel:02079460100"/); assert.match(page.part('said').textContent, /For more tables/);
  assert.equal(many(app), 3); assert.equal(page.part('book').textContent, 'Book table');
  typed.phone = '07700 900143'; await page.submit(); assert.match(page.place.href, /^\/b\//);
});

// A LOST ANSWER, AND THE DAY IS OVER
const says = (page: any) => `${page.words('choices')} ${page.words('summary')}` as string;
for (const arrived of [true, false]) test(`a form left open past midnight after a lost answer goes on: it says that the day is over, and nothing is booked twice (${arrived ? 'it had arrived' : 'it had not'})`, async t => {
  const app = await openApp(t), { open, net } = phone(t, app), page = await open('/'); app.setTime('21:00');
  if (arrived) net.slow = method => ({ lost: method === 'POST' }); else net.fails = 'offline';
  await page.book('21:30'); assert.match(says(page), /We don't know if your booking arrived/); net.slow = () => ({}); net.fails = '';
  await page.comeBack(); assert.match(says(page), /We don't know if your booking arrived/); assert.doesNotMatch(says(page), /can't be booked any more/, 'the same day: nothing changes');
  app.setTime('00:01', '2026-12-19'); for (let i = 0; i < 3; i++) await page.comeBack();
  assert.match(says(page), /Saturday 19 December/); assert.match(says(page), /Friday 18 December can't be booked any more\. Please choose another day\./); assert.doesNotMatch(says(page), /again in a moment/);
  assert.equal(many(app), arrived ? 1 : 0); assert.equal(page.part('book').textContent, 'Book table');
  const next = await page.book('20:00'); assert.equal(many(app), 1);
  if (arrived) { assert.equal(next, ''); assert.match(says(page), /Your first try did arrive: Friday 18 December, 21:30, 2 people\./); } else assert.match(next, /^\/b\//);
});
test('a new page that can\'t ask yet whether an earlier try arrived shows the free times all the same', async t => {
  const app = await openApp(t), { open, net } = phone(t, app); const first = await open('/'); net.fails = 'offline'; await first.book('20:00'); net.fails = '';
  net.slow = (_, path) => ({ lost: path.endsWith('/sent') }); const page = await open('/');
  assert.match(says(page), /Friday 18 December/); assert.match(says(page), /21:30/); assert.equal(page.part('details').hidden, false);
  await page.comeBack(); net.slow = () => ({}); await page.comeBack(); assert.match(await page.book('20:00'), /^\/b\//); assert.equal(many(app), 1);
});

// THE DATA FILE
test('a data file of a version that isn\'t known is refused with a clear sentence and left exactly as it was', t => {
  const folder = mkdtempSync(join(tmpdir(), 'rb-')), file = join(folder, 'restaurant.db'); t.after(() => rmSync(folder, { recursive: true }));
  const old = createDatabase(file); old.exec("DROP TABLE marks; INSERT INTO host (id, password) VALUES (1, 'x'); PRAGMA user_version = 1"); old.close();
  const before = readFileSync(file); assert.throws(() => openDatabase(file), /has version 1, and this app needs version 3/); assert.ok(readFileSync(file).equals(before));
  const again = new DatabaseSync(file); assert.deepEqual({ ...again.prepare('SELECT password FROM host').get() }, { password: 'x' }); again.close();
});
