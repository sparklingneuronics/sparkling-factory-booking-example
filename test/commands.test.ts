// The commands, the pretend time and the made-up evening.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clockFrom, addDays, at, dayOf, eveningOf, timeOf } from '../src/time.ts';
import { createDatabase } from '../src/database.ts';
import { eveningView } from '../src/views.ts';
import { busyEvening, FRIDAY } from '../scripts/evening.ts';

const project = fileURLToPath(new URL('..', import.meta.url));
function inFolder(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'rb-')), data = join(folder, 'data');
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const { PRACTICE, PRETEND_NOW, ...env } = process.env;
  const run = (script: string, args: string[] = [], more = {}) => { const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], { cwd: project, env: { ...env, DATA_DIR: data, PORT: '8509', ...more }, encoding: 'utf8', timeout: 20_000 }); return { status, out: stdout + stderr }; };
  return { data, run, env: { ...env, DATA_DIR: data } };
}

test('npm start without a data file says what to do', t => {
  const { status, out } = inFolder(t).run('src/main.ts');
  assert.equal(status, 1); assert.match(out, /npm run db:new/);
});
test('db:new makes the file and the test host, never prints the password, never overwrites; db:drop removes it all', t => {
  const { data, run } = inFolder(t), made = run('scripts/db-new.ts', ['--evening', '19:52']);
  assert.equal(made.status, 0, made.out);
  const password = readFileSync(join(data, 'host-password.txt'), 'utf8').trim(), links = readFileSync(join(data, 'guest-links.txt'), 'utf8');
  assert.ok(password.length >= 20); assert.ok(!made.out.includes(password)); assert.match(made.out, /PRACTICE=1 PRETEND_NOW=2026-12-18T19:52 npm start/);
  assert.match(links, /Maya Lindgren: \/b\/[\w-]{32}\n/);
  for (const file of ['restaurant.db', 'host-password.txt', 'guest-links.txt']) assert.equal(statSync(join(data, file)).mode & 0o077, 0, `${file} is only for this user`);
  const again = run('scripts/db-new.ts'); assert.equal(again.status, 1); assert.match(again.out, /Nothing was changed/);
  assert.equal(readFileSync(join(data, 'host-password.txt'), 'utf8').trim(), password);
  assert.equal(run('scripts/db-drop.ts').status, 0);
  for (const file of ['restaurant.db', 'restaurant.db-wal', 'host-password.txt', 'guest-links.txt']) assert.equal(existsSync(join(data, file)), false, file);
  assert.equal(run('scripts/db-new.ts', ['--evening', '9']).status, 1); assert.equal(run('scripts/db-new.ts', ['--all']).status, 1);
});
test('the pretend time needs the practice switch, is said at the start, and goes on like a real clock', async t => {
  const { run } = inFolder(t);
  run('scripts/db-new.ts');
  const refused = run('src/main.ts', [], { PRETEND_NOW: '2026-12-18T20:10' }); assert.equal(refused.status, 1); assert.match(refused.out, /PRACTICE=1/);
  for (const wrong of ['20:10', '2026-12-32T20:10', '2026-12-18T25:10', '2026-12-18 20:10']) assert.throws(() => clockFrom({ PRACTICE: '1', PRETEND_NOW: wrong }), /must look like/);
  const clock = clockFrom({ PRACTICE: '1', PRETEND_NOW: '2026-12-18T20:10' }), start = clock.ms();
  assert.deepEqual([dayOf(Math.floor(start / 60_000)), timeOf(Math.floor(start / 60_000)), clock.pretend], ['2026-12-18', '20:10', true]);
  await new Promise(done => setTimeout(done, 120));
  assert.ok(clock.ms() - start >= 110 && clock.ms() - start < 2000);
  const real = clockFrom({ PRACTICE: '1' }); assert.equal(real.pretend, false); assert.ok(Math.abs(real.ms() - Date.now()) < 50);
});
test('npm start: listens on this Mac only, and says so when the port is taken', async t => {
  const { run, env } = inFolder(t); run('scripts/db-new.ts');
  for (const port of ['8509', '8508', '8507', '8506']) {             // somebody else on this Mac may be using one of them
    const child = spawn(process.execPath, ['src/main.ts'], { cwd: project, env: { ...env, PORT: port, PRACTICE: '1', PRETEND_NOW: '2026-12-18T20:10' } });
    let out = ''; child.stdout.on('data', part => { out += part; }); child.stderr.on('data', part => { out += part; });
    await new Promise<void>(done => { child.stdout.on('data', () => { if (out.includes('PRACTICE')) done(); }); child.on('exit', () => done()); });
    if (/is taken/.test(out)) continue;
    try {
      assert.match(out, /PRACTICE: the app pretends that it's 2026-12-18, 20:10/);
      assert.equal((await fetch(`http://127.0.0.1:${port}/api/times?people=2`)).status, 200);
      const listening = spawnSync('lsof', ['-nP', '-a', '-p', String(child.pid), '-iTCP', '-sTCP:LISTEN'], { encoding: 'utf8' }).stdout;
      assert.match(listening, new RegExp(`127\\.0\\.0\\.1:${port}`)); assert.equal(listening.trim().split('\n').length, 2, 'one address only');
      const second = run('src/main.ts', [], { PORT: port }); assert.equal(second.status, 1); assert.match(second.out, /is taken by another program/);
    } finally { child.kill('SIGTERM'); await new Promise(done => (child.exitCode === null && child.signalCode === null ? child.on('exit', done) : done(null))); }
    return;
  }
  t.skip('ports 8506-8509 are all in use');
});
test('the made-up evening can be played up to any time, and shows every state at 20:16', t => {
  for (let hour = 10; hour < 24; hour++) for (const minute of ['00', '16', '30']) { const db = createDatabase(':memory:'); busyEvening(db, `${hour}:${minute}`); db.close(); }
  const db = createDatabase(':memory:'); t.after(() => db.close()); busyEvening(db);
  const evening = eveningView({ db, clock: { ms: () => at(FRIDAY, '20:16') * 60_000, pretend: true } }), state = (name: string) => evening.bookings.find(one => one.name.startsWith(name))!;
  assert.deepEqual(['Oliver', 'Maya', 'Ivan', 'Daniel', 'Sofia'].map(name => state(name).state), ['left', 'seated', 'decide', 'decide', 'booked']);
  assert.deepEqual([state('Hugo').pastPlanned, state('Hugo').next?.near, state('Sofia').stillTakenBy?.id], [true, true, state('Hugo').id]);
  assert.deepEqual([evening.questions.map(one => one.name), evening.door.map(one => one.name), state('Daniel').wouldFit], [['Mateo Silva'], ['Priya Raman'], [evening.door[0]!.id]]);
});
test('days and evenings', () => {
  assert.deepEqual([addDays('2026-12-31', 1), addDays('2026-03-28', 2), addDays('2028-02-28', 1)], ['2027-01-01', '2026-03-30', '2028-02-29']);
  assert.deepEqual([eveningOf(at('2026-12-19', '04:59')), eveningOf(at('2026-12-19', '05:00'))], ['2026-12-18', '2026-12-19']);
  assert.equal(at('2026-12-18', '20:00') + 90, at('2026-12-18', '21:30'));
});
