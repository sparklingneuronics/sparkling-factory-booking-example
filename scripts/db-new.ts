// npm run db:new                        the room and a test host
// npm run db:new -- --evening           and a made-up busy Friday, as it stands at 20:10
// npm run db:new -- --evening 19:52     the same at another time
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createDatabase, dataFile, dataFolder } from '../src/database.ts';
import { setPassword } from '../src/sign-in.ts';
import { busyEvening, FRIDAY, isEveningTime, USUAL_TIME } from './evening.ts';

const [flag, time = USUAL_TIME, ...rest] = process.argv.slice(2);
if ((flag !== undefined && flag !== '--evening') || rest.length || !isEveningTime(time)) {
  console.error('Use:  npm run db:new   or   npm run db:new -- --evening   or   npm run db:new -- --evening 19:52');
  process.exit(1);
}
const folder = dataFolder(), file = dataFile(), passwordFile = join(folder, 'host-password.txt'), linksFile = join(folder, 'guest-links.txt');
let made = false;
try {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const db = createDatabase(file); made = true;
  const password = randomBytes(15).toString('base64url');
  await setPassword(db, password);
  writeFileSync(passwordFile, password + '\n', { mode: 0o600 });
  console.log(`A new data file: ${file}\nThe test host's password is in: ${passwordFile}`);
  if (flag) {
    const links = busyEvening(db, time);
    writeFileSync(linksFile, links.map(({ name, link }) => `${name}: /b/${link}\n`).join(''), { mode: 0o600 });
    console.log(`A made-up busy Friday is in it. The made-up guests' links are in: ${linksFile}\nStart it at the right moment:  PRACTICE=1 PRETEND_NOW=${FRIDAY}T${time} npm start`);
  }
  db.close();
} catch (error) {
  if (made) for (const one of [file, `${file}-wal`, `${file}-shm`, passwordFile, linksFile]) rmSync(one, { force: true });     // half a data file is worse than none
  console.error(error instanceof Error ? error.message : 'No data file was made.');
  process.exit(1);
}
