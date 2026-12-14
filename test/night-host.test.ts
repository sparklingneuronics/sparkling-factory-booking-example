// The host's busy evening: every slip can be taken back while the table is still there (SLIP-1), and at the door no table is named twice (DOOR-1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase } from '../src/database.ts';
import { addAtDoor, book, cancel, hostAct, type Context, type HostAction } from '../src/rules.ts';
import { eveningView } from '../src/views.ts';
import { stayFor } from '../src/settings.ts';
import { at, startTimes } from '../src/time.ts';
import { newId, openApp, type App } from './app.ts';
import { phone } from './phone.ts';

const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], except = (...tables: number[]) => ALL.filter(table => !tables.includes(table));
const code = (reply: { status: number; body: any }) => (reply.status < 300 ? (reply.body.done?.already ? 'already' : 'ok') : reply.body.error.code);
const undo = (app: App, id: number, what: string) => app.act(id, 'undo', { what });
// Everything that's stored about a booking, and all that both sides see of it.
const all = async (app: App, id: number, link?: string) => ({
  booking: app.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id), holds: app.db.prepare('SELECT booking_id, table_id, from_min, until_min, active, sitting FROM holds WHERE booking_id = ? ORDER BY table_id').all(id),
  host: await app.evening(), guest: link && await app.guest(link),
});
const same = (a: unknown, b: unknown) => assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

