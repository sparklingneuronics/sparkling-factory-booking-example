# How the screens talk to the server

For whoever builds the guest's or the host's screens: everything needed is here, the server's code isn't. All examples are real answers; the people are made up.

## Where things are

| Files | Whose | Addresses |
|---|---|---|
| `web/guest/` | the guest's pages | `/` is `index.html`, `/b/<link>` is `booking.html`; its scripts, styles and pictures are at `/guest/<file>` |
| `web/host/` | the host's pages | `/host` is `index.html`, `/host/sign-in` is `sign-in.html`; its files are at `/host/<file>`. Without a session `/host` goes to the sign-in page by itself |
| `web/shared/` | both: change it only together | `/shared/<file>` |

Files are served straight from the folder (css, js, svg, png, jpg, webp): change one, reload, done. Any other address shows `web/guest/not-found.html`, with status 404; only addresses under `/api/` answer in JSON. `/b/<link>` with something copied along, such as a full stop, leads to the right page. Nothing from other sites can be loaded. Scripts must be files, not inside the HTML; `style="--x: 4"` is allowed.

**Already there in `web/shared/`**

- `look.css`: the mock's colours, type and corners, light and dark; `.box`, `.page`, `.stack`, `.field`, `.seg`, `.facts`, `.tell` (`.late`, `.stop`, `.ask`), `button.main/.stop/.plain`, `.chip` and `.is-<state>` for every state below.
- `html.js`: `` html`<p>${name}</p>` `` **escapes everything put into it**; show it with `draw(element, html`...`)`. Never build HTML from strings in another way: names and notes are whatever somebody typed. Also `$(id)`, `find(selector)`, `tapped(event, selector)`.
- `api.js`: `get(path)`, `post(path, input)`, `newRequestId()`, and `keepFresh(work, seconds)`, which calls `work` now, every few seconds, and when somebody comes back to the page. It waits 10 seconds for an answer, then it's an `ApiError` with `status` 0 and `code` `offline`, as without a connection: what was sent may still have arrived. Refusals arrive as `ApiError` with `status`, `code`, `message`, `error` (everything in `error`) and `evening`.
- `words.js`: `dayName('2026-12-18')` is "Friday 18 December"; `shortDay`, `dateOf`, `count`, `people`.

## Which addresses it answers at

`http://localhost:<port>` and `http://127.0.0.1:<port>`, and those named in `EXTRA_ADDRESSES`: full addresses with commas between them, `http` or `https`, with a port if there is one, without a path or a `*`:

```
EXTRA_ADDRESSES="https://tables.example.com,http://192.168.1.20:8500" npm start
```

- Any other `Host` gets 403 `other_host`. The `Origin` of a change must be the address the page was opened at, with its scheme and port, otherwise 403 `other_site`: our own addresses can't send changes to each other either.
- The app still listens on 127.0.0.1 only. A tunnel or proxy on this Mac has to bring the address to it, and must pass `Host` on unchanged. `X-Forwarded-` headers are ignored.
- Opened at an `https` address, the session cookie is `Secure`. The app can't see whether a visitor really came by https: the address named decides. So `https://x` and `http://x` can't both be named.
- In pages and scripts write addresses without the host (`/b/<link>`), then they work at each of them. At an `http` address other than localhost, browsers give scripts no clipboard.

## Rules for every call

- Send and receive JSON. `POST` needs `Content-Type: application/json`, and `{}` when there's nothing to say. `post()` does both.
- **Days** are `"2026-12-18"`, **times** are `"19:30"`, both in the restaurant's time. Show them as they are; don't calculate with the phone's clock. `now` in each answer is the server's clock (in practice a pretended one). A time after midnight, such as `"00:00"`, belongs to the evening that began the day before.
- The app counts in whole minutes.
- The server checks every rule again. `can` says what's possible now, so that a screen shows the right buttons.
- **A refusal** always looks like this. `message` has no names in it and may be shown as it is; decide by `code`, not by the words:

```json
{ "error": { "code": "table_taken", "message": "Somebody else has table 9 now." } }
```

