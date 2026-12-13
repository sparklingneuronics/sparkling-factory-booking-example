# Restaurant booking

<!-- sparkling-factory:start -->
## The project

- **What it is, and for whom:** a small booking app for a restaurant: guests book a table on their phone, and the host sees the evening's tables on a computer
- **Main branch:** `main`
- **Start it:** `npm run db:new` once, then `npm start`; on another port `PORT=8501 npm start`. A made-up busy Friday instead: `npm run db:new -- --evening`, then `PRACTICE=1 PRETEND_NOW=2026-12-18T20:10 npm start`. Use ports 8500-8519, listening on this Mac only, then open `http://localhost:8500`, the host's side at `http://localhost:8500/host`; to open it through other addresses too, name them in full: `EXTRA_ADDRESSES="https://tables.example.com" npm start`
- **Check it:** `npm test`, and `npm run check` for the types (after `npm ci` once in a new worktree)
- **A job's own database:** `npm run db:new` makes one in the job's own worktree, in `data/`, which git ignores; `npm run db:drop` removes it
- **How people use it:** guests on a phone (iPhone size), the host on a laptop; the owner looks at both on this Mac. **How an agent can use it:** `agent-browser`, sound off, in its own session, closing only that one; the test host's password is in `data/host-password.txt` in the worktree, and the made-up guests' links, with `--evening`, in `data/guest-links.txt`
- **Off limits without a yes:** the other apps running on this Mac (ports 4000, 4207, 4503, 4616, 5173-5199, 5307, 5432, 5440, 8321) and their databases, real guest data, folders outside this project
- **A mistake really hurts in:** guests' personal data (names, phone numbers, notes such as allergies; only the host sees the full list), and the bookings (double-booked or lost)
- **After a merge:** nothing, there's no remote

## How we work

We use the Sparkling Factory plugin. The main chat starts every session with `/sparkling-factory:start`. Every agent follows these:

1. The owner decides. A question gets an answer, not a build.
2. A yes covers only what it names. Every merge into the main branch needs its own, and so does every push, except the push of a merge when "After a merge" above says to push.
3. Nobody works in the main folder: one worktree per job, and its own database if it needs one, never one that others use. The exception is `docs/factory/`, which holds the records.
4. Never `git stash`, `reset --hard`, `clean` or a forced push. Stop only programs you started, by process id. If a command is refused, that's an answer: stop and report it, and never look for another way round.
5. Nothing that works today is removed or changed beyond the request without asking.
6. Evidence before a fix. "Should work" means it wasn't checked.
7. Who built it doesn't judge it.
8. Reports: ten lines at most, ending with **See it:** where to look and what to tap.
9. Passwords, keys and people's private data are never printed, sent to another service, or copied, except in a settings file that goes whole into a worktree.

<!-- sparkling-factory:end -->

## Our own rules

The owner's corrections, newest first. They win over the plugin's way of working.

| Date | Rule | Why |
|---|---|---|
| 2026-12-13 | One round of checks and fixes, then the owner looks; what's left goes on the list in docs/factory/backlog.md | The owner: "its getting slow" |
| 2026-12-13 | Never more than 4 agents at once | The owner, with the go for the build: "max 4 agents at once" |
| 2026-12-13 | Everything stays on this computer: no real texts or emails to anybody | The owner's rule at setup |
| 2026-12-13 | No payments | The owner's rule at setup |
| 2026-12-13 | Never put the project's or any plugin's name into a web search | The owner's rule at setup |
