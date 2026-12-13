// Who may see and do what.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setPassword } from '../src/sign-in.ts';
import { newId, openApp, PASSWORD } from './app.ts';

test('a guest\'s link is long, random and shows that booking only, without table numbers or anything about others', async t => {
  const app = await openApp(t), maya = await app.book({ note: 'No nuts' }), ivan = await app.book({ name: 'Ivan Petrov', phone: '07700 900387', people: 7 });
  assert.match(maya.link, /^[\w-]{32}$/); assert.notEqual(maya.link, ivan.link);                     // 24 random bytes: 192 bits
  const { text, body } = await app.send('GET', `/api/bookings/${maya.link}`);
  assert.ok(!/Ivan|900387/.test(text)); assert.ok(!text.includes(ivan.link));
  assert.deepEqual(Object.keys(body.booking).filter(key => /table|id$/i.test(key)), ['twoTables']);
  assert.equal(body.booking.note, 'No nuts');
});
test('wrong links: the same plain 404, whatever is wrong, for reading, cancelling and being late', async t => {
  const app = await openApp(t), { link, id } = await app.book();
  for (const wrong of [link.slice(0, -1) + (link.endsWith('A') ? 'B' : 'A'), link.slice(0, 31), link.toUpperCase(), String(id), '%27%20OR%201=1', 'x'.repeat(32), '%00']) {
    const read = await app.send('GET', `/api/bookings/${wrong}`);
    assert.deepEqual([read.status, read.body.error.code], [404, 'not_found'], wrong);
    assert.equal((await app.send('POST', `/api/bookings/${wrong}/cancel`, {})).status, 404); assert.equal((await app.send('POST', `/api/bookings/${wrong}/late`, { minutes: 10 })).status, 404);
  }
  assert.equal((await app.guest(link)).state, 'booked');
});
test('free times say free or not, and nothing else: no names, no tables, no numbers', async t => {
  const app = await openApp(t); await app.book({ name: 'Maya Lindgren' });
  const { text, body } = await app.send('GET', '/api/times?people=2');
  assert.ok(!/Maya|900142/.test(text));
  for (const day of body.days) for (const time of day.times) assert.deepEqual(Object.entries(time).map(([key, value]) => `${key} ${typeof value}`), ['time string', 'any boolean', 'window boolean', 'heldUntil string', 'yoursUntil string']);
  for (const people of ['', '0', 'x', '2;3', '-1', '1.5']) assert.equal((await app.send('GET', `/api/times?people=${people}`)).status, 400, people);
});