| Status | Codes | Meaning |
|---|---|---|
| 400 | `invalid`, `bad_json` | something is missing or wrong; `invalid` has `fields`: `{ "phone": "Please fill in a phone number." }` |
| 401 | `sign_in`, `wrong_password` | the host isn't signed in: go to `/host/sign-in` |
| 403 | `other_site`, `other_host` | not from our own page; not at one of our addresses |
| 404 | `not_found` | no such booking or address |
| 409 | see each call | a rule says no, or somebody was faster |
| 413, 415 | `too_big`, `json_only` | more than 10,000 bytes, or not JSON |
| 429 | `too_many_tries` | too many wrong passwords, `seconds` to wait |
| 500 | `broken` | our fault; trying again is fine |

- **Double taps and lost answers.** `requestId` (from `newRequestId()`) belongs to one form: make it when the form is shown, and keep it until the booking or the people at the door are there, also after a refusal. Then one form never becomes two bookings, not even when a try arrives late. All other actions can be sent twice without harm.

## States

The server works out `state` each time it's asked. Both sides use the same words.

| `state` | Meaning |
|---|---|
| `asked` | a group of 8 waits for the host's yes or no; the tables are pencilled in |
| `booked` | booked, the time hasn't come |
| `due` | the booked time has come, less than 10 minutes ago |
| `late` | 10 minutes late or more, and the table is still held: amber |
| `decide` | `heldUntil` is over: the host decides. The table is still theirs, unless `timeOver` says otherwise |
| `kept` | the host keeps it longer, until `heldUntil`, but never beyond the time they booked |
| `seated` | they sit there, also after the planned end |
| `left` | they've left |
| `given` | the table was given away |
| `cancelled` | by the guest |
| `declined` | the host said no to a group of 8. With the host's Undo it's `asked` again |
| `over` | nobody came or answered, and that evening is past |

`timeOver` is true when the time they booked is over, and nobody came (`decide`) or nobody answered (`asked`). They have no table any more, and others may have it already. The host can only close the booking: `give`, or `no` for a group of 8.

# The guest

## GET /api/times?people=2

Everything for the booking page: the seven days with their times, for this many people. Ask again when the number changes, and every few seconds.

```json
{
  "now": { "day": "2026-12-18", "time": "20:16" }, "restaurant": "The Restaurant", "phone": "020 7946 0100", "people": 2, "needsAnswer": false,
  "limits": { "people": 8, "atOnceUpTo": 7, "name": 80, "phone": 30, "note": 300 }, "heldForMinutes": 15, "windowSeats": 4,
  "days": [
    { "day": "2026-12-18", "open": true, "times": [
      { "time": "20:00", "any": false, "window": false, "heldUntil": "20:15", "yoursUntil": "21:30" },
      { "time": "20:30", "any": true, "window": false, "heldUntil": "20:45", "yoursUntil": "22:00" } ] },
    { "day": "2026-12-21", "open": false, "times": [] }
  ]
}
```

- `any`: can be booked "anywhere". `window`: can be booked "by the window". Both false: full, or over. `window` is never true without `any`.
- `needsAnswer`: true for 8, "the restaurant says yes or no first".
- `yoursUntil`: say it kindly before they book, "The table is yours until 22:00". Never that anybody has to leave (TIME-1).
- `heldUntil`: how long the table waits for them if they're late.
- `phone`: the restaurant's number, from `src/settings.ts` (made up for now). Wherever a guest's page says to call, show it with `callUs()` from `web/guest/parts.js`.
- `windowSeats`: the biggest group that fits by the window.
- More than 8: 409 `call_us`, "For more than 8 people, please call us.", with `phone`.

## POST /api/bookings

```json
{ "requestId": "5f0c6a0e9b1d4c3a8e7f60718293a4b5", "people": 4, "day": "2026-12-19", "time": "20:00", "wish": "window",
  "name": "Maya Lindgren", "phone": "07700 900142", "note": "No nuts" }
```

`wish` is `"window"` or `"any"`. `note` may be left out. A phone number has 6 digits or more, and only digits, spaces and `+ ( ) - . /`.

`attempt` may be left out: 1 for the first try of a form, 2 for the next, and so on. **Sent again with the same `requestId`, it's the same booking, never a second one**, and the `name`, `phone` and `note` of the newest `attempt` are on it. An older one that arrives late changes nothing. Without `attempt` only the note may differ. Another table (`people`, `day`, `time`, `wish`) with the same `requestId` is refused: `request_used`. The guest's page does all this in `web/guest/sending.js`.

201, with the guest's secret `link`, the `page` to go to, and the same as `GET /api/bookings/<link>`:

