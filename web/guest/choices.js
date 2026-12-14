// What the guest has chosen, and what happens when a choice stops being possible. Nothing about the page is in here, so that the tests can use it.
// `free` is the answer of /api/times, `chosen` is { people, day, time, wish }, with '' for what isn't chosen yet.
import { dayName, people } from '../shared/words.js';

export const dayIn = (free, chosen) => free.days.find(one => one.day === chosen.day);
export const slotIn = (free, chosen) => dayIn(free, chosen)?.times.find(one => one.time === chosen.time);
export const fitsWindow = (free, chosen) => chosen.people <= free.windowSeats;
const firstDay = free => (free.days.find(one => one.times.some(time => time.any)) ?? free.days.find(one => one.open)).day;

// Takes away what isn't possible any more, and answers with what was lost, to tell the guest: { text, time, window } or null.
// `changed` is true when the guest has just changed something, and false when the world has: somebody was faster, or the time is over. Their own booking is the guest's change, too.
export function tidy(free, chosen, changed) {
  const { day, time } = chosen, small = fitsWindow(free, chosen), wanted = chosen.wish === 'window';
  if (!dayIn(free, chosen)?.open) {                        // at the beginning, or after midnight
    Object.assign(chosen, { day: firstDay(free), time: '' });
    return day ? { text: `${dayName(day)} can't be booked any more. Please choose another day.`, time: '', window: false } : null;
  }
  if (!small) chosen.wish = 'any';                         // no window table is big enough
  const slot = slotIn(free, chosen), at = `${time} on ${dayName(day)}`;      // the day too: they may be looking at another one by the time they read it
  if (time && !slot?.any) {
    chosen.time = '';
    if (wanted && small) chosen.wish = '';
    const over = chosen.day === free.now.day && time < free.now.time;
    return { text: over ? `It's after ${time} now, so ${at} can't be booked any more.` : changed ? `${at} isn't free for ${people(chosen.people)}.` : `${at} isn't free any more: somebody was faster.`, time, window: wanted && small };
  }
  if (wanted && !small) return { text: `Our window tables seat up to ${free.windowSeats}, so we look for room anywhere.`, time: '', window: false };
  if (wanted && time && !slot.window) {
    chosen.wish = '';
    return { text: changed ? `No window table is free at ${at}.` : `No window table is free at ${at} any more: somebody was faster.`, time, window: true };
  }
  return null;
}

const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const nearest = (times, time, many) => [...times].sort((a, b) => Math.abs(minutes(a.time) - minutes(time)) - Math.abs(minutes(b.time) - minutes(time))).slice(0, many).sort((a, b) => a.time.localeCompare(b.time));
export const windowTimes = (free, chosen, time, many = 2) => nearest(dayIn(free, chosen).times.filter(one => one.window), time, many);

// What's still free near what was lost, as buttons: [{ time, wish }]. With the window lost: the same time elsewhere, or the window at another time.
export function instead(free, chosen, { time, window }) {
  if (!time) return [];
  const any = dayIn(free, chosen).times.filter(one => one.any), near = nearest(any, time, window ? 1 : 3).map(one => ({ time: one.time, wish: window ? 'any' : chosen.wish }));
  return window ? [...near, ...windowTimes(free, chosen, time).map(one => ({ time: one.time, wish: 'window' }))] : near;
}
