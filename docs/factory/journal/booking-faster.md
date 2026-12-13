# booking-faster

A guest was told "somebody was faster" about their own booking, and the page where they book stayed dead. Branch `booking-faster`, from `main` (6867946). 2026-12-14.

## What really happened

| Way | Happens? | Shown with |
|---|---|---|
| The browser shows the page again as it was left: the booked time is still chosen, and the next refresh finds it full | Yes | a test with a simulated return |
| The way to the booking page is slow or cancelled: `sending` stays true, so no tap and no refresh works | Yes | Chrome, the way held back for 60 seconds, then stopped |
| A refresh on its way when "Book table" is tapped is answered after the booking was saved | Yes, before and after the booking's own answer | two tests |

When the booking page fails with the browser's own error page, Chrome loads the start page anew on the way back, and that always worked.

## Where things are

| What | Where |
|---|---|
| What the page does after a booking, and on the way back | `booked()`, the `submit` and the `pageshow` listeners in `web/guest/book.js` |
| Whose doing a lost time is (`ours`), and answers that are too old (`tries`) | `load()` in `web/guest/book.js` |
| The words about a lost time, with the day | `tidy()` in `web/guest/choices.js` |
| Tests | `test/booking-faster.test.ts`; the little browser for them is now in `test/phone.ts`, shared with `test/booking-again.test.ts` |

## Decided here

- After a booking the time and the place are no longer chosen. The number of people, the day, name, phone and note stay.
- Until something new is chosen, the main button is "Open your booking" and only opens it. So a second tap can't book again.
- After a return the page asks whether that booking still stands, and takes "Your table is booked" away if it was cancelled.
- Where the guest's own booking may be the reason (just booked, a first try that did arrive, another number of people), the page says "21:00 on Friday 18 December isn't free for 2 people", and names nobody.
- `sending` now ends with the answer, at the latest after the 10 seconds of `call()`, also when something in the page goes wrong. A return no longer resets it: a booking that's still being sent is still being sent.
- Looked at and left: `sending` in `booking.js` and `running` in `keepFresh()` both end with an answer or after 10 seconds.

## Open

- A real return from Safari's or Chrome's memory wasn't tried, only simulated: the Chrome used here loads the page anew.
