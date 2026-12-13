# booking-last

The repairs from the one try-out: the host sees who cancelled, and a table past its time while people wait at the door; the guest's link can be copied by hand. Branch `booking-last`, from `booking-address`. 2026-12-13.

## Where things are

| What | Where |
|---|---|
| Tonight's cancellations, `cancelled` in the evening's answer; `wouldFit` also for a party past its time | `eveningView` in `src/views.ts` |
| The notice at the top, the "Cancelled" line, the card of a table past its time | `cancelledNotice`, `cancelledLine`, `overdueCard` in `web/host/parts.js` |
| What the host has put away | `putAway` in `web/host/evening.js`, in the browser's `localStorage` |
| Copying without a clipboard | the end of `web/guest/booking.js` |
| Tests | the last four in `test/host-screens.test.ts`, the last one in `test/guest-screens.test.ts` |

## Decided here

- One notice for all cancellations, the latest two by name, the others as a number: it can't grow over what needs the host. "Put away" puts away all of them; a later one comes as a new notice.
- A cancellation isn't counted under "needs you".
- "Became free for that time", and the name of whoever still sits there past their time: without it a table sounded free while Hugo was sitting at it.
- The card for a party past its time comes only when the people at the door fit nowhere else now, as `wouldFit` already worked. If another table is free, that one is offered. It stands after the tables that can be given at once.
- `cancelled` has no phone number and no note: nobody needs them there.

## Traps

- The browser remembers `mark`, not the id: a fresh data file starts with the same ids again.
- A button with `data-marks` that changes counts as a new one for half a second, so that a tap can't put away a name that has only just come.
