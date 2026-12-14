// A data file from the version before (2) is brought up to date when the app starts, after a copy of it was written. The old files are made by that version's own code, out of git.
import { test, after, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase, openDatabase } from '../src/database.ts';

const VERSION_2 = '6867946';                              // the last commit whose data files have version 2
const project = fileURLToPath(new URL('..', import.meta.url)), COPY = 'restaurant-before-version-3.db';
const old = mkdtempSync(join(tmpdir(), 'rb-old-')); after(() => rmSync(old, { recursive: true, force: true }));
execFileSync('tar', ['-x', '-C', old], { input: execFileSync('git', ['archive', VERSION_2, 'src', 'scripts', 'package.json'], { cwd: project, maxBuffer: 50_000_000 }) });

const folderFor = (t: TestContext) => { const folder = mkdtempSync(join(tmpdir(), 'rb-')); t.after(() => rmSync(folder, { recursive: true, force: true })); return folder; };
const environment = (folder: string, more = {}) => { const { PRACTICE, PRETEND_NOW, ...env } = process.env; return { ...env, DATA_DIR: folder, PORT: '8507', ...more }; };
const run = (script: string, folder: string, ...args: string[]) => { const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], { cwd: project, env: environment(folder), encoding: 'utf8', timeout: 20_000 }); return { status, out: stdout + stderr }; };
// The old version's busy Friday. With `crashed` one more guest books, and then the program is killed: that booking is only in the file beside it, the -wal.
function oldFile(t: TestContext, crashed = false) {
  const folder = folderFor(t), file = join(folder, 'restaurant.db'), made = run(join(old, 'scripts/db-new.ts'), folder, '--evening'); assert.equal(made.status, 0, made.out);
  if (crashed) {
    const code = `const { openDatabase } = await import(${JSON.stringify(join(old, 'src/database.ts'))}), { book } = await import(${JSON.stringify(join(old, 'src/rules.ts'))}), { at } = await import(${JSON.stringify(join(old, 'src/time.ts'))});
      book({ db: openDatabase(), clock: { ms: () => at('2026-12-18', '20:11') * 60000, pretend: true } }, { requestId: 'a'.repeat(32), name: 'In The Wal', phone: '07700 900999', note: '', people: 2, day: '2026-12-19', time: '20:00', wish: 'any' }); process.kill(process.pid, 'SIGKILL');`;
    const { signal, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: environment(folder), encoding: 'utf8' }); assert.equal(signal, 'SIGKILL', stderr); assert.ok(statSync(`${file}-wal`).size > 0);
  }
  return { folder, file };
}
// Every row of every table, and the version. Read from a copy of the files, so that looking changes nothing.
function everything(file: string) {
  const folder = mkdtempSync(join(tmpdir(), 'rb-look-')), copy = join(folder, 'look.db');
  try {
    for (const end of ['', '-wal']) if (existsSync(file + end)) copyFileSync(file + end, copy + end);
    const db = new DatabaseSync(copy), tables = (db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(one => one.name);
    const rows = Object.fromEntries(tables.map(name => [name, db.prepare(`SELECT * FROM "${name}"`).all().map(row => ({ ...row })).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))])), { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
    const schema = (db.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY type, name').all() as { type: string; name: string; sql: string | null }[]).map(one => [one.type, one.name, one.sql?.replace(/--.*$/gm, '').replace(/\s+/g, ' ')]);
    db.close(); return { version, rows, schema };
  } finally { rmSync(folder, { recursive: true }); }
}
const copies = (folder: string) => readdirSync(folder).filter(name => name.startsWith('restaurant-before')).sort();
const quiet = () => {};

for (const crashed of [false, true]) test(`a file of version 2${crashed ? ', also after the old app was killed,' : ''} is brought to version 3: nothing is lost, and the copy beside it is complete and only for this user`, t => {
  const { folder, file } = oldFile(t, crashed), before = everything(file), said: string[] = []; assert.equal(before.version, 2); assert.ok(before.rows.bookings!.length > 20 && before.rows.history!.length > 20 && before.rows.host!.length === 1);
  assert.equal(before.rows.bookings!.some((one: any) => one.name === 'In The Wal'), crashed);
  openDatabase(file, line => said.push(line)).close(); const now = everything(file), { marks, ...rows } = now.rows;
  assert.equal(now.version, 3); assert.deepEqual(rows, before.rows); assert.deepEqual(marks, []);
  assert.deepEqual(copies(folder), [COPY]); assert.deepEqual(everything(join(folder, COPY)), before); assert.equal(statSync(join(folder, COPY)).mode & 0o777, 0o600); assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(said.length, 1); assert.ok(said[0]!.includes(join(folder, COPY)));
  const fresh = join(folder, 'fresh.db'); createDatabase(fresh).close(); assert.deepEqual(now.schema, everything(fresh).schema, 'the same as a new file');
  openDatabase(file, line => said.push(line)).close(); assert.deepEqual([copies(folder), said.length], [[COPY], 1], 'the next start has nothing to do');
});
test('a copy that is there already is never written over, and an old copy put back in place is brought up to date again', t => {
  const { folder, file } = oldFile(t), precious = 'not to be touched'; writeFileSync(join(folder, COPY), precious); const before = everything(file);
  openDatabase(file, quiet).close(); assert.equal(readFileSync(join(folder, COPY), 'utf8'), precious); assert.deepEqual(copies(folder), ['restaurant-before-version-3-2.db', COPY]); assert.deepEqual(everything(join(folder, 'restaurant-before-version-3-2.db')), before);
  rmSync(file); copyFileSync(join(folder, 'restaurant-before-version-3-2.db'), file); openDatabase(file, quiet).close(); assert.equal(everything(file).version, 3); assert.equal(copies(folder).length, 3);
});
test('if the copy can\'t be written, the app doesn\'t start, says why, and changes nothing', t => {
  const { folder, file } = oldFile(t), bytes = readFileSync(file); mkdirSync(join(folder, `${COPY}.part`));           // a folder is in the way, so nothing can be written there
  const { status, out } = run('src/main.ts', folder); assert.equal(status, 1); assert.match(out, /copy/); assert.match(out, /[Nn]othing was changed/); assert.doesNotMatch(out, /db:drop|db:new|is open at/);
  assert.ok(readFileSync(file).equals(bytes)); assert.deepEqual(copies(folder), [`${COPY}.part`]);
  rmSync(join(folder, `${COPY}.part`), { recursive: true }); openDatabase(file, quiet).close(); assert.equal(everything(file).version, 3, 'and the next start does it');
});
test('if bringing it up to date fails after the copy, the file is as it was', t => {
  const { folder, file } = oldFile(t), db = new DatabaseSync(file); db.exec('CREATE TABLE marks (other TEXT)'); db.close(); const before = everything(file);
  assert.throws(() => openDatabase(file, quiet), /[Nn]othing was changed/); assert.deepEqual(everything(file), before); assert.deepEqual(everything(join(folder, COPY)), before);
});
test('a file of any other version is refused and left exactly as it is, and nobody is told to delete it', t => {
  for (const version of [0, 1, 4]) for (const mode of ['WAL', 'DELETE']) {
    const folder = folderFor(t), file = join(folder, 'restaurant.db'), db = new DatabaseSync(file); db.exec(`PRAGMA journal_mode = ${mode}; CREATE TABLE kept (a); INSERT INTO kept VALUES (7); PRAGMA user_version = ${version}`); db.close(); const bytes = readFileSync(file);
    const { status, out } = run('src/main.ts', folder); assert.equal(status, 1); assert.match(out, new RegExp(`version ${version}\\b`)); assert.doesNotMatch(out, /db:drop|db:new|remove|delete/i); assert.ok(readFileSync(file).equals(bytes)); assert.deepEqual(everything(file).rows, { kept: [{ a: 7 }] }); t.diagnostic(`${mode}: ${readdirSync(folder)}`);
  }
});
test('the old app is still running, and even in the middle of writing: the copy has that booking too, and the old app can go on', async t => {
  const { folder, file } = oldFile(t), { openDatabase: openOld } = await import(join(old, 'src/database.ts')), running = openOld(file) as DatabaseSync; t.after(() => running.close());
  const code = `const { openDatabase } = await import(${JSON.stringify(join(project, 'src/database.ts'))}); console.log('ready'); openDatabase().close();`;
  running.exec("BEGIN IMMEDIATE; UPDATE bookings SET note = 'written meanwhile' WHERE id = 1"); const starting = spawn(process.execPath, ['--input-type=module', '-e', code], { env: environment(folder) }); let out = ''; starting.stdout.on('data', part => { out += part; });
  while (!out.includes('ready')) await new Promise(done => setTimeout(done, 20)); await new Promise(done => setTimeout(done, 300)); assert.deepEqual(copies(folder), [], 'it waits'); running.exec('COMMIT'); await new Promise(done => starting.on('close', done));
  for (const one of [file, join(folder, COPY)]) assert.equal((everything(one).rows.bookings as any[]).find(of => of.id === 1).note, 'written meanwhile');
  running.exec("UPDATE bookings SET note = 'after it' WHERE id = 2"); const db = openDatabase(file, quiet); assert.equal((db.prepare('SELECT note FROM bookings WHERE id = 2').get() as { note: string }).note, 'after it'); db.close();
});
test('db:drop leaves the copies, and says so; db:new with a file there tells nobody to delete it', t => {
  const { folder, file } = oldFile(t); openDatabase(file, quiet).close(); const bytes = readFileSync(join(folder, COPY));
  const refused = run('scripts/db-new.ts', folder); assert.equal(refused.status, 1); assert.doesNotMatch(refused.out, /db:drop|remove|delete/i); assert.ok(existsSync(file));
  const { status, out } = run('scripts/db-drop.ts', folder); assert.equal(status, 0); assert.equal(existsSync(file), false); assert.ok(readFileSync(join(folder, COPY)).equals(bytes)); assert.ok(out.includes(COPY));
});
test('four programs open the old file in the same moment, again and again: one brings it up to date, with one copy, and all of them can work', async t => {
  for (let round = 0; round < 5; round++) {
    const { folder, file } = oldFile(t, round % 2 === 1), before = everything(file), start = Date.now() + 700;
    const code = `const { openDatabase } = await import(${JSON.stringify(join(project, 'src/database.ts'))}); while (Date.now() < ${start}); const db = openDatabase(undefined, () => console.log('upgraded')); console.log(db.prepare('SELECT count(*) AS n FROM marks').get().n + ' marks'); db.close();`;
    const results = await Promise.all(Array.from({ length: 4 }, () => new Promise<string>(done => { const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: environment(folder) }); let out = ''; for (const from of [child.stdout, child.stderr]) from.on('data', part => { out += part; }); child.on('close', () => done(out)); })));
    for (const out of results) assert.match(out, /^(upgraded\n)?0 marks\n$/); assert.equal(results.filter(out => out.includes('upgraded')).length, 1);
    const { marks, ...rows } = everything(file).rows; assert.deepEqual(rows, before.rows); assert.deepEqual(marks, []); assert.deepEqual(copies(folder), [COPY]); assert.deepEqual(everything(join(folder, COPY)), before);
  }
});
test('the app itself, started twice at once with an old file: one runs, with every booking, the guests\' links and the host\'s password; the other finds the port taken', async t => {
  const { folder, file } = oldFile(t), before = everything(file), outs = ['', ''];
  const apps = outs.map((_, i) => { const child = spawn(process.execPath, ['src/main.ts'], { cwd: project, env: environment(folder, { PRACTICE: '1', PRETEND_NOW: '2026-12-18T20:16' }) }); for (const from of [child.stdout, child.stderr]) from.on('data', part => { outs[i] += part; }); return child; });
  t.after(() => { for (const app of apps) app.kill('SIGTERM'); });
  for (let wait = 0; wait < 100 && !outs.every(out => /PRACTICE:|is taken/.test(out)); wait++) await new Promise(done => setTimeout(done, 50));
  assert.ok(outs.every(out => /PRACTICE:|is taken/.test(out)), outs.join('\n---\n')); assert.deepEqual(copies(folder), [COPY]); assert.equal(outs.filter(out => out.includes(COPY)).length, 1);
  if (!outs.some(out => out.includes('PRACTICE:'))) return t.skip('port 8507 is in use');
  const at = 'http://localhost:8507', links = [...readFileSync(join(folder, 'guest-links.txt'), 'utf8').matchAll(/^(.+): \/b\/(.+)$/gm)];
  for (const [, name, link] of links) assert.equal(((await (await fetch(`${at}/api/bookings/${link}`)).json()) as any).booking.name, name);
  const signed = await fetch(`${at}/api/host/sign-in`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: readFileSync(join(folder, 'host-password.txt'), 'utf8').trim() }) }); assert.equal(signed.status, 200);
  const evening = await (await fetch(`${at}/api/host/evening`, { headers: { cookie: signed.headers.getSetCookie().map(one => one.split(';')[0]).join('; ') } })).json() as any; assert.ok(evening.bookings.length > 15); assert.equal(evening.questions.length, 1);
  const names = (rows: any) => rows.bookings.map((one: any) => `${one.id} ${one.name}`); assert.deepEqual(names(everything(file).rows), names(before.rows));
});
