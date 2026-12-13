// For the tests: the real server with its own empty data file in memory and a clock that the test sets. It listens on a socket file, not on a port,
// so tests never get in the way of each other or of anything that runs on this Mac.
import { Agent, request } from 'node:http';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import type { TestContext } from 'node:test';
import { createApp } from '../src/server.ts';
import { createDatabase } from '../src/database.ts';
import { setPassword, SignIn } from '../src/sign-in.ts';
import { at } from '../src/time.ts';

export const FRIDAY = '2026-12-18', PASSWORD = 'a made-up test password';
export const newId = () => randomBytes(16).toString('hex');
export type Reply = { status: number; headers: Record<string, string | string[] | undefined>; text: string; body: any };

export async function openApp(t: TestContext, time = '12:00', day = FRIDAY) {
  const db = createDatabase(':memory:'), logs: string[] = [];
  await setPassword(db, PASSWORD, 2 ** 10);                // a fast hash for the tests; one test looks at the real cost
  let ms = at(day, time) * 60_000, real = Date.now();
  const clock = { ms: () => ms, pretend: false }, socketPath = join(tmpdir(), `rb-${randomBytes(6).toString('hex')}.sock`);
  const server = createApp({ db, clock, port: 8509, signIn: new SignIn(db, () => real), log: line => logs.push(line) });
  server.listen(socketPath);
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); db.close(); rmSync(socketPath, { force: true }); });

  const agent = new Agent({ keepAlive: true, maxSockets: 100 });
  t.after(() => agent.destroy());
  const send = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => new Promise<Reply>((done, fail) => {
    const data = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
    const req = request({ agent, socketPath, method, path, headers: { host: 'localhost:8509', ...(data === undefined ? {} : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(data)) }), ...headers } }, res => {
      const parts: Buffer[] = [];
      res.on('data', part => parts.push(part)).on('end', () => {
        const text = Buffer.concat(parts).toString('utf8');
        done({ status: res.statusCode!, headers: res.headers, text, body: /json/.test(String(res.headers['content-type'])) ? JSON.parse(text) : null });
      }).on('error', fail);
    }).on('error', fail);
    req.end(data);
  });

  let cookie = '', guests = 0;
  const app = {
    db, logs, send, socketPath,
    setTime: (to: string, on = day) => { ms = at(on, to) * 60_000; },
    waitReal: (minutes: number) => { real += minutes * 60_000; },
    signIn: async () => { cookie = String((await send('POST', '/api/host/sign-in', { password: PASSWORD })).headers['set-cookie']).split(';')[0]!; return cookie; },
    times: async (people: number, on = day) => (await send('GET', `/api/times?people=${people}`)).body.days.find((one: any) => one.day === on).times as { time: string; any: boolean; window: boolean; yoursUntil: string }[],
    // Each guest has a phone number of their own, the first one 07700 900142: one number can book only a few tables.
    wants: (more: object = {}) => ({ requestId: newId(), name: 'Maya Lindgren', phone: `07700 ${900142 + guests++}`, note: '', people: 2, day, time: '20:00', wish: 'any', ...more }),
    tryBook: (more: object = {}) => send('POST', '/api/bookings', app.wants(more)),
    // Books, and finds out which table the app took: only the host can see that.
    book: async (more: object = {}) => {
      const reply = await app.tryBook(more);
      if (reply.status !== 201) throw new Error(`not booked: ${reply.text}`);
      const { id } = db.prepare('SELECT id FROM bookings WHERE link = ?').get(reply.body.link) as { id: number };
      return { id, link: reply.body.link as string, tables: app.tablesOf(id) };
    },
    tablesOf: (id: number) => (db.prepare('SELECT table_id FROM holds WHERE booking_id = ? ORDER BY table_id').all(id) as { table_id: number }[]).map(row => row.table_id),
    history: (id: number) => (db.prepare('SELECT what FROM history WHERE booking_id = ? ORDER BY id').all(id) as { what: string }[]).map(row => row.what),
    guest: async (link: string) => (await send('GET', `/api/bookings/${link}`)).body.booking,
    host: async (method: string, path: string, body?: unknown) => { if (!cookie) await app.signIn(); return send(method, `/api/host/${path}`, body, { cookie }); },
    act: (id: number, action: string, body: object = {}) => app.host('POST', `bookings/${id}/${action}`, body),
    evening: async () => (await app.host('GET', 'evening')).body,
    seen: async (id: number) => (await app.evening()).bookings.find((one: any) => one.id === id),
    door: async (people: number, name = 'Priya Raman') => (await app.host('POST', 'door', { requestId: newId(), name, people })).body.done.id as number,
    // Fills tables for the evening, so that only the ones a test is about are left.
    block: (tables: number[], from = '17:30', until = '23:59') => {
      for (const table of tables) {
        const { lastInsertRowid: id } = db.prepare("INSERT INTO bookings (kind, status, request_id, name, people, wish, evening, start_min, held_until, made_ms) VALUES ('door', 'booked', ?, 'Blocked', 1, 'any', ?, ?, ?, 0)").run(newId(), day, at(day, from), at(day, until));
        db.prepare('INSERT INTO holds (booking_id, table_id, from_min, until_min, active) VALUES (?, ?, ?, ?, 1)').run(id, table, at(day, from), at(day, until));
      }
    },
  };
  return app;
}
export type App = Awaited<ReturnType<typeof openApp>>;
