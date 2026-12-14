# night-days

The host looks at the coming evenings, read only (DAYS-1), without losing sight of tonight. Branch `night-days`, from `night-host` (73907be). Night of 2026-12-14.

## Where things are

| What | Where |
|---|---|
| The list of one day, `GET /api/host/days/<day>`; the row, `days` in the evening's answer | `dayView`, `eveningView` in `src/views.ts` |
| What can be read about a booking, the same for tonight and for another day | `toRead` in `src/views.ts` |
| The row, the list, the words above it, "Back to tonight" | `days`, `dayList`, `dayWords`, `wayBack` in `web/host/parts.js` |
| Which day is open, going there and back, asking for it | `other`, `visit`, `askDay` in `web/host/evening.js` |
| When the page goes back by itself | `backByItself` in `web/host/parts.js` |
| Tests | `test/night-days.test.ts` |

## Decided here

- Tonight's part of the page stays in place underneath, hidden, and goes on asking the server: the opened booking, the form for the door and the place on the page are as they were. The other day is asked for on its own, so a fault there can't stop tonight.
- The row has tonight and every day that guests can book. Between midnight and 05:00 that's eight, because tonight is still the evening before.
- The number of guests is counted as in "69 guests tonight": a group that waits for an answer isn't in it until the yes.
- The call takes tonight too, with the same fields as the evening's answer, but without what can be done.
- Three minutes without a touch, and it's tonight again (`ALONE`). Moving the mouse, typing and scrolling count as a touch.
- The notices at the top stay while another day is open, and say "tonight". On a phone the top scrolls away, so the heading of the day stays in sight with its "Back to tonight" and the number.
- The button with the number goes to what needs the host. "Tonight" in the row goes to where the page was.

## Causes found

- "... need you" put the list at the top of the window, where the bar lies over it (measured: the heading at 26, the bar until 131). `--top` is now the height of what stays in sight, on a phone that of the messages, and the list stops below it.
- The page began scrolled by 45 pixels: `holdStill` held the heading while the page was drawn for the first time. With the row it would have been 108, and the days hidden behind the bar. Now nothing is held the first time.

## Traps

- Both parts are on the page at once: a `data-key` in the day's list must be different from tonight's (`o12`, `look:12`).

## Open

- If a weekday is closed later in `src/settings.ts`, bookings made for it before can't be looked at: the day is closed in the row.
