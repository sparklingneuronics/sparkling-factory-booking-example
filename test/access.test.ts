// Who may see and do what.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:http';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { TestContext } from 'node:test';
import { addressesFrom, createApp } from '../src/server.ts';
import { setPassword } from '../src/sign-in.ts';
import { at } from '../src/time.ts';
import { FRIDAY, newId, openApp, PASSWORD } from './app.ts';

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
  const app = await openApp(t), reply = await app.send('POST', '/api/host/sign-in', { password: PASSWORD }), set = String(reply.headers['set-cookie']![0]), other = await app.signIn();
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
  assert.equal((await app.send('GET', '/api/nothing')).status, 404); assert.equal((await app.send('POST', '/api/bookings')).status, 415); assert.equal((await app.send('DELETE', '/api/bookings', {})).status, 404);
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

// The same restaurant, opened with EXTRA_ADDRESSES. `call` sends exactly the Host and the Origin it's given.
async function openAt(t: TestContext, extra: string) {
  const app = await openApp(t), socketPath = `${app.socketPath}.extra`;
  const server = createApp({ db: app.db, clock: { ms: () => at(FRIDAY, '12:00') * 60_000, pretend: false }, port: 8509, addresses: addressesFrom(extra, 8509) });
  server.listen(socketPath); await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const call = (host: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => new Promise<{ status: number; cookie: string; text: string; body: any }>((done, fail) => {
    const req = request({ socketPath, method, path, agent: false, headers: { host, ...(body ? { 'content-type': 'application/json' } : {}), ...headers } }, res => {
      let text = ''; res.setEncoding('utf8').on('data', part => { text += part; }).on('end', () => done({ status: res.statusCode!, cookie: String(res.headers['set-cookie'] ?? ''), text, body: /json/.test(String(res.headers['content-type'])) ? JSON.parse(text) : null }));
    }).on('error', fail);
    req.end(body ? JSON.stringify(body) : undefined);
  });
  return { app, call, socketPath };
}
const EXTRA = 'https://tables.example.com, http://192.168.1.20:8500,https://Other.example.com:8443/';

test('at an address named in EXTRA_ADDRESSES a guest can book, and the host can sign in and act; localhost works as before', async t => {
  const { app, call } = await openAt(t, EXTRA);
  for (const [host, origin, secure, day] of [['tables.example.com', 'https://tables.example.com', true, '2026-12-18'], ['TABLES.example.com:443', 'https://tables.example.com', true, '2026-12-19'], ['192.168.1.20:8500', 'http://192.168.1.20:8500', false, '2026-12-20'], ['other.example.com:8443', 'https://other.example.com:8443', true, '2026-12-22'], ['localhost:8509', 'http://localhost:8509', false, '2026-12-23'], ['127.0.0.1:8509', 'http://127.0.0.1:8509', false, '2026-12-24']] as const) {
    const from = { origin, 'sec-fetch-site': 'same-origin' };
    const booked = await call(host, 'POST', '/api/bookings', app.wants({ people: 8, day }), from); assert.equal(booked.status, 201, host);
    assert.equal(booked.body.page, `/b/${booked.body.link}`, 'a link without an address, so it stays at this one'); assert.equal((await call(host, 'GET', booked.body.page)).status, 200);
    const signedIn = await call(host, 'POST', '/api/host/sign-in', { password: PASSWORD }, from); assert.equal(signedIn.status, 200, host);
    assert.equal(/; Secure$/.test(signedIn.cookie), secure, host); assert.match(signedIn.cookie, /^host_8509=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=50400/);
    const cookie = signedIn.cookie.split(';')[0]!, { id } = app.db.prepare('SELECT id FROM bookings WHERE link = ?').get(booked.body.link) as { id: number };
    assert.equal((await call(host, 'GET', '/host', undefined, { cookie })).status, 200);
    assert.equal((await call(host, 'POST', `/api/host/bookings/${id}/yes`, {}, { ...from, cookie })).status, 200, host);
    assert.equal(/; Secure$/.test((await call(host, 'POST', '/api/host/sign-out', {}, { ...from, cookie })).cookie), secure);
    assert.equal((await call(host, 'GET', '/api/host/evening', undefined, { cookie })).status, 401);
  }
});
test('every address that isn\'t named stays refused, whatever it looks like and whatever a proxy says', async t => {
  const { call, socketPath } = await openAt(t, EXTRA);
  for (const host of ['evil-tables.example.com', 'tables.example.com.evil.example', 'a.tables.example.com', 'example.com', 'tables.example.com.', 'tables.example.com:8509', 'tables.example.com:80', 'tables.example.com:8443', 'https://tables.example.com', 'tables.example.com, localhost:8509', 'tables.example.com@evil.example', '192.168.1.20', '192.168.1.20:80', '192.168.1.21:8500', 'other.example.com', 'other.example.com:443', 'localhost', 'localhost:8500', 'constructor', '']) {
    for (const path of ['/', '/host/sign-in', '/api/times?people=2']) {
      const reply = await call(host, 'GET', path, undefined, { 'x-forwarded-host': 'tables.example.com', 'x-forwarded-proto': 'https', forwarded: 'host=tables.example.com;proto=https' });
      assert.deepEqual([reply.status, reply.body?.error.code], [403, 'other_host'], `${host} ${path}`);
    }
  }
  for (const [version, status] of [['1.0', 403], ['1.1', 400]] as const) {                                             // no Host at all
    const socket = connect(socketPath); let text = ''; socket.setEncoding('utf8').on('data', part => { text += part; });
    socket.write(`GET /api/times?people=2 HTTP/${version}\r\nX-Forwarded-Host: tables.example.com\r\nConnection: close\r\n\r\n`); await once(socket, 'close');
    assert.match(text, new RegExp(`^HTTP/1\\.1 ${status} `)); assert.ok(!text.includes('"days"'));
  }
  const without = await openAt(t, ''); assert.equal((await without.call('tables.example.com', 'GET', '/')).status, 403); assert.equal((await without.call('localhost:8509', 'GET', '/')).status, 200);
});
test('a change must come from the very address it was opened at: no other site, no other scheme or port, no other address of ours', async t => {
  const { app, call } = await openAt(t, EXTRA), sites = ['https://tables.example.com', 'http://192.168.1.20:8500', 'http://localhost:8509', 'http://127.0.0.1:8509', 'https://other.example.com:8443'];
  const strangers = ['http://tables.example.com', 'https://tables.example.com:8443', 'https://evil-tables.example.com', 'https://tables.example.com.evil.example', 'https://192.168.1.20:8500', 'https://localhost:8509', 'https://evil.example', 'null', ''];
  for (const site of sites) {
    const host = site.split('//')[1]!;
    for (const origin of [...strangers, ...sites.filter(other => other !== site)]) for (const [path, body] of [['/api/bookings', app.wants()], ['/api/host/sign-in', { password: PASSWORD }]] as const) {
      const reply = await call(host, 'POST', path, body, { origin, 'x-forwarded-proto': 'http', 'x-forwarded-host': origin.split('//')[1] ?? '' });
      assert.deepEqual([reply.status, reply.body.error.code, reply.cookie], [403, 'other_site', ''], `${origin} to ${site}`);
    }
    for (const from of ['cross-site', 'same-site', 'none']) assert.equal((await call(host, 'POST', '/api/bookings', app.wants(), { origin: site, 'sec-fetch-site': from })).status, 403);
  }
  assert.equal((app.db.prepare('SELECT count(*) AS many FROM bookings').get() as { many: number }).many, 0);
});
test('EXTRA_ADDRESSES that can\'t be understood stop the start with a clear sentence, which doesn\'t repeat what was typed', () => {
  const start = (value: string) => { const { status, stdout, stderr } = spawnSync(process.execPath, ['src/main.ts'], { cwd: fileURLToPath(new URL('..', import.meta.url)), env: { ...process.env, PORT: '8509', EXTRA_ADDRESSES: value }, encoding: 'utf8', timeout: 20_000 }); return { status, out: stdout + stderr }; };
  const one = start('https://tables.example.com,https://me:hidden@tables.example.com');
  assert.equal(one.status, 1); assert.match(one.out, /^EXTRA_ADDRESSES: address number 2 can't be used\. Write full addresses[^\n]*\n$/); assert.ok(!one.out.includes('hidden'));
  for (const wrong of ['tables.example.com', '*', 'https://*.example.com', 'https://%2a.example.com', 'https://.example.com', 'ftp://tables.example.com', 'https:tables.example.com', 'https://', 'https://tables.example.com/host', 'https://tables.example.com?x', 'https://tables.example.com/#x', 'https://tables.example.com:99999', 'https://tables.example.com:x', 'https://tables example.com', 'https://a.example https://b.example', 'https://a.example;https://b.example', 'https://a.example,', ',', 'https://tables.example.com\\x'])
    assert.throws(() => addressesFrom(wrong, 8509), /^Error: EXTRA_ADDRESSES: address number \d can't be used/, wrong);
  for (const both of ['https://a.example,http://a.example', 'https://a.example,http://a.example:443', 'https://localhost:8509']) assert.throws(() => addressesFrom(both, 8509), /can't be used together/, both);
  for (const none of [undefined, '', ' ']) assert.deepEqual([...addressesFrom(none, 8509)], [['localhost:8509', 'http://localhost:8509'], ['127.0.0.1:8509', 'http://127.0.0.1:8509']]);
  assert.deepEqual(new Set(addressesFrom('https://a.example,HTTPS://A.example:443/,http://localhost:8509,http://[::1]:8500', 8509).values()), new Set(['http://localhost:8509', 'http://127.0.0.1:8509', 'https://a.example', 'http://[::1]:8500']));
});
