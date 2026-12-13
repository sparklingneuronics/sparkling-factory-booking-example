// A guest who opens the app again finds their booking. The real pages' scripts run here against the real server, with just enough of a browser around them.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openApp, type App } from './app.ts';

const read = (file: string) => readFileSync(new URL(`../web/guest/${file}`, import.meta.url), 'utf8');
let opened = 0;

/** A phone with its own storage. `net` decides what happens to the connection, `storage` whether the browser lets pages keep anything. */
function phone(t: TestContext, app: App) {
  t.mock.timers.enable({ apis: ['setTimeout'] });          // the pages ask when the test says so, not every 4 seconds
  const net = { fails: '' as '' | 'offline' | 'fault' | 'other404' }, storage = { fails: '' as '' | 'blocked' | 'full' }, kept = new Map<string, string>();
  let pending = 0;
  const store = {
    getItem: (key: string) => { if (storage.fails === 'blocked') throw new Error('SecurityError'); return kept.get(key) ?? null; },
    setItem: (key: string, value: string) => { if (storage.fails) throw new Error('QuotaExceededError'); kept.set(key, value); },
  };
  const fetch = async (path: string, { method, body }: { method: string; body?: string }) => {
    pending++;
    try {
      if (net.fails === 'offline') throw new TypeError('Failed to fetch');
      if (net.fails === 'fault') return new Response('{"error":{"code":"broken","message":"Broken."}}', { status: 500 });
      if (net.fails === 'other404') return new Response('<h1>No tunnel here</h1>', { status: 404 });
      const { status, text } = await app.send(method, path, body);
      return new Response(text, { status });
    } finally { pending--; }
  };
  const settled = async () => { for (let quiet = 0; quiet < 10; quiet = pending ? 0 : quiet + 1) await new Promise(done => setImmediate(done)); };

  const names = ['document', 'location', 'localStorage', 'fetch', 'FormData', 'addEventListener'], before = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  t.after(() => { for (const [name, was] of before) if (was) Object.defineProperty(globalThis, name, was); else delete (globalThis as any)[name]; });

  async function open(path: string) {
    const file = path === '/' ? 'index' : 'booking', page = read(`${file}.html`), script = path === '/' ? 'book' : 'booking';
    const parts = new Map<string, any>(), comesBack: (() => void)[] = [];
    const part = (id: string) => {
      if (!parts.has(id)) {
        const listeners: Record<string, ((event: any) => unknown)[]> = {};
        parts.set(id, { id, listeners, hidden: new RegExp(`<[^>]*\\bid="${id}"[^>]* hidden>`).test(page), innerHTML: '', textContent: '', contains: () => false, setAttribute() {}, focus() {}, scrollIntoView() {}, closest: () => null,
          addEventListener: (name: string, work: (event: any) => unknown) => { (listeners[name] ??= []).push(work); } });
      }
      return parts.get(id);
    };
    const place = { pathname: path, host: 'localhost:8509', origin: 'http://localhost:8509', href: '' };
    const browser: Record<string, unknown> = {
      document: { getElementById: part, querySelector: () => null, addEventListener: (_: string, work: () => void) => { comesBack.push(work); }, hidden: false, activeElement: null, title: '' },
      location: place, localStorage: store, fetch, addEventListener() {},
      FormData: class { *[Symbol.iterator]() { yield* [['name', 'Maya Lindgren'], ['phone', '07700 900142'], ['note', 'No nuts']]; } },
    };
    for (const [name, value] of Object.entries(browser)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    await import(new URL(`../web/guest/${script}.js?page=${++opened}`, import.meta.url).href);
    await settled();
    const tap = async (id: string, dataset: object) => { for (const work of part(id).listeners.click) await work({ target: { closest: () => ({ dataset }) } }); await settled(); };
    return {
      part, place, tap,
      comeBack: async () => { for (const work of comesBack) work(); await settled(); },
      book: async (time: string, day?: string) => {
        if (day) await tap('form', { set: 'day', value: day });
        await tap('form', { set: 'time', value: time }); await tap('form', { set: 'wish', value: 'any' });
        await part('form').listeners.submit[0]({ preventDefault() {} }); await settled();
        return place.href;
      },
      // what stands above the form: nothing at all, or its words without the tags
      mine: () => (part('mine').hidden ? '' : part('mine').innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) as string,
      opens: () => [...(part('mine').hidden ? '' : part('mine').innerHTML as string).matchAll(/href="([^"]+)"/g)].map(match => match[1]),
    };
  }
  return { net, storage, kept, open, stored: () => [...kept.values()].join() };
}

test('a booking made on this phone is on the start page when it\'s opened again, and the browser keeps nothing but its link', async t => {
  const app = await openApp(t), { open, stored, kept } = phone(t, app);
  const first = await open('/'); assert.equal(first.mine(), '', 'nothing before the first booking');
  const page = await first.book('20:00'); assert.match(page, /^\/b\/[\w-]{32}$/);
  const again = await open('/');
  assert.deepEqual(again.opens(), [page]);
  assert.equal(again.mine(), 'Your booking Booked Friday 18 December, 20:00 2 people Open');
  assert.deepEqual([...kept.values()], [JSON.stringify([page.slice(3)])], stored());
  assert.equal(again.part('details').hidden, false, 'and another table can be booked');
});
test('a booking page opened on this phone is remembered too, and says truly how to find it again', async t => {
  const app = await openApp(t), { open } = phone(t, app), { link } = await app.book({ people: 4 });
  const page = await open(`/b/${link}`); assert.deepEqual([page.part('found').hidden, page.part('not-found').hidden], [false, true]);
  assert.deepEqual((await open('/')).opens(), [`/b/${link}`]);
  assert.match(read('booking.html'), /id="found".*href="\/"/);
});
test('the start page shows what still matters, by date, in the booking page\'s words, and no name, phone number or note', async t => {
  const app = await openApp(t), { open } = phone(t, app), more = { note: 'No nuts' };
  const sunday = await app.book({ ...more, day: '2026-12-20', time: '18:00' }), late = await app.book({ ...more, time: '21:00', people: 4 }), given = await app.book(more), asked = await app.book({ ...more, day: '2026-12-19', people: 8 });
  const gone = [await app.book({ ...more, day: '2026-12-19' }), await app.book({ ...more, day: '2026-12-19', people: 8 }), await app.book({ ...more, time: '18:00' })];
  for (const { link } of [sunday, ...gone, late, given, asked]) await open(`/b/${link}`);
  await app.send('POST', `/api/bookings/${gone[0]!.link}/cancel`, {}); await app.act(gone[1]!.id, 'no');
  app.setTime('18:00'); await app.act(gone[2]!.id, 'arrived');
  const page = await open('/'); assert.match(page.mine(), /You&#39;re here Friday 18 December, 18:00/);
  app.setTime('20:15'); await app.act(gone[2]!.id, 'left'); await app.act(given.id, 'give'); app.setTime('21:12');
  await page.comeBack();                                   // left open: coming back brings the newest
  assert.equal(page.mine(), 'Your bookings Not held Friday 18 December, 20:00 2 people Your table is no longer held. Open Expected Friday 18 December, 21:00 4 people Open Not booked Saturday 19 December, 20:00 8 people Sorry, we can&#39;t seat you then. Open Waiting Saturday 19 December, 20:00 8 people Open Booked Sunday 20 December, 18:00 2 people Open');
  assert.deepEqual(page.opens(), [given, late, gone[1]!, asked, sunday].map(one => `/b/${one.link}`));
  assert.doesNotMatch(page.part('mine').innerHTML, /Maya|Lindgren|07700|nuts/);
});
test('a group of 8 that got a "no" reads it on the start page until that evening is past; one they took back themselves stays hidden', async t => {
  const app = await openApp(t), { open, stored } = phone(t, app), no = await app.book({ people: 8 }), back = await app.book({ people: 8, day: '2026-12-19' });
  for (const { link } of [no, back]) await open(`/b/${link}`);
  await app.act(no.id, 'no'); await app.send('POST', `/api/bookings/${back.link}/cancel`, {});
  app.setTime('23:50'); const page = await open('/');
  assert.equal(page.mine(), 'Your booking Not booked Friday 18 December, 20:00 8 people Sorry, we can&#39;t seat you then. Open'); assert.deepEqual(page.opens(), [`/b/${no.link}`]);
  app.setTime('12:00', '2026-12-19'); await page.comeBack(); assert.equal(page.mine(), ''); assert.equal(stored().includes(no.link), false);
});
test('a link is forgotten when there\'s no such booking, or when its evening is past', async t => {
  const app = await openApp(t), { open, kept, stored } = phone(t, app), given = await app.book(), never = await app.book({ time: '20:30' }), stays = await app.book({ time: '21:30' }), next = await app.book({ day: '2026-12-19' });
  for (const { link } of [given, never, stays, next]) await open(`/b/${link}`);
  const [key] = kept.keys(), wrong = 'x'.repeat(32); kept.set(key!, JSON.stringify([wrong, ...JSON.parse(stored())]));
  const page = await open('/'); assert.equal(stored().includes(wrong), false); assert.equal(page.opens().length, 4);
  app.setTime('20:15'); await app.act(given.id, 'give'); app.setTime('21:30'); await app.act(stays.id, 'arrived');
  app.setTime('00:10', '2026-12-19'); await page.comeBack();
  assert.deepEqual(page.opens(), [stays, next].map(one => `/b/${one.link}`), 'they still sit there after midnight');
  app.setTime('12:00', '2026-12-19'); await page.comeBack();
  assert.equal(stored(), JSON.stringify([next.link]));
  await open(`/b/${never.link}`); assert.equal(stored(), JSON.stringify([next.link]), 'looking at an old booking doesn\'t bring it back');
});
test('no connection, a fault, or a 404 from something in between forgets nothing, and the page says calmly that it can\'t be shown', async t => {
  const app = await openApp(t), { open, net, stored, kept } = phone(t, app);
  for (const fails of ['offline', 'fault', 'other404'] as const) {
    kept.clear(); const { link } = await app.book(); await open(`/b/${link}`);
    net.fails = fails; const page = await open('/');
    assert.match(page.mine(), /can&#39;t show what you&#39;ve booked\. It isn&#39;t lost, and we keep trying/, fails); assert.equal(stored(), JSON.stringify([link]));
    net.fails = ''; await page.comeBack(); assert.match(page.mine(), /^Your booking Booked/);
    net.fails = fails; await page.comeBack(); assert.match(page.mine(), /^Your booking Booked .* This is how it stood at 12:00\.$/, 'what was there stays');
    net.fails = '';
  }
});
test('a storage that\'s blocked, full or spoilt stops no booking and breaks no page, and the booking page doesn\'t promise what it can\'t', async t => {
  const app = await openApp(t), { open, storage, kept } = phone(t, app);
  for (const fails of ['blocked', 'full'] as const) {
    storage.fails = fails;
    const path = await (await open('/')).book(fails === 'full' ? '20:00' : '20:30'); assert.match(path, /^\/b\//, fails);
    const page = await open(path); assert.deepEqual([page.part('found').hidden, page.part('not-found').hidden], [true, false], fails); assert.match(page.part('booking').innerHTML, /You&#39;re booked, Maya/);
    assert.equal((await open('/')).mine(), '');
  }
  storage.fails = ''; const path = await (await open('/')).book('18:00'), [key] = kept.keys();
  for (const spoilt of ['{', 'null', '7', '{"a":1}', '[null, 3, "../x"]']) { kept.set(key!, spoilt); assert.equal((await open('/')).mine(), '', spoilt); }
  await open(path); assert.deepEqual((await open('/')).opens(), [path]);
});