// SLIP-1: "ARRIVED"
for (const [state, time, more] of [['booked', '19:50', {}], ['due', '20:04', {}], ['late', '20:12', { people: 7 }], ['decide', '20:20', {}], ['kept', '20:20', {}], ['decide', '21:29', {}]] as const) test(`"Arrived" by mistake, at ${time}: Undo brings back "${state}" with the same times`, async t => {
  const app = await openApp(t), one = await app.book(more); app.setTime('19:55'); await app.send('POST', `/api/bookings/${one.link}/late`, { minutes: 20 });
  if (state === 'kept') { app.setTime('20:16'); assert.equal(code(await app.act(one.id, 'keep')), 'ok'); }
  app.setTime(time); const before = await all(app, one.id, one.link); assert.equal((await app.seen(one.id)).state, state);
  assert.equal(code(await app.act(one.id, 'arrived')), 'ok'); assert.equal((await app.seen(one.id)).can.undo, true);
  assert.equal(code(await undo(app, one.id, 'arrived')), 'ok');
  same(await all(app, one.id, one.link), before);
  assert.equal(code(await undo(app, one.id, 'arrived')), 'already', 'twice is fine'); assert.equal((await app.seen(one.id)).state, state);
});
test('"Arrived" can\'t be taken back once their time is over: until "They\'ve left" the table is theirs, nobody can book it, and the next party is in sight', async t => {
  const app = await openApp(t); app.block(except(2)); const hugo = await app.book({ time: '18:00', name: 'Hugo' }), sofia = await app.book({ time: '20:30', name: 'Sofia' }); app.setTime('18:00'); await app.act(hugo.id, 'arrived');
  app.setTime('19:29'); assert.equal((await app.seen(hugo.id)).can.undo, true);
  for (const time of ['19:30', '19:35', '20:29']) {
    app.setTime(time); const before = await all(app, hugo.id, hugo.link); assert.equal((await app.seen(hugo.id)).can.undo, false, time);
    const late = await undo(app, hugo.id, 'arrived'); assert.deepEqual([late.status, code(late)], [409, 'time_over'], time); assert.match(late.body.error.message, /They've left/); same(await all(app, hugo.id, hugo.link), before);
  }
  await app.send('POST', `/api/bookings/${sofia.link}/cancel`, {}); assert.equal((await app.tryBook({ time: '20:30' })).status, 409, 'they still sit there');
  await app.act(hugo.id, 'left'); assert.equal(code(await undo(app, hugo.id, 'left')), 'ok'); assert.equal(code(await undo(app, hugo.id, 'arrived')), 'time_over', 'also not one after the other'); assert.equal((await app.seen(hugo.id)).state, 'seated');
  assert.equal((await app.tryBook({ time: '21:30' })).status, 409, 'and no other Undo frees it either');
});
test('who was seated from the door never had an "Arrived" to take back', async t => {
  const app = await openApp(t), one = await app.book({ people: 4 }); app.setTime('20:15');
  const door = await app.door(2); await app.act(door, 'seat'); await app.act(one.id, 'give'); await app.act(one.id, 'here'); await app.act(one.id, 'seat');
  for (const id of [door, one.id]) assert.deepEqual([(await app.seen(id)).state, (await app.seen(id)).can.undo, code(await undo(app, id, 'arrived'))], ['seated', false, 'not_possible']);
});

// SLIP-1: "THEY'VE LEFT"
test('"They\'ve left" by mistake: Undo brings them back to the same table, until the same time, whether they booked or came to the door', async t => {
  const app = await openApp(t), one = await app.book({ people: 7 }); app.setTime('19:50'); await app.act(one.id, 'arrived'); const door = await app.door(4); await app.act(door, 'seat');
  app.setTime('20:30');
  for (const [id, link] of [[one.id, one.link], [door, undefined]] as const) {
    const before = await all(app, id, link);
    assert.equal(code(await app.act(id, 'left')), 'ok'); assert.deepEqual([(await app.seen(id)).state, (await app.seen(id)).can.undo], ['left', true]);
    assert.equal(code(await undo(app, id, 'left')), 'ok'); same(await all(app, id, link), before);
    assert.equal(code(await undo(app, id, 'left')), 'already');
  }
});
test('"They\'ve left" has no Undo once a guest on the phone has booked the table into their time, or people from the door sit there; but again when those are gone', async t => {
  const app = await openApp(t); app.block(except(9)); const one = await app.book({ people: 4 }); app.setTime('20:00'); await app.act(one.id, 'arrived');
  app.setTime('20:16'); await app.act(one.id, 'left');
  const nora = await app.book({ people: 4, time: '20:30', name: 'Nora Vance' }), late = await undo(app, one.id, 'left');
  assert.deepEqual([code(late), late.body.error.message, (await app.seen(one.id)).can.undo, (await app.seen(one.id)).state], ['table_taken', 'Somebody else has table 9 now.', false, 'left']);
  await app.send('POST', `/api/bookings/${nora.link}/cancel`, {}); assert.equal((await app.seen(one.id)).can.undo, true);
  const door = await app.door(2); await app.act(door, 'seat', { tables: [9] }); assert.deepEqual([code(await undo(app, one.id, 'left')), (await app.seen(one.id)).can.undo], ['table_taken', false]);
  await app.act(door, 'left'); assert.equal(code(await undo(app, one.id, 'left')), 'ok'); assert.equal((await app.seen(one.id)).until, '22:00');
});
test('who stays longer than planned is taken off by mistake: Undo works while nobody sits there, and the next party is in sight again', async t => {
  const app = await openApp(t); app.block(except(1)); const hugo = await app.book({ time: '18:00', name: 'Hugo' }), sofia = await app.book({ time: '20:30', name: 'Sofia' });
  app.setTime('18:00'); await app.act(hugo.id, 'arrived');
  app.setTime('20:31'); const before = await all(app, hugo.id, hugo.link); await app.act(hugo.id, 'left'); assert.equal(code(await undo(app, hugo.id, 'left')), 'ok'); same(await all(app, hugo.id, hugo.link), before);
  assert.deepEqual((await app.seen(sofia.id)).stillTakenBy, { id: hugo.id });
  await app.act(hugo.id, 'left'); await app.act(sofia.id, 'arrived'); assert.deepEqual([code(await undo(app, hugo.id, 'left')), (await app.seen(hugo.id)).can.undo], ['table_taken', false], 'Sofia sits there now');
});

// SLIP-1: "NO" TO A GROUP OF 8
test('"No" by mistake: the question is open again with its tables, on any day, and the guest\'s page says that they\'re waiting', async t => {
  const app = await openApp(t), { open } = phone(t, app);
  for (const day of ['2026-12-18', '2026-12-19']) {
    const one = await app.book({ people: 8, day }), before = await all(app, one.id, one.link), page = await open(`/b/${one.link}`); assert.match(page.words('booking'), /Waiting for an answer/);
    assert.equal(code(await app.act(one.id, 'no')), 'ok'); await page.comeBack(); assert.match(page.words('booking'), /we can't seat you then/);
    const { declined, questions, bookings } = await app.evening(); assert.deepEqual([declined.map((of: any) => [of.id, of.state, of.can.undo, of.day]), questions, bookings.some((of: any) => of.id === one.id)], [[[one.id, 'declined', true, day]], [], false]);
    assert.equal(code(await undo(app, one.id, 'no')), 'ok'); same(await all(app, one.id, one.link), before); assert.equal(code(await undo(app, one.id, 'no')), 'already');
    await page.comeBack(); assert.match(page.words('booking'), /Waiting for an answer/); assert.doesNotMatch(page.words('booking'), /can't seat you/);
    assert.equal(code(await app.act(one.id, 'yes')), 'ok'); assert.equal((await app.seen(one.id) ?? { can: { undo: false } }).can.undo, false, '"Yes" is a promise'); for (const what of ['no', 'give', 'arrived', 'left', 'yes']) assert.ok(!['ok', 'already'].includes(code(await undo(app, one.id, what))), what);
  }
});
test('"No" has no Undo once one of the two tables is taken, or when the time they asked for is over', async t => {
  const app = await openApp(t), one = await app.book({ people: 8 }); await app.act(one.id, 'no'); const four = await app.book({ people: 4 }); assert.deepEqual(four.tables, [5]);
  assert.deepEqual([code(await undo(app, one.id, 'no')), (await app.evening()).declined], ['table_taken', []]);
  await app.send('POST', `/api/bookings/${four.link}/cancel`, {}); assert.equal((await app.evening()).declined.length, 1);
  app.setTime('22:29'); assert.equal((await app.evening()).declined.length, 1); app.setTime('22:30'); assert.deepEqual([code(await undo(app, one.id, 'no')), (await app.evening()).declined], ['time_over', []]);
});

// SLIP-1: IN GENERAL
test('after 05:00 nothing of the evening before can be taken back, also not a "No" for a later day', async t => {
  const app = await openApp(t, '21:00'), [sits, left] = [await app.book({ time: '21:30' }), await app.book({ time: '21:30' })], eight = await app.book({ people: 8, day: '2026-12-19' }); app.setTime('21:30');
  for (const { id } of [sits, left]) await app.act(id, 'arrived'); await app.act(left.id, 'left'); app.setTime('04:59', '2026-12-19'); await app.act(eight.id, 'no');
  assert.deepEqual([(await app.seen(sits.id)).can.undo, (await app.seen(left.id)).can.undo, (await app.evening()).declined.length], [false, true, 1]);
  app.setTime('05:00', '2026-12-19'); assert.deepEqual([code(await undo(app, sits.id, 'arrived')), code(await undo(app, sits.id, 'left')), code(await undo(app, left.id, 'left')), code(await undo(app, eight.id, 'no')), (await app.evening()).declined], ['not_possible', 'time_over', 'time_over', 'time_over', []]);
  assert.deepEqual([(await app.guest(sits.link)).state, (await app.guest(eight.link)).state], ['left', 'declined']);
});
test('each Undo takes back the one thing it names: a second tap never takes back the step before, and nothing unknown is accepted', async t => {
  const app = await openApp(t), one = await app.book(); app.setTime('20:00'); await app.act(one.id, 'arrived'); await app.act(one.id, 'left'); await app.signIn();
  const taps = await Promise.all([undo(app, one.id, 'left'), undo(app, one.id, 'left'), undo(app, one.id, 'left')]); assert.deepEqual(taps.map(code).sort(), ['already', 'already', 'ok']); assert.equal((await app.seen(one.id)).state, 'seated');
  assert.equal(code(await app.act(one.id, 'undo')), 'not_possible', 'without a word it\'s "Give away"');
  await app.act(one.id, 'left'); assert.equal(code(await undo(app, one.id, 'arrived')), 'not_possible', 'a colleague was faster'); assert.equal((await app.seen(one.id)).state, 'left');
  for (const what of ['yes', 'toString', '', 7, null, ['left']]) assert.deepEqual(Object.keys((await app.act(one.id, 'undo', { what })).body.error.fields), ['what'], String(what));
});
test('Undo, a guest on the phone and people at the door in the same moment: only one has the table', async t => {
  const overlaps = 'SELECT count(*) AS n FROM holds a JOIN holds b ON a.table_id = b.table_id AND a.id < b.id AND a.active = 1 AND b.active = 1 AND a.from_min < b.until_min AND a.until_min > b.from_min';
  for (let round = 0; round < 12; round++) {
    const what = round % 2 ? 'left' : 'no', app = await openApp(t), one = await app.book({ people: round % 2 ? 4 : 8 }); app.block(except(...one.tables)); app.setTime('20:00');
    if (what === 'left') await app.act(one.id, 'arrived'); await app.act(one.id, what);
    const door = await app.door(4), tries = [() => undo(app, one.id, what), () => app.tryBook({ people: 7, time: '20:30' }), () => app.act(door, 'seat', { tables: [one.tables[0]!] }), () => app.tryBook({ people: 4, time: '20:30' })].filter((_, i) => what === 'no' || i !== 1);
    for (let turn = 0; turn < round % 4; turn++) tries.push(tries.shift()!);
    const replies = await Promise.all(tries.map(one => one())), won = replies.filter(reply => reply.status < 300).length;
    assert.ok(won >= 1 && (what === 'no' || won === 1), `${what}: ${replies.map(code)}`); assert.equal((app.db.prepare(overlaps).get() as { n: number }).n, 0);
    const holds = app.db.prepare('SELECT table_id FROM holds WHERE active = 1 AND sitting = 1').all() as { table_id: number }[]; assert.equal(new Set(holds.map(hold => hold.table_id)).size, holds.length);
  }
});
test('the data file decides in the end: with the rule out of the way, an Undo still can\'t put two parties at one table', async t => {
  const { Room } = await import('../src/room.ts'), app = await openApp(t); app.block(except(9)); const one = await app.book({ people: 4 }), eight = await app.book({ people: 8, day: '2026-12-19' }); app.setTime('20:00'); await app.act(one.id, 'arrived'); await app.act(one.id, 'left'); await app.act(eight.id, 'no');
  await app.act(await app.door(2), 'seat', { tables: [9] }); await app.book({ people: 4, day: '2026-12-19', time: '21:00' }); await app.book({ people: 2, day: '2026-12-19', time: '21:00' });
  const real = [Room.prototype.isStillOurs, Room.prototype.whoSitsAt] as const; t.after(() => { [Room.prototype.isStillOurs, Room.prototype.whoSitsAt] = real; });
  Room.prototype.isStillOurs = () => true; Room.prototype.whoSitsAt = () => undefined;
  for (const [id, what, stays] of [[one.id, 'left', 'left'], [eight.id, 'no', 'declined']] as const) {
    const reply = await undo(app, id, what); assert.deepEqual([reply.status, code(reply)], [409, 'table_taken'], what);
    assert.equal((app.db.prepare('SELECT status FROM bookings WHERE id = ?').get(id) as { status: string }).status, stays, 'everything or nothing');
  }
});

// DOOR-1
test('two parties at the door read different next tables: whoever has waited longest the first one, and a third party the one after', async t => {
  const app = await openApp(t, '19:00'); app.block(except(9, 10)); app.block([9], '17:30', '20:30'); app.block([10], '17:30', '21:00');
  app.setTime('20:05'); const priya = await app.door(4), next = async () => Object.fromEntries((await app.evening()).door.map((one: any) => [one.id, one.nextFree && `${one.nextFree.text} at ${one.nextFree.time}`]));
  app.setTime('20:10'); const nora = await app.door(4, 'Nora Vance'); app.setTime('20:11'); const two = await app.door(2, 'Two More');
  assert.deepEqual(await next(), { [priya]: 'table 9 at 20:30', [nora]: 'table 10 at 21:00', [two]: 'table 9 at 22:30' }, 'the same table again only for another time');
  await app.act(priya, 'remove'); assert.deepEqual(await next(), { [nora]: 'table 9 at 20:30', [two]: 'table 10 at 21:00' }, 'everybody moves up');
});
test('one table is free and two parties would fit: it\'s offered to the one who has waited longest, the other reads the next one, and the host may still seat anybody', async t => {
  const app = await openApp(t, '19:00'); app.block(except(9, 10)); app.block([10], '17:30', '20:30'); app.setTime('20:05'); const priya = await app.door(4), nora = await app.door(4, 'Nora Vance'); app.setTime('20:16');
  const [first, second] = (await app.evening()).door; assert.deepEqual([first.id, first.fits.map((one: any) => one.tables), first.behind, first.nextFree], [priya, [[9]], null, null]);
  assert.deepEqual([second.id, second.fits.map((one: any) => one.tables), second.behind, second.nextFree, second.can.seat], [nora, [[9]], priya, { time: '20:30', tables: [10], text: 'table 10' }, true]);
  assert.equal(code(await app.act(nora, 'seat', { tables: [9] })), 'ok', 'only advice'); assert.deepEqual((await app.evening()).door[0].nextFree, { time: '20:30', tables: [10], text: 'table 10' });
});
test('two free tables: each party is offered its own, and both can still have the other', async t => {
  const app = await openApp(t, '20:00'); app.block(except(9, 10)); const [a, b] = [await app.door(4), await app.door(5, 'Nora Vance')], door = (await app.evening()).door;
  assert.deepEqual(door.map((one: any) => [one.id, one.behind, one.fits.map((of: any) => of.tables)]), [[a, null, [[9], [10]]], [b, null, [[10], [9]]]]);
});
test('a table that only somebody further back fits now is theirs to hear, unless it\'s a part of what the party before them waits for', async t => {
  const app = await openApp(t, '20:00'); app.block(except(5, 6)); app.block([5], '17:30', '20:30'); const eight = await app.door(8, 'Tomasz Nowak'), four = await app.door(4);
  const [first, second] = (await app.evening()).door; assert.deepEqual([first.id, first.fits, first.nextFree.tables, first.nextFree.time], [eight, [], [5, 6], '20:30']);
  assert.deepEqual([second.id, second.behind, second.fits[0].tables, second.nextFree.time], [four, eight, [6], '23:00'], 'the eight wait for 5 and 6');
});
test('who was told of a table that is another party\'s is named on the cards where they would fit, too', async t => {
  const app = await openApp(t, '17:30'), late = await app.book({ people: 7, time: '20:00' }); app.block(except(9, ...late.tables)); app.setTime('20:16'); const priya = await app.door(4), nora = await app.door(4, 'Nora Vance');
  assert.deepEqual((await app.seen(late.id)).wouldFit, [nora], 'table 9 is Priya\'s'); await app.act(priya, 'seat'); assert.deepEqual((await app.seen(late.id)).wouldFit, [nora]);
});
test('"They\'re here now" names no table that somebody else has waited longer for', async t => {
  const app = await openApp(t), one = await app.book({ people: 4 }); app.block(except(9, ...one.tables)); app.setTime('20:10'); const priya = await app.door(5); app.setTime('20:16'); await app.act(one.id, 'give'); app.block(one.tables, '20:16');
  const here = await app.act(one.id, 'here'); assert.equal(here.status, 200); assert.doesNotMatch(here.body.done.message, /table 9 is free for them/i); assert.match(here.body.done.message, /waited longer/); assert.equal(here.body.evening.door[1].behind, priya);
});

// A RANDOM TRIAL of the rules: guests, the host and slips in any order, for a whole evening and into the next one.
test('thousands of random steps with every Undo: never two parties at one table, and what is taken back is as it was', t => {
  let seed = 20261214; const random = (below: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * below); }, pick = <T>(list: readonly T[]) => list[random(list.length)]!;
  const done: Record<string, number> = {}; let steps = 0, restored = 0, refused = 0, told = 0;
  for (let evening = 0; evening < 12; evening++) {
    const db = createDatabase(':memory:'); let now = at('2026-12-18', '17:00'), guest = 0; const context: Context = { db, clock: { ms: () => now * 60_000, pretend: true } };
    const row = (id: number) => JSON.stringify([db.prepare('SELECT * FROM bookings WHERE id = ?').get(id), db.prepare('SELECT booking_id, table_id, from_min, until_min, active, sitting FROM holds WHERE booking_id = ? ORDER BY table_id').all(id)]);
    const attempt = (name: string, work: () => void) => { try { work(); done[name] = (done[name] ?? 0) + 1; return true; } catch (error) { if (!(error as { code?: string }).code || /ERR_/.test((error as { code: string }).code)) throw error; refused++; return false; } };
    const before = new Map<string, string>();              // what each slip has changed, to compare after its Undo
    for (let step = 0; step < 400; step++, steps++) {
      if (random(3) === 0) now += random(5);
      const ids = (db.prepare('SELECT id FROM bookings ORDER BY id').all() as { id: number }[]).map(one => one.id), kind = random(10);
      if (kind < 3 || !ids.length) attempt('book', () => book(context, { requestId: newId(), name: `Guest ${guest}`, phone: `07700 ${100000 + guest++}`, people: pick([1, 2, 2, 3, 4, 4, 5, 7, 8, 8]), day: pick(['2026-12-18', '2026-12-18', '2026-12-18', '2026-12-19']), time: pick(startTimes), wish: pick(['any', 'any', 'window']) }));
      else if (kind === 3) attempt('door', () => addAtDoor(context, { requestId: newId(), name: 'At the door', people: 1 + random(8) }));
      else if (kind === 4 && random(3) === 0) attempt('cancel', () => cancel(context, pick((db.prepare('SELECT link FROM bookings WHERE link IS NOT NULL ORDER BY id').all() as { link: string }[]).map(one => one.link))));
      else {
        const action = pick(['arrived', 'arrived', 'keep', 'give', 'give', 'give', 'here', 'seat', 'seat', 'left', 'left', 'move', 'yes', 'no', 'no', 'remove'] as const), fit = { arrived: 'booked', give: 'booked', left: 'seated', yes: 'asked', no: 'asked', seat: 'waiting' }[action as string];
        const fitting = fit && random(4) ? (db.prepare('SELECT id FROM bookings WHERE status = ? ORDER BY id').all(fit) as { id: number }[]).map(one => one.id) : [], id = pick(fitting.length ? fitting : ids), was = row(id);       // mostly something that can work, and some that can't
        const acts = attempt(action, () => hostAct(context, id, action as HostAction, action === 'move' ? { tables: pick([[1], [4], [5], [9], [10], [1, 2], [5, 6], [7, 8]]), breakPromise: true } : {}));
        if (acts && ['arrived', 'left', 'no', 'give'].includes(action) && was !== row(id)) { before.set(`${action}:${id}`, was); if (random(2)) step--; }
        // half of the slips are taken back at once, others after a while or never
        for (const [slip, stood] of [...before]) if (random(4) === 0) {
          const [what, of] = slip.split(':') as [string, string]; before.delete(slip);
          const { status } = db.prepare('SELECT status FROM bookings WHERE id = ?').get(Number(of)) as { status: string };
          if (status !== { arrived: 'seated', left: 'left', no: 'declined', give: 'given' }[what]) continue;
          if (attempt(`undo ${what}`, () => hostAct(context, Number(of), 'undo', { what }))) { 
            assert.equal(row(Number(of)), stood, slip); restored++;
            if (what === 'arrived') { db.exec('SAVEPOINT again'); hostAct(context, Number(of), 'arrived'); db.exec('ROLLBACK TO again; RELEASE again'); }      // a slip with Undo can be put right, too: they may still sit there
          }
        }
      }
      const taken = new Map<number, number>();
      for (const { table_id: table } of db.prepare('SELECT table_id FROM holds WHERE sitting = 1').all() as { table_id: number }[]) { assert.ok(!taken.has(table), `two parties sit at table ${table}`); taken.set(table, 1); }
      assert.equal((db.prepare('SELECT count(*) AS n FROM holds a JOIN holds b ON a.table_id = b.table_id AND a.id < b.id AND a.active = 1 AND b.active = 1 AND a.from_min < b.until_min AND a.until_min > b.from_min').get() as { n: number }).n, 0, 'one table, two parties');
      assert.equal((db.prepare("SELECT count(*) AS n FROM bookings b JOIN holds h ON h.booking_id = b.id WHERE (b.status IN ('asked', 'booked', 'seated')) <> (h.active = 1) OR (b.status = 'seated') <> (h.sitting = 1)").get() as { n: number }).n, 0, 'who has a table has it, and nobody else');
      if (step % 10 === 0) {                               // what the host reads is possible is possible, and at the door no table is named twice
        const view = eveningView(context);
        for (const one of [...view.bookings, ...view.declined]) if (one.can.undo) { db.exec('SAVEPOINT trial'); hostAct(context, one.id, 'undo', { what: { given: 'give', seated: 'arrived', left: 'left', declined: 'no' }[one.state as string] }); db.exec('ROLLBACK TO trial; RELEASE trial'); }
        for (const one of view.door) assert.ok(one.behind === null || (one.can.seat && view.door.some(other => other.id === one.behind)));
        const named = view.door.flatMap(one => {
          const next = one.nextFree, time = next && at('2026-12-18', next.time), from = !time ? now : time < now ? time + 1440 : time;        // after midnight
          return (next?.tables ?? (one.behind === null && one.can.seat ? one.fits[0]!.tables : [])).map(table => ({ table, from, until: from + stayFor(one.people) }));
        });
        assert.ok(named.every((a, i) => named.every((b, j) => i === j || a.table !== b.table || a.from >= b.until || a.until <= b.from)), JSON.stringify(named)); if (named.length > 1) told++;
      }
    }
    db.close();
  }
  t.diagnostic(JSON.stringify({ steps, restored, refused, told, done }));
  for (const what of ['arrived', 'left', 'no', 'give']) assert.ok(done[`undo ${what}`]! > 20, `undo ${what}: ${done[`undo ${what}`]}`);
  assert.ok(steps >= 4000 && restored > 200 && refused > 200 && told > 50, JSON.stringify({ steps, restored, refused, told, done }));
});
