// Many people in the same moment, and the data file's own guard behind the rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase, transaction } from '../src/database.ts';
import { at } from '../src/time.ts';
import { openApp } from './app.ts';

const count = (list: unknown[], what: unknown) => list.filter(one => one === what).length;
const overlaps = `SELECT count(*) AS n FROM holds a JOIN holds b ON a.table_id = b.table_id AND a.id < b.id AND a.active = 1 AND b.active = 1 AND a.from_min < b.until_min AND a.until_min > b.from_min`;

test('60 guests want the last table in the same moment: exactly one gets it, the others read what is still free', async t => {
  const app = await openApp(t);
  app.block([1, 2, 3, 4, 5, 6, 7, 8, 9], '17:30', '22:00');
  const replies = await Promise.all(Array.from({ length: 60 }, (_, i) => app.tryBook({ name: `Guest ${i}` })));
  assert.deepEqual([count(replies.map(one => one.status), 201), count(replies.map(one => one.body.error?.code), 'full')], [1, 59]);
  assert.ok(replies.filter(one => one.status === 409).every(one => Array.isArray(one.body.error.free)));
  assert.equal((app.db.prepare(overlaps).get() as { n: number }).n, 0);
});
test('200 different wishes in the same moment never put two parties at one table', async t => {
  const app = await openApp(t), times = ['17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30'];
  const replies = await Promise.all(Array.from({ length: 200 }, (_, i) => app.tryBook({ people: 1 + i % 8, time: times[(i * 7) % 9], wish: i % 5 ? 'any' : 'window' })));
  assert.ok(replies.every(one => [201, 409].includes(one.status)));
  assert.ok(count(replies.map(one => one.status), 201) > 15);
  assert.equal((app.db.prepare(overlaps).get() as { n: number }).n, 0);
});
test('four separate programs on the same data file: exactly one gets the last table', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'rb-')), file = join(folder, 'restaurant.db'), db = createDatabase(file, { tables: [{ id: 1, seats: 2, byWindow: false }], joins: [] });
  t.after(() => { db.close(); rmSync(folder, { recursive: true }); });
  const start = String(Date.now() + 700);
  const results = await Promise.all(Array.from({ length: 4 }, () => new Promise<{ won: number; full: number; other: number }>((done, fail) =>
    execFile(process.execPath, [new URL('./taker.ts', import.meta.url).pathname, file, start], (error, out) => (error ? fail(error) : done(JSON.parse(out)))))));
  const sum = (key: 'won' | 'full' | 'other') => results.reduce((all, one) => all + one[key], 0);
  assert.deepEqual([sum('won'), sum('full'), sum('other')], [1, 99, 0]);
});

