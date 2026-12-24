# How Syzygy works

Plain Node 22+ (ESM CLI, CommonJS preload), **zero npm dependencies**, macOS and Linux. Our own code only.

## Words

- **Offset:** how far virtual time is ahead of real time, in ms. It only grows. Virtual now = real now + offset. Between advances, time flows normally.
- **Client:** one Node thread (main or worker) that loaded the preload.
- **Controller:** the `syzygy run` process. It starts the app, owns the clock, and answers the other commands.

## Files

| File | Job |
|---|---|
| `bin/syzygy.mjs` | command line |
| `src/preload.cjs` | loaded into every Node process and worker by `NODE_OPTIONS=--require`. Loads the parts below |
| `src/clock.cjs` | Date, timers, performance, settle, timeline events (client side) |
| `src/guard.cjs` | outside-network block, child-process environment (client side) |
| `src/controller.mjs` | clock owner, step loop, control socket, timeline |
| `src/safety.mjs` | refusals: production, non-local database |
| `src/postgres.mjs` | disposable Postgres on the same clock |
| `src/faketime.mjs` | finds libfaketime on the machine, builds its environment |
| `src/proxy.mjs` | refusing/allowlist HTTP proxy for non-Node children |
| `src/mcp.mjs` | MCP server over stdio |

State lives in `<project>/.syzygy/` (mode 0700, with its own `.gitignore` containing `*`): `state.json` (pid, socket path, start time, command), `timeline.jsonl`, `app.log`, and, where there is no `/dev/shm`, `clock` (the clock file; on Linux it is in `/dev/shm/syzygy-*/`). The Unix socket goes in the OS temp folder under a random 0700 directory, because socket paths have a length limit.

## The clock file

One line in libfaketime's relative format, fixed width: `+0001209600.123456\n` (seconds ahead). It is the only truth, and nobody caches it. It is **replaced** (written beside, then renamed over), never rewritten: a reader concurrent with a rewrite may see old and new digits mixed, which can be a time far ahead. Our readers keep a descriptor open and reopen it when `fstat` shows it has been replaced; libfaketime opens the path each time. Replacing happens for every timer that fires, so on Linux the file lives in memory (`/dev/shm`). A clock file therefore must not be bind-mounted on its own (managed Postgres has its own copy, written through `docker exec`; that one is still rewritten in place).

## Two clock layers

1. **libfaketime, when it is found** (Linux; macOS if Node accepts it): `LD_PRELOAD` (`DYLD_INSERT_LIBRARIES`) plus `FAKETIME_TIMESTAMP_FILE=<clock file>`, `FAKETIME_NO_CACHE=1`, `FAKETIME_DONT_FAKE_MONOTONIC=1` (and `DONT_FAKE_MONOTONIC=1`), `NO_FAKE_STAT=1`. This moves native code, SQLite's `datetime('now')`, Rust engines, `vm` contexts and non-Node children. Then `Date` must **not** be patched again.
2. **JavaScript layer otherwise:** patch `Date` (constructor without arguments, call without `new`, `Date.now`; `instanceof`, `Date.prototype.constructor`, subclassing and `Date.length` keep working), `Intl.DateTimeFormat.prototype.format/formatToParts` without an argument, `Temporal.Now` if present, and `Date` inside new `vm` contexts.

The preload decides by measuring, not by trusting a variable: it writes nothing, compares native `Date.now()` with real time given by the controller at handshake, and picks the layer. `performance.now()`, `performance.timeOrigin`-based time, `process.hrtime` and `process.hrtime.bigint` are patched in both cases, because the monotonic clock is left real for native code.

## Timers

`setTimeout`, `setInterval`, `clearTimeout`, `clearInterval` (global, `node:timers`, `node:timers/promises`, `util.promisify`, ESM named imports through `module.syncBuiltinESMExports()`) are replaced by virtual timers kept in a heap by virtual due time, then creation order. `setImmediate`, `queueMicrotask`, `process.nextTick` stay native.

