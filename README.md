# Restaurant booking: an example built with Sparkling Factory

A small restaurant booking app: guests book a table on their phone, and the host sees the evening's tables on a computer. It is an example built with [Sparkling Factory](https://github.com/sparklingneuronics/sparkling-factory), a Claude Code plugin, not a production app. The restaurant and its guests are made up. You don't need the plugin to run it.

## Try the prototype

It’s 20:15. Daniel’s party is 15 minutes late. The host gives away table 9 by mistake. Can they get it back?

**[Try Give away → Undo](https://sparklingneuronics.github.io/sparkling-factory/?path=C3&v=2)** · [Seat another party first](https://sparklingneuronics.github.io/sparkling-factory/?path=C2&step=2&v=2) · [Book a table as a guest](https://sparklingneuronics.github.io/sparkling-factory/?path=A1)

Use the highlighted buttons or press **Next**. Compare C3 and C2 to see when Undo disappears. The prototype uses fictional data and runs in your browser. The [full app](#run-it) runs locally.

[See why the owner chose Undo](docs/factory/decisions.md#undo-1-is-a-mistaken-give-away-safe-enough-with-undo) · [Read the review finding](docs/factory/journal/night-days.md#the-last-two-repairs-from-the-try-out) · [Inspect the regression test](test/host-screens.test.ts#L232-L240)

## What to look at

The code is the smaller half. The factory's records are in [`docs/factory/`](docs/factory/):

| What | Where |
|---|---|
| Every decision, with the answers as given | [`decisions.md`](docs/factory/decisions.md) |
| Clickable mock and its spec | [Launch the prototype](https://sparklingneuronics.github.io/sparkling-factory/?path=A1) · [Read the spec](docs/factory/mocks/booking/spec.md) |
| The plan the builds followed | [`plans/booking.md`](docs/factory/plans/booking.md) |
| Claude and Codex on the same question | [`minds/2026-12-13-late-guests/`](docs/factory/minds/2026-12-13-late-guests/joint.md) |
| One journal per job | [`journal/`](docs/factory/journal/) |
| The Night Shift: plan, agent ledger, decisions and the morning report | [`nights/2026-12-14.md`](docs/factory/nights/2026-12-14.md) |
| What is left, including what must happen before real guests | [`backlog.md`](docs/factory/backlog.md) |

The history reads as a story: `git log --first-parent --reverse --oneline main`.

## Run it

You need Node 25 or later (it uses `node:sqlite` and runs `.ts` files directly). The only dependencies are TypeScript and the Node types.

```sh
npm ci
npm run db:new -- --evening        # a made-up busy Friday evening
PRACTICE=1 PRETEND_NOW=2026-12-18T20:10 npm start
```

Then open `http://localhost:8500` for the guest pages and `http://localhost:8500/host` for the host's evening screen. Another port: `PORT=8501 npm start`. For an empty database, run `npm run db:new` without `--evening`.

The host's password is made by `npm run db:new` and written to `data/host-password.txt`. The made-up guests' links, with `--evening`, are in `data/guest-links.txt`. Both are in `data/`, which git ignores.

## Test it

```sh
npm test          # 213 tests
npm run check     # types
```

## License

[MIT](LICENSE)