const HOST_CALLS: [string, string][] = [['GET', 'evening'], ['POST', 'door'], ...['arrived', 'keep', 'give', 'undo', 'here', 'seat', 'remove', 'left', 'move', 'yes', 'no'].map(action => ['POST', `bookings/1/${action}`] as [string, string]), ['GET', 'something'], ['POST', 'bookings/1/x']];
test('every host call needs the session: without one, with a made-up one, with a guest\'s link, after signing out, after its time', async t => {
  const app = await openApp(t), { link, id } = await app.book({ people: 8 }), cookie = await app.signIn(), [name, token] = cookie.split('=') as [string, string];
  const refused = async (cookies: string, why: string) => { for (const [method, path] of HOST_CALLS) {
    const reply = await app.send(method, `/api/host/${path}`, method === 'POST' ? { requestId: newId(), name: 'X', people: 2 } : undefined, cookies ? { cookie: cookies } : {});
    assert.deepEqual([reply.status, reply.body.error.code, Object.keys(reply.body)], [401, 'sign_in', ['error']], `${why}: ${method} ${path}`);
  } };
  await refused('', 'no cookie'); await refused(`${name}=${'A'.repeat(43)}`, 'made up'); await refused(`${name}=${link}`, "a guest's link"); await refused(`host_1=${token}`, 'another copy of the app');
  assert.equal((await app.guest(link)).state, 'asked'); assert.deepEqual(app.history(id), ['asked']);
  assert.equal((await app.send('GET', '/api/host/evening', undefined, { cookie: `a=b; ${cookie}; c=d` })).status, 200);
  assert.equal((await app.send('POST', '/api/host/sign-out', {}, { cookie })).status, 200);
  await refused(cookie, 'signed out');
  const again = await app.signIn(); app.waitReal(14 * 60 + 1); await refused(again, 'too old');
});
test('the cookie: random, HttpOnly, SameSite; the data file keeps neither it nor the password', async t => {
  const app = await openApp(t), reply = await app.send('POST', '/api/host/sign-in', { password: PASSWORD }), set = String(reply.headers['set-cookie']), other = await app.signIn();
  assert.match(set, /^host_8509=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=50400$/); assert.notEqual(set.split(';')[0], other);
  const stored = JSON.stringify([app.db.prepare('SELECT * FROM host').all(), app.db.prepare('SELECT * FROM sessions').all()]);
  assert.ok(!stored.includes(PASSWORD)); assert.ok(!stored.includes(other.split('=')[1]!));
  assert.ok(!reply.text.includes(set.split(/[=;]/)[1]!));
  await setPassword(app.db, PASSWORD); const a = app.db.prepare('SELECT password FROM host').get() as { password: string };
  assert.match(a.password, /^scrypt\$131072\$/, 'the real cost');
  await setPassword(app.db, PASSWORD); assert.notEqual((app.db.prepare('SELECT password FROM host').get() as { password: string }).password, a.password, 'a new salt each time');
  assert.equal((await app.send('GET', '/api/host/evening', undefined, { cookie: other })).status, 401, 'a new password ends all sessions');
  await assert.rejects(setPassword(app.db, 'short'));
});
test('after five wrong passwords in five minutes nobody gets in, not even when they all come at once', async t => {
  const app = await openApp(t), attempt = (password: unknown) => app.send('POST', '/api/host/sign-in', { password });
  const many = await Promise.all(Array.from({ length: 30 }, (_, i) => attempt(`wrong ${i}`)));
  assert.deepEqual([many.filter(one => one.status === 401).length, many.filter(one => one.status === 429).length], [5, 25]);
  const right = await attempt(PASSWORD);
  assert.deepEqual([right.status, right.body.error.code, right.headers['set-cookie']], [429, 'too_many_tries', undefined]); assert.ok(right.body.error.seconds > 200);
  app.waitReal(5.1); assert.equal((await attempt(PASSWORD)).status, 200);
  for (let i = 0; i < 4; i++) assert.equal((await attempt('wrong')).status, 401);
  assert.equal((await attempt(PASSWORD)).status, 200); for (let i = 0; i < 4; i++) assert.equal((await attempt('wrong')).status, 401, 'the right one starts the count again');
  for (const wrong of ['', null, 5, { a: 1 }]) assert.equal((await attempt(wrong)).status, 400);
});