```json
{ "link": "NxLssZC5_DWLJJ4r_iwyC7N60YXezm4x", "page": "/b/NxLssZC5_DWLJJ4r_iwyC7N60YXezm4x", "now": { }, "restaurant": "The Restaurant", "booking": { } }
```

409:

| `code` | When | More |
|---|---|---|
| `full` | no table is free then | `free` |
| `window_full` | no window table is free then, but another one is | `free` |
| `call_us` | more than 8 | `phone` |
| `call_for_more` | this phone number has as many coming bookings as it can have: 3, or a group of 8 that still waits for its answer (`onePhone` in `src/settings.ts`) | `phone` |
| `closed`, `past`, `too_far` | a Monday; a time that's over; more than six days from today | |
| `request_used` | this `requestId` is a booking already, for another table | |

`call_for_more` is the same answer for both reasons and says nothing about the bookings, because anybody can type anybody's number: don't show more than its `message` and the `phone`. Numbers are compared by their digits, with or without +44. What's cancelled, declined, given away, over or here already doesn't count. The same `requestId` sent again is never refused by it.

`free` lists what's still possible on that day, like `times` above: `[{ "time": "20:30", "any": true, "window": true, "heldUntil": "20:45", "yoursUntil": "22:30" }]`. It can be empty.

## POST /api/bookings/sent

`{ "requestId": "5f0c6a0e9b1d4c3a8e7f60718293a4b5" }`: has this try arrived? For a page that was closed before it learned the answer; `web/guest/sending.js` keeps the `requestId` in the browser until then. 200 with the same as the 201 above, and nothing is changed. 404 `not_found` if no guest's booking came of it (yet: it may still be on its way, so go on with the same `requestId`). Whoever knows a `requestId` gets the link, so it's a secret like the link: never in an address, never in a log.

## GET /api/bookings/&lt;link&gt;

Everything for the booking page. Ask every few seconds: there are no texts and no e-mails, so news arrives only here.

```json
{
  "now": { "day": "2026-12-18", "time": "20:16" }, "restaurant": "The Restaurant", "phone": "020 7946 0100",
  "booking": {
    "state": "booked", "timeOver": false, "name": "Maya Lindgren", "phone": "07700 900142", "note": "No nuts", "people": 4, "day": "2026-12-19", "time": "20:00", "needsAnswer": false,
    "wish": "window", "byWindow": true, "twoTables": false, "windowLost": false,
    "heldUntil": "20:15", "yoursUntil": "22:00", "saysLate": null, "cameAt": null,
    "can": { "late": false, "cancel": true },
    "lateChoices": [{ "minutes": 10, "about": "20:10" }, { "minutes": 20, "about": "20:20" }, { "minutes": 30, "about": "20:30" }]
  }
}
```

- `needsAnswer`: this is a group of 8. With `state` `booked` the restaurant has said yes.
- `byWindow`, `twoTables` (two pushed together): `null` when they have no table, also with `timeOver`. Table numbers aren't told.
- `windowLost`: they were promised the window, and the host had to move them.
- `yoursUntil`: `null` when there's no table, or when that time is over. Then say nothing about it.
- `heldUntil` moves when the host keeps the table longer (`kept`), or says yes to a group of 8 only after the booked time.
- `saysLate`: `{ "minutes": 20, "about": "20:20" }` after "I'm running late".
- A wrong link: 404 `not_found`, with `phone`.

## POST /api/bookings/&lt;link&gt;/late

`{ "minutes": 20 }`: 10, 20 or 30. Can be changed by sending it again. It tells the host and extends nothing. Answers like the GET. 409: `not_today` (only on the day itself), `too_late` (with `decide`), `not_possible`.

## POST /api/bookings/&lt;link&gt;/cancel

`{}`. Also takes back a question for 8. The table is free at once. Answers like the GET. 409 `not_possible` when they already sit, have left, or the table was given away.

# The host

Everything under `/api/host/` except signing in and out answers 401 `sign_in` without a session. The session is a cookie that scripts can't read; it lasts 14 hours.

