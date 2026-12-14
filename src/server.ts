// The web server: turns a request into one call of the rules, and checks who's asking. What each address expects and answers is in docs/api.md.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { addAtDoor, book, cancel, findByLink, findByRequest, hostAct, hostActions, sayLate, type Booking, type Context, type HostAction } from './rules.ts';
import { dayView, eveningView, guestView, timesView } from './views.ts';
import { SignIn } from './sign-in.ts';
import { Refusal } from './refusal.ts';

type Answer = { status?: number; body?: unknown; cookies?: string[] };
type Input = Record<string, unknown>;
type Ask = { params: string[]; query: URLSearchParams; input: Input; token: string | undefined; mark: string | undefined; address: string };
type Options = Context & { port: number; addresses?: Map<string, string>; signIn?: SignIn; log?: (line: string) => void };

const web = new URL('../web/', import.meta.url);
const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const SAFE = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  // Only our own files. Inline styles are allowed (the room's plan needs them), inline scripts aren't.
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
const MOST = 10_000;                                        // bytes in one request
const notFound = () => new Refusal(404, 'not_found', "There's nothing here.");

// Every address the app may be opened at: this Mac's own two, and those named in EXTRA_ADDRESSES. From what a browser sends as Host to the full address.
export function addressesFrom(extra: string | undefined, port: number): Map<string, string> {
  const all = new Map<string, string>();
  const add = (url: URL) => {
    for (const host of url.port ? [url.host] : [url.host, `${url.host}:${url.protocol === 'https:' ? 443 : 80}`]) {
      const other = all.get(host);
      if (other && other !== url.origin) throw new Error(`EXTRA_ADDRESSES: ${other} and ${url.origin} can't be used together, because the app can't tell them apart. Please keep one of them.`);
      all.set(host, url.origin);
    }
  };
  for (const host of ['localhost', '127.0.0.1']) add(new URL(`http://${host}:${port}`));
  if (extra?.trim()) extra.split(',').forEach((text, i) => {
    const url = /^https?:\/\/[^\s/\\?#@*]+\/?$/i.test(text.trim()) ? URL.parse(text.trim()) : null;
    // What was typed isn't repeated: there could be a password in it.
    if (!url || !/^([a-z0-9_][a-z0-9._-]*|\[[0-9a-f:.]+\])$/.test(url.hostname)) throw new Error(`EXTRA_ADDRESSES: address number ${i + 1} can't be used. Write full addresses with commas between them, without a path or a *, such as EXTRA_ADDRESSES="https://tables.example.com,http://192.168.1.20:8500".`);
    add(url);
  });
  return all;
}

export function createApp({ db, clock, port, addresses = addressesFrom(undefined, port), signIn = new SignIn(db), log = line => console.error(line) }: Options): Server {
  const context: Context = { db, clock }, SESSION = `host_${port}`, MARK = `known_${port}`;          // a browser shares cookies between ports, so each copy of the app has its own
  const cookie = (name: string, value: string, seconds: number, address: string, path = '/') => `${name}=${value}; Path=${path}; HttpOnly; SameSite=Strict; Max-Age=${seconds}${address.startsWith('https:') ? '; Secure' : ''}`;

  const errorBody = (error: Refusal) => ({ error: { code: error.code, message: error.message, ...error.more } });
  // Whatever the host does, the answer brings the evening as it is now, also after a "no": then somebody else was probably faster.
  const hostAnswer = (work: () => unknown, status = 200): Answer => {
    try { return { status, body: { done: work(), evening: eveningView(context) } }; } catch (error) {
      if (error instanceof Refusal && error.status === 409) return { status: 409, body: { ...errorBody(error), evening: eveningView(context) } };
      throw error;
    }
  };

  const booked = (one: Booking) => ({ link: one.link, page: `/b/${one.link}`, ...guestView(context, one) });
  const routes = Object.entries<(ask: Ask) => Answer | Promise<Answer>>({
    'GET /api/times': ({ query }) => ({ body: timesView(context, /^\d{1,3}$/.test(query.get('people') ?? '') ? Number(query.get('people')) : null) }),
    'POST /api/bookings': ({ input }) => ({ status: 201, body: booked(book(context, input)) }),
    'POST /api/bookings/sent': ({ input }) => ({ body: booked(findByRequest(db, input.requestId)) }),
    'GET /api/bookings/:link': ({ params: [link] }) => ({ body: guestView(context, findByLink(db, link!)) }),
    'POST /api/bookings/:link/late': ({ params: [link], input }) => ({ body: guestView(context, sayLate(context, link!, input.minutes)) }),
    'POST /api/bookings/:link/cancel': ({ params: [link] }) => ({ body: guestView(context, cancel(context, link!)) }),

    'POST /api/host/sign-in': async ({ input, mark: before, address }) => {
      const { token, seconds, mark, markSeconds } = await signIn.signIn(input.password, before);
      return { body: { signedIn: true }, cookies: [cookie(SESSION, token, seconds, address), cookie(MARK, mark, markSeconds, address, '/api/host/sign-in')] };
    },
    'POST /api/host/sign-out': ({ token, address }) => { signIn.signOut(token); return { body: { signedIn: false }, cookies: [cookie(SESSION, '', 0, address)] }; },          // the mark stays
    'GET /api/host/evening': () => ({ body: eveningView(context) }),
    'GET /api/host/days/:day': ({ params: [day] }) => ({ body: dayView(context, day) }),
    'POST /api/host/door': ({ input }) => hostAnswer(() => addAtDoor(context, input), 201),
    'POST /api/host/bookings/:id/:action': ({ params: [id, action], input }) => {
      if (!Object.hasOwn(hostActions, action!) || !/^\d{1,12}$/.test(id!)) throw notFound();
      return hostAnswer(() => hostAct(context, Number(id), action as HostAction, input));
    },
  }).map(([key, run]) => ({ method: key.split(' ')[0], path: new RegExp(`^${key.split(' ')[1]!.replace(/:\w+/g, '([^/]+)')}$`), run }));

  const cookieOf = (req: IncomingMessage, name: string) => new RegExp(`(?:^|;\\s*)${name}=([\\w-]{43})(?:;|$)`).exec(req.headers.cookie ?? '')?.[1];

  async function readInput(req: IncomingMessage): Promise<Input> {
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '')) throw new Refusal(415, 'json_only', 'Please send JSON.');
    const parts: Buffer[] = []; let size = 0;
    for await (const part of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
      if ((size += part.length) <= MOST) parts.push(part);
      if (size > 100 * MOST) break;                        // read to the end, so that the answer arrives; but not for ever
    }
    if (size > MOST) throw new Refusal(413, 'too_big', 'That is too much text.');
    try {
      const input: unknown = size ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {};
      if (typeof input === 'object' && input && !Array.isArray(input)) return input as Input;
    } catch { /* the parser's own message repeats what was typed, so it isn't passed on */ }
    throw new Refusal(400, 'bad_json', "That isn't a JSON object.");
  }

  // Other sites, other programs on this Mac with a page in the same browser, and our own other addresses can't act for the host.
  function checkOrigin(req: IncomingMessage, address: string) {
    const { origin } = req.headers, site = req.headers['sec-fetch-site'];
    if ((origin !== undefined && origin !== address) || (site !== undefined && site !== 'same-origin')) throw new Refusal(403, 'other_site', "This didn't come from the restaurant's own page.");
  }

  async function api(req: IncomingMessage, url: URL, address: string): Promise<Answer> {
    const method = req.method === 'HEAD' ? 'GET' : req.method, path = url.pathname, token = cookieOf(req, SESSION);
    if (method !== 'GET') checkOrigin(req, address);
    // Everything under /api/host/ needs the session, also addresses that don't exist (yet). Only signing in and out doesn't.
    const forHost = path.startsWith('/api/host/') && !['/api/host/sign-in', '/api/host/sign-out'].includes(path);
    const checkSession = () => { if (forHost && !signIn.isSignedIn(token)) throw new Refusal(401, 'sign_in', 'Please sign in.'); };
    checkSession();
    const route = routes.find(one => one.method === method && one.path.test(path));
    if (!route) throw notFound();
    const input = method === 'GET' ? {} : await readInput(req);
    checkSession();                                        // the body may have taken a while, and the host may have signed out meanwhile
    return route.run({ params: route.path.exec(path)!.slice(1), query: url.searchParams, input, token, mark: cookieOf(req, MARK), address });
  }

  async function page(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw notFound();
    const token = cookieOf(req, SESSION);
    const go = (to: string) => { res.writeHead(303, { ...SAFE, Location: to, 'Cache-Control': 'no-store' }).end(); };
    if (path === '/host' && !signIn.isSignedIn(token)) return go('/host/sign-in');
    if (path === '/host/sign-in' && signIn.isSignedIn(token)) return go('/host');
    const copied = /^\/b\/([\w-]{32})[^\w-]/.exec(path);   // a link with something copied along, such as the full stop after it
    if (copied) return go(`/b/${copied[1]}`);
    const file = path === '/' ? 'guest/index.html' : /^\/b\/[\w-]+$/.test(path) ? 'guest/booking.html' : path === '/host' ? 'host/index.html' : path === '/host/sign-in' ? 'host/sign-in.html'
      : /^\/(guest|host|shared)\/[\w-]+(\.[\w-]+)*\.(css|js|svg|png|jpg|webp)$/.test(path) ? path.slice(1) : null;
    const content = file && await readFile(new URL(file, web)).catch(() => null);
    if (!file || !content) return void res.writeHead(404, { ...SAFE, 'Content-Type': TYPES.html, 'Cache-Control': 'no-store' }).end(await readFile(new URL('guest/not-found.html', web)));
    res.writeHead(200, { ...SAFE, 'Content-Type': TYPES[file.split('.').pop()!]!, 'Cache-Control': file.endsWith('.html') ? 'no-store' : 'no-cache' }).end(content);
  }

  return createServer(async (req, res) => {
    const json = ({ status = 200, body, cookies }: Answer) => {
      if (res.headersSent) return void res.end();
      const text = JSON.stringify(body);
      res.writeHead(status, { ...SAFE, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(cookies ? { 'Set-Cookie': cookies } : {}), ...(status === 413 ? { Connection: 'close' } : {}) }).end(text);
    };
    try {
      const address = addresses.get((req.headers.host ?? '').toLowerCase());        // X-Forwarded headers aren't looked at: anybody can write them
      if (!address) throw new Refusal(403, 'other_host', 'Please open the app at its own address.');
      let url: URL;
      try { url = new URL(`http://localhost${req.url}`); } catch { throw notFound(); }
      if (url.pathname.startsWith('/api/')) json(await api(req, url, address)); else await page(req, res, url.pathname);
    } catch (error) {
      if (error instanceof Refusal) return json({ status: error.status, body: errorBody(error) });
      // Only where it happened. The error's own words could repeat a name, and the address could hold a guest's link.
      const where = error instanceof Error ? (error.stack ?? '').split('\n').filter(line => /^\s+at /.test(line)).slice(0, 5).map(line => line.trim()).join(' | ') : '';
      log(`Something went wrong (${error instanceof Error ? error.name : typeof error}) ${where}`);
      json({ status: 500, body: { error: { code: 'broken', message: 'Something went wrong. Please try again.' } } });
    }
  });
}
