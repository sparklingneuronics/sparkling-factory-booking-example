# Plan: the booking app, first version

**For the owner to read before anything is built.** Guests book on their phone, the host runs the evening on a computer. It looks and behaves like the mock, `docs/factory/mocks/booking/`, in version 2. Decisions: BK-1 to BK-4, LATE-1, HOST-1, UNDO-1, TIME-1, TECH-1.

```
 Guest's phone                  Host's computer
 book, see own booking,         tonight's list and room,
 "I'm late", cancel             after signing in
        |                              |
        +---------> the app <----------+
                 checks every rule
                       |
              one file on this Mac:
         tables, bookings, who sits where
```

## Where a mistake would hurt, and what prevents it

| Risk | What we do |
|---|---|
| **A table is booked twice** | The data file itself refuses a second booking for the same table at an overlapping time, even if two guests tap in the same second. The slower one is told, and sees the times still free |
| **A guest sees somebody else's data** | Each booking has its own long random link, which can't be guessed. It shows that booking only. Free times are shown without names |
| **A stranger opens the host's page** | The host signs in with a password. Every host action is checked by the app, not only hidden on the screen |
| **A booking gets lost** | It's saved before the guest reads "booked". Cancelled and given-away bookings are marked, not deleted |
| **A slip of the finger** | Undo after "Give away", until somebody else has the table |

## What the mock doesn't show, and the app needs

- **"They've left":** the host taps it when a table is empty. Until then the table counts as taken, even when its time is over, and the host is warned if the next guests are due. In the mock, tables emptied themselves.
- **A sign-in page** for the host.
- **The screens update by themselves** within a few seconds, so the host sees a new booking without reloading.

- **How long the table is theirs (TIME-1):** an hour and a half for 1 or 2 guests, two hours for 3 or 4, two and a half for 5 or more. Guests read it kindly, such as "The table is yours until 20:30". The mock still shows two hours for everybody.

## Assumed, easy to change later

- Bookings start every half hour from 17:30 to 21:30. Mondays are closed. Guests can book up to seven days ahead, as in the mock.
- Guests give a name and a phone number; a note is optional.
- A big group's tables are held while it waits for an answer. Eight is the most that fits the made-up room; more than eight reads "please call us".
- A table given away can be taken at once by people at the door or by a guest on the phone.

## Not in this version

Real guests, texts and e-mails, payments, the restaurant's real tables, changing tables or opening times on a screen, and deleting old guest data. That last one has to be decided before real guests use it.

## How it's built

| Step | Job | Model |
|---|---|---|
| 1 | The base: the data file, all rules with tests, the host's sign-in, and one first page. Alone, because everything rests on it | Opus, xhigh |
| 2 | The guest's pages, and at the same time the host's pages | Opus, high, two agents |
| 3 | One agent uses the app like a guest and a host; another reads the code for double bookings and leaks of guest data, without knowing what the builders say | their own |
| 4 | Fixes, then the owner looks, then the merge question | |

Roughly three hours; that's a guess. Everything stays on its own branch until the owner says yes to the merge.

**How to undo it:** before the merge, the branch is simply not merged. After it, the merge is taken back with one new commit. There's no real guest data in this version, so nothing can be lost.

## Decided since

TECH-1: Node with its built-in database. The owner's go: GO-1, with at most four agents at once.