- **POST /api/host/sign-in** `{ "password": "..." }` answers `{ "signedIn": true }`. 401 `wrong_password`. After five wrong ones in five minutes 429 `too_many_tries` with `seconds`, also for the right one.
  - Signing in also leaves a mark in this browser: a second cookie that scripts can't read, for 90 days from the newest sign-in. A browser with a mark has its own five tries, so the wrong passwords of strangers can't block it; all browsers without one share five. The mark opens nothing, the password is always needed. It belongs to one browser at one address, stays after signing out, and is forgotten when the password is set anew.
- **POST /api/host/sign-out** `{}` answers `{ "signedIn": false }`.

## GET /api/host/evening

Everything for the host's screen. Ask every few seconds. Two of the bookings, shortened:

```json
{
  "now": { "day": "2026-12-18", "time": "20:16" }, "pretendTime": false, "restaurant": "The Restaurant", "evening": "2026-12-18", "open": true,
  "days": [{ "day": "2026-12-18", "open": true, "guests": 69 }, { "day": "2026-12-19", "open": true, "guests": 0 }, { "day": "2026-12-21", "open": false, "guests": 0 }],
  "sums": { "guests": 69, "seated": 23, "toCome": 19, "late": 2, "waitingForAnswer": 1 },
  "limits": { "people": 8, "name": 80 }, "keepMinutes": 10,
  "tables": [{ "id": 2, "seats": 2, "byWindow": true, "sitting": 9, "next": 14 }, { "id": 5, "seats": 4, "byWindow": false, "sitting": null, "next": 17 }],
  "joins": [[1, 2], [5, 6], [7, 8]],
  "bookings": [
    { "id": 17, "kind": "guest", "state": "decide", "name": "Ivan Petrov", "phone": "07700 900387", "note": "One high chair, please", "people": 7,
      "day": "2026-12-18", "time": "20:00", "minutesLate": 16, "heldUntil": "20:15", "kept": false, "keepUntil": "20:26", "timeOver": false, "saysLate": { "minutes": 20, "about": "20:20" },
      "tables": [5, 6], "tablesText": "tables 5 and 6", "byWindow": false, "from": "20:00", "until": "22:30",
      "wish": "any", "windowPromise": null, "moved": false, "cameAt": null, "leftAt": null, "atDoor": false,
      "can": { "arrived": true, "keep": true, "give": true, "undo": false, "here": false, "left": false, "move": true, "answer": false, "yes": false },
      "moveTo": [], "pastPlanned": false, "next": null, "stillTakenBy": null, "wouldFit": [21] },
    { "id": 9, "kind": "guest", "state": "seated", "name": "Hugo Lindqvist", "people": 2, "time": "18:00", "tables": [2], "until": "19:30", "cameAt": "18:04",
      "can": { "left": true }, "pastPlanned": true, "next": { "id": 14, "time": "20:30", "near": true } }
  ],
  "questions": [], "declined": [],
  "door": [
    { "id": 21, "name": "Priya Raman", "people": 4, "since": "20:05", "bookedFor": null, "phone": "", "note": "",
      "fits": [], "nextFree": { "time": "20:30", "tables": [10], "text": "table 10" }, "behind": null, "can": { "seat": false, "undo": false } }
  ],
  "cancelled": [{ "id": 15, "name": "Lucas Fontaine", "people": 2, "time": "21:30", "tables": [3], "freed": "table 3", "mark": "15-1766081520000" }]
}
```

**The evening**
- `pretendTime`: true in practice. **The host's page must say so plainly**, as the first version does.
- `evening`: the day this evening began. After midnight `now.day` is the next one, until 05:00.
- `open`: false on Mondays. `sums.late` counts tables (`late`, `kept`, `decide`), the first three count people, without those whose time is over (`timeOver`).
- `days`: tonight, and then every day that guests can book, with the number of guests booked for it, counted as in `sums.guests`: groups that still wait for an answer aren't in it. Seven days; between midnight and 05:00 it's eight, because tonight is still the evening before. What's on one of them: the next call.
- `tables`: `sitting` is the booking that sits there now, `next` the next one that has it tonight; both may be `null`.
- `bookings`: tonight's, by time: `asked`, `booked`, `due`, `late`, `kept`, `decide`, `seated`, `left`, `given`. Cancelled and declined ones aren't there.
- `cancelled`: who cancelled for tonight, or took back a question for tonight, the latest first. They stay there for the evening. `freed` is the table that became free for the booked time (who sits there longer than planned may still be there), `null` if their time was over already; somebody else may have it by now. `mark` is different for every cancellation: the browser remembers by it which notices the host has put away, the server doesn't know.
- `questions`: groups of 8 that wait for an answer, **tonight's and other days'** (look at `day`), with the same fields. Tonight's are in `bookings` too.
- `declined`: groups of 8 that got a "no" this evening, for tonight or another day, with the same fields, only for as long as the "no" can be taken back. They're nowhere else.

