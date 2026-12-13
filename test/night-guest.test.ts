// What was left on the guest's pages: what's missing is shown at the first tap, old free times can't be tapped, nothing is promised to a group of 8 before the yes,
// and a lost answer doesn't become a second booking when the page is loaded anew.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, type App } from './app.ts';
import { phone } from './phone.ts';

const web = (file: string) => import(new URL(`../web/guest/${file}`, import.meta.url).href);
const bookings = (app: App) => (app.db.prepare("SELECT name, note, attempt FROM bookings WHERE kind = 'guest' ORDER BY id").all()) as { name: string; note: string; attempt: number }[];
const says = (page: any) => `${page.words('choices')} ${page.words('summary')}`;
const ARRIVED = /Your first try did arrive: Friday 18 December, 20:00, 2 people\. Nothing else is booked\./;

// 3 and 4: GROUPS OF 8
test('a group of 8 is told nothing about its tables before the restaurant has said yes', async t => {
  const app = await openApp(t), { open } = phone(t, app), { tableWords } = await web('telling.js'), { id, link } = await app.book({ people: 8 });
  assert.doesNotMatch(tableWords(await app.guest(link)), /two tables|pushed|held|picked/i);
  await app.act(id, 'yes'); assert.equal(tableWords(await app.guest(link)), 'Two tables, pushed together');
  const page = await open('/'); await page.tap('form', { set: 'people', value: '8' }); await page.tap('form', { set: 'day', value: '2026-12-19' }); await page.tap('form', { set: 'time', value: '20:00' });
  assert.match(says(page), /If the restaurant says yes, we hold your table for 15 minutes, until 20:15\./); assert.doesNotMatch(says(page), /We hold your table|We find the room/);
});
test('a group of 8 that nobody answered in time reads it on the start page, until that evening is past', async t => {
  const app = await openApp(t), { open, stored } = phone(t, app), { link } = await app.book({ people: 8 });
  await open(`/b/${link}`); app.setTime('23:30'); const page = await open('/');
  assert.equal(page.mine(), 'Your booking Not booked Friday 18 December, 20:00 8 people Sorry, nobody answered in time. Open');
  app.setTime('12:00', '2026-12-19'); await page.comeBack(); assert.equal(page.mine(), ''); assert.equal(stored().includes(link), false);
});

// 1. WHAT'S MISSING, at the first tap
test('"Book table" on a day with nothing free: the guest is taken to the days and hears to choose another one, at the first tap', async t => {
  const app = await openApp(t), { open } = phone(t, app), page = await open('/'), went: string[] = [], day = page.part('day-2026-12-18');
  app.block([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]); await page.comeBack();
  day.focus = () => { went.push('focus'); }; day.closest = () => ({ scrollIntoView: () => { went.push('scroll'); } });
  await page.submit(); t.mock.timers.tick(200);
  assert.deepEqual(went, ['focus', 'scroll']); assert.match(page.part('said').textContent, /^Nothing is free for 2 people on Friday 18 December any more\. Please try another day\. Please choose the window, or anywhere\.$/);
  assert.doesNotMatch(says(page), /one of the times/); await page.tap('form', { set: 'day', value: '2026-12-19' }); assert.match(says(page), /Please choose one of the times/);
});

// 2. BACK, to the page as it was left
test('back to the page as it was left: the free times are asked again at once, and nothing can be tapped until the answer is there', async t => {
  const app = await openApp(t), { open, net } = phone(t, app), page = await open('/'), can = () => [...(page.part('choices').innerHTML as string).matchAll(/id="time-([\d:]+)"[^>]*aria-pressed="\w+"  ?aria-label/g)].map(match => match[1]);
  assert.equal(can().length, 9); app.block([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], '17:30', '20:30');
  let answers = () => {}; const held = new Promise<void>(done => { answers = done; }); net.slow = (_, path) => (path.startsWith('/api/times') ? { back: held } : {});
  await page.restored(); assert.deepEqual(can(), []); assert.match(says(page), /Asking what's free/);
  net.slow = () => ({}); net.fails = 'offline'; await page.restored(); assert.deepEqual(can(), []); assert.match(says(page), /We can't ask what's free just now/);
  net.fails = ''; answers(); await page.settled(); await page.restored(); assert.deepEqual(can(), ['20:30', '21:00', '21:30']); assert.doesNotMatch(says(page), /ask/i);
});
