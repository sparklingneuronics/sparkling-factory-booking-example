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
import { openApp, PASSWORD, type Reply } from './app.ts';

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

// THE DATA FILE
test('a data file from before is refused with a clear sentence and left exactly as it was', t => {
  const folder = mkdtempSync(join(tmpdir(), 'rb-')), file = join(folder, 'restaurant.db'); t.after(() => rmSync(folder, { recursive: true }));
  const old = createDatabase(file); old.exec("DROP TABLE marks; INSERT INTO host (id, password) VALUES (1, 'x'); PRAGMA user_version = 2"); old.close();
  const before = readFileSync(file); assert.throws(() => openDatabase(file), /from another version of the app/); assert.ok(readFileSync(file).equals(before));
  const again = new DatabaseSync(file); assert.deepEqual({ ...again.prepare('SELECT password FROM host').get() }, { password: 'x' }); again.close();
});