- Normal running: each virtual timer has its own native timer, so behaviour between advances matches Node (including `ref`/`unref`/`hasRef`/`refresh`/`close`/`Symbol.toPrimitive`/`Symbol.dispose`, clearing by number, delays over 2^31-1 becoming 1 ms, delay below 1 becoming 1, and keeping the process alive only for ref'd timers).
- During an advance an interval's next due time is its previous due time plus its period, so counts are exact.
- An exception in a callback behaves as in Node (reaches `uncaughtException`), and is also put in the timeline.

`AbortSignal.timeout` gets a virtual timer beside Node's real one, so a job sleeping on it wakes during an advance and a hung request is still given up in real time. Node's own internal timers (HTTP keep-alive, sockets) stay real. One difference: when two timers are due at the same moment, a `setImmediate` set by the first runs before the second.

## Advance

`advance(ms)`: target = virtual now + ms. The controller:

1. checks safety, and that every known clock agrees;
2. asks each client for its earliest due time; `t` = the smallest;
3. if `t` > target: set the offset so that now = target, verify all clocks, report;
4. sets the clock file so that now = `t` (never backwards: if now is already past `t`, leave it), and waits for clocks that need a push (Postgres off Linux);
5. gives the client that owns `t` a **window** up to the earliest due time of any *other* client (or target). Inside its window the client runs its own timers in order and moves the clock file itself. It gives the window back as soon as a callback starts outside work (I/O), so other processes get their turn;
6. waits until everything is **settled**, then goes to 2.

**Settled** = in every client: no microtasks or immediates left; no file, DNS, connect, HTTP-client, fetch, child-process or native database work we started still running; and no socket waiting for a reply (a socket whose last event was our write to a server, or a request we received and haven't answered), and no such event for a short quiet time (3 ms if all work is of a tracked kind, 25 ms if a native addon could be working in the background). If a step can't settle within 30 s, the advance stops, names the port and job still waiting, and exits 4.

**Requests the app makes are never given up.** HTTP, HTTPS, fetch and HTTP/2 requests are followed to the end of their response; any client socket opened during the advance, and any database query, until answered. A wait is dropped after 2 s only for (a) a connection or request that was already open and unanswered when the advance began, (b) a non-HTTP, non-database connection opened before the advance that has never answered anything we sent (heartbeats), and (c) our answer to a caller from outside. Each use is a warning in the summary. A request between the app's own processes may be waiting for a timer, so time may move under it, but it must be answered by the end.

**Native addons:** what an unknown addon exports is wrapped, so it only gets the 25 ms after it has really been called. Async work it starts through Node (napi/nan) is followed to its end instead. Only quiet time seen while the process was running counts. If an addon hands out something that cannot be wrapped, every step waits for it as before.

New connections and processes that appear during an advance join at once: they read the same clock file.

If a request between the app's own processes is still open at the target, the advance may run up to 60 s past it to let the request finish.

**Not seen:** a reply expected over UDP. Nothing says one is due, so time may move on before it comes.

**Workers** (and forked children) owe an answer once started or sent something during the advance (messages on the worker, or on a `MessageChannel` port handed to it), until they send anything back. One that owes and does not report its state is work in progress: exit 4 after the settle limit, by name. A worker in an `Atomics.wait` with no timeout says so first (and closes its step), so an idle pool (piscina, tinypool) costs nothing and fails nothing. A process that is blocked is simply waited for.

**Heartbeats** are not requests: WebSocket ping, pong, close and messages of up to 2 bytes (socket.io) are never waited for, and after a ping to another process of the app the next timer waits for the pong (up to 100 ms; a peer that stays silent is not asked again), so it is not dropped as dead. A write of up to 8 bytes on a connection from before the advance that gets no reply in 2 s is given up with a warning, and the same size on that connection is not waited for again.

**Watchdog:** separately from all of the above, the controller ends an advance with exit 4 when neither the run count nor the clock has moved for the settle limit plus 5 s, or when `--max-minutes` has passed, whether or not every process is answering.

**The app going away** during an advance is a failure (exit 1) and time stops there: the started command exiting with any code; any process or worker exiting non-zero; a process that was serving or had timers when the advance began being killed or calling `process.exit`; or no Node process being left on the clock. Each process says on its way out how it ended (natural drain, `process.exit` or neither). "Done" is only printed when the target was reached and a clock was checked there.

**Limits:** at most 5,000,000 timer callbacks and 10 minutes of real time per advance (both can be changed). `advance` accepts `--max-minutes` and `--max-callbacks` too, for that advance only. When reached: stop, say at which virtual time and how far it got, name the busiest timers, exit code 4. The clock stays where it stopped, so another advance continues from there. A timer chain with a period under 1 s that has run 1,000 times without doing outside work is afterwards run once per virtual second, and the summary warns that it ran less often.

**Warnings:** the first advance of a run (and the first after `reset`) always starts with a line saying jobs may change or delete data, `--yes` or not. **Production** seen in any running process (package managers included), before an advance, stops the whole run with exit 2; seen during an advance it fails that advance with exit 2. `run --detach` reports it instead of "Started": it waits until no new process has appeared for 750 ms. A `stop` that arrives during that shutdown is still answered.

## Clock checks

Before and after each advance: every client reports its `Date.now()`; managed Postgres reports `clock_timestamp()`; and running child processes are listed (`ps`). More than 2 s apart from the expected time = **clocks disagree**. A Node process in the app's process tree that never connected (except the parent half of `node --watch` / `--watch-path`, which runs none of the app's code, when its child is on the clock), a local Postgres that isn't ours, MySQL, Mongo and Redis connections, are listed as "not on the clock". Any of these gives a clear warning, `ok: false`, and exit code 3, and never the word success.

**Ordinary databases** are recognised by the first bytes on the connection (Postgres, MySQL, MongoDB, Redis), so the port does not matter. Prisma's own engine connects from native code; for it we go by the address in the environment. Any of these that is not the managed Postgres means exit 3.

## Managed Postgres

The official image plus libfaketime and a small C library of ours (`wait.so`, built in the image). libfaketime stops faking while a thread sits in one of its wrapped waits, so a signal handler that runs then reads real time, and Postgres's own timeouts would fire late by the whole offset; the library sends relative waits straight to the kernel. `FAKETIME_DISABLE_SHM=1` avoids a hang when the image switches user. The offset is written over one long-lived `docker exec`, so no bind mount is needed; if Syzygy dies, the container shuts itself down. Tested with Postgres 16 and 17 on arm64. The Alpine variant of the build has never been run.

## Network block

See `src/guard-limits.md` for what it covers and what gets around it. Repeated attempts to one destination are reported at 1, 10, 100, ... Children and workers given their own `env` still get our variables merged in.

## Timeline

`timeline.jsonl`, one JSON object per line: `{vt, kind, client, name, ...}`, `kind` = `timer` | `log` | `error` | `blocked` | `clock` | `warn` | `process`. A timer's name is the first frame outside Node and Syzygy where it was created, project files before `node_modules` (`src/jobs.js:12`, or `node-cron (…)`), kept cheap. A run "did something" if it started outside work, wrote output or threw. Runs that did nothing are only counted: `node-cron ticks: 1,209,600`. The app's output lines written during an advance are included with their virtual time. Secrets: never print environment values or connection strings.

## Exit codes

0 done and all clocks agree. 1 error. 2 refused (safety or missing confirmation). 3 clocks disagree. 4 a limit was reached or work didn't settle.
