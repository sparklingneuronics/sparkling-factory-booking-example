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

# The two repairs after the independent review

| What | Where |
|---|---|
| Undo of "Arrived" only until the party's planned end | `why.undo` in `src/rules.ts` |
| A data file of version 2 is brought to version 3 at the start, after a copy | `bringUpToDate`, `copyOf` in `src/database.ts` |
| Tests | `test/night-host.test.ts`, `test/upgrade.test.ts` |

- **The hole:** after the planned end a booking that hasn't "arrived" holds no table, and "Arrived" is refused then. So Undo freed a table with people at it, and nothing could put it right. What `journal/night-host.md` says about this under "Open" is over. The other three Undos don't have it: "They've left" puts the party back at the table, and "Give away" and "No" are about people who don't sit anywhere; both end with the planned time already. The random trial now checks after every Undo of "Arrived" that "Arrived" is possible again.
- **The copy** is `restaurant-before-version-3.db` beside the data file, then `-2`, `-3`: never over an older one. It's made while the right to write is held, so it has everything up to the change, also when the old app is still running. It's called `.part` until it's whole, checked and on the disk.
- Other versions are refused after only reading them. SQLite may leave an empty `-wal` and a `-shm` beside such a file; the file itself isn't touched.
- The tests make their old files with the code of commit 6867946, out of git: in a copy of the project without its history they fail.
- **To go back to the old version:** stop the app, put the copy in the place of `restaurant.db` (and remove its `-wal` and `-shm`). What was booked after the upgrade is only in the newer file.
- **Open:** the copies hold guests' names and phone numbers, and nothing removes them: the owner decides when. The file is brought up to date before the app finds out whether its port is free; an old app that's still running goes on working with it, but can't be started again with that file.

# The last two repairs, from the try-out

- **Why an Undo isn't there any more:** `noUndo` in the evening's answer (`src/views.ts`), one line in the opened booking (`opened` in `web/host/parts.js`), for "Arrived", "They've left" and "Give away". The name of who has the table now comes from the host's view, never from a refusal's `message`. A "No" has no row to open once its Undo is over; if its card was open just then, the message at the top says why it went.
- **The notices:** the bar at the top grew with a second notice, and the page was scrolled along by `holdStill`, so the days slid behind it. Now it has one line for them and never grows: they stand side by side, and their words are cut off after two lines, never the buttons. When there's another notice, the one about who cancelled is short; the evening's list has the rest. It stands first, so that an Undo beside it doesn't move when it comes.
- **On a phone** the notices are at the bottom of the window, over the page: at the top each one covered something or pushed it away. The page ends with room for them. A button that comes out from under a notice doesn't send anything for half a second (`cleared` in `watchButtons`).
- **Open:** with three notices on a laptop the words get short ("tables 5 and 6 were given awa..."); the card below says it in full.
