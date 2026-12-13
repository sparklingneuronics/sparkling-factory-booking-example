// The host's password, session and mark. The password is kept only as a slow, salted hash, the session and the mark only as a hash of their cookies.
// The mark says that the host has signed in with this browser before. It opens nothing: it only keeps the wrong passwords of strangers from blocking the host (GUARD-1).
import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { settings } from './settings.ts';
import { invalid, Refusal } from './refusal.ts';

const derive = (password: string, salt: Buffer, length: number, options: ScryptOptions) =>
  new Promise<Buffer>((done, fail) => scrypt(password.normalize('NFC'), salt, length, options, (error, key) => (error ? fail(error) : done(key))));
const options = (cost: number) => ({ N: cost, r: 8, p: 1, maxmem: 256 * cost * 8 });

export async function setPassword(db: DatabaseSync, password: string, cost = 2 ** 17) {
  if (password.length < settings.signIn.shortestPassword) throw new Error(`The host's password needs at least ${settings.signIn.shortestPassword} characters.`);
  const salt = randomBytes(16), key = await derive(password, salt, 32, options(cost));
  db.prepare('INSERT INTO host (id, password) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET password = excluded.password').run(['scrypt', cost, salt.toString('base64'), key.toString('base64')].join('$'));
  db.exec('DELETE FROM sessions; DELETE FROM marks');       // whoever knew the old one has no session any more, and no tries of their own
}
async function isPassword(db: DatabaseSync, password: string) {
  const [, cost, salt, key] = ((db.prepare('SELECT password FROM host WHERE id = 1').get() as { password: string } | undefined)?.password ?? '').split('$');
  if (!cost || !salt || !key) return false;
  const wanted = Buffer.from(key, 'base64');
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'base64'), wanted.length, options(Number(cost))), wanted);
}

const random = () => randomBytes(32).toString('base64url');
const hash = (token: string) => createHash('sha256').update(token).digest('base64url');

// `ms` is the real time, also in practice: pretending that it's Friday must not make a session last longer.
export class SignIn {
  private readonly db: DatabaseSync;
  private readonly ms: () => number;
  private readonly tries = new Map<string, number[]>();    // when somebody tried, right passwords taken out again: for each mark on its own, and under '' for everybody else together
  constructor(db: DatabaseSync, ms: () => number = Date.now) { this.db = db; this.ms = ms; }

  async signIn(password: unknown, mark?: string): Promise<{ token: string; seconds: number; mark: string; markSeconds: number }> {
    if (typeof password !== 'string' || !password) throw invalid({ password: 'Please fill in the password.' });
    const { wrongAttempts, perMinutes, hoursSignedIn, daysMarked } = settings.signIn, now = this.ms(), known = this.isMark(mark) ? mark : undefined, who = known ? hash(known) : '';
    const tries = (this.tries.get(who) ?? []).filter(time => time > now - perMinutes * 60_000);
    this.tries.set(who, tries);
    if (tries.length >= wrongAttempts) {
      const seconds = Math.ceil((tries[0]! + perMinutes * 60_000 - now) / 1000), minutes = Math.ceil(seconds / 60);
      throw new Refusal(429, 'too_many_tries', `Too many wrong passwords. Please try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`, { seconds });
    }
    tries.push(now);                                       // counted before checking, so that many tries at the same moment don't slip through
    if (password.length > 200 || !await isPassword(this.db, password)) throw new Refusal(401, 'wrong_password', "That's not the right password.");
    this.tries.delete(who);
    const token = random(), seconds = hoursSignedIn * 3600, next = known ?? random(), markSeconds = daysMarked * 24 * 3600;
    for (const table of ['sessions', 'marks']) this.db.prepare(`DELETE FROM ${table} WHERE ends_ms <= ?`).run(now);
    this.db.prepare('INSERT INTO sessions (token_hash, ends_ms) VALUES (?, ?)').run(hash(token), now + seconds * 1000);
    this.db.prepare('INSERT INTO marks (mark_hash, ends_ms) VALUES (?, ?) ON CONFLICT (mark_hash) DO UPDATE SET ends_ms = excluded.ends_ms').run(hash(next), now + markSeconds * 1000);
    return { token, seconds, mark: next, markSeconds };
  }
  private isMark(mark: string | undefined) { return !!mark && !!this.db.prepare('SELECT 1 FROM marks WHERE mark_hash = ? AND ends_ms > ?').get(hash(mark), this.ms()); }
  isSignedIn(token: string | undefined) {
    return !!token && !!this.db.prepare('SELECT 1 FROM sessions WHERE token_hash = ? AND ends_ms > ?').get(hash(token), this.ms());
  }
  signOut(token: string | undefined) { if (token) this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash(token)); }
}
