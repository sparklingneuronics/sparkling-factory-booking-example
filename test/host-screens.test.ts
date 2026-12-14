// The host's screen: what it draws from the real server's answers. The pieces are plain text here, no browser is needed.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { busyEvening } from '../scripts/evening.ts';
import { openApp, type App } from './app.ts';

const parts = await import(new URL('../web/host/parts.js', import.meta.url).href);
const ui = (more: object = {}) => ({ open: null, move: null, others: null, finished: false, fresh: new Set<string>(), ...more });
const drawn = (evening: any, more: object = {}) => parts.needs(evening, ui(more)).text + parts.list(evening, ui(more)).text;
const keysOf = (text: string) => [...text.matchAll(/<button[^>]*data-key="([^"]+)"/g)].map(match => match[1]!);
const keys = (evening: any, more: object = {}) => keysOf(drawn(evening, more));
const needing = (evening: any) => parts.needsYou(evening).keys.map((one: any) => one.key.split(':')[0]);
const named = (evening: any, name: string) => [...evening.bookings, ...evening.questions, ...evening.door].find((one: any) => one.name.startsWith(name));

async function friday(t: TestContext, time: string, made = '20:10') {
  const app = await openApp(t, time), links = busyEvening(app.db, made);
  return { app, evening: await app.evening(), link: (name: string) => links.find(one => one.name.startsWith(name))!.link };
}
const ACTIONS = { arrived: 'arrived', keep: 'keep', give: 'give', undo: 'undo', here: 'here', left: 'left', yes: 'yes', move: 'choose' };
// Opens every booking in turn and compares the buttons with what the server allows.
async function onlyWhatsPossible(app: App) {
  const evening = await app.evening();
  for (const one of [...evening.bookings, ...evening.questions, ...evening.declined]) {
    const text = drawn(evening, { open: one.id }), article = text.split('<article').find((part: string) => part.includes(`data-key="b${one.id}"`));
    if (!article) { assert.ok(one.atDoor, one.name); continue; }
    const there = keysOf(`<article${article}`);
    for (const [can, action] of Object.entries(ACTIONS)) assert.equal(there.includes(action === 'choose' ? action : `${action}:${one.id}`), one.can[can], `${one.name}, ${one.state}: ${action}`);
    assert.equal(there.includes(`no:${one.id}`), one.can.answer);
    assert.equal(new Set(there).size, there.length, 'every key once');
  }
  assert.ok(!/aria-(expanded|pressed)=""/.test(drawn(evening)), 'open or closed is always said');
  const all = keys(evening); assert.equal(new Set(all).size, all.length, 'every key once on the page');
}

