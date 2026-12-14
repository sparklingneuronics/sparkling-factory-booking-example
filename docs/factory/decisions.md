# Decisions

Every decision has a code, which is never used twice. The owner's words stay word for word. The form is in the skill `decide`.

## Open

| Code | Question | Recommended | Asked on |
|---|---|---|---|
| PHONE-1 | Can the host enter and cancel bookings for guests who call? | yes, as the next job | 2026-12-14 |

## Index

| Code | Question | Decision | Who | Date |
|---|---|---|---|---|
| MRG-5 | Merge the night's work into `main`? | yes, `night-days` at af0aead; settles MRG-4 too | the owner himself | 2026-12-14 |
| GUARD-1, GUARD-2, SLIP-1, DOOR-1, DAYS-1, DATA-1 | Six decisions of the night, with their reasons in `docs/factory/nights/2026-12-14.md` | see there | main chat, in the owner's place | 2026-12-14 |
| MRG-3 | Merge "guests find their booking again" into `main`? | yes; the owner ran it by hand, 6867946 | owner | 2026-12-14 |
| BACK-1 | Does a guest find their booking again after closing the page? | yes, it has to be there when they open the app again | owner | 2026-12-14 |
| MRG-2 | Merge the first version into `main`? | yes, `booking-last` at d6347cc | owner | 2026-12-14 |
| ADDR-1 | Can the owner open the app on a phone through an address of their own? | yes, extra addresses in an environment variable, everything else stays protected | owner | 2026-12-13 |
| PACE-1 | How many rounds of checks and fixes? | one; the rest goes on a list | owner | 2026-12-13 |
| MRG-1 | May the finished parts and the fixes be merged into `feature/booking`? | yes; the owner did it by hand | owner | 2026-12-13 |
| GO-1 | Does the build in the plan start? | yes, with at most 4 agents at once | owner | 2026-12-13 |
| TECH-1 | What is the app built with? | (a) Node with its built-in database, as little else as possible | owner | 2026-12-13 |
| TIME-1 | How long is a table kept for one booking? | (b) by group size: 1-2 guests 1.5 hours, 3-4 guests 2 hours, 5 or more 2.5 hours | owner | 2026-12-13 |
| UNDO-1 | Is a mistaken "Give away" safe enough with Undo? | yes, as in the mock, C3 | owner | 2026-12-13 |
| HOST-1 | Which screen does the host work on? | version 2, the list with the room beside it | owner | 2026-12-13 |
| LATE-1 | What happens when guests are 15 minutes late? | (a) the host decides after 15 minutes, and guests can say they're late | owner | 2026-12-13 |
| BK-4 | Which tables does the first version use? | the made-up room of 10 tables, the real one comes later | owner | 2026-12-13 |
| BK-3 | Can the guest pick the table too? | (b) the guest picks "by the window" or "anywhere", the app picks the table | owner | 2026-12-13 |
| BK-2 | Who picks the table, the app or the host? | (a) the app picks, the host can move it | owner | 2026-12-13 |
| BK-1 | Is a booking confirmed at once, or does the host accept it first? | (c) at once up to 7 guests, the host accepts 8 or more | owner | 2026-12-13 |

## Decisions

**Who answered (noted 2026-12-14).** In the chat up to the night of 2026-12-14, every answer logged here as "by the owner" was given by the owner's assistant. The owner's own words are "Start the dark mode for the booking."; the conditions for that night, in `docs/factory/nights/2026-12-14.md`, are the assistant's again.

## MRG-5: merge the night's work into `main`?
**Background.** The question named branch `night-days`, tip af0aead, 40 files, no conflicts, 213 tests passed; it contains `booking-faster` (MRG-4). It also said that the fixes made after the checks were tested only by their builder, and that no real iPhone or Safari was tried.
**Decided: yes, by the owner himself, 2026-12-14:** "MRG-5 (a), the owner himself: yes, merge night-days (af0aead) into main, and he will put it on his phone. He knows the bookings he tried on his phone will be gone, because it starts with a fresh evening."
With it: the records in `docs/factory/` are committed with this merge; a conflict in the records keeps both sides, a conflict in the app's code stops the merge; the tests run once on `main`; the clean-up deletes no copy of the app the owner was given to try, and no folder with a `data/` folder.
Ops' merge was refused by the permission check, so the owner ran it by hand: 063ca47.

## MRG-3: merge "guests find their booking again" into `main`?
**Background.** Branch `booking-again`, tip b4c0cf6, 9 files, 115 tests passed. The owner was given the command, because agents' merges are refused by the permission check.
**Decided: yes, by the owner, 2026-12-14:** "done, works."
Merge commit 6867946, run by the owner.

