// Talking to the server. docs/api.md says what each address expects and answers.

// What went wrong: `code` to decide by, `message` to show, and everything else the server sent (`error`, and for the host `evening`).
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message ?? 'Something went wrong. Please try again.');
    this.status = status; this.code = body?.error?.code ?? 'broken'; this.error = body?.error ?? {}; this.evening = body?.evening ?? null;
  }
}
async function call(method, path, input) {
  let reply;
  try {
    reply = await fetch(path, { method, cache: 'no-store', ...(input === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }) });
  } catch { throw new ApiError(0, { error: { code: 'offline', message: "We can't reach the restaurant just now. Please try again in a moment." } }); }
  const body = await reply.json().catch(() => null);
  if (!reply.ok || !body) throw new ApiError(reply.status, body);
  return body;
}
export const get = path => call('GET', path);
export const post = (path, input = {}) => call('POST', path, input);

// Make one when the form is shown, send the same one again if the answer didn't arrive, and a new one for the next booking. Then a double tap is one booking.
export const newRequestId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');

// Runs `work` now and every few seconds while somebody looks at the page, and at once when they come back to it.
export function keepFresh(work, seconds = 4) {
  let timer, running = false;
  const run = async () => {
    if (running || document.hidden) return;
    clearTimeout(timer); running = true;
    try { await work(); } finally { running = false; timer = setTimeout(run, seconds * 1000); }
  };
  document.addEventListener('visibilitychange', run);
  return run();
}
