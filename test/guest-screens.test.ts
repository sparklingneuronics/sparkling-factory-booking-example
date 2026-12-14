// The guest's pages: what they say in every state, with the real server's answers, and what happens to a choice that stops being possible.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, type App } from './app.ts';
import { phone } from './phone.ts';

const web = (file: string) => import(new URL(`../web/guest/${file}`, import.meta.url).href);
const { telling, tableWords } = await web('telling.js'), { tidy, instead } = await web('choices.js');

const answer = async (app: App, link: string) => (await app.send('GET', `/api/bookings/${link}`)).body;
const tells = async (app: App, link: string) => { const got = await answer(app, link), { title, text } = telling(got); return [got.booking.state, title, text]; };

test('late, given away and taken back: the page says the server\'s times, and after Undo the table is theirs again', async t => {
  const app = await openApp(t), { id, link } = await app.book({ people: 4 });
  assert.deepEqual(await tells(app, link), ['booked', "You're booked, Maya", "If you're late, we hold your table until 20:15."]);
  app.setTime('20:05'); assert.deepEqual(await tells(app, link), ['due', "We're expecting you, Maya", 'We hold your table until 20:15.']);
  app.setTime('20:10'); assert.equal((await tells(app, link))[0], 'late');
  app.setTime('20:15'); const decide = await tells(app, link);
  assert.equal(decide[0], 'decide'); assert.match(decide[2]!, /still yours/);
  await app.act(id, 'give');
  assert.deepEqual(await tells(app, link), ['given', 'Your table is no longer held', "We held it until 20:15 and can't promise it any more. Come anyway if you like: if a table is free, it's yours."]);
  await app.act(id, 'undo'); assert.deepEqual(await tells(app, link), decide);
  await app.act(id, 'keep'); assert.deepEqual(await tells(app, link), ['kept', 'Your table is kept a little longer', 'The restaurant keeps it until 20:25.']);
  await app.act(id, 'arrived'); assert.deepEqual(await tells(app, link), ['seated', 'Enjoy your evening, Maya', 'You came at 20:15.']);
  await app.act(id, 'left'); assert.equal((await tells(app, link))[0], 'left');
});
test('after midnight nobody is invited to come anyway', async t => {
  const app = await openApp(t), { id, link } = await app.book();
  app.setTime('20:15'); await app.act(id, 'give'); app.setTime('00:10', '2026-12-19');
  const got = telling(await answer(app, link));
  assert.equal(got.text, 'We held it until 20:15. That evening is over now.'); assert.equal(got.keep, false);
});
test('eight people: waiting, yes, no, taken back, and nobody answered', async t => {
  const app = await openApp(t), one = await app.book({ people: 8 }), two = await app.book({ people: 8 });
  assert.equal((await tells(app, one.link))[1], 'Waiting for an answer');
  await app.act(one.id, 'yes'); await app.act(two.id, 'no');
  assert.equal((await tells(app, one.link))[1], 'The restaurant said yes, Maya');
  assert.deepEqual(await tells(app, two.link), ['declined', "Sorry, we can't seat you then", 'The restaurant said no to 8 people at 20:00. Nothing is booked.']);
  const three = await app.book({ people: 8 }); await app.send('POST', `/api/bookings/${three.link}/cancel`, {});
  assert.equal((await tells(app, three.link))[0], 'cancelled');
  const four = await app.book({ people: 8 }); app.setTime('12:00', '2026-12-19');
  assert.equal((await tells(app, four.link))[1], 'That evening is over');
});
test('the window: held, and told when the host had to move them', async t => {
  const app = await openApp(t), { id, link } = await app.book({ wish: 'window' });
  assert.equal(tableWords((await answer(app, link)).booking), 'By the window, held for you');
  await app.act(id, 'move', { tables: [8], breakPromise: true });
  assert.equal(tableWords((await answer(app, link)).booking), 'Inside, not by the window');
  assert.equal(tableWords((await answer(app, (await app.book({ people: 7 })).link)).booking), 'Two tables, pushed together');
});
test('a choice that stops being possible is taken away and told, with what is still free', async t => {
  const app = await openApp(t), ask = async (people: number) => (await app.send('GET', `/api/times?people=${people}`)).body;
  const chosen = { people: 2, day: '', time: '', wish: '' };
  assert.equal(tidy(await ask(2), chosen, false), null); assert.equal(chosen.day, '2026-12-18');
  Object.assign(chosen, { time: '20:00', wish: 'window' }); assert.equal(tidy(await ask(2), chosen, false), null);

  app.block([1, 2, 3, 4], '20:00', '21:30');                // somebody has the last window table
  let free = await ask(2), lost = tidy(free, chosen, false);
  assert.match(lost.text, /^No window table is free at 20:00 on Friday 18 December any more/); assert.deepEqual([chosen.time, chosen.wish], ['20:00', '']);
  assert.deepEqual(instead(free, chosen, lost), [{ time: '20:00', wish: 'any' }, { time: '18:30', wish: 'window' }, { time: '21:30', wish: 'window' }]);

  app.block([5, 6, 7, 8, 9, 10], '20:00', '21:30');         // and now everything at eight
  chosen.wish = 'any'; free = await ask(2); lost = tidy(free, chosen, false);
  assert.match(lost.text, /^20:00 on Friday 18 December isn't free any more: somebody was faster/); assert.equal(chosen.time, '');
  assert.deepEqual(instead(free, chosen, lost), [{ time: '18:00', wish: 'any' }, { time: '18:30', wish: 'any' }, { time: '21:30', wish: 'any' }]);
});
test('a bigger number, a time that is over, and a day that is over', async t => {
  const app = await openApp(t), ask = async (people: number) => (await app.send('GET', `/api/times?people=${people}`)).body;
  const chosen = { people: 5, day: '2026-12-18', time: '20:00', wish: 'window' };
  assert.equal(tidy(await ask(5), chosen, true).text, 'Our window tables seat up to 4, so we look for room anywhere.'); assert.deepEqual([chosen.time, chosen.wish], ['20:00', 'any']);
  app.setTime('20:01'); assert.match(tidy(await ask(5), chosen, false).text, /^It's after 20:00 now/);
  chosen.time = '21:00'; app.setTime('12:00', '2026-12-19');
  assert.match(tidy(await ask(5), chosen, false).text, /^Friday 18 December can't be booked any more/); assert.deepEqual([chosen.day, chosen.time], ['2026-12-19', '']);       // never quietly the same time on another day
});
test('no sentence says that anybody has to leave (TIME-1)', () => {
  const booking = { name: 'Maya', people: 2, day: '2026-12-18', time: '20:00', heldUntil: '20:15', cameAt: '20:01', needsAnswer: false };
  for (const state of ['asked', 'booked', 'due', 'late', 'decide', 'kept', 'seated', 'left', 'given', 'cancelled', 'declined', 'over']) {
    const { title, text, label } = telling({ now: { day: '2026-12-18', time: '20:00' }, booking: { ...booking, state } });
    assert.ok(title && label && !/\b(leave|must|have to|undefined|null)\b/i.test(`${title} ${text} ${label}`), state);
  }
});
test('"Copy link" where the browser has no clipboard: the link is marked, and the page says to copy it by hand', async t => {
  // Just enough of a page for booking.js. No answer comes from the server here.
  const parts = new Map<string, any>(), part = (id: string) => { if (!parts.has(id)) parts.set(id, { hidden: true, textContent: id, taps: [], addEventListener(_: string, work: () => unknown) { this.taps.push(work); }, contains: () => false }); return parts.get(id); };
  let marked: unknown;
  const page = { document: { getElementById: part, querySelector: () => null, addEventListener() {}, hidden: true, activeElement: null }, location: { pathname: '/b/abc', host: '192.168.1.20:8500', origin: 'http://192.168.1.20:8500' }, navigator: {}, getSelection: () => ({ selectAllChildren: (one: unknown) => { marked = one; } }) };
  const before = Object.keys(page).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  t.after(() => { for (const [name, was] of before) if (was) Object.defineProperty(globalThis, name, was); else delete (globalThis as any)[name]; });
  for (const [name, value] of Object.entries(page)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  await web('booking.js');
  await part('copy').taps[0]();
  assert.equal(part('by-hand').hidden, false); assert.equal(marked, part('link')); assert.equal(part('link').textContent, '192.168.1.20:8500/b/abc');
  await new Promise(done => setTimeout(done, 150));        // the words for VoiceOver come a moment later
});
test('the page of a group that got a "no" ends like the others, with the link to keep, until that evening is past', async t => {
  const app = await openApp(t), { open } = phone(t, app), { id, link } = await app.book({ people: 8 }); await app.act(id, 'no'); const page = await open(`/b/${link}`);
  assert.deepEqual([page.part('keep').hidden, page.part('link-box').hidden, page.part('facts').hidden], [false, false, true]); assert.equal(page.part('link').textContent, `localhost:8509/b/${link}`); assert.match(page.words('booking'), /The restaurant said no.*Book another table/);
  app.setTime('12:00', '2026-12-19'); await page.comeBack(); assert.equal(page.part('keep').hidden, true);
});
test('"I\'m running late" opens its choice under what they booked: the time, the day and how many stay in sight, and so do the table and the name', async t => {
  const app = await openApp(t), { open } = phone(t, app), { link } = await app.book({ people: 4 }); app.setTime('19:50'); const page = await open(`/b/${link}`);
  const before = page.words('booking').replace(/ I'm running late.*/, ''); assert.match(before, /You're booked, Maya 20:00 Friday 18 December, 4 people/);
  const heading = { focus() {}, scrollIntoView() {}, querySelector: () => heading }; page.part('booking').querySelector = () => heading;
  await page.tap('booking', { view: 'late' }); const asks = page.words('booking'); assert.ok(asks.startsWith(`${before} How late will you be? 10 minutes , about 20:10`), asks); assert.match(asks, /doesn't guarantee your table.*Back$/); assert.doesNotMatch(asks, /Cancel booking/);
  assert.equal((page.part('booking').innerHTML.match(/<h1/g) ?? []).length, 1); assert.equal(page.part('keep').hidden, false); assert.match(page.words('facts'), /Maya Lindgren/);
  await page.tap('booking', { late: '20' }); assert.match(page.words('booking'), /coming about 20 minutes late.*Change how late I am Cancel booking$/);
});
