// npm run db:drop    removes this folder's own data file, the test host's password and the made-up guests' links. Nothing else: copies from before an upgrade stay.
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { dataFile, dataFolder } from '../src/database.ts';

const file = dataFile(), there = existsSync(file);
for (const one of [file, `${file}-wal`, `${file}-shm`, join(dataFolder(), 'host-password.txt'), join(dataFolder(), 'guest-links.txt')]) rmSync(one, { force: true });
const copies = existsSync(dataFolder()) ? readdirSync(dataFolder()).filter(name => /-before-version-\d+(-\d+)?\.db$/.test(name)) : [];
console.log(there ? `Removed: ${file}\nIf the app is still running, stop it: it has lost its data file.` : 'There was no data file.');
if (copies.length) console.log(`Still there, with the bookings from before an upgrade: ${copies.map(name => join(dataFolder(), name)).join(', ')}`);
