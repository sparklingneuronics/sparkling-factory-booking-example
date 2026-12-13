// Opening the data file, making a new one, and "everything or nothing" for each action.
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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
export function openDatabase(file = dataFile()): DatabaseSync {
  if (!existsSync(file)) throw new Error('There is no data file yet. Make one with:  npm run db:new');
  const db = prepare(new DatabaseSync(file));
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (version !== 2) { db.close(); throw new Error('The data file is from another version of the app. Make a new one with:  npm run db:drop  and  npm run db:new'); }
  return db;
}
export function createDatabase(file: string, room = madeUpRoom): DatabaseSync {
  if (file !== ':memory:' && existsSync(file)) throw new Error('There is a data file already. Remove it first with:  npm run db:drop');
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
