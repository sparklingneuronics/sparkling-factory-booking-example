# night-host

No slip costs a table (SLIP-1), no table is promised twice at the door (DOOR-1), and the host's page stays where the host is. Branch `night-host`, from `night-guard` (4bd21b3). Night of 2026-12-14.

## Where things are

| What | Where |
|---|---|
| What can be taken back, and to what: `UNDOES`, `why.undo`, the action `undo` with its `what` | `src/rules.ts` |
| Groups that got a "no", for their Undo: `declined` in the evening's answer | `eveningView` in `src/views.ts` |
| Who at the door is named which table | `adviseDoor` in `src/room.ts` |
| Undo at the top (`message.undo`) and on the booking | `undo` in `web/host/parts.js`, `act` in `web/host/evening.js` |
| What's held still, and where the focus goes | chosen in `web/host/still.js`, measured and scrolled in `holdStill` in `web/host/evening.js` |
| Moving the next party, on the card of the table that's needed (`ui.at`) | `neededCard` in `web/host/parts.js` |
| The guest's "no" page, and "I'm running late" | `declined` in `web/guest/telling.js`; `stands` and `VIEWS.late` in `web/guest/booking.js` |
| Tests | `test/night-host.test.ts` with the random trial; the last ones in `test/host-screens.test.ts` and `test/guest-screens.test.ts` |

## The causes

- **The jump.** The page holds still what was in use by looking for its `data-key` after the change. A card that was dealt with is in the evening's list then, with the same key, so the page scrolled after it (measured: from 0 to 984 after "Keep 10 more minutes"). The focus went the same way. Now only the opened booking is followed, when it goes somewhere else by itself.
- **The second way down:** "Move ..." on a card opened the booking in the list, more than a screen below. The choice now opens on the card.
- **The move that stayed open.** "Go back" led to the choice of tables instead of ending it, and "They've left" closed only its own booking.

## Decided here

- `undo` names the step it takes back. Without that, a double tap on Undo after "They've left" would have taken back "Arrived" as well. `{}` still means "Give away".
- The three new Undos stand in the message for its 30 seconds, not for the whole evening like the one after "Give away": every table that has left would have a line at the top. News from outside doesn't push such a message away. Later the Undo is on the booking; one that has left is under "Show ... tables that finished earlier".
- A "no" keeps its place among the questions, greyed, until it can't be taken back any more. It can be until 05:00, also when it was for a later day: "nothing of the evening before". Otherwise such cards would lie there for days.
- "They've left" can be taken back although somebody has the table after their planned end: that party is in the same place as before the slip, and the host is warned. The rule refuses exactly what the data file refuses.
- No new column: when the "no" was said is read from the history.
- "Named twice" counts for now, too. If one table is free and two parties fit, only the first card offers it; the other one says who has waited longer and which is next, and can still be seated there.
- Whatever the host does ends the choosing of another table.
- After an action the focus goes to the next booking itself, not to a button in it: a second Enter does nothing there.

## Traps

- `still.js` takes `hidden` as gone: the form for people at the door stays in the page when it's closed.
- In agent-browser on this Mac a key that the page has no use for (Enter on a heading, a letter with nothing focused) repeats by itself thousands of times, on any page, and then the page seems to hang. It isn't the app.

## Open

- Undo of "Arrived" after their planned end can't be taken back itself: their time is over then, and "Arrived" is refused. They can only be given away and seated anew from the door.
- "Seat at ..." for people at the door has no Undo.