**A booking**
- `kind`: `"door"` for people who came without booking: no phone, no note. `time` is then when they sat down.
- `minutesLate`, `heldUntil`: only while they're expected, otherwise 0 and `null`.
- `keepUntil`: how long `keep` would hold the table if it were tapped now: 10 minutes, or less when their booked time ends sooner. `null` when it isn't possible.
- `tables`, `from`, `until`: what they have, or had last when `left` or `given`. `until` is the planned end.
- `windowPromise`: `"kept"`, `"broken"` (moved away), or `null` (nothing was promised).
- `can`: which of the actions below are possible now. `answer` stands for `yes` and `no`; with `timeOver` only `no` is left, and `can.yes` is false. `undo` is about how it stands now: see "Taking back" below.
- `noUndo`: why something that could be taken back before can't be any more, for the host to read: `"Priya Raman has table 10 now"`, `"Nora Vance has table 9 from 20:30"` or `"their time is over"`. `null` while `can.undo` is true, and when there was never anything to take back. A "no" whose Undo is over isn't in the answer at all (`declined`).
- `moveTo`: the tables free for their whole time, the smallest first: `{ "tables": [9], "text": "table 9", "seats": 6, "byWindow": false, "freeUntil": null, "breaksPromise": true }`. `freeUntil: null`: for the rest of the evening. `breaksPromise`: this one needs the host's "Move anyway".
- `pastPlanned`: they still sit there after the planned end. `next.near`: the next party comes within 15 minutes, or should sit there already: warn the host.
- `stillTakenBy`: `{ "id": 9 }` when this party comes within 15 minutes, or is here, and somebody still sits at their table. Offer "They've left" on that one, or move this one.
- `wouldFit`: with `decide` or `pastPlanned`, all the people at the door who would fit here and are offered no other table now, the longest waiting first.
- `atDoor`: their table was given away, and they're on the list at the door.

**At the door**, the longest waiting first. Whoever has waited longest is named a table first, and no table is named to two parties for the same time (DOOR-1). It's only advice: the host may seat anybody at whatever `fits`.
- `fits`: the tables free for their whole time from now, as in `moveTo` without `breaksPromise`. The first is the one to offer, the others follow by size.
- `behind`: `null`, or the id of somebody who has waited longer and is named the table that would fit. Then offer them `nextFree`, and say why; seating them now is still possible.
- `nextFree`: when they're offered nothing now, the next table and its time, as planned; `null` if nobody can say.
- `bookedFor`: `"20:00"` for guests whose table was given away, who came after all. They're in `bookings` too, as `given`.

## GET /api/host/days/2026-12-19

Who comes on one of the `days`, only to look at (DAYS-1). Ask it every few seconds too while it's on the screen, besides the evening.

```json
{
  "now": { "day": "2026-12-18", "time": "20:16" }, "evening": "2026-12-19", "sums": { "guests": 4, "waitingForAnswer": 1 },
  "bookings": [
    { "id": 24, "kind": "guest", "state": "booked", "name": "Maya Lindgren", "phone": "07700 900142", "note": "No nuts", "people": 4, "day": "2026-12-19", "time": "20:00",
      "minutesLate": 0, "heldUntil": "20:15", "kept": false, "timeOver": false, "saysLate": null, "tables": [4], "tablesText": "table 4", "byWindow": true, "from": "20:00", "until": "22:00",
      "wish": "window", "windowPromise": "kept", "moved": false, "cameAt": null, "leftAt": null, "atDoor": false }
  ],
  "cancelled": []
}
```

- `evening` is the day that was asked for. `bookings` by time and `cancelled` are as in the evening's answer, but a booking has only what can be read: no `can`, no `moveTo`, nothing to tap. Questions from groups of 8 are among them, as `asked`; their yes and no stays with the evening's `questions`.
- 409: `closed` (a Monday), `past`, `too_far` (after the last day that guests can book). 400 `invalid`: not a day. At 05:00 the day after becomes tonight, and the one before is `past`.

## What the host does

