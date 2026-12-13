// Time. The app counts in whole minutes, as the clock on the wall does: a Minute is the number of minutes since 1970.
// Days ("2026-12-18") and times ("19:30") are always this Mac's local time.
import { settings } from './settings.ts';

export type Minute = number;
export type Clock = { ms(): number; pretend: boolean };

const two = (n: number) => String(n).padStart(2, '0');
const dayText = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

export const minuteOf = (ms: number): Minute => Math.floor(ms / 60_000);
export const dayOf = (minute: Minute) => dayText(new Date(minute * 60_000));
export function timeOf(minute: Minute): string {
  const d = new Date(minute * 60_000);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}
export function at(day: string, time: string): Minute {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number], [hour, minute] = time.split(':').map(Number) as [number, number];
  return minuteOf(new Date(y, m - 1, d, hour, minute).getTime());
}
export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return dayText(new Date(y, m - 1, d + days));
}
export function weekday(day: string): number {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d).getDay();
}
export const isDay = (text: unknown): text is string =>
  typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text) && addDays(text, 0) === text;

// An evening goes on after midnight: 00:30 on Saturday is still Friday's evening.
export const eveningOf = (minute: Minute) => (timeOf(minute) < settings.opening.eveningEnds ? addDays(dayOf(minute), -1) : dayOf(minute));
export const eveningEnd = (day: string): Minute => at(addDays(day, 1), settings.opening.eveningEnds);

export const startTimes: string[] = (() => {
  const { first, last, everyMinutes } = settings.opening, list: string[] = [];
  const [hour, minute] = first.split(':').map(Number) as [number, number];
  for (let t = hour * 60 + minute; ; t += everyMinutes) {
    const text = `${two(Math.floor(t / 60))}:${two(t % 60)}`;
    if (text > last) return list;
    list.push(text);
  }
})();

// The real clock, or for practice and tests a pretend one, which goes on from its start like a real one.
export function clockFrom(env: Record<string, string | undefined>): Clock {
  const pretend = env.PRETEND_NOW;
  if (!pretend) return { ms: () => Date.now(), pretend: false };
  if (env.PRACTICE !== '1') throw new Error('PRETEND_NOW works only together with PRACTICE=1. Without it the app uses the real time.');
  const [, day, time] = /^(\d{4}-\d{2}-\d{2})T(([01]\d|2[0-3]):[0-5]\d)$/.exec(pretend) ?? [];
  if (!isDay(day) || !time) throw new Error('PRETEND_NOW must look like 2026-12-18T20:10.');
  const start = at(day, time) * 60_000, since = performance.now();
  return { ms: () => start + Math.floor(performance.now() - since), pretend: true };
}
