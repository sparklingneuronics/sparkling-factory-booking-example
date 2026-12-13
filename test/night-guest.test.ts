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