test('other sites can\'t act for the host or for a guest', async t => {
  const app = await openApp(t), { id, link } = await app.book({ people: 8 }), cookie = await app.signIn();
  const act = (headers: Record<string, string>, body: unknown = {}) => app.send('POST', `/api/host/bookings/${id}/yes`, body, { cookie, ...headers });
  for (const origin of ['https://evil.example', 'http://localhost:5173', 'http://127.0.0.1:8509', 'null']) assert.deepEqual([(await act({ origin })).status, (await act({ origin })).body.error.code], [403, 'other_site'], origin);
  assert.equal((await act({ 'sec-fetch-site': 'cross-site' })).status, 403); assert.equal((await act({ 'sec-fetch-site': 'same-site' })).status, 403);
  assert.equal((await act({ 'content-type': 'text/plain' }, '{}')).status, 415); assert.equal((await act({ 'content-type': 'application/x-www-form-urlencoded' }, 'a=b')).status, 415);
  assert.equal((await act({ host: 'evil.example:8509' })).status, 403);
  assert.equal((await app.send('POST', `/api/bookings/${link}/cancel`, {}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await app.send('POST', '/api/host/sign-in', { password: PASSWORD }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await app.send('GET', `/api/host/bookings/${id}/yes`, undefined, { cookie })).status, 404, 'looking never changes anything');
  assert.equal((await app.guest(link)).state, 'asked');
  assert.equal((await act({ origin: 'http://localhost:8509', 'sec-fetch-site': 'same-origin' })).status, 200);
});
test('broken requests get a short answer that repeats nothing', async t => {
  const app = await openApp(t), post = (body: string) => app.send('POST', '/api/bookings', body);
  for (const body of ['{"name":"Maya Lindgren', '[]', '"Maya"', 'null', '5']) { const reply = await post(body); assert.deepEqual([reply.status, reply.body.error.code, reply.text.includes('Maya')], [400, 'bad_json', false]); }
  assert.equal((await post('')).status, 400);
  assert.equal((await post(JSON.stringify({ note: 'x'.repeat(20_000) }))).status, 413);
  assert.equal((await app.send('GET', '/api/nothing')).status, 404); assert.equal((await app.send('DELETE', '/api/bookings')).status, 415); assert.equal((await app.send('DELETE', '/api/bookings', {})).status, 404);
});
test('nothing personal in the log or in the answer when something breaks', async t => {
  const app = await openApp(t), { link } = await app.book({ name: 'Maya Lindgren', note: 'No nuts' });
  app.db.exec("CREATE TRIGGER broken BEFORE INSERT ON bookings BEGIN SELECT RAISE(ABORT, 'Maya Lindgren 07700 900142'); END; DROP TABLE history");
  const replies = [await app.tryBook({ note: 'No nuts' }), await app.send('POST', `/api/bookings/${link}/cancel`, {})];
  for (const reply of replies) assert.deepEqual([reply.status, reply.body], [500, { error: { code: 'broken', message: 'Something went wrong. Please try again.' } }]);
  assert.equal(app.logs.length, 2); assert.match(app.logs[0]!, /rules\.ts/);
  assert.ok(!app.logs.some(line => /Maya|900142|nuts/.test(line) || line.includes(link)));
});
test('what people type arrives as typed, as data: the screens escape it', async t => {
  const app = await openApp(t), name = '<img src=x onerror=alert(1)>', note = '"><script>alert(2)</script>\nsecond line\u0007', { link, id } = await app.book({ name, note });
  assert.equal((await app.guest(link)).name, name); assert.equal((await app.seen(id)).note, '"><script>alert(2)</script>\nsecond line');
  const reply = await app.send('GET', `/api/bookings/${link}`);
  assert.match(String(reply.headers['content-type']), /application\/json/); assert.equal(reply.headers['x-content-type-options'], 'nosniff'); assert.equal(reply.headers['cache-control'], 'no-store');
});

test('pages: only our own files, with a strict policy, and the host\'s page only after signing in', async t => {
  const app = await openApp(t), cookie = await app.signIn(), page = (path: string, headers = {}) => app.send('GET', path, undefined, headers);
  for (const path of ['/', `/b/${'x'.repeat(32)}`, '/host/sign-in']) { const reply = await page(path); assert.equal(reply.status, 200, path); assert.match(String(reply.headers['content-security-policy']), /script-src 'self'; /); assert.equal(reply.headers['x-frame-options'], 'DENY'); }
  assert.deepEqual([(await page('/host')).status, (await page('/host')).headers.location], [303, '/host/sign-in']);
  assert.equal((await page('/host', { cookie })).status, 200); assert.equal((await page('/host/sign-in', { cookie })).headers.location, '/host');
  for (const path of ['/shared/look.css', '/shared/api.js', '/shared/html.js']) assert.equal((await page(path)).status, 200, path);
  for (const path of ['/shared/../../package.json', '/guest/%2e%2e/%2e%2e/package.json', '/guest/..%2f..%2fpackage.json', '/host/index.html', '/data/restaurant.db', '/src/server.ts', '/shared/', '//evil.example/', '/shared/tsconfig.json']) assert.equal((await page(path)).status, 404, path);
});
