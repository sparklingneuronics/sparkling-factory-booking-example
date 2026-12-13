// npm run db:drop    removes this folder's own data file, the test host's password and the made-up guests' links. Nothing else.
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { dataFile, dataFolder } from '../src/database.ts';

const file = dataFile(), there = existsSync(file);
for (const one of [file, `${file}-wal`, `${file}-shm`, join(dataFolder(), 'host-password.txt'), join(dataFolder(), 'guest-links.txt')]) rmSync(one, { force: true });
console.log(there ? `Removed: ${file}\nIf the app is still running, stop it: it has lost its data file.` : 'There was no data file.');
