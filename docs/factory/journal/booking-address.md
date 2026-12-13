# booking-address

The owner opens the app at an address of their own, and the host's page uses `can.yes`, `timeOver` and `keepUntil`. Branch `booking-address`, from `feature/booking`. 2026-12-13.

## Where things are

| What | Where |
|---|---|
| Reading `EXTRA_ADDRESSES`, and which `Host` belongs to which address | `addressesFrom()` in `src/server.ts`; called first in `src/main.ts`, before the data file is opened |
| The checks of `Host` and `Origin`, `Secure` on the cookie | `createServer`, `checkOrigin`, `cookie` in `src/server.ts` |
| "Time over", "Keep until 19:00", no "Say yes" | `WORDS`, `SHORT`, `keepLabel`, `buttons`, `needsYou` in `web/host/parts.js` |
| Tests | the last four in `test/access.test.ts`; "near the end of the time they booked" in `test/host-screens.test.ts` |

## Decided here

- `Host` doesn't say whether a visitor came by http or https, and `X-Forwarded-Proto` can be written by anybody. So the address named decides, also about `Secure`. `http://x` and `https://x` together stop the start.
- One `/` at the end of an address is accepted, because browsers copy it along. An empty variable counts as none. A comma too many stops the start.
- The sentence about a bad value gives its number, not the value: there could be a password in it.
- A change without any `Origin` is still accepted, as before, at every address. Browsers always send one with a change; programs that don't could write any they like.
- A group of 8 whose time is over keeps its words "Waits for your answer", because a "no" is still possible. Only "Say yes" goes.

## Traps

- `agent-browser click` on a button below the edge of the phone's screen can miss it without an error. Scroll it into view first.
- A browser's `--host-resolver-rules` tries out another address without changing this Mac. For a public name with plain http Chrome refused to open the page; for `http://192.168.1.20:8500` and for https it worked.
- Signed in at `https://x`, the same browser can't sign in at `http://x:8500` until the first cookie is gone: cookies are shared between ports, and a `Secure` one isn't overwritten from http.

## Open

- "Copy link" does nothing at an `http` address other than localhost, such as `http://192.168.1.20:8500`: there `navigator.clipboard` doesn't exist, and `web/guest/booking.js` line 98 stops before it shows "copy it by hand". At https it works. The file wasn't part of this job. Fix: call `writeText` inside an `async` function, so that the error becomes a "no".
- Not tried: a real tunnel, a real phone.
