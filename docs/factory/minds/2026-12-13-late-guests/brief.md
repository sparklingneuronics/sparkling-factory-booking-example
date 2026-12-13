# Brief: guests who are 15 minutes late

## The question

A restaurant is getting a small booking app. Guests book a table on their phone; the host sees the evening's tables on a laptop. What should the app and the host do when a party hasn't arrived 15 minutes after its booked time? The owner's words: "what do we do when people are 15 minutes late? thats where we lose money on a friday."

Cover the moments before, at and after the 15 minutes; a party that does turn up after its table was given away; and whether a party of two and a party of seven on joined tables should be treated alike.

## Already decided, not up for debate

Read `AGENTS.md` and `docs/factory/decisions.md` (BK-1 to BK-4). In short:

- Up to 7 guests are booked at once if a table is free; 8 or more wait for the host's yes or no.
- The app picks the table; the host can move a booking.
- Guests choose "by the window" or "anywhere"; the window is offered only when it's really free.
- A made-up room of 10 tables and 38 seats, some of which can be joined, is used for now.
- Everything stays on one computer: the app sends no texts or emails to anybody. No payments, so no deposits and no card details.

There is no code yet, and no mock.

## Not known

How many parties are late or never come, how long a table is kept for one booking, whether there are walk-ins waiting on a Friday, and whether the host phones guests. Don't invent these. Say which of them your answer depends on.

## What the answer must contain

1. One recommendation: what the guest sees, what the host sees and does, and what the app does by itself, minute by minute where it matters.
2. What it costs: for the guest, for the host on a busy evening, and to build (small, medium or large).
3. The strongest alternative, and why you didn't choose it.
4. What would make your recommendation wrong, and the cheapest way to find out.
5. Sources with links for any claim about how other restaurants or systems handle this, and what you couldn't verify. If you can't search the web, say so and mark such claims as unverified.

## Rules

- At most 600 words, in plain language; the reader owns a restaurant and doesn't write code.
- Form your own view. Don't read anything else in `docs/factory/minds/`.
- Change no files. Never put the project's name or any plugin's name into a web search.
