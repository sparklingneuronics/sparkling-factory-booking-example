# booking-guest

The guest's two pages. Branch `booking-guest`, from `booking-base`. Started and finished 2026-12-13.

## Where things are

| What | Where |
|---|---|
| Booking: the page, what a tap does, sending | `web/guest/index.html`, `web/guest/book.js` |
| When a choice stops being possible, and what's offered instead | `web/guest/choices.js` |
| The booking page: late, cancel, copy, lost connection | `web/guest/booking.html`, `web/guest/booking.js` |
| Every sentence for every state | `web/guest/telling.js` |
| Icons, drawing without losing the focus, telling VoiceOver | `web/guest/parts.js` |
| Tests of the sentences and choices, against the real server | `test/guest-screens.test.ts` |

## Decided here

- Nobody's "where" is chosen beforehand, as in the mock: "by the window" would otherwise be overlooked. For 5 or more it's "anywhere" by itself.
- People are in two rows of four, and the days in two rows below 375 px: side by side the buttons would be narrower than 44 px.
- A lost choice is told at the times and again above the button, with up to three buttons for what's still free near it.
- What's missing is asked of the server only (`fields`), so the rules stand in one place.
- When no answer to "Book table" comes, the same `requestId` is sent again at the next tap, and the chosen time isn't taken away meanwhile: "full" may be their own booking. If they changed something and the first try had arrived, the page says so and links to it.
- At `decide` the page says "It's still yours now, but we can't promise for how long", because that's true, also after Undo. The table's end isn't shown then.
- `given` on the day after no longer says "Come anyway".
- "By the window, held for you" only when they asked for the window. Who said "anywhere" and got the window isn't told, because the host may move them without a warning.
- `web/guest/*.js` import with `../shared/`, not `/shared/`: the same address in the browser, and the tests can load them too.

## Traps

- Whatever is drawn again needs an `id` on its buttons, otherwise the focus is lost (`update()` in `parts.js`).
- `agent-browser click` on something outside the screen does nothing and says nothing: `scrollintoview` first.
- `execFileSync` in a walking script stops a server that runs in the same process.

## Open

- The pages say "please call us", but the app has no telephone number to show. It would belong in `src/settings.ts` and the answer of `/api/times`.
- An address with a sign that a link can't have, such as a full stop copied along (`/b/<link>.`), and any unknown address, answer with bare JSON instead of a page. That's in `src/server.ts`.
- `web/shared/api.js` has no time limit: with a very slow connection "One moment..." stays until the browser gives up.
- Not tried on a real iPhone or with VoiceOver itself, only in Chrome with the keyboard and the labels.
