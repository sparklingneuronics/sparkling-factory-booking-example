// Faults that an independent review found, each with the steps that showed it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase, openDatabase } from '../src/database.ts';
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

// 4. SIGNED OUT WHILE THE REQUEST WAS STILL ARRIVING
test('a host request whose body arrives after signing out does nothing and tells nothing', async t => {
  const app = await openApp(t), one = await app.book({ people: 7 }), cookie = await app.signIn();
  const slowly = (path: string, body: object, between: () => Promise<unknown>) => new Promise<{ status: number; body: any }>((done, fail) => {
    const data = JSON.stringify(body), req = request({ socketPath: app.socketPath, method: 'POST', path, headers: { host: 'localhost:8509', cookie, 'content-type': 'application/json', 'content-length': String(data.length) } }, res => {
      let text = ''; res.on('data', part => { text += part; }).on('end', () => done({ status: res.statusCode!, body: JSON.parse(text) }));
    }).on('error', fail);
    req.write(data.slice(0, 5));
    setTimeout(() => { between().then(() => req.end(data.slice(5)), fail); }, 60);
  });
  assert.equal((await slowly(`/api/host/bookings/${one.id}/move`, { tables: [7, 8] }, async () => {})).status, 200, 'slow, and still signed in: fine');
  const signOut = () => app.send('POST', '/api/host/sign-out', {}, { cookie });
  const late = await slowly(`/api/host/bookings/${one.id}/move`, { tables: [5, 6] }, signOut);
  assert.deepEqual([late.status, late.body.error.code, Object.keys(late.body), app.tablesOf(one.id)], [401, 'sign_in', ['error'], [7, 8]]);
});

// 5. A POWER CUT
test('the data file waits until the disk has really written, on a Mac too', t => {
  const folder = mkdtempSync(join(tmpdir(), 'rb-')), file = join(folder, 'restaurant.db'); t.after(() => rmSync(folder, { recursive: true }));
  for (const open of [() => createDatabase(file), () => openDatabase(file)]) {
    const db = open(), value = (name: string) => Object.values(db.prepare(`PRAGMA ${name}`).get()!)[0];
    assert.deepEqual([value('journal_mode'), value('synchronous'), value('fullfsync'), value('checkpoint_fullfsync')], ['wal', 2, 1, 1]);
    db.close();
  }
});

// 6. AN ADDRESS THAT DOESN'T EXIST
test('an unknown address opens a calm page with a way on; the interface keeps answering in JSON', async t => {
  const app = await openApp(t), { link } = await app.book();
  const pages = await Promise.all(['/nothing', '/b', '/b/', '/b/abc.', '/menu.html', '/host/nothing', '/host/index.html', '/guest/nothing.js', `/b/%20${link}`].map(path => app.send('GET', path)));
  for (const { status, headers, text } of pages) {
    assert.deepEqual([status, headers['content-type'], headers['cache-control']], [404, 'text/html; charset=utf-8', 'no-store']);
    assert.match(text, /<h1[^>]*>[^<]+<\/h1>/); assert.match(text, /href="\/"/); assert.match(String(headers['content-security-policy']), /script-src 'self'/);
    assert.equal(text, pages[0]!.text, 'always the same page, so it tells nothing');
  }
  for (const reply of [await app.send('GET', '/api/nothing'), await app.send('GET', `/api/bookings/${'x'.repeat(32)}`), await app.send('POST', '/nothing', {})]) assert.deepEqual([reply.status, reply.body.error.code], [404, 'not_found']);
});
test('something copied along after the link leads to the right page, whether the booking exists or not', async t => {
  const app = await openApp(t), { link } = await app.book();
  for (const to of [link, 'x'.repeat(32)]) for (const more of ['.', ',', '..', ')', '/', '%20', '%E2%80%9D', '.%20See%20you']) {
    const { status, headers, text } = await app.send('GET', `/b/${to}${more}`); assert.deepEqual([status, headers.location, text], [303, `/b/${to}`, ''], more);
  }
});

// 7. A CONNECTION THAT NEVER ANSWERS
test('a call gives up after ten seconds and reads as "no connection", also when the answer stops halfway', async t => {
  const { get, post, ApiError } = await web('shared/api.js'), real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const soon = () => new Promise<void>(done => setImmediate(done));
  const ended = (signal: AbortSignal) => new Promise<never>((_, fail) => signal.addEventListener('abort', () => fail(signal.reason)));
  for (const [name, fetched] of Object.entries<(path: string, options: { signal: AbortSignal }) => unknown>({
    'nothing comes': (_, { signal }) => ended(signal),
    'only the beginning comes': (_, { signal }) => Promise.resolve({ ok: true, status: 201, json: () => ended(signal) }),
  })) for (const call of [() => get('/api/times?people=2'), () => post('/api/bookings', {})]) {
    globalThis.fetch = fetched as unknown as typeof fetch;
    const errors: any[] = []; void call().catch((error: unknown) => { errors.push(error); });
    await soon(); t.mock.timers.tick(9_900); await soon(); assert.equal(errors.length, 0, `${name}: it waits`);
    t.mock.timers.tick(200); await soon();
    const [error] = errors; assert.ok(error instanceof ApiError, name); assert.deepEqual([error.status, error.code, error.message], [0, 'offline', "We can't reach the restaurant just now. Please try again in a moment."]);
  }
  globalThis.fetch = (async () => { throw new TypeError('terminated'); }) as typeof fetch; await assert.rejects(get('/'), { code: 'offline' });
  globalThis.fetch = (async () => ({ ok: true, status: 201, json: async () => { throw new TypeError('terminated'); } })) as unknown as typeof fetch; await assert.rejects(post('/'), { code: 'offline' }, 'the connection broke in the middle');
  globalThis.fetch = (async () => new Response('<h1>Hotel Wi-Fi</h1>')) as typeof fetch; await assert.rejects(post('/'), { code: 'broken' }, 'not our answer');
  globalThis.fetch = (async () => Response.json({ fine: true })) as typeof fetch; assert.deepEqual(await get('/'), { fine: true });
});

// 8. "PLEASE CALL US", with a number
test('the guest\'s pages get the telephone number from the settings, and show it as a link to call', async t => {
  const app = await openApp(t), { settings } = await import('../src/settings.ts'), { callUs } = await web('guest/parts.js'), { link } = await app.book();
  assert.equal(settings.phone, '020 7946 0100');
  for (const body of [(await app.send('GET', '/api/times?people=2')).body, (await app.send('GET', `/api/bookings/${link}`)).body, (await app.tryBook({ people: 9 })).body.error, (await app.send('GET', `/api/bookings/${'x'.repeat(32)}`)).body.error]) assert.equal(body.phone, settings.phone);
  assert.equal(callUs('020 7946 0100').text, 'call us on <a class="call" href="tel:02079460100">020 7946 0100</a>');
  assert.match(callUs('+44 (0)20 "x').text, /href="tel:\+44020"/);
  for (const file of ['book.js', 'booking.js', 'not-found.js', 'not-found.html', 'index.html', 'booking.html']) {
    const text = readFileSync(new URL(`../web/guest/${file}`, import.meta.url), 'utf8');
    assert.ok(!/\bcall us\b/i.test(text), `${file} says to call without callUs()`);
  }
});
