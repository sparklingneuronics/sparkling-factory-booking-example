// The host looks at the coming evenings (DAYS-1): the list of one day, the row of the days, and the way back to tonight.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { busyEvening } from '../scripts/evening.ts';
import { openApp, type App } from './app.ts';

const SATURDAY = '2026-12-19';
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
