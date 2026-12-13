# booking-base

The base of the booking app: data file, rules, server, sign-in, first plain pages. Branch `booking-base`, from `feature/booking`. Started and finished 2026-12-13.

## Where things are

| What | Where |
|---|---|
| Opening times, group limits, durations, lateness, the made-up room | `src/settings.ts` |
| The rules, every action, each one transaction | `src/rules.ts`; which table is free and which is picked: `src/room.ts` |
| The tables of the data file, the guards against overlaps | `src/schema.sql` |
| What the screens see | `src/views.ts` |
| Addresses, session, protection from other sites | `src/server.ts`, `src/sign-in.ts` |
| The interface, for the two screen jobs | `docs/api.md` |
| Pages | `web/guest/`, `web/host/`, both: `web/shared/` |
| The made-up evening | `scripts/evening.ts` |

## Commands

- `npm run db:new`, `npm run db:new -- --evening`, `npm run db:new -- --evening 19:52`, `npm run db:drop`
- `PORT=8501 PRACTICE=1 PRETEND_NOW=2026-12-18T20:10 npm start`
- `npm test` (needs no packages and no port, except one test that takes a free one of 8506-8509); `npm ci` once, then `npm run check`

## Decided here

- The app counts in whole minutes, like the clock on the wall. "Keep 10 more minutes" tapped at 20:15:40 ends at 20:25:00.
- "Give away" and "Keep" only from the 15 minutes on: guests read that the table is held until then. While it's kept, it can't be given away either.
- "I'm running late" only on the day and before the 15 minutes are over, as in the mock. Cancelling is possible until they sit or the table is given away.
- Arriving late doesn't move the end: the table is theirs until the time they were told. People from the door, and late guests at another table, get the whole time from now.
- "Arrived" from 15 minutes before the booked time, as in the mock.
- A party that sits longer than planned: their table isn't offered to anybody for the rest of that evening, because nobody knows when they leave. Before the planned end, later times are offered as planned.
- Undo isn't stopped by a party that sat there before and hasn't left: nobody new has the table. It ends when the booking's own time is over.
- An evening lasts until 05:00. Whoever is still marked as seated then is marked as left, otherwise a forgotten tap would block a table the next day.
- Questions from groups of 8 reach the host for all days, not only tonight.
- "They're here now" puts guests on the list at the door, and "Seat" is a second tap, as in the mock.
- One host account, a password only, no user name. Five wrong ones in five minutes, then everybody waits. Who is signed in stays signed in.
- The cookie's name has the port in it: browsers share cookies between ports, and two worktrees would sign each other out.
- Screens ask again every four seconds. Simple, and enough for one restaurant.

## Traps

- `agent-browser screenshot` hangs, and then the whole session, unless the browser is started with `--args "--mute-audio,--disable-gpu"`. `click` doesn't scroll: use `scrollintoview` first.
- The pretended time begins again at each start, the bookings don't. For a fresh evening: `db:drop`, `db:new -- --evening`.
- The made-up evening goes through the real rules. If durations or the room change, a booking in it may no longer fit, and `db:new -- --evening` says which rule refused.
- The data file is in WAL mode: `restaurant.db-wal` belongs to it. Copying only `restaurant.db` loses the newest bookings.
- Names, phones, notes, links and passwords never go into a refusal's message or the log. A test looks for it.

## Later, not built

- Before real guests use it: deleting old guest data (the plan's open question), https with `Secure` cookies, a limit on how many bookings one person can make, wrong passwords counted per visitor instead of for everybody, a backup of the data file.
- The host can't look at other evenings, cancel for a guest who phones, take back "Arrived", "They've left" or a "no", or move people who sit. Not asked for; each is a small addition in `src/rules.ts`.

## Open

Nothing.
