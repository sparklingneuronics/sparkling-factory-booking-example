# Mock: booking a table, and the host's evening

**Who and what for.** Guests book a table on an iPhone, in under a minute. The host runs a full Friday from a laptop: sees who's coming, when and where, answers big groups, and deals with late tables while people without a booking wait at the door.

## Decided (see `docs/factory/decisions.md`)

- **BK-1:** 1 to 7 guests are booked at once if a table is free. 8 or more wait for the host's yes or no; the guest reads the answer on the booking page.
- **BK-2:** the app picks the table, the smallest fit; the host can move a booking.
- **BK-3:** guests choose "By the window" or "Anywhere". The window can be chosen only when such a table is free, and then it's held. The host is warned before a move breaks that promise.
- **BK-4:** the made-up room. Window: 1, 2, 3 (two seats each) and 4 (four seats). Inside: 5, 6, 7, 8 (four each), 9, 10 (six each). Joins: 1+2 for four, 5+6 for eight, 7+8 for eight.
- **LATE-1:** every table is held for 15 minutes, and guests read that before they book. "I'm running late" (10, 20 or 30 minutes) tells the host, and says that it doesn't guarantee the table. At 10 minutes late the booking turns amber; at 15 the host chooses: Arrived, Keep 10 more minutes, or Give away. The app never gives a table away by itself. Whoever comes after that gets another free table if there is one; nobody seated is moved.
- No texts, no emails, no payments. The guest has to look at the booking page, and the page says so.

- **HOST-1:** the host works on version 2, the list with the room beside it. Version 1 stays on the switch to compare; the mock opens in 2.
- The restaurant is called "The Restaurant", in the owner's words.

## Assumed for the mock, not decided

- A table is kept for two hours. Bookings start every half hour, from 17:30 to 21:30.
- The guest gives a name and a phone number, and may add a note ("anything we should know?").
- While a big group waits for an answer, its tables are pencilled in, so that a yes is always possible.
- The booking page opens from a link the guest keeps. The host is already signed in.
- Groups of more than 8 don't fit any allowed join in this room. The mock's big group is exactly 8.

- A mistaken "Give away" can be taken back. There's no extra question before it, because that would cost a tap every time and gets tapped away on a busy night. Instead, **Undo** stays on that booking, and in the message at the top, until somebody else has the table. Undo puts everything back as it was: the same table, the same booked time, the same lateness. Giving away and seating somebody new stay two separate taps. Once the table is taken, there's no Undo, and "They're here now" finds another table.

## Screens

- **Guest, phone:** book (people, day, time, window or anywhere, name, phone, note); the booking page (booked, waiting for an answer, accepted, declined, running late, hold ended); "I'm running late"; cancel.
- **Host, computer:** tonight's tables with the clock; one booking opened (details, Arrived, Keep 10 more minutes, Give away, Move); requests from big groups; seating people from the door.

A guest sees only their own booking, never another guest's name or the plan of the evening.

## Variants (only the host's screen differs)

1. **The time plan.** Tables down the side, hours across the top, each booking a bar, with a line for now. Late tables and requests light up where they are. Shows gaps at a glance.
2. **The list, with the room beside it.** Bookings in order of time, with whatever needs the host on top; beside it a simple plan of the room, coloured by state. Shows what to do next.

The guest's side is the same in both.

## Paths

**A: It goes well**
- **A1** · Maya books a window table for two, and the host seats her
- **A2** · Ivan books for seven and is confirmed at once, on two tables pushed together

**B: A big group asks**
- **B1** · Elena asks for a table for eight: the host says yes
- **B2** · Elena asks for a table for eight: the host says no

**C: Somebody is late**
- **C1** · Ivan's seven are stuck in traffic and say so: the host keeps the table, and they come
- **C2** · Daniel doesn't come and says nothing: his table goes to people at the door, then he turns up and gets another one
- **C3** · The host gives Daniel's table away by mistake, and takes it back

**D: The window**
- **D1** · Maya wants the window, but it's full at eight: she takes another choice
- **D2** · The host moves Maya away from the window: the app warns first

## What to judge

Which host's screen works on a full Friday; whether the guest's booking is short enough; whether the late moment is clear to both.
