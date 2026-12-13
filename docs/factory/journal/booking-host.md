# booking-host

The host's screen: what needs them now, the evening's list, the room beside it, and every action in `docs/api.md`. Branch `booking-host`, from `booking-base`. 2026-12-13.

## Where things are

| What | Where |
|---|---|
| What is drawn: cards, list, room, messages. Only text from the server's answer, so it's tested without a browser | `web/host/parts.js` |
| Asking every few seconds, sending, what's open, focus, the form for people at the door | `web/host/evening.js` |
| Changing the page without building it anew | `web/host/patch.js` |
| Tests | `test/host-screens.test.ts` |

## How the screen stays still

- Elements with a `data-key` stay the same elements, so nothing open, focused or typed is lost. A key has to be there only once in its parent, and a button's key only once on the page.
- After each change the page scrolls by as much as the thing in use has moved: first what's being typed, then the button and the booking under the pointer, then the focused and the open one.
- News from outside waits until the hand has been still for half a second, 6 seconds at most.
- A button that has just come under the pointer (half a second) doesn't send anything. So a double tap on "Arrived" can't reach the next party's "Arrived".
- An answer to "how is it now" that was on its way while the host did something is left out: it would show the state before.

## Decided here

- Order on top: late parties to decide about and tables just given away, by time; tables that are needed; people at the door a free table fits; questions from groups of 8, tonight's first. A table just given away keeps its place for its Undo, and isn't counted as needing anything.
- "Give away", "They've left" and "Say no" stand on their own row at the right. "They've left" is only in an opened booking and on the card of a table that's needed.
- People at the door need a name, because the interface asks for one. Their other free tables are one tap away.
- The number of things that need the host is in the tab's title and in the red or blue button at the top. New ones pulse for a minute, and are said in the line at the top. With another tab in front the page asks every 15 seconds, so that the title stays right.
- Between two parties at one table the room shows who sits there. Choosing another table for somebody works in the list and in the room.

## Traps

- `false` inside `` html`aria-expanded="${open}"` `` becomes an empty text. Write `String(open)`.
- Where each table stands in the room is in `PLACE` in `parts.js`, for the made-up room. A table without a place there is missing from the plan, though not from the list.
- `/shared/...` is imported as `../shared/...`, so that the tests can load the same files in Node.

## Open

- The interface doesn't give the history of a booking, only what can be seen from its fields: came, left, kept, moved, said late.
- A cancelled booking just isn't there any more in the next answer. The screen says so only for the one that's open.
- `get` and `post` in `web/shared/api.js` have no time limit. The host's page has its own, 10 seconds; the guest's page might want one too, then it belongs there.