## BACK-1: does a guest find their booking again after closing the page?
**Background.** The owner booked a table, closed the page, opened the app again and found nothing. The booking was saved, but only its own link leads to it.
**Decided: yes, by the owner, 2026-12-14:** "i closed the page on my phone and opened the app again, nothing there. guests will do that all the time. fix it"
Main chat's reading: the phone's browser remembers the link, and the start page shows the booking without name or phone number. No search by name or phone, because that would show bookings to strangers.

## MRG-2: merge the first version into `main`?
**Background.** The question named branch `booking-last`, tip d6347cc, 61 files (the app, its tests and its notes), 108 tests passed, no conflicts. It also said that the address setting and the last fixes were checked by their builders only, that no real iPhone, Safari or tunnel was tried, and that it isn't ready for real guests.
**Decided: yes, by the owner, 2026-12-14:** "looked at it, like it. merge"
Ops' merge was refused by the permission check, so the owner ran it by hand: bb9e195.

## ADDR-1: can the owner open the app on a phone through an address of their own?
**Background.** The server answers only to `localhost` and `127.0.0.1` and refuses every other address, as a protection against other sites.
**Decided: yes, as a setting, by the owner, 2026-12-13:** "and i want to open it on my phone through my own address. make that a setting, extra addresses in an env variable, keep the protection for everything else"
Main chat's reading: the app accepts exactly the addresses named in the variable, and still listens on this Mac only; the owner's address has to lead to it. This loosens the setup rule "Everything stays on this computer" for opening the app, not for texts or e-mails.

## PACE-1: how many rounds of checks and fixes?
**Background.** The blind review and its fixes were done, the walker was still to come.
**Decided: one, by the owner, 2026-12-13:** "one round of checks and fixes is enough, the rest goes on a list, its getting slow."
Main chat's reading: the walker tries the combined app once, beside the other work. Only what stops a booking or the host's evening is fixed before the owner looks; everything else goes into the backlog. Becomes a rule in `AGENTS.md`.

## MRG-1: may the finished parts and the fixes be merged into `feature/booking`?
**Background.** Ops' merge was refused, so the main chat asked. `main` isn't touched; it gets its own question.
**Decided: yes, by the owner, 2026-12-13:** "yes that was me, your merge got refused so i did it by hand. i put the fixes in too just now."
Checked: `feature/booking` is at f27dc36 and holds all four branches.

## GO-1: does the build in `docs/factory/plans/booking.md` start?
**Background.** The question named what would start: one agent for the base, two for the screens, one to try the app and one to check the code, about three hours; and a commit of the decisions, the mock and the plan first. The app stays on its own branch; the merge into `main` gets its own question.
**Decided: yes, by the owner, 2026-12-13:** "a, go. max 4 agents at once"
Main chat's reading: never more than four agents running at the same time. It will come up again, so it becomes a rule in `AGENTS.md` with the first job.

## TECH-1: what is the app built with?
**Background.** There's no code yet, and this is hard to change later.
**Options.** (a) Node, with its built-in database in one file, and as few packages as possible. Cost: more of our own code for the screens; a move to a bigger database later would be a job of its own. (b) Next.js with a Postgres server. Cost: hundreds of packages to keep up to date, a second program that always runs, longer to set up.
**Decided: (a), by the owner, 2026-12-13:** "a, go. max 4 agents at once"

## TIME-1: how long is a table kept for one booking?
**Background.** The app has to know when a table can be booked again. The mock assumed two hours for everybody.
**Options.** (a) Two hours for everybody. Cost: a couple's table stands empty while people wait at the door, and a big group may not be finished. (b) By the size of the group: an hour and a half for 1 or 2, two hours for 3 or 4, two and a half for 5 or more. Cost: guests have to be told, and a couple may feel hurried; slightly more to build.
**Decided: (b), by the owner, 2026-12-13:** "b. but tell them the time nicely, no 'you must leave'"
Main chat's reading: guests read something like "The table is yours until 20:30", before they book and on their booking page. Never a word about having to leave.

## UNDO-1: is a mistaken "Give away" safe enough with Undo?
**Background.** The owner's worry in HOST-1. The mock shows it as C3: "Give away" stands apart, and Undo stays until somebody else has the table.
**Options.** Undo, as in the mock. Cost: once somebody has the table, it's gone. Or a question before every "Give away". Cost: one more tap each time, and it gets tapped away without reading.
**Decided: Undo, as in the mock, by the owner, 2026-12-13:** "yes feels safe. build it"
Main chat's reading: "build it" is the wish to build the app as the mock shows it. The plan page, `docs/factory/plans/booking.md`, comes first, because a mistake with bookings or guest data would be expensive.

