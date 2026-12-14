# night-guest

Small faults left on the guest's pages. Branch `night-guest`, from `booking-faster` (71d6422). Night of 2026-12-14.

## What really happened

| Fault | Happens? | Seen how |
|---|---|---|
| "Book table" without "Where?" or a time shows nothing at the first tap | Only on a day with nothing free: no time button could take the focus, so the page stayed where it was, with the message just above the screen. Otherwise the first tap already led there | Chrome, 390, 320 and 1280 wide |
| Back, to the page as it was left, shows old free times | Yes: nothing was asked at once, and the old times could be tapped | Chrome with a simulated return, and a test |
| "Two tables, pushed together" before the yes | Yes | test |
| "Nobody answered in time" isn't on the start page | Yes | test |
| A lost answer, a reload, and a second booking | Yes: the new page didn't know of the first try | test |

## Where things are

| What | Where |
|---|---|
| The id of a try whose answer isn't known, in `localStorage` under `booking-try` | `kept()`, `keep()`, `drop()`, `seen()` in `web/guest/sending.js` |
| Asking whether a try from an earlier page has arrived | `recall()` in `sending.js`, called in `load()` in `web/guest/book.js`; `POST /api/bookings/sent`, `findByRequest()` in `src/rules.ts` |
| Telling the guest | `foundFirst()` and `tellFirst()` in `book.js` |
| A page shown again as it was left (`old`) | `load()`, `choices()` and the `pageshow` listener in `book.js` |
| Tests | `test/night-guest.test.ts` |

## Decided here

- The browser keeps `{ id, attempt }`, and the `link` once the booking is found: no name, number, note, day or time. It's dropped after a booking, after a "no" when nothing else can be on its way, after "Book this one as well", and when the booking's own page is opened.
- A new page goes on with the same `requestId` and the next `attempt`. So a try that's still on its way can't become a second booking, and can't bring an older note back.
- A booking found this way is told at once, above the form and over the button. "Book table" then asks first, also for the same table; "Book this one as well" books. The form's name, phone and note aren't put on the found booking: after a reload the note may be missing, and an allergy must not get lost.
- The server needed one more call, because the browser may not keep which table it was. It's a POST, so that the id is in no address. It gives nothing new: sending the same booking again with the same id always answered with the link.
- The free times are asked before `recall()`, not after: if the guest's own booking has made a time full, it's found in the same round, and nobody is told that "somebody was faster".
- After Back the times stay in their places, switched off and not struck through, with "Asking what's free...", so the page doesn't jump.
- A group of 8 reads "None yet: the restaurant answers first", "If the restaurant says yes, we hold your table ...", and "We look for room".

## Traps

- `telling(answer).off` is also true for a "no" and for a booking that's over: those aren't told as "did arrive", they stand above the form as long as they matter.
- In `test/phone.ts` a page that's opened replaces the one before: let the first one finish before opening the next.

## Open

- Where the browser refuses to keep anything, a reload after a lost answer can still end in a second booking.
- The return from Safari's memory was only simulated; not tried on a real iPhone or with VoiceOver itself.
