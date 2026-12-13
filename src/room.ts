// Which table is free, and which one the app takes (BK-2, BK-3). A spot is one table, [5], or two pushed together, [5, 6].
import type { DatabaseSync } from 'node:sqlite';
import { eveningEnd, eveningOf, type Minute } from './time.ts';
import { stayFor } from './settings.ts';

export type Spot = number[];
export type Wish = 'window' | 'any';
export type Hold = { booking: number; table: number; from: Minute; planned: Minute; until: Minute; sitting: boolean };

// What the host is told about one party at the door: `fits` is free for them now, the table to offer first. `next` is named for later. `behind` is who has waited longer, and is named what fits.
export type Advice = { fits: Spot[]; offered: boolean; next: { spot: Spot; time: Minute } | null; behind: number | null };

export class Room {
  readonly tables = new Map<number, { id: number; seats: number; byWindow: boolean }>();
  readonly joins: [number, number][];
  readonly spots: Spot[];
  holds: Hold[];
  readonly now: Minute;

  constructor(db: DatabaseSync, now: Minute) {
    this.now = now;
    for (const row of db.prepare('SELECT id, seats, by_window FROM tables ORDER BY id').all() as { id: number; seats: number; by_window: number }[])
      this.tables.set(row.id, { id: row.id, seats: row.seats, byWindow: row.by_window === 1 });
    this.joins = (db.prepare('SELECT first, second FROM joins ORDER BY first').all() as { first: number; second: number }[]).map(row => [row.first, row.second]);
    this.spots = [...[...this.tables.keys()].map(id => [id]), ...this.joins];
    const rows = db.prepare('SELECT booking_id, table_id, from_min, until_min, sitting FROM holds WHERE active = 1 AND (until_min > ? OR sitting = 1)').all(now - 24 * 60) as
      { booking_id: number; table_id: number; from_min: number; until_min: number; sitting: number }[];
    this.holds = rows.map(row => ({
      booking: row.booking_id, table: row.table_id, from: row.from_min, planned: row.until_min, sitting: row.sitting === 1,
      // Whoever still sits there after the planned time has the table until the host taps "They've left". Nobody knows when, so it isn't offered again this evening.
      until: row.sitting === 1 && row.until_min <= now ? eveningEnd(eveningOf(row.from_min)) : row.until_min,
    }));
  }

  seats(spot: Spot) { return spot.reduce((sum, id) => sum + this.tables.get(id)!.seats, 0); }
  byWindow(spot: Spot) { return spot.every(id => this.tables.get(id)!.byWindow); }
  isSpot(spot: Spot) { return this.spots.some(one => same(one, spot)); }

  isFree(spot: Spot, from: Minute, until: Minute, except?: number) {
    return !this.holds.some(hold => hold.booking !== except && spot.includes(hold.table) && hold.from < until && hold.until > from);
  }
  // For Undo: has anybody been given this table for a part of that time? Who was sitting there before, longer than planned, doesn't count.
  isStillOurs(spot: Spot, from: Minute, until: Minute, except: number) {
    return !this.holds.some(hold => hold.booking !== except && spot.includes(hold.table) && hold.from < until && hold.planned > from);
  }
  // Big enough; and two tables are pushed together only for a group that fits at neither of them.
  fits(spot: Spot, people: number, wish: Wish) {
    return this.seats(spot) >= people && (wish === 'any' || this.byWindow(spot)) && (spot.length === 1 || spot.every(id => this.tables.get(id)!.seats < people));
  }
  // The smallest fit first. Where two are as small: one table before two, inside before the window if they said "anywhere", then the lower number.
  choices(people: number, wish: Wish, from: Minute, until: Minute, except?: number): Spot[] {
    const inside = (spot: Spot) => (wish === 'any' && this.byWindow(spot) ? 1 : 0);
    return this.spots.filter(spot => this.fits(spot, people, wish) && this.isFree(spot, from, until, except))
      .sort((a, b) => this.seats(a) - this.seats(b) || a.length - b.length || inside(a) - inside(b) || a[0]! - b[0]!);
  }
  // For people who are here now: free for their whole time, from this minute.
  choicesNow(people: number, except?: number) { return this.choices(people, 'any', this.now, this.now + stayFor(people), except); }

  // DOOR-1: whoever has waited longest is named a table first, and no table is named twice for the same time. Only advice: the host may seat anybody at whatever `fits`.
  adviseDoor(waiting: { id: number; people: number }[]): Map<number, Advice> {
    const named: Hold[] = [], told = Object.assign(Object.create(Room.prototype) as Room, this), end = eveningEnd(eveningOf(this.now));
    return new Map(waiting.map(({ id, people }) => {
      const stay = stayFor(people), fits = this.choicesNow(people);
      told.holds = [...this.holds, ...named];
      // Now, or else the first planned end after which something fits. Those who stay longer than planned don't count, nobody knows when they leave.
      const times = [this.now, ...new Set(told.holds.map(hold => hold.until).filter(time => time > this.now && time < end).sort((a, b) => a - b))];
      const next = times.values().map(time => ({ time, spot: told.choices(people, 'any', time, time + stay)[0]! })).find(one => one.spot) ?? null, offered = next?.time === this.now;
      const behind = fits.length && !offered ? named.find(hold => fits[0]!.includes(hold.table) && hold.from < this.now + stay && hold.until > this.now)!.booking : null;
      if (next) for (const table of next.spot) named.push({ booking: id, table, from: next.time, planned: next.time + stay, until: next.time + stay, sitting: false });
      return [id, { fits: offered ? [next!.spot, ...fits.filter(spot => !same(spot, next!.spot))] : fits, offered, next: offered ? null : next, behind }];
    }));
  }

  whoSitsAt(spot: Spot, except?: number): Hold | undefined { return this.holds.find(hold => hold.sitting && hold.booking !== except && spot.includes(hold.table)); }
  // The next party that has one of these tables and isn't sitting there, this evening.
  nextAt(spot: Spot, from: Minute, except?: number): Hold | undefined {
    const end = eveningEnd(eveningOf(this.now));
    return this.holds.filter(hold => !hold.sitting && hold.booking !== except && spot.includes(hold.table) && hold.planned > from && hold.from < end).sort((a, b) => a.from - b.from)[0];
  }
}
export const same = (a: Spot, b: Spot) => a.length === b.length && a.every(id => b.includes(id));
export const tablesText = (spot: Spot) => (spot.length > 1 ? `tables ${spot.join(' and ')}` : `table ${spot[0]}`);
export const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);
