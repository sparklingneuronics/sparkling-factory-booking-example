// Opening the data file, making a new one, and "everything or nothing" for each action.
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { madeUpRoom } from './settings.ts';

const project = fileURLToPath(new URL('..', import.meta.url));
export const dataFolder = () => process.env.DATA_DIR || join(project, 'data');
export const dataFile = () => join(dataFolder(), 'restaurant.db');

function prepare(db: DatabaseSync): DatabaseSync {
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  // Saved before anybody reads "booked", also if the power goes. On a Mac the disk writes at once only when it's asked with fullfsync; elsewhere that changes nothing.
  db.exec('PRAGMA fullfsync = ON; PRAGMA checkpoint_fullfsync = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
  return db;
}
const VERSION = 3;                                         // of the data file, the same as at the end of schema.sql
const versionOf = (db: DatabaseSync) => (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
function reading<T>(file: string, work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(file, { readOnly: true });
  try { db.exec('PRAGMA busy_timeout = 5000'); return work(db); } finally { db.close(); }
}
export function openDatabase(file = dataFile(), tell = (line: string) => console.log(line)): DatabaseSync {
  if (!existsSync(file)) throw new Error('There is no data file yet. Make one with:  npm run db:new');
  const version = reading(file, versionOf);                // only looked at: a file that isn't ours to use stays exactly as it is
  if (version === 2) bringUpToDate(file, tell);
  else if (version !== VERSION) throw new Error(`The data file has version ${version}, and this app needs version ${VERSION}. Nothing was changed, and everything in it is still there. Please start the version of the app that it belongs to.`);
  return prepare(new DatabaseSync(file));
}

// FROM VERSION 2 TO 3: the table of the browsers where the host has signed in before. Everything else stays as it is.
const TO_3 = `CREATE TABLE marks (
  mark_hash TEXT PRIMARY KEY,
  ends_ms   INTEGER NOT NULL
) STRICT;
PRAGMA user_version = 3;`;
function bringUpToDate(file: string, tell: (line: string) => void) {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout = 30000; PRAGMA fullfsync = ON; PRAGMA synchronous = FULL;');
    // From here on nobody else can write, so the copy holds everything up to the change. A second start of the app waits here, and then finds that it's done.
    const copy = transaction(db, () => {
      if (versionOf(db) !== 2) return null;
      const written = copyOf(file); db.exec(TO_3); return written;
    });
    if (copy) tell(`The data file was brought up to date for this version of the app. A copy of it as it was before: ${copy}`);
  } catch (error) {
    throw new Error(`The data file has to be brought up to date for this version of the app, after a copy of it is written beside it, and that didn't work. Nothing was changed, and everything in it is still there. The reason: ${error instanceof Error ? error.message : 'unknown'}`);
  } finally { db.close(); }
}
// A complete copy beside the file, also of what is still only in its -wal. SQLite writes it, under another name until it's whole and checked. Only while nobody else can write.
function copyOf(file: string): string {
  const name = (i: number) => join(dirname(file), `${basename(file, '.db')}-before-version-3${i > 1 ? `-${i}` : ''}.db`);
  let i = 1; while (existsSync(name(i))) i++;              // a copy that's there already is never written over
  const copy = name(i), part = `${copy}.part`;
  rmSync(part, { force: true });                           // half a copy, from a start that was cut off
  closeSync(openSync(part, 'wx', 0o600));                  // SQLite writes into an empty file, so that nobody else can read it at any moment
  try {
    reading(file, db => db.prepare('VACUUM INTO ?').run(part));
    reading(part, db => { if (versionOf(db) !== 2 || (db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check !== 'ok') throw new Error("the copy isn't complete"); });
    onDisk(part); renameSync(part, copy); onDisk(dirname(copy));
  } catch (error) { rmSync(part, { force: true }); throw error; }
  return copy;
}
function onDisk(path: string) { const file = openSync(path, 'r'); try { fsyncSync(file); } finally { closeSync(file); } }

export function createDatabase(file: string, room = madeUpRoom): DatabaseSync {
  if (file !== ':memory:' && existsSync(file)) throw new Error('There is a data file already, so no new one was made. Nothing was changed.  npm start  opens it.');
  const db = prepare(new DatabaseSync(file));
  if (file !== ':memory:') chmodSync(file, 0o600);
  transaction(db, () => {
    db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
    for (const { id, seats, byWindow } of room.tables) db.prepare('INSERT INTO tables (id, seats, by_window) VALUES (?, ?, ?)').run(id, seats, Number(byWindow));
    for (const [first, second] of room.joins) db.prepare('INSERT INTO joins (first, second) VALUES (?, ?)').run(first, second);
  });
  return db;
}

// IMMEDIATE takes the right to write at once, so what `work` reads can't change under it, not even from another program.
export function transaction<T>(db: DatabaseSync, work: () => T): T {
  if (db.isTransaction) return work();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}
