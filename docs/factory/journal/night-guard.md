# night-guard

Strangers can't keep the host out (GUARD-1), and one person can't fill the week (GUARD-2). Branch `night-guard`, from `night-guest` (3ad19ee). Night of 2026-12-14.

## Where things are

| What | Where |
|---|---|
| The mark of a browser where the host has signed in: table `marks`, cookie `known_<port>` | `SignIn` in `src/sign-in.ts`; `MARK`, `cookie()` and the sign-in route in `src/server.ts` |
| How many bookings one phone number can have | `onePhone` in `src/settings.ts`; the check is in `book()`, the comparing in `plainPhone()`, both in `src/rules.ts` |
| The refusal `call_for_more` | `book()`; the guest's page needed no change, `refused()` in `web/guest/book.js` shows any refusal with its `phone` |
| A form left open past midnight | `load()` in `web/guest/book.js` |
| Tests | `test/night-guard.test.ts` |

## Decided here

- The mark is made at the first successful sign-in and stays the same; each further sign-in makes it last 90 days again. It isn't exchanged each time: if that answer got lost, the laptop would stand there with an old one.
- The mark's cookie goes only to `/api/host/sign-in` (its `Path`), so it isn't in any other request.
- A new password forgets all marks, as it ends all sessions. Otherwise somebody who knew the old one could have collected any number of marks, each with five tries of its own.
- The counts are in memory, as before: a restart sets them to nothing.
- The data file has a new table, so its version is now 3. An older file is refused with the same sentence as last time and left as it is.
- A full time is called `full` first, whoever asks. Only for a free time does the limit count, so finding out by trial whether a number has many bookings takes real bookings.
- The same words for a fourth booking and for a second unanswered group of 8, and no number of bookings in them.
- A booking counts until its own time is over: also late ones, and those the host keeps a table for. Those who sit there already don't.
- Numbers are compared while they're read; what the guest typed stays as it is, and no column is needed. `+44`, `0044`, `44`, `(0)` and a missing 0 are the same number. Numbers from elsewhere are the same only with the same country code.
- When midnight has passed and a try of the day before is still unknown, the page drops "please tap again in a moment" and asks for another day. If that try did arrive, the next tap on "Book table" says so, as always.

## What really happened

- The form left open past midnight: yes, it stopped (seen in a test). `show()` broke on a day that's no longer on the list, so the page stood still. From reading the code: "Book table" would then have done nothing at all until a reload. The same break happened on a new page when the free times came and the answer about the earlier try didn't (seen in a test): it showed no free times until that answer came.

## Traps

- In the tests each guest now has a phone number of their own (`wants()` in `test/app.ts`), the first one 07700 900142. `phone().typed` is what stands in the page's form, always the same number unless a test changes it.
- The answer to a sign-in has two `Set-Cookie` lines, the session first.

## Open

- Not stopped: invented phone numbers, an extra digit at the end of a real one, and correcting the number on a form that's sent again (`attempt`). Whoever does that could invent numbers just as well.
- A new browser, or the laptop at another address (`localhost` and the owner's own address each have their own mark), can still be blocked by strangers until the host has signed in there once.
- Whoever is told to call can't be helped in the app: the host has no way to write down a booking, and the guest's page refuses that number for the host as well.
