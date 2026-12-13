// A made-up busy Friday, modelled on the mock's. Everybody in it is invented. It goes through the same rules as real guests and a real host would.
import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { stayFor } from '../src/settings.ts';
import { at } from '../src/time.ts';
import { addAtDoor, book, hostAct, sayLate, type Context } from '../src/rules.ts';

export const FRIDAY = '2026-12-18', SATURDAY = '2026-12-19', LATEST = '23:30';
export const USUAL_TIME = '20:10';                         // two tables are late then, and people wait at the door

type Guest = { name: string; phone?: string; people: number; time: string; wish?: 'window' | 'any'; note?: string; day?: string; booksAt?: string; comes?: number; leaves?: string; yesAt?: string; saysLate?: [string, number] };
const GUESTS: Guest[] = [
  { name: 'Oliver Brandt', people: 2, time: '17:30', wish: 'window', comes: 3 },
  { name: 'Fatima Rahmani', people: 4, time: '17:30', wish: 'window', comes: 0 },
  { name: 'Claire Dubois', people: 4, time: '17:30', comes: 5 },
  { name: 'Beatriz Almeida', people: 5, time: '17:30', comes: 2 },
  { name: 'Tobias Meyer', people: 3, time: '18:00', comes: 6 },
  { name: 'Aisha Karim', people: 4, time: '17:30', comes: 2, note: 'No pork for all four' },
  { name: 'Henrik Sørensen', people: 3, time: '17:30', comes: 1 },
  { name: 'William Ashdown', people: 6, time: '18:00', comes: 7, note: 'A wheelchair, please leave some room' },
  { name: 'Hugo Lindqvist', people: 2, time: '18:00', comes: 4, leaves: '20:31' },            // sits longer than planned, and Sofia has that table next
  { name: 'Grace Whitmore', people: 2, time: '18:30', wish: 'window', comes: 0 },
  { name: 'Anneliese Konstantinopoulou-Featherstonehaugh', people: 2, time: '19:30', wish: 'window', comes: 4, note: 'Coeliac: no gluten at all' },
  { name: 'Jonas Becker', people: 3, time: '19:30', wish: 'window', comes: 1 },
  { name: 'Nadia Petrova', people: 4, time: '21:30', wish: 'window', comes: 3 },
  { name: 'Sofia Marchetti', people: 2, time: '20:30', wish: 'window', comes: 2 },
  { name: 'Lucas Fontaine', people: 2, time: '21:30', comes: 0 },
  // the mock's four: Maya comes, Elena's eight got their yes, Ivan says he's late, Daniel says nothing
  { name: 'Maya Lindgren', phone: '07700 900142', people: 2, time: '20:00', wish: 'window', booksAt: '12:10', comes: 2, note: "One of us can't eat nuts" },
  { name: 'Ivan Petrov', phone: '07700 900387', people: 7, time: '20:00', booksAt: '12:40', note: 'One high chair, please', saysLate: ['19:52', 20] },
  { name: 'Daniel Okonkwo', phone: '07700 900218', people: 4, time: '20:00', booksAt: '17:20' },
  { name: 'Elena Vasquez-Moreau', phone: '07700 900655', people: 8, time: '19:30', booksAt: '16:31', yesAt: '17:05', comes: 3, note: "My father's 70th birthday, we bring a cake" },
  { name: 'Mateo Silva', phone: '07700 900871', people: 8, time: '19:30', day: SATURDAY, booksAt: '18:20', note: 'Two children, two high chairs' },      // still waits for an answer
];
const DOOR = [{ name: 'Priya Raman', people: 4, comes: '20:05' }];

// Plays the evening up to `time`, and gives back the guests' links.
export function busyEvening(db: DatabaseSync, time = USUAL_TIME): { name: string; link: string }[] {
  let now = at(FRIDAY, '10:00');
  const context: Context = { db, clock: { ms: () => now * 60_000, pretend: true } }, links: { name: string; link: string }[] = [];
  const plan: [number, () => void][] = [], requestId = () => randomBytes(16).toString('hex'), on = (hhmm: string) => at(FRIDAY, hhmm);
  GUESTS.forEach((guest, i) => {
    let id = 0, link = '';
    const { name, people, time, wish = 'any', note = '', day = FRIDAY, phone = `07700 900${401 + i * 7}` } = guest, start = at(day, time);
    plan.push([on(guest.booksAt ?? '10:00'), () => {
      const one = book(context, { requestId: requestId(), name, phone, note, people, day, time, wish });
      id = one.id; link = one.link!; links.push({ name, link });
    }]);
    if (guest.yesAt) plan.push([on(guest.yesAt), () => { hostAct(context, id, 'yes'); }]);
    if (guest.saysLate) { const [when, minutes] = guest.saysLate; plan.push([on(when), () => { sayLate(context, link, minutes); }]); }
    if (guest.comes !== undefined) {
      plan.push([start + guest.comes, () => { hostAct(context, id, 'arrived'); }]);
      plan.push([guest.leaves ? on(guest.leaves) : start + stayFor(people) - 4, () => { hostAct(context, id, 'left'); }]);
    }
  });
  for (const { name, people, comes } of DOOR) plan.push([on(comes), () => { addAtDoor(context, { requestId: requestId(), name, people }); }]);
  const end = on(time);
  for (const [when, act] of plan.map((one, i) => [...one, i] as const).sort((a, b) => a[0] - b[0] || a[2] - b[2])) if (when <= end) { now = when; act(); }
  return links;
}
export const isEveningTime = (time: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time) && time >= '10:00' && time <= LATEST;
