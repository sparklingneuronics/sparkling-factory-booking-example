# booking-again

A guest who opens the app again finds their booking. Branch `booking-again`, from `main` (48b30e5). 2026-12-14.

## Where things are

| What | Where |
|---|---|
| Which links this browser keeps, when one is forgotten, asking for the newest | `web/guest/mine.js`, in `localStorage` under `booking-links` |
| The bookings above the form | `mine()` and `showMine()` in `web/guest/book.js` |
| Remembering an opened booking page, and the words about finding it again | `accept()` in `web/guest/booking.js`, `#link-box` in `web/guest/booking.html` |
| Tests: the real pages' scripts against the real server | `test/booking-again.test.ts` |

## Decided here

- Shown is what `telling()` calls `keep`, "news may still come": `asked`, `booked`, `due`, `late`, `kept`, `decide`, `seated`, and until midnight `given` and a `decide` whose time is over. Also `declined`, until midnight: we send no messages, so a group of 8 has no other way to learn of the "no" (added after the first report; the brief had said otherwise). Those last three also get the booking page's title, because the word alone ("Not held") says too little.
- Forgotten is what isn't `keep` any more once its day is past, so a table where people still sit after midnight stays. A cancelled one is kept but not shown until then.
- A 404 forgets only with the code `not_found`: a tunnel or proxy that's down also answers 404.
- "In this browser", not "on this phone": a link opened inside a messaging app, or another browser on the same phone, has a storage of its own.
- Where the browser refuses to keep the link, the booking page says "Keep this page, or copy its link" instead.

## Traps

- `agent-browser screenshot` hung here even with `--args "--mute-audio,--disable-gpu"`. Taking the pictures over the same browser's `get cdp-url` worked for a while, then hung as well; taps can get lost while one hangs.
- `newest` in `mine.js` lives as long as the page; in the tests it's shared by all pages, so a test of "nothing known yet" needs a new booking.

## Open

- A group of 8 that nobody answered before its time was over (`asked` with `timeOver`) isn't shown: the "nobody answered" is only on the booking's own page.
- An answer that got lost, and then the page closed: the browser never learned the link.