test('a booking shows the buttons that the server allows, and no others, the whole evening long', async t => {
  const { app } = await friday(t, '16:40', '16:40');
  for (const time of ['16:40', '19:20', '20:05', '20:12', '20:16', '21:45', '23:59']) { app.setTime(time); await onlyWhatsPossible(app); }
  const late = await friday(t, '20:15'), { id } = named(late.evening, 'Daniel');
  await late.app.act(named(late.evening, 'Ivan').id, 'keep'); await onlyWhatsPossible(late.app);
  await late.app.act(id, 'give'); await onlyWhatsPossible(late.app);
  await late.app.act(id, 'here'); await onlyWhatsPossible(late.app);
  await late.app.act(named(late.evening, 'Mateo').id, 'no'); await late.app.act(named(late.evening, 'Maya').id, 'left'); await onlyWhatsPossible(late.app);
});
test('near the end of the time they booked: the button names the real end, then the page says "time over" and offers only what is left', async t => {
  const app = await openApp(t, '12:00'), { id } = await app.book({ time: '17:30' }), eight = await app.book({ name: 'Mateo Silva', people: 8, time: '17:30' });
  const at = async (time: string) => { app.setTime(time); await onlyWhatsPossible(app); const evening = await app.evening(); return { evening, text: drawn(evening) + parts.room(evening, ui()).text }; };
  assert.match((await at('18:50')).text, />Keep 10 more minutes</);
  const short = (await at('18:55')).text; assert.match(short, />Keep until 19:00</); assert.ok(!short.includes('more minutes'));
  const { evening, text } = await at('19:05');
  assert.match(text, /Time over<\/span>/); assert.ok(!text.includes('95 min late')); assert.ok(!keys(evening).includes(`keep:${id}`));
  assert.ok(!parts.needsYou(evening).keys.some((one: any) => /95 minutes late/.test(one.text)));
  assert.ok(keys(evening).includes(`yes:${eight.id}`));
  const late = keys((await at('20:05')).evening); assert.ok(late.includes(`no:${eight.id}`)); assert.ok(!late.includes(`yes:${eight.id}`));
});
test('what can\'t be taken back, and "Give away", stand apart from the other buttons and never in a closed row', async t => {
  const { evening } = await friday(t, '20:16'), [ivan, maya, mateo] = ['Ivan', 'Maya', 'Mateo'].map(name => named(evening, name));
  const closed = drawn(evening), [near, apart] = [closed.indexOf(`data-key="keep:${ivan.id}"`), closed.indexOf(`data-key="give:${ivan.id}"`)];
  assert.ok(near > 0 && near < apart); assert.match(closed.slice(near, apart), /<div class="apart"/);
  assert.match(closed.slice(closed.indexOf(`data-key="yes:${mateo.id}"`), closed.indexOf(`data-key="no:${mateo.id}"`)), /<div class="apart"/);
  assert.ok(!keys(evening).includes(`left:${maya.id}`)); assert.ok(keys(evening, { open: maya.id }).includes(`left:${maya.id}`));
});
test('what needs the host stands on top, in order, and isn\'t repeated in the evening', async t => {
  const { app, evening } = await friday(t, '20:16');
  assert.deepEqual(needing(evening), ['decide', 'decide', 'needed', 'asked']);
  assert.match(parts.needs(evening, ui()).text, /Priya Raman, 4 people at the door, would fit here/);
  assert.match(parts.needs(evening, ui()).text, /Table 2 is needed at 20:30[^]*Hugo Lindqvist[^]*Next: Sofia Marchetti/);
  assert.ok(!parts.list(evening, ui()).text.includes('Ivan Petrov'));
  for (const one of evening.bookings) assert.ok(drawn(evening, { finished: true }).includes(one.name), one.name);

  await app.act(named(evening, 'Daniel').id, 'give');
  const after = await app.evening();
  assert.deepEqual(needing(after), ['decide', 'needed', 'seat', 'asked'], 'the table given away needs nothing');
  assert.ok(keys(after).includes(`undo:${named(after, 'Daniel').id}`), 'but keeps its place and its Undo');
  assert.match(parts.news(after, { message: null, lost: null }).text, /Daniel Okonkwo:<\/b> table 9 was given away\. Nobody has it yet\.[^]*data-key="undo-top:/);
  assert.ok(keys(after).includes(`seat:${named(after, 'Priya').id}:9`));
});
test('a party that was given away and turns up: on the list at the door, then at the table the button names', async t => {
  const { app, evening } = await friday(t, '20:16'), { id } = named(evening, 'Daniel'), priya = named(evening, 'Priya');
  await app.act(id, 'give'); await app.act(priya.id, 'seat', { tables: [9] });
  assert.ok(!parts.news(await app.evening(), { message: null, lost: null }).text.includes('undo'));
  assert.ok(keys(await app.evening()).includes(`here:${id}`));
  await app.act(named(evening, 'William').id, 'left'); await app.act(id, 'here');
  const back = await app.evening();
  assert.ok(keys(back).includes(`seat:${id}:10`)); assert.match(parts.needs(back, ui()).text, /booked for 20:00, the table was given away/);
});
test('the room: two tables pushed together are one, and every table says its state in words', async t => {
  const { app, evening } = await friday(t, '20:16'), plan = (of: any, more: object = {}) => parts.roomPlan(of, ui(more)).map((one: any) => one.tables.join('+'));
  assert.deepEqual(plan(evening), ['1', '2', '3', '4', '5+6', '7+8', '9', '10']);
  const text = parts.room(evening, ui()).text;
  for (const words of ['Tables 5 and 6: Ivan Petrov, 16 min late: decide', 'Table 2: Hugo Lindqvist, Seated, Next 20:30', 'Table 10: William Ashdown, Seated, until 20:30']) assert.ok(text.includes(words), words);
  const sofia = named(evening, 'Sofia');
  assert.ok(sofia.moveTo.length > 0); assert.equal((parts.room(evening, ui({ open: sofia.id, move: 'choose' })).text.match(/aria-label="Move to /g) ?? []).length, sofia.moveTo.length);
  // On Saturday Mateo's eight have 5 and 6 at 19:30, but somebody else has 5 before them: until then the two aren't one
  app.setTime('12:00', '2026-12-19'); await app.book({ name: 'Early Four', people: 4, time: '17:30', day: '2026-12-19' });
  const saturday = await app.evening();
  assert.deepEqual(plan(saturday), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
});
test('moving away from the window: the warning comes first, with the window table that is still free', async t => {
  const app = await openApp(t, '12:00'), { id, tables } = await app.book({ wish: 'window' }), evening = await app.evening(), one = named(evening, 'Maya');
  assert.equal(one.windowPromise, 'kept');
  const inside = one.moveTo.find((spot: any) => spot.breaksPromise), text = drawn(evening, { open: id, move: inside.tables });
  assert.match(text, /Maya Lindgren was promised the window[^]*Table \d isn&#39;t by the window\. Table \d is, and it&#39;s free\./); assert.match(text, /data-do="stay">Go back[^]*Move anyway/);
  assert.ok(!keysOf(text).some(key => /^(arrived|give|left)/.test(key)));
  const refused = await app.act(id, 'move', { tables: inside.tables }); assert.equal(refused.body.error.code, 'window_promise');
  await app.act(id, 'move', { tables: inside.tables, breakPromise: true });
  assert.match(drawn(await app.evening(), { open: id }), /The window, but moved away from it/); assert.notDeepEqual(app.tablesOf(id), tables);
});
test('one opened booking tells everything the host may know', async t => {
  const { evening } = await friday(t, '20:16'), { id } = named(evening, 'Ivan'), text = drawn(evening, { open: id });
  for (const words of ['Ivan Petrov', '07700 900387', 'One high chair, please', 'Tables 5 and 6, inside', '22:30', '20:15', 'Said 20 minutes, about 20:20']) assert.ok(text.includes(words), words);
  assert.match(drawn(evening, { open: named(evening, 'Maya').id }), /The window, promised[^]*20:02/);
});
test('what somebody typed is never run, wherever it\'s shown', async t => {
  const app = await openApp(t, '12:00'), evil = '<img src=x onerror=alert(1)>"\'';
  const { id } = await app.book({ name: evil, note: evil, wish: 'window' }); await app.book({ name: evil, note: evil, people: 8, time: '20:30' }); await app.door(2, evil);
  const evening = await app.evening(), all = { open: id, move: null };
  for (const text of [drawn(evening), drawn(evening, all), drawn(evening, { ...all, move: 'choose' }), drawn(evening, { ...all, move: [5] }), parts.room(evening, ui(all)).text, parts.news(evening, { message: { name: evil, text: evil }, lost: null }).text]) {
    assert.ok(text.includes('&lt;img')); assert.ok(!text.includes('<img') && !text.includes(evil));
  }
});
test('an empty evening and a closed one say so', async t => {
  const app = await openApp(t, '18:00'); assert.match(drawn(await app.evening()), /Nobody has booked for tonight yet/); assert.deepEqual(needing(await app.evening()), []);
  app.setTime('18:00', '2026-12-21'); assert.match(drawn(await app.evening()), /Closed today/);
});
test('a cancellation stays with the host: who, when, how many, which table, at the top until it\'s put away, and in the evening\'s list', async t => {
  const { app, evening, link } = await friday(t, '20:16'), lucas = named(evening, 'Lucas'), nadia = named(evening, 'Nadia'), news = (of: any, away: string[] = []) => parts.news(of, { message: null, lost: null, away: new Set(away) }).text;
  assert.deepEqual(evening.cancelled, []); assert.ok(!news(evening).includes('Cancelled'));
  const before = needing(evening); await app.send('POST', `/api/bookings/${link('Lucas')}/cancel`, {});
  const after = await app.evening(), [one] = after.cancelled;
  assert.deepEqual({ ...one, mark: '' }, { id: lucas.id, name: 'Lucas Fontaine', people: 2, time: '21:30', tables: lucas.tables, freed: lucas.tablesText, mark: '' });
  assert.match(news(after), new RegExp(`Cancelled: <b>Lucas Fontaine</b>, 21:30, 2 people\\. T${lucas.tablesText.slice(1)} became free for that time\\.`)); assert.ok(!news(after, [one.mark]).includes('Cancelled'));
  const list = parts.list(after, ui()).text; assert.match(list, new RegExp(`data-key="c${lucas.id}"[^]*Lucas Fontaine[^]*Cancelled</span>`));
  assert.ok(list.indexOf('Sofia') < list.indexOf('Lucas'), 'in order of time'); assert.deepEqual(needing(after), before);

  app.setTime('20:17'); await app.send('POST', `/api/bookings/${link('Nadia')}/cancel`, {});
  const both = await app.evening(); assert.deepEqual(both.cancelled.map((of: any) => of.id), [nadia.id, lucas.id], 'the latest first');
  assert.equal(news(both).match(/class="news/g)!.length, 1, 'one notice for all'); assert.match(news(both, [one.mark]), /Nadia Petrova/); assert.ok(!news(both, [one.mark]).includes('Lucas'));
  await app.send('POST', `/api/bookings/${link('Sofia')}/cancel`, {}); assert.match(news(await app.evening()), /Sofia Marchetti[^]*Table 2 became free for that time, but Hugo Lindqvist is still there\.[^]*And 1 more, see the evening&#39;s list/);
  app.setTime('12:00', '2026-12-19'); assert.deepEqual((await app.evening()).cancelled, [], 'only tonight\'s');
});
test('a cancelled booking whose time was over frees no table, and what its guest typed isn\'t run', async t => {
  const app = await openApp(t, '12:00'), { link } = await app.book({ time: '17:30', name: '<img src=x>' });
  app.setTime('19:05'); await app.send('POST', `/api/bookings/${link}/cancel`, {});
  const evening = await app.evening(), text = drawn(evening) + parts.news(evening, { message: null, lost: null }).text;
  assert.equal(evening.cancelled[0].freed, null); assert.ok(!text.includes('became free') && !text.includes('<img') && !text.includes('Nobody has booked')); assert.equal(text.match(/&lt;img/g)!.length, 2);
});
test('somebody sits past their time and people at the door would fit there: that needs the host, with "They\'ve left" apart', async t => {
  const { app, evening } = await friday(t, '20:29'), { id } = named(evening, 'William'), { id: daniel } = named(evening, 'Daniel');
  await app.act(daniel, 'keep'); await app.door(5, 'Tomasz Nowak');
  assert.ok(!needing(await app.evening()).includes('overdue'), 'not before their time is over');
  app.setTime('20:30'); const now = await app.evening(), text = parts.needs(now, ui()).text, card = text.split('<article').find((part: string) => part.includes(`data-key="n${id}"`))!;
  assert.ok(needing(now).includes('overdue'));
  for (const words of ['William Ashdown is still at table 10', '6 people, planned until 20:30', 'Priya Raman, 4 people', 'Tomasz Nowak, 5 people']) assert.ok(card?.includes(words), words);
  assert.match(card, /<div class="apart"[^>]*><button[^>]*data-do="left"/); assert.ok(!/\b(must|have to|too long)\b/i.test(card)); await onlyWhatsPossible(app);
  await app.act(id, 'left'); const after = await app.evening(); assert.ok(!needing(after).includes('overdue')); assert.ok(needing(after).includes('seat'));
});
test('past their time, but nobody waits, or who waits is too many for that table: nothing needs the host', async t => {
  const app = await openApp(t, '17:30'), { id } = await app.book({ time: '17:30' }); app.block([2, 3, 4, 5, 6, 7, 8, 9, 10].filter(table => !app.tablesOf(id).includes(table)).concat(app.tablesOf(id).includes(1) ? [] : [1]), '19:00');
  await app.act(id, 'arrived'); app.setTime('19:05');
  assert.ok((await app.seen(id)).pastPlanned); assert.deepEqual(needing(await app.evening()), []);
  await app.door(6); assert.ok(!needing(await app.evening()).includes('overdue'));
  await app.door(2, 'Two More'); assert.deepEqual(needing(await app.evening()), ['overdue']);
});

// SLIP-1: UNDO ON THE PAGE
const undoOf = (text: string) => [...text.matchAll(/<button data-key="undo-top:(\d+)" data-do="undo" data-id="\1" data-what="(\w+)"/g)].map(match => `${match[2]}:${match[1]}`);
test('after "Arrived", "They\'ve left" and "No" the message at the top has an Undo, and so has the booking, for as long as the server allows it', async t => {
  const { app, evening } = await friday(t, '20:16'), [daniel, maya, mateo] = ['Daniel', 'Maya', 'Mateo'].map(name => named(evening, name));
  for (const [one, action, text] of [[daniel, 'arrived', 'Undo &quot;Arrived&quot;'], [maya, 'left', 'Undo &quot;They&#39;ve left&quot;'], [mateo, 'no', 'Undo']] as const) {
    const { done, evening: next } = (await app.act(one.id, action)).body, top = (of: any) => parts.news(of, { message: { name: one.name, text: done.message, undo: { id: one.id, what: action } }, lost: null }).text;
    assert.deepEqual(undoOf(top(next)), [`${action}:${one.id}`]); assert.match(drawn(next, { open: one.id }), new RegExp(`data-key="undo:${one.id}" data-do="undo" data-id="${one.id}" data-what="${action}"[^>]*>${text}<`));
    assert.ok(!top(next).includes('given away'));
    const back = (await app.act(one.id, 'undo', { what: action })).body.evening; assert.deepEqual(undoOf(top(back)), [], 'nothing to take back any more');
  }
  await app.act(maya.id, 'left'); await app.act(await app.door(2), 'seat', { tables: [3] }); const taken = await app.evening(); assert.deepEqual(undoOf(parts.news(taken, { message: { name: '', text: '', undo: { id: maya.id, what: 'left' } }, lost: null }).text), []);
  assert.deepEqual(undoOf(parts.news(evening, { message: null, lost: null }).text), [], 'who just sits there isn\'t a message');
});
test('a "No" keeps its place among the questions for its Undo, needs nothing, and then goes', async t => {
  const { app, evening } = await friday(t, '20:16'), { id } = named(evening, 'Mateo'), link = await app.book({ people: 8, day: '2026-12-20', name: 'Later Eight' });
  await app.act(id, 'no'); const after = await app.evening(), text = parts.needs(after, ui()).text; assert.deepEqual(needing(after), ['decide', 'decide', 'needed', 'asked']);
  assert.match(text, new RegExp(`data-key="b${id}"[^]*Mateo Silva[^]*You said no</span>[^]*Later Eight`)); assert.ok(keysOf(text).includes(`undo:${id}`)); assert.ok(!keysOf(text).some(key => [`yes:${id}`, `no:${id}`].includes(key)));
  for (const name of ['One', 'Two', 'Three', 'Four']) await app.book({ name, people: 4, day: '2026-12-19' }); await app.book({ name: 'Five', people: 5, day: '2026-12-19' }); await app.book({ name: 'Six', people: 5, day: '2026-12-19' });
  assert.ok(!parts.needs(await app.evening(), ui()).text.includes('Mateo')); assert.ok(link);
});

// DOOR-1 AND THE CARDS
test('a "late: decide" card names every party at the door that would fit', async t => {
  const { app, evening } = await friday(t, '20:16'), { id } = named(evening, 'Ivan'); await app.door(5, 'Tomasz Nowak'); await app.door(2, 'Two More');
  const card = parts.needs(await app.evening(), ui()).text.split('<article').find((part: string) => part.includes(`data-key="b${id}"`))!;
  assert.match(card, /At the door, each of these would fit here: Priya Raman, 4 people; Tomasz Nowak, 5 people; Two More, 2 people\./); assert.match(parts.needs(evening, ui()).text, /Priya Raman, 4 people at the door, would fit here\./);
});
test('one free table, two parties that fit: only the first one\'s card offers it, the other reads why, and which is next; seating them there is still possible', async t => {
  const app = await openApp(t, '20:16'); app.block([1, 2, 3, 4, 5, 6, 7, 8]); app.block([10], '17:30', '20:30'); const priya = await app.door(4), nora = await app.door(4, 'Nora Vance'), evening = await app.evening(), text = parts.needs(evening, ui()).text;
  assert.deepEqual(parts.needsYou(evening).keys.map((one: any) => one.text).filter((words: string) => /at the door/.test(words)), ['Table 9 is free for Priya Raman, at the door.']);
  const entry = text.split('<article').find((part: string) => part.includes(`data-key="d${nora}"`))!; assert.ok(text.indexOf(`data-key="d${priya}"`) < text.indexOf('Waiting at the door') && text.indexOf('Waiting at the door') < text.indexOf(`data-key="d${nora}"`));
  assert.match(entry, /Table 9 is free, but Priya Raman has waited longer\. As planned, the next one is table 10 at 20:30\./); assert.match(entry, new RegExp(`<button class="" data-key="seat:${nora}:9"`));
});

// WHERE THE PAGE AND THE FOCUS STAY
const still = await import(new URL('../web/host/still.js', import.meta.url).href).catch(() => ({}));
// A page as a list of keys with their tops; `after` is the same page after the change.
const page = (before: Record<string, number>, stays: string[]) => Object.entries(before).map(([key, top]) => ({ key, top, one: { key, isConnected: stays.includes(key) } }));
const held = (seen: ReturnType<typeof page>, used: string[], open: string | null = null, find = (key: string): unknown => ({ key: `${key} elsewhere`, isConnected: true })) => { const got = still.anchor({ used: used.map(key => seen.find(one => one.key === key)!), seen, open, find, line: 140 }); return got && [got.now.key, got.top]; };
test('a card that goes after an action isn\'t followed to where the booking is now: what stood above it stays, or the next one takes its place', () => {
  const cards = { title: 175, b17: 226, b19: 501, n9: 743 };
  assert.deepEqual(held(page(cards, ['title', 'b19', 'n9']), ['b17']), ['title', 175]); assert.deepEqual(held(page(cards, ['title', 'b17', 'n9']), ['b19']), ['b17', 226]);
  assert.deepEqual(held(page({ b17: 150, b19: 425 }, ['b19']), ['b17']), ['b19', 150], 'nothing above it in sight: the next card takes its place');
  assert.deepEqual(held(page({ b17: -80, b19: 195 }, ['b19']), ['b17']), ['b19', 140], 'but never behind the bar at the top');
  const form = { key: 'adding', top: 240, one: { key: 'adding', isConnected: true, hidden: true } }, seen = page({ title: 175, b17: 600 }, ['title', 'b17']);
  const got = still.anchor({ used: [form], seen, open: null, find: () => null, line: 140 }); assert.deepEqual([got.now.key, got.top], ['title', 175], 'the same for the form once it\'s closed');
  assert.equal(held(page({ b17: 150 }, []), ['b17']), undefined, 'nothing is left: the page isn\'t scrolled');
});
test('what is in use and still there doesn\'t move; the opened booking is followed when it goes somewhere else by itself', () => {
  const cards = { title: 175, b17: 226, b19: 501 };
  assert.deepEqual(held(page(cards, ['title', 'b17', 'b19']), ['b19']), ['b19', 501]); assert.deepEqual(held(page(cards, ['title', 'b19']), []), ['title', 175]);
  assert.deepEqual(held(page(cards, ['title', 'b17']), ['b19'], 'b19'), ['b19 elsewhere', 501]); assert.deepEqual(held(page(cards, ['title', 'b17']), ['b19'], 'b17'), ['b17', 226]);
});
test('the focus stays with its booking; when that has gone, it goes to the next one, else the one before, and never to a button that sends something', () => {
  const list = (stays: string[]) => ['b17', 'b19', 'n9'].map(key => ({ key, isConnected: stays.includes(key) })), next = (stays: string[], had: string) => still.neighbour(list(stays), list(stays).findIndex(one => one.key === had))?.key;
  assert.deepEqual([next(['b19', 'n9'], 'b17'), next(['b17', 'n9'], 'b19'), next(['b17', 'b19'], 'n9'), next(['b17'], 'b19'), next([], 'b17')], ['b19', 'n9', 'b19', 'b17', undefined]);
  const read = (file: string) => readFileSync(new URL(`../web/host/${file}`, import.meta.url), 'utf8'); assert.ok([...read('parts.js').matchAll(/<article /g)].length > 5 && !/<article (?!tabindex="-1")/.test(read('parts.js')), 'each can have the focus');
});
test('"Move ..." on the card of a table that is needed opens the choice right there, and not far below in the evening\'s list', async t => {
  const { evening } = await friday(t, '20:16'), hugo = named(evening, 'Hugo'), sofia = named(evening, 'Sofia'), at = { open: sofia.id, move: 'choose', at: hugo.id }, text = parts.needs(evening, ui(at)).text;
  assert.match(parts.needs(evening, ui()).text, new RegExp(`data-do="move-next" data-id="${sofia.id}" data-at="${hugo.id}"`));
  const card = text.split('<article').find((part: string) => part.includes(`data-key="n${hugo.id}"`))!; assert.match(card, /Move Sofia Marchetti to which table\?/); assert.equal((card.match(/data-do="move"/g) ?? []).length, sofia.moveTo.length); assert.ok(keysOf(card).includes(`left-needed:${hugo.id}`));
  assert.ok(!parts.list(evening, ui(at)).text.includes('data-key="choices"')); assert.equal(parts.room(evening, ui(at)).text.match(/Move here/g)!.length, sofia.moveTo.length);
  const inside = sofia.moveTo.find((spot: any) => spot.breaksPromise).tables; assert.match(parts.needs(evening, ui({ ...at, move: inside })).text, /Sofia Marchetti was promised the window[^]*Move anyway/);
  for (const move of ['choose', inside]) { const all = keys(evening, { ...at, move }); assert.equal(new Set(all).size, all.length, 'every key once on the page'); }
});
test('where an Undo was possible before and isn\'t any more, the opened booking says why in one line', async t => {
  const app = await openApp(t, '19:00'), all = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], says = async (id: number) => { const evening = await app.evening(), one = evening.bookings.find((of: any) => of.id === id), text = drawn(evening, { open: id }); assert.equal(/can't be taken back/.test(text), one.noUndo !== null); assert.ok(!(one.can.undo && one.noUndo)); return one.noUndo && text.match(/data-key="noundo">([^<]*)</)![1]!.replaceAll('&#39;', "'").replaceAll('&quot;', '"'); };
  app.block(all.filter(table => ![9, 10].includes(table))); const [william, daniel] = [await app.book({ people: 6, time: '20:00', name: 'William Ashdown' }), await app.book({ people: 5, time: '20:00', name: 'Daniel Okonkwo' })], [[w], [d]] = [william.tables, daniel.tables];
  assert.equal(await says(william.id), null, 'nothing to take back yet'); app.setTime('20:16'); await app.act(william.id, 'arrived'); assert.equal(await says(william.id), null); await app.act(william.id, 'left'); assert.equal(await says(william.id), null, 'it has its Undo');
  const priya = await app.door(4); await app.act(priya, 'seat', { tables: [w] }); assert.equal(await says(william.id), `"They've left" can't be taken back: Priya Raman has table ${w} now.`); assert.equal(await says(priya), null, 'never had an Undo');
  await app.act(daniel.id, 'give'); assert.equal(await says(daniel.id), null); await app.book({ people: 4, time: '20:30', name: 'Nora Vance' }); assert.equal(await says(daniel.id), `"Give away" can't be taken back: Nora Vance has table ${d} from 20:30.`);
  app.setTime('22:30'); assert.equal(await says(daniel.id), '"Give away" can\'t be taken back: their time is over.');
  const late = await openApp(t), { id } = await late.book({ time: '18:00' }); late.setTime('18:00'); await late.act(id, 'arrived'); late.setTime('19:30'); assert.match(drawn(await late.evening(), { open: id }), /&quot;Arrived&quot; can't be taken back: their time is over\./);
});
test('two notices at the top: the one about who cancelled is short then and comes first, so that the other one, with its Undo, stays where it is', async t => {
  const { app, evening, link } = await friday(t, '20:16'), maya = named(evening, 'Maya'); await app.send('POST', `/api/bookings/${link('Lucas')}/cancel`, {}); await app.act(maya.id, 'left'); const now = await app.evening();
  const top = (of: any, message: object | null) => parts.news(of, { message, lost: null }).text.replace(/<svg[^]*?<\/svg>/g, ''), message = { name: maya.name, text: 'Table 3 is free again.', undo: { id: maya.id, what: 'left' } };
  assert.match(top(now, null), /became free for that time/); const both = top(now, message); assert.match(both, /Cancelled: <b>Lucas Fontaine<\/b>, 21:30</); assert.ok(!both.includes('became free')); assert.ok(both.indexOf('data-key="away"') < both.indexOf('data-key="undo-top'));
  await app.send('POST', `/api/bookings/${link('Nadia')}/cancel`, {}); assert.match(top(await app.evening(), message), /Cancelled: <b>2 bookings<\/b></);
});
