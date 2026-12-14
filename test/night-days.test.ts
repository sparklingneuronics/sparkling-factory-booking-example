// The host looks at the coming evenings (DAYS-1): the list of one day, the row of the days, and the way back to tonight.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { busyEvening } from '../scripts/evening.ts';
import { openApp, type App } from './app.ts';

const SATURDAY = '2026-12-19', parts = await import(new URL('../web/host/parts.js', import.meta.url).href);
const dayOf = async (app: App, day: string) => (await app.host('GET', `days/${day}`)), list = async (app: App, day = SATURDAY) => (await dayOf(app, day)).body;
const guests = async (app: App) => Object.fromEntries((await app.evening()).days.map((one: any) => [one.day, one.open ? one.guests : 'closed']));
async function friday(t: TestContext, time = '20:16') { const app = await openApp(t, time); busyEvening(app.db); return app; }

// THE CALL
test('the list of one day: in order of time, with what the host needs to know, and nothing that could be done', async t => {
  const app = await friday(t), late = await app.book({ day: SATURDAY, time: '21:00', name: 'Late Two', wish: 'window', note: 'No nuts', phone: '07700 900111' }), early = await app.book({ day: SATURDAY, time: '17:30', name: 'Early Four', people: 4 });
  const gone = await app.book({ day: SATURDAY, time: '18:00', name: 'Gone Two' }); await app.send('POST', `/api/bookings/${gone.link}/cancel`, {}); await app.book({ day: '2026-12-20', name: 'On Sunday' });
  const saturday = await list(app);
  assert.equal(saturday.evening, SATURDAY); assert.deepEqual(saturday.bookings.map((one: any) => [one.time, one.name, one.state]), [['17:30', 'Early Four', 'booked'], ['19:30', 'Mateo Silva', 'asked'], ['21:00', 'Late Two', 'booked']]);
  const one = saturday.bookings[2]; assert.deepEqual([one.id, one.people, one.tables, one.windowPromise, one.note, one.phone, one.day], [late.id, 2, late.tables, 'kept', 'No nuts', '07700 900111', SATURDAY]);
  assert.deepEqual(saturday.cancelled.map((of: any) => [of.name, of.time, of.freed !== null]), [['Gone Two', '18:00', true]]);
  assert.deepEqual(saturday.sums, { guests: 6, waitingForAnswer: 1 }, 'a question isn\'t a booking yet'); assert.ok(early);
  for (const of of saturday.bookings) for (const name of ['can', 'moveTo', 'wouldFit', 'keepUntil']) assert.ok(!(name in of), name);
});
test('it gives nothing that tonight\'s list doesn\'t give for tonight', async t => {
  const app = await friday(t), evening = await app.evening(), tonight = await list(app, '2026-12-18');
  assert.equal(tonight.bookings.length, evening.bookings.length); assert.equal(tonight.sums.guests, evening.sums.guests);
  tonight.bookings.forEach((one: any, i: number) => { for (const [name, value] of Object.entries(one)) assert.deepEqual(value, evening.bookings[i][name], name); });
  assert.ok(!/"link"|request/.test(JSON.stringify(tonight)));
});
test('a closed day, the past, a day too far away and nonsense are refused, and so is everybody who isn\'t signed in', async t => {
  const app = await friday(t), code = async (day: string) => { const { status, body } = await dayOf(app, day); return [status, body.error?.code, body.bookings]; };
  assert.deepEqual(await code('2026-12-21'), [409, 'closed', undefined]); assert.deepEqual(await code('2026-12-17'), [409, 'past', undefined]); assert.deepEqual(await code('2026-12-25'), [409, 'too_far', undefined]); assert.equal((await dayOf(app, '2026-12-24')).status, 200);
  for (const nonsense of ['2026-02-30', 'saturday', '20261219', '2026-12-19T20:00', '%27', '2026-12-19%20']) assert.deepEqual(await code(nonsense), [400, 'invalid', undefined], nonsense);
  for (const path of [`days/${SATURDAY}`, 'days/nonsense']) { const reply = await app.send('GET', `/api/host/${path}`); assert.deepEqual([reply.status, reply.body.error.code], [401, 'sign_in']); }
  assert.equal((await app.host('POST', `days/${SATURDAY}`, {})).status, 404, 'there is nothing to do there');
});
test('the row: tonight and the days that guests can book, with the guests of each, right at midnight and at 05:00', async t => {
  const app = await friday(t), tonight = (await app.evening()).sums.guests; await app.book({ day: SATURDAY, people: 3 }); await app.book({ day: '2026-12-24', people: 5 });
  assert.deepEqual(await guests(app), { '2026-12-18': tonight, '2026-12-19': 3, '2026-12-20': 0, '2026-12-21': 'closed', '2026-12-22': 0, '2026-12-23': 0, '2026-12-24': 5 });
  app.setTime('23:59'); assert.equal((await dayOf(app, '2026-12-25')).body.error.code, 'too_far');
  app.setTime('00:00', SATURDAY); await app.book({ day: '2026-12-25', people: 2 });
  assert.deepEqual(Object.keys(await guests(app)), ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'], 'it is still Friday\'s evening, and guests can book the next Friday already');
  assert.equal((await guests(app))['2026-12-25'], 2); assert.equal((await list(app)).sums.guests, 3); assert.equal((await dayOf(app, '2026-12-18')).status, 200);
  app.setTime('05:00', SATURDAY); assert.deepEqual(Object.keys(await guests(app)), ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']);
  assert.equal((await dayOf(app, '2026-12-18')).body.error.code, 'past');
});
test('after the yes to the group of 8 its guests count for that day; after a no it isn\'t on the list', async t => {
  const app = await friday(t), { id } = (await app.evening()).questions[0];
  assert.equal((await guests(app))[SATURDAY], 0); await app.act(id, 'yes');
  const after = await list(app); assert.deepEqual([after.bookings[0].state, after.sums], ['booked', { guests: 8, waitingForAnswer: 0 }]); assert.equal((await guests(app))[SATURDAY], 8);
  const { id: other } = await app.book({ people: 8, day: '2026-12-20' }); await app.act(other, 'no'); assert.deepEqual((await list(app, '2026-12-20')).bookings, []);
});

// THE PAGE
const buttonsOf = (text: string) => [...text.matchAll(/<button([^>]*)>([^]*?)<\/button>/g)].map(match => ({ tag: match[1]!, words: match[2]!.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() }));
const keysOf = (text: string) => [...text.matchAll(/data-key="([^"]+)"/g)].map(match => match[1]!);
const ui = (more: object = {}) => ({ open: null, move: null, others: null, finished: false, fresh: new Set<string>(), ...more });
test('the row says each day and its guests; closed days can\'t be chosen, tonight always can', async t => {
  const app = await friday(t); await app.book({ day: SATURDAY, people: 1 }); const evening = await app.evening(), row = buttonsOf(parts.days(evening, null).text);
  assert.deepEqual(row.map(one => one.words), [`Tonight ${evening.sums.guests} guests`, 'Sat 19 1 guest', 'Sun 20 0 guests', 'Mon 21 Closed', 'Tue 22 0 guests', 'Wed 23 0 guests', 'Thu 24 0 guests']);
  assert.deepEqual(row.map(one => /\bdisabled\b/.test(one.tag)), [false, false, false, true, false, false, false]); assert.deepEqual(row.map(one => /aria-current="true"/.test(one.tag)), [true, false, false, false, false, false, false]);
  assert.deepEqual(buttonsOf(parts.days(evening, SATURDAY).text).map(one => /aria-current="true"/.test(one.tag)), [false, true, false, false, false, false, false]); assert.match(row[1]!.tag, /aria-label="Saturday 19 December, 1 guest"/);
  app.setTime('12:00', '2026-12-21'); const monday = buttonsOf(parts.days(await app.evening(), null).text)[0]!; assert.equal(monday.words, 'Tonight Closed'); assert.ok(!/disabled/.test(monday.tag));
});
test('another day\'s list: the bookings open to be read, and there is nothing else to tap', async t => {
  const app = await friday(t), { id } = await app.book({ day: SATURDAY, time: '18:00', name: 'Nora Vance', wish: 'window', note: 'No nuts', phone: '07700 900111' }), mateo = (await app.evening()).questions[0].id, saturday = await list(app);
  const closed = parts.dayList(saturday, null).text; assert.ok(closed.indexOf('Nora Vance') < closed.indexOf('Mateo Silva')); assert.match(closed, /Mateo Silva[^]*Waits for your answer/); assert.ok(!closed.includes('07700'));
  for (const open of [null, id, mateo]) { const text = parts.dayList(saturday, open).text; for (const { tag } of buttonsOf(text)) assert.match(tag, /data-do="look"/); assert.equal(buttonsOf(text).length, 2); }
  const read = parts.dayList(saturday, id).text; for (const words of ['2</dd>', 'by the window', 'The window, promised', '07700 900111', 'No nuts', '19:30']) assert.ok(read.includes(words), words);
  assert.match(parts.dayList(saturday, mateo).text, /yes or no[^<]*tonight/i);
  const tonight = await app.evening(), there = new Set(keysOf(parts.needs(tonight, ui()).text + parts.list(tonight, ui()).text)); assert.deepEqual(keysOf(closed).filter(key => there.has(key)), [], 'both are on the page, so no key twice');
});
test('the words above the list: how many, who waits for an answer, and that it can only be looked at; an empty day says so', async t => {
  const app = await friday(t), mateo = (await app.evening()).questions[0].id, says = async (day = SATURDAY) => parts.dayWords(await list(app, day)).text.replace(/<[^>]+>/g, '');
  assert.match(await says(), /^0 guests booked\. 1 group waits for your answer/); assert.match(await says(), /only look/);
  await app.act(mateo, 'yes'); assert.match(await says(), /^8 guests booked\./); assert.ok(!/answer/.test(await says()));
  assert.match(parts.dayList(await list(app, '2026-12-22'), null).text, /Nobody has booked for this day yet/);
});
test('a cancellation is on the day\'s list, and nothing that a guest typed is run', async t => {
  const app = await openApp(t), evil = '<img src=x onerror=alert(1)>', { id } = await app.book({ day: SATURDAY, name: evil, note: evil }), gone = await app.book({ day: SATURDAY, name: `${evil}2`, time: '18:00' });
  await app.send('POST', `/api/bookings/${gone.link}/cancel`, {}); const text = parts.dayList(await list(app), id).text; assert.ok(!text.includes('<img')); assert.equal(text.match(/&lt;img/g)!.length, 3); assert.match(text, /Cancelled<\/span>/);
  const only = parts.dayList({ ...await list(app), bookings: [] }, null).text; assert.ok(!only.includes('Nobody has booked'), 'as on tonight\'s list');
});
test('the way back says how many things need the host tonight', async t => {
  const app = await friday(t), busy = await app.evening(); assert.equal(parts.needsYou(busy).keys.length, 4); assert.match(parts.wayBack(busy).text, /tonight[^]*4 need you/i);
  const quiet = await openApp(t); assert.equal(parts.wayBack(await quiet.evening()).text, 'Back to tonight'); await quiet.book({ people: 8 }); assert.match(parts.wayBack(await quiet.evening()).text, /1 needs you/);
});
test('while another day is open, the notices at the top say that they are about tonight', async t => {
  const app = await friday(t), evening = await app.evening(), daniel = evening.bookings.find((one: any) => one.name.startsWith('Daniel')), { link } = await app.book({ name: 'Lucky Two', time: '21:30' });
  await app.send('POST', `/api/bookings/${link}/cancel`, {}); await app.act(daniel.id, 'give'); const now = await app.evening(), top = (day: string | null) => parts.news(now, { message: null, lost: null, day }).text;
  assert.match(top(SATURDAY), /Tonight, Daniel Okonkwo:/); assert.match(top(SATURDAY), /Cancelled tonight: /); assert.ok(!/tonight/i.test(top(null)));
});
test('back to tonight by itself: after three minutes without a touch, or when the day can\'t be looked at any more', async t => {
  const app = await friday(t), evening = await app.evening(), back = (of: any, day: string, seconds: number) => parts.backByItself(of, day, seconds * 1000);
  assert.deepEqual([back(evening, SATURDAY, 0), back(evening, SATURDAY, 179), back(evening, SATURDAY, 180), back(evening, '2026-12-21', 0)], [false, false, true, true]);
  app.setTime('00:00', SATURDAY); assert.equal(back(await app.evening(), SATURDAY, 0), false); app.setTime('05:00', SATURDAY); assert.equal(back(await app.evening(), SATURDAY, 0), true, 'it is tonight now');
});
test('the heading that "... need you" leads to stops below the bar at the top', () => {
  const css = readFileSync(new URL('../web/host/host.css', import.meta.url), 'utf8'); assert.match(css, /\.host \.list \{[^}]*scroll-margin-top: calc\(var\(--top/);
});
