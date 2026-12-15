# Restaurant booking: an example built with Sparkling Factory

A small restaurant booking app: guests book a table on their phone, and the host sees the evening's tables on a computer. It is an example built with [Sparkling Factory](https://github.com/sparklingneuronics/sparkling-factory), a Claude Code plugin, not a production app. The restaurant and its guests are made up. You don't need the plugin to run it.

## What to look at

The code is the smaller half. The factory's records are in [`docs/factory/`](docs/factory/):

| What | Where |
|---|---|
| Every decision, with the answers as given | [`decisions.md`](docs/factory/decisions.md) |
| The clickable mock (open it in a browser) and its spec | [`mocks/booking/`](docs/factory/mocks/booking/index.html) |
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
