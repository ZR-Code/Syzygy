<p align="center"><img src="assets/banner.png" alt="Syzygy" width="100%"></p>

**Fast-forward your app.** `syzygy advance 14d` moves your whole local Node app two weeks ahead and runs everything that falls due on the way: trials, reminders, nightly jobs.

A syzygy is when planets line up. This lines up every clock in your app. It is made for developers building Node apps with Claude Code, Codex or similar agents, which can't wait 14 days to see whether a trial really ends.

> **v0.1, experimental.** Not on npm. Tested on Linux (in containers); running directly on macOS is untested.

## Quick start

You need Node 22 or newer. Installing `libfaketime` (`apt install libfaketime`) is recommended: with it, native code and other programs your app starts follow the clock too. No packages to install and no changes to your app.

```sh
git clone https://github.com/ZR-Code/Syzygy
node Syzygy/bin/syzygy.mjs --help      # or link it: ln -s "$PWD/Syzygy/bin/syzygy.mjs" ~/.local/bin/syzygy
```

In your project folder:

```sh
syzygy run --detach -- npm run dev     # start your normal dev command on a virtual clock
                                       # ... sign up, start a trial, create a reminder ...
syzygy advance 14d --yes               # move ahead; every due timer and job runs, in time order
syzygy status                          # app time, and which processes are on the clock
syzygy timeline                        # everything that happened, by app time
syzygy stop
```

Without `--detach`, `run` stays in the foreground and you use the other commands from a second terminal in the same folder.

| Command | What it does |
|---|---|
| `syzygy run [options] -- <command>` | Starts the app. Child processes and workers join the clock too. |
| `syzygy advance <time>` | `14d`, `36h`, `90m`, `1d12h`, `"1 week"`. Time only moves forward. Asks before the first move; `--yes` answers. |
| `syzygy status`, `syzygy timeline` | Add `--json` for programs. |
| `syzygy exec -- <command>` | Runs a command (a seed script, a migration) on the same clock and with the same database settings. |
| `syzygy reset` | Goes back to real time and restarts the app. **Changes to your data are not undone.** |
| `syzygy stop` | Stops the app and removes the managed Postgres. |

### Postgres

A normal Postgres keeps real time, so `now()` in a query would disagree with your app. `--postgres` starts a throwaway one in Docker that follows the clock, and points `DATABASE_URL` and the `PG*` variables at it:

```sh
syzygy run --detach --postgres -- npm run dev
syzygy exec -- npx prisma migrate deploy      # it starts empty: run your migrations and seed
```

If your app reads separate settings such as `DB_HOST`, `DB_USER` and `DB_NAME` instead of one address, start the database with the values your app already expects, for example `--pg-port 5432 --pg-user app --pg-password app --pg-database app`. Stop your normal Postgres first if it uses the same port.

It is a new, empty database every time and is deleted on `stop`. Options: `--pg-image postgres:16`, `--pg-port`, `--pg-user`, `--pg-password`, `--pg-database`, and `--pg-env NAME` if your app reads its address from a variable other than `DATABASE_URL`. If the app needs its tables before it can start, put both in one command: `syzygy run --postgres -- sh -c "npm run migrate && npm run dev"`.

### For agents (MCP)

```sh
claude mcp add syzygy -- node /path/to/Syzygy/bin/syzygy.mjs mcp
```

Tools: `syzygy_start`, `syzygy_advance`, `syzygy_status`, `syzygy_timeline`, `syzygy_reset`, `syzygy_stop`.

## It doesn't claim what it didn't check

After every move Syzygy asks each clock it knows for the time. The exit code says how it went:

| Code | Meaning |
|---|---|
| 0 | Arrived, work finished, all clocks agree |
| 1 | An error |
| 2 | Refused, or waiting for your confirmation |
| 3 | **Clocks disagree**: something your app uses stayed on real time |
| 4 | A limit was reached, or a job didn't finish |

## Supported

- Node 22+ apps on Linux, including child processes and worker threads
- `setTimeout`, `setInterval` and schedulers built on them
- Postgres through `--postgres` (needs Docker)
- SQLite and other native code, when `libfaketime` is installed

Known gaps: files written after a move keep real modification times, so a clean-up job that goes by file age sees them as too old; and a program that switches to another user can't read the clock.

**Not supported in v0.1:** Redis, Python, Bun, clocks inside a browser, and hosted databases. A page open in your browser keeps real time. Apps running inside their own Docker containers are not moved.

## Safety

Moving time runs real jobs. A reminder job sends real reminders.

- **Outside connections are blocked** and each blocked attempt is logged. Permit one with `--allow api.example.com` or `--allow api.example.com:443`.
- **It refuses** `NODE_ENV=production` and databases that aren't on this machine. This includes commands that turn production on by themselves, such as `next start`: use `next dev`.
- **It warns before the first move** that jobs may change or delete local data. Use data you can afford to lose.
- **Limits** stop a runaway timer: 5 million callbacks or 10 minutes per move (`--max-callbacks`, `--max-minutes`). A move that hits one says how far it got, and you can carry on from there.

The network block guards against accidents. It is **not a sandbox**: native add-ons and programs that aren't Node can get around it, and anything on `localhost`, such as a mail relay or tunnel, is allowed and may pass data on. The full list is in [src/guard-limits.md](src/guard-limits.md).

## License

[MIT](LICENSE)