test('two hosts at once: one clean result, and a clear answer for both', async t => {
  const app = await openApp(t), one = await app.book({ people: 4 });
  app.setTime('20:15'); await app.signIn();
  const gives = await Promise.all([app.act(one.id, 'give'), app.act(one.id, 'give')]);
  assert.deepEqual(gives.map(reply => [reply.status, reply.body.done.already]).sort(), [[200, false], [200, true]]);
  const undos = await Promise.all([app.act(one.id, 'undo'), app.act(one.id, 'undo'), app.act(one.id, 'undo')]);
  assert.equal(count(undos.map(reply => reply.body.done?.already), false), 1); assert.ok(undos.every(reply => reply.status === 200));
  const mixed = await Promise.all([app.act(one.id, 'arrived'), app.act(one.id, 'give')]);
  assert.deepEqual(mixed.map(reply => reply.status).sort(), [200, 409]);
  assert.equal(mixed.find(reply => reply.status === 409)!.body.evening.bookings[0].id, one.id, 'the refusal brings the evening as it is now');
  assert.ok(['seated', 'given'].includes((await app.seen(one.id)).state));
});
test('undo and a new party in the same moment: only one has the table', async t => {
  for (let round = 0; round < 6; round++) {
    const app = await openApp(t), one = await app.book({ people: 4 });
    app.block([1, 2, 3, 4, 6, 7, 8, 9, 10]);
    app.setTime('20:15'); await app.act(one.id, 'give');
    const door = await app.door(4), undo = () => app.act(one.id, 'undo'), seat = () => app.act(door, 'seat'), phone = () => app.tryBook({ people: 4, time: '20:30' });
    const replies = await Promise.all(round % 2 ? [undo(), seat(), phone()] : [phone(), seat(), undo()]);
    assert.equal(replies.filter(reply => reply.status < 300).length, 1);
    assert.equal((app.db.prepare(overlaps).get() as { n: number }).n, 0);
  }
});
test('two hosts seat the same people, or two parties at the last table', async t => {
  const app = await openApp(t);
  app.block([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  app.setTime('20:00');
  const [a, b] = [await app.door(2), await app.door(2, 'Nora Vance')];
  const same = await Promise.all([app.act(a, 'seat'), app.act(a, 'seat')]);
  assert.deepEqual(same.map(reply => reply.body.done.already).sort(), [false, true]);
  assert.equal((await app.act(b, 'seat')).body.error.code, 'table_taken');
});

test('the data file itself refuses overlapping holds, on insert and on update, when the rules are bypassed', async t => {
  const app = await openApp(t), { db } = app, one = await app.book(), two = await app.book(), minute = (time: string) => at('2026-12-18', time);
  assert.deepEqual([one.tables, two.tables], [[1], [2]]);
  const insert = (table: number, from: string, until: string) => db.prepare('INSERT INTO holds (booking_id, table_id, from_min, until_min, active) VALUES (?, ?, ?, ?, 1)').run(two.id, table, minute(from), minute(until));
  for (const [from, until] of [['20:00', '21:30'], ['19:00', '20:01'], ['21:29', '23:00'], ['20:30', '20:40'], ['19:00', '23:00']] as const) assert.throws(() => insert(1, from, until), /table_taken/, `${from}-${until}`);
  assert.throws(() => db.prepare('UPDATE holds SET table_id = 1 WHERE booking_id = ?').run(two.id), /table_taken/);
  db.prepare('UPDATE holds SET active = 0 WHERE booking_id = ?').run(two.id);
  db.prepare('UPDATE holds SET table_id = 1 WHERE booking_id = ?').run(two.id);
  assert.throws(() => db.prepare('UPDATE holds SET active = 1 WHERE booking_id = ?').run(two.id), /table_taken/, 'bringing one back');
  db.prepare('UPDATE holds SET from_min = ?, until_min = ?, active = 1 WHERE booking_id = ?').run(minute('21:30'), minute('23:00'), two.id);          // right after: fine
  assert.throws(() => db.prepare('UPDATE holds SET from_min = ? WHERE booking_id = ?').run(minute('21:29'), two.id), /table_taken/);
  db.prepare('UPDATE holds SET sitting = 1 WHERE booking_id = ?').run(one.id);
  assert.throws(() => db.prepare('UPDATE holds SET sitting = 1 WHERE booking_id = ?').run(two.id), /UNIQUE/, 'two parties sitting at one table');
  assert.throws(() => db.prepare('DELETE FROM bookings WHERE id = ?').run(one.id), /FOREIGN KEY/, 'bookings are not deleted');
});
test('one action is everything or nothing', async t => {
  const app = await openApp(t), one = await app.book({ people: 7 });
  assert.throws(() => transaction(app.db, () => { app.db.prepare("UPDATE bookings SET status = 'given' WHERE id = ?").run(one.id); app.db.prepare('UPDATE holds SET table_id = 99 WHERE booking_id = ?').run(one.id); }));
  assert.equal((await app.seen(one.id)).state, 'booked');
  // the history can't be written: the booking isn't made either
  app.db.exec("CREATE TRIGGER broken BEFORE INSERT ON history BEGIN SELECT RAISE(ABORT, 'no'); END");
  assert.equal((await app.tryBook()).status, 500);
  assert.deepEqual(app.db.prepare('SELECT (SELECT count(*) FROM bookings) AS bookings, (SELECT count(DISTINCT booking_id) FROM holds) AS holds').get(), Object.assign(Object.create(null), { bookings: 1, holds: 1 }));
});
