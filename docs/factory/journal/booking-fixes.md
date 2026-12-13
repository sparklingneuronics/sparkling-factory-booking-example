# booking-fixes

Faults found by an independent review, and by the two screen builders. Branch `booking-fixes`, from `booking-guest`. 2026-12-13.

## Where things are

| What | Where |
|---|---|
| Sending the booking form so that one form is one booking, whatever gets lost | `web/guest/sending.js`, used by `web/guest/book.js` |
| The same requestId sent again: what's kept, what's refused | `book()` in `src/rules.ts` |
| A booked time that's over with nobody there (`timeOver`), keep and a late yes within the booked time | `timeOver`, `holdFor`, `why` in `src/rules.ts`; `src/views.ts` |
| The 10-second limit | `call()` in `web/shared/api.js` |
| The page for unknown addresses | `web/guest/not-found.html`, `.js`; `page()` in `src/server.ts` |
| The telephone number (made up) | `src/settings.ts`, shown with `callUs()` in `web/guest/parts.js` |
| Tests, one or more for each finding | `test/fixes.test.ts` |

## Decided here

- A form keeps its `requestId` until a booking is there, also after a refusal: a try that arrives late can never become a second booking. It also sends `attempt` (1, 2, 3...). The newest attempt's name, phone and note go onto the booking; an older one arriving late changes nothing. The data file has a column for it, so its version is now 2: old data files need `npm run db:drop` and `npm run db:new`.
- Another table (people, day, time, window) after a lost answer is never booked with the same `requestId`. The page finds the booking that did arrive, puts the newest name, phone and note on it, and says which one it is, with "See that booking" and "Book this one as well". Only that second button makes a second booking.
- Without `attempt` the server still refuses another name or phone with `request_used`, as tested before; only the note may differ.
- When a booking's own time is over and nobody came, the state stays `decide`, because the host's page knows only the states it has, but `timeOver` is true. Then only "Give away" is possible (keep, move and arrived answer `time_over`), the guest reads "We held your table until ...", the time is over, come anyway, and "still to come" no longer counts them. A group of 8 nobody answered can then only get a "no" (`can.yes` is false).
- "Keep" gives 10 minutes, or less when the booked time ends sooner. `keepUntil` says how long, so that the host's button can say it.
- A late yes holds the table for 15 minutes from the yes, never beyond the booked time.
- Every address outside `/api/` that doesn't exist gets the same 404 page, so it says nothing about bookings. `/b/<link>` followed by anything that a link can't contain leads to `/b/<link>`, whether that booking exists or not.
- `fullfsync` and `checkpoint_fullfsync` are on. A booking on a file took 0.3 ms before and 5 ms after (the middle of 60 bookings; the slowest 12 ms).

## Traps

- `node --test` with `t.mock.timers` doesn't move `fetch` on by itself: wait a tick (`setImmediate`) between `tick()`s.
- A page that's reloaded (not "Back") makes a new form and a new `requestId`. After a lost answer and a reload, a second booking is possible. Not fixed: it would need the form kept in the browser's storage, with the guest's details in it.

## Open

- The host's page (branch `booking-host`) works with this branch unchanged: its tests pass on both together. It could use `keepUntil` for its button ("Keep until 19:00"), `can.yes` to hide "Say yes" when only "no" is possible, and `timeOver` to say "time over" instead of "95 min late".
- The phone number is made up (`020 7946 0100`, from the range kept free for fiction). The real one belongs in `src/settings.ts` before real guests use the app.
