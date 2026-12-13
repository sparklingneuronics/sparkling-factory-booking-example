// Run several times at once by same-moment.test.ts: tries to book the same table as fast as it can, as a program of its own.
import { openDatabase } from '../src/database.ts';
import { at } from '../src/time.ts';
import { book } from '../src/rules.ts';
import { newId } from './app.ts';

const [file, start] = process.argv.slice(2) as [string, string], db = openDatabase(file), clock = { ms: () => at('2026-12-18', '12:00') * 60_000, pretend: true };
while (Date.now() < Number(start)) { /* all start in the same moment */ }
let won = 0, full = 0, other = 0;
for (let i = 0; i < 25; i++) {
  try { book({ db, clock }, { requestId: newId(), name: 'Taker', phone: '07700 900000', people: 2, day: '2026-12-18', time: '20:00', wish: 'any' }); won++; }
  catch (error) { if ((error as { code?: string }).code === 'full') full++; else other++; }
}
console.log(JSON.stringify({ won, full, other }));