`POST /api/host/bookings/<id>/<action>`, also for people at the door. Every answer brings the whole evening again, so the screen draws itself anew from it, without another call:

```json
{ "done": { "id": 19, "already": false, "message": "Table 9 was given away." }, "evening": { } }
```

`already: true`: it had been done before, by a second tap or by a colleague, and nothing changed now. `message` has no name in it, the screen puts it in front. **A 409 brings `evening` too**, next to `error`.

| Action | Send | What happens | 409 |
|---|---|---|---|
| `arrived` | `{}` | they sit at their table, from 15 minutes before the booked time. `until` stays as they were told | `too_early`, `table_taken` (somebody still sits there), `time_over`, `not_possible` |
| `keep` | `{}` | keeps the table 10 more minutes from now, but not beyond `until`. Only with `decide` | `still_held`, `time_over`, `not_possible` |
| `give` | `{}` | gives the table away; it's free at once. Only with `decide` | `still_held`, `not_possible` |
| `undo` | `{ "what": "left" }` | takes back the one thing that `what` names, see below. `{}` means `give` | `table_taken`, `time_over`, `not_possible` |
| `here` | `{}` | "They're here now", after `given`: puts them on the list at the door, with `fits` | `not_possible` |
| `seat` | `{ "tables": [10] }` or `{}` | people at the door sit down, for their whole time from now. Send the table that the button named; with `{}` it's the smallest free one | `table_taken` with `fits`: `[[9], [10]]`; `not_possible` |
| `remove` | `{}` | takes people off the list at the door | `not_possible` |
| `left` | `{}` | they've left; the table is free at once | `not_possible` |
| `move` | `{ "tables": [8] }` | another table, for the same time. Not for people who already sit | `window_promise` with `windowTables`: `[[2], [3]]`; `table_taken` and `wrong_size` with `moveTo`: `[[9], [10]]`; `time_over`, `not_possible` |
| `move` | `{ "tables": [8], "breakPromise": true }` | the same after the host has said "Move anyway" | |
| `yes`, `no` | `{}` | the answer to a group of 8, on any day. After a yes the table is held for at least 15 minutes from then, within the booked time | `answered`, `not_possible`; `yes` also `time_over` |

**Taking back** (UNDO-1, SLIP-1). Everything is then as it was before: the same table, times, keep and lateness. `can.undo` says whether it's possible now; which `what` to send follows from the `state`. A second tap never takes back the step before it too.

| `state` | `what` | Back to | Until |
|---|---|---|---|
| `given` | `give` | what it was: `decide` | somebody else has the table, or their time is over |
| `seated` | `arrived` | what it was: `booked`, `due`, `late`, `kept` or `decide` | their planned end (`until`): after it the table stays theirs until `left`, and Undo answers `time_over`. Not for people seated from the door |
| `left` | `left` | `seated`, until the same time | somebody sits there, or has the table for a part of their time. Who has it only after their planned end doesn't count, the host is warned as before |
| `declined` | `no` | `asked`, with the tables pencilled in | one of the tables is taken, or their time is over |

`yes` can't be taken back: it's a promise to guests. After 05:00 nothing of the evening before can be, also not a "no" for a later day.

`not_possible` has the booking's `state`. An unknown id or action: 404.

**POST /api/host/door** `{ "requestId": "...", "name": "Priya Raman", "people": 4 }` puts people on the list at the door. 201, answers like an action. `call_us` for more than 8.

# To try it

`npm run db:new -- --evening` makes a busy Friday as it stands at 20:10 and says how to start the app at that moment; `--evening 19:52` takes another time, from 10:00 to 23:30. The host's password is then in `data/host-password.txt`, the made-up guests' links in `data/guest-links.txt`. Each start begins at the pretended time again, while the bookings stay as you left them: for a fresh evening `npm run db:drop` and `npm run db:new -- --evening`. `db:drop` is only for made-up evenings. A data file of the version before needs nothing: the app brings it up to date when it starts, and leaves a copy of it beside it.

At 20:10 Ivan's seven (who said they're late) and Daniel's four are late, and from 20:15 the host decides; Priya's four wait at the door and fit only there; Hugo's two sit longer than planned at table 2, which Sofia has at 20:30; Elena's eight got their yes; Mateo asks for eight on Saturday. `--evening 16:40`: Elena still waits for her answer.
