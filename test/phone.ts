// For the tests of the guest's pages: their real scripts run against the real server, with just enough of a browser around them.
import type { TestContext } from 'node:test';
import { readFileSync } from 'node:fs';
import type { App } from './app.ts';

export const read = (file: string) => readFileSync(new URL(`../web/guest/${file}`, import.meta.url), 'utf8');
let opened = 0;

/** A phone with its own storage. `net` decides what happens to the connection, `storage` whether the browser lets pages keep anything.
 * `net.slow(method, path)` can hold a request back on its way there (`there`) or its answer on the way back (`back`), or lose the answer (`lost`).
 * `typed` is what stands in the form. Nothing opens by itself when a page sends the guest to another one: `place.href` says where to, as if the way there never ended. */
export function phone(t: TestContext, app: App) {
  t.mock.timers.enable({ apis: ['setTimeout'] });          // the pages ask when the test says so, not every 4 seconds
  const net = { fails: '' as '' | 'offline' | 'fault' | 'other404', slow: (_method: string, _path: string): { there?: Promise<unknown>; back?: Promise<unknown>; lost?: boolean } => ({}) }, storage = { fails: '' as '' | 'blocked' | 'full' }, kept = new Map<string, string>();
  const typed = { name: 'Maya Lindgren', phone: '07700 900142', note: 'No nuts' };
  let pending = 0;
  const store = {
    getItem: (key: string) => { if (storage.fails === 'blocked') throw new Error('SecurityError'); return kept.get(key) ?? null; },
    setItem: (key: string, value: string) => { if (storage.fails) throw new Error('QuotaExceededError'); kept.set(key, value); },
    removeItem: (key: string) => { if (storage.fails === 'blocked') throw new Error('SecurityError'); kept.delete(key); },
  };
  const fetch = async (path: string, { method, body }: { method: string; body?: string }) => {
    pending++;
    try {
      if (net.fails === 'offline') throw new TypeError('Failed to fetch');
      if (net.fails === 'fault') return new Response('{"error":{"code":"broken","message":"Broken."}}', { status: 500 });
      if (net.fails === 'other404') return new Response('<h1>No tunnel here</h1>', { status: 404 });
      const { there, back, lost } = net.slow(method, path);
      if (there) { pending--; await there; pending++; }
      const { status, text } = await app.send(method, path, body);
      if (back) { pending--; await back; pending++; }
      if (lost) throw new TypeError('Failed to fetch');
      return new Response(text, { status });
    } finally { pending--; }
  };
  const settled = async () => { for (let quiet = 0; quiet < 10; quiet = pending ? 0 : quiet + 1) await new Promise(done => setImmediate(done)); };

  const names = ['document', 'location', 'localStorage', 'fetch', 'FormData', 'addEventListener'], before = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  t.after(() => { for (const [name, was] of before) if (was) Object.defineProperty(globalThis, name, was); else delete (globalThis as any)[name]; });

  async function open(path: string) {
    const file = path === '/' ? 'index' : 'booking', page = read(`${file}.html`), script = path === '/' ? 'book' : 'booking';
    const parts = new Map<string, any>(), comesBack: (() => void)[] = [], shown: ((event: object) => void)[] = [];
    const part = (id: string) => {
      if (!parts.has(id)) {
        const listeners: Record<string, ((event: any) => unknown)[]> = {};
        parts.set(id, { id, listeners, hidden: new RegExp(`<[^>]*\\bid="${id}"[^>]* hidden>`).test(page), innerHTML: '', textContent: '', contains: () => false, querySelector: () => null, setAttribute() {}, focus() {}, scrollIntoView() {}, closest: () => null,
          addEventListener: (name: string, work: (event: any) => unknown) => { (listeners[name] ??= []).push(work); } });
      }
      return parts.get(id);
    };
    const place = { pathname: path, host: 'localhost:8509', origin: 'http://localhost:8509', href: '' };
    const browser: Record<string, unknown> = {
      document: { getElementById: part, querySelector: () => null, addEventListener: (_: string, work: () => void) => { comesBack.push(work); }, hidden: false, activeElement: null, title: '' },
      location: place, localStorage: store, fetch, addEventListener: (name: string, work: (event: object) => void) => { if (name === 'pageshow') shown.push(work); },
      FormData: class { *[Symbol.iterator]() { yield* Object.entries(typed); } },
    };
    for (const [name, value] of Object.entries(browser)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    await import(new URL(`../web/guest/${script}.js?page=${++opened}`, import.meta.url).href);
    await settled();
    const tap = async (id: string, dataset: object) => { for (const work of part(id).listeners.click) await work({ target: { closest: () => ({ dataset }) } }); await settled(); };
    const submit = async () => { await Promise.all([part('form').listeners.submit[0]({ preventDefault() {} }), settled()]); await settled(); };
    const words = (id: string) => (part(id).hidden ? '' : part(id).innerHTML.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim()) as string;
    return {
      part, place, tap, submit, words,
      // the browser shows the page again as it was left, after its own "back"
      restored: async () => { for (const work of shown) work({ persisted: true }); for (const work of comesBack) work(); await settled(); },
      settled, comeBack: async () => { for (const work of comesBack) work(); await settled(); },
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
  return { net, storage, kept, open, typed, stored: () => [...kept.values()].join() };
}