## HOST-1: which screen does the host work on?
**Background.** The first mock, `docs/factory/mocks/booking/`, showed the host's evening in two versions. The guest's side was the same in both.
**Options.** (1) The time plan: tables down the side, hours across, a bar for each booking. Cost: long names are cut short on narrow bars. (2) The list in order of time, with what needs the host on top, and a plan of the room beside it. Cost: gaps later in the evening are harder to see.
**Decided: version 2, by the owner, 2026-12-13:** "version 2. C2: if i tap give away by mistake on a busy night im screwed. also the name sounds like a real place, just call it The Restaurant"
Main chat's reading: version 2 is chosen. A mistaken "Give away" has to be easy to take back; how is shown in the mock, as C3, and not decided yet. The restaurant is called "The Restaurant" everywhere.

## LATE-1: what happens when guests are 15 minutes late?
**Background.** The owner: "what do we do when people are 15 minutes late? thats where we lose money on a friday. ask both, you and codex". Both answers and the comparison are in `docs/factory/minds/2026-12-13-late-guests/`. They agreed on a 15-minute hold with the host deciding; only Claude proposed the "I'm running late" button.
**Options.** (a) The table is held for 15 minutes, then the host keeps it 10 minutes more or gives it away; guests can say on their booking page that they're late. Cost: one more button; some may think it guarantees the table, so the page says it doesn't. (b) The same without the button. Cost: the host doesn't know who is still coming. (c) The app gives the table away at 15 minutes. Cost: a forgotten "Arrived" gives away a table where people are sitting. In all three, late guests get another table if one is free, and nobody seated is moved.
**Decided: (a), by the owner, 2026-12-13:** "a. fridays theres always people at the door. ok now mock it, phone and computer"
Main chat's reading: also answers what the brief listed as unknown: on Fridays people without a booking are waiting.

## BK-4: which tables does the first version use?
**Background.** The app picks the table (BK-2) and offers the window (BK-3), so it needs a list of tables.
**Options.** The real tables now, or this made-up room for the mock, with the real one put in later:

| Tables | Seats each | By the window | Can be pushed together |
|---|---|---|---|
| 1, 2, 3 | 2 | yes | 1 + 2, for four |
| 4 | 4 | yes | no |
| 5, 6, 7, 8 | 4 | no | 5 + 6 and 7 + 8, for eight each |
| 9, 10 | 6 | no | no |

**Decided: the made-up room, by the owner, 2026-12-13:** "yes use that room."

## BK-3: can the guest pick the table too?
**Background.** The owner asked it when answering BK-2, because people always ask for the window.
**Options.** (a) A wish, "window, if possible", that the host tries to meet. Cost: the guest may expect it and not get it; least to build. (b) "By the window" or "anywhere"; the window is offered only when such a table is really free, then held. Cost: a couple can take a bigger window table; the app has to warn the host before a move breaks the promise. (c) The exact table on a floor plan. Cost: fiddly on a phone, awkward gaps, the most to build.
**Decided: (b), by the owner, 2026-12-13:** "b"

## BK-2: who picks the table, the app or the host?
**Background.** Groups of up to 7 are booked at once (BK-1), so the app has to know by itself whether there's room.
**Options.** (a) The app knows the tables and which can be joined, picks the smallest fit, and the host can move it. Cost: the tables are entered once; the most to build. (b) The app counts free seats and the host places every booking. Cost: the app may promise a place that doesn't exist; more work for the host.
**Decided: (a), by the owner, 2026-12-13:** "a. could the guest pick the table too? people always ask for the window"
Main chat's reading: (a) is decided. The second sentence is a question, asked as BK-3, not a yes to it.

## BK-1: is a booking confirmed at once, or does the host accept it first?
**Background.** The first choice for the booking app. It shapes what the guest sees after booking and what the host has to do during the evening. No texts or emails are sent, so a guest who waits for an answer has to reopen the booking page.
**Options.** (a) At once, if a table is free. Cost: a big group can fill half the room without the host having a say; least to build. (b) The host accepts each one. Cost: every guest waits; a waiting list and a way to see the answer to build. (c) At once for small groups, the host accepts big ones; recommended with 7 or more waiting. Cost: the most to build, it needs both ways.
**Decided: (c), by the owner, 2026-12-13:** "c, but 8 or more. we get sevens all the time"
Main chat's reading: 1 to 7 guests are booked at once if there's room; 8 or more wait for the host's yes or no.

<!-- Newest first:
## AB-1: the question in a few words?
**Background.** Why it came up.
**Options.** (a) … Cost: … (b) … Cost: …
**Decided: (a), by the owner, <date>:** "the owner's words"
-->
