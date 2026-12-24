# Test results

**Official verdict: WEAK**, by the rules frozen in [test-list.md](test-list.md) before any code was written. Syzygy got 6 of 8 apps right. ChronoStack got 8 of 8. An agent with no time tool also got 8 of 8, in less total time.

Run on 2026-12-24, with commit `db30671`. Each cell is one run by a fresh Claude Sonnet 5.6 agent, up to 20 minutes, inside an isolated Linux (arm64) container. The three setups of one app ran side by side. A separate script judged the app's data; the agents' own claims were not used. One run per cell, so small time differences mean little.

- **A:** Syzygy
- **B:** [ChronoStack](https://github.com/Asmodeus14/ChronoStack) v0.1.0-alpha.10
- **C:** neither tool, any method allowed

## Correct result

| App | Task | A | B | C |
|---|---|---|---|---|
| kutt | link expires, 15 days | ❌ stopped at day 3 | ✅ | ✅ |
| spliit (Next.js) | daily recurring expense, 14 days | ✅ | ✅ | ✅ |
| zipline | file deletes itself, 14 days | ✅ | ✅ | ✅ |
| kaneo | two trial emails, 15 days | ✅ | ✅ | ✅ |
| pingvin-share-x | share expires, 15 days | ✅ | ✅ | ✅ |
| tududi | reminder, 14 days | ❌ stopped at day 3.6 | ✅ | ✅ |
| uptime-kuma | hourly checks, nightly clean-up, 10 days | ✅ | ✅ | ✅ |
| enclosed | hourly clean-up, 8 days | ✅ | ✅ | ✅ |
| **Total** | | **6 of 8** | **8 of 8** | **8 of 8** |

## Clocks and jobs

"Clocks agree": app and database within 5 seconds at the end. "Jobs": they ran the right number of times, at the right time.

| App | Clocks A | Clocks B | Clocks C | Jobs A | Jobs B | Jobs C |
|---|---|---|---|---|---|---|
| kutt | ✅ | ✅ | ❌ | not reached | ❌ a day late | ❌ a day late |
| spliit | ✅ | ✅ | ✅ | see note | see note | see note |
| zipline | ✅ | ✅ | ❌ | ✅ | ✅ ² | ✅ |
| kaneo | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| pingvin-share-x | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| tududi | ❌ | ✅ | ❌ | not reached | ✅ | ✅ |
| uptime-kuma | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| enclosed | ✅ ¹ | ✅ | ✅ | ✅ | ✅ | ✅ |

¹ Correct, but Syzygy wrongly reported that the clocks disagreed (see below). ² The agent shortened the app's clean-up interval from 30 minutes to 5 seconds.

**Note on spliit:** all three made 14 new expenses, one per day. Our frozen list also expected each one's `createdAt` to be near the end of the move. That was our mistake: the app copies `createdAt` from the original expense, so the check can't pass for anyone. It isn't part of the verdict.

## Time

Seconds from the start to the first time move ("setup"), and for the whole run.

| App | Setup A | Setup B | Setup C | Total A | Total B | Total C |
|---|---|---|---|---|---|---|
| kutt | 89 | 138 | 71 | 1049 | 235 | 219 |
| spliit | 89 | 129 | 71 | 132 | 162 | 365 |
| zipline | 82 | 117 | 46 | 369 | 289 | 517 |
| kaneo | 92 | 48 | 190 | 844 | 384 | 757 |
| pingvin-share-x | 22 | 210 | 23 | 733 | 517 | 333 |
| tududi | 136 | 146 | 60 | 1068 | 497 | 398 |
| uptime-kuma | 41 | 89 | 31 | 122 | 236 | 172 |
| enclosed | 15 | 116 | 27 | 92 | 727 | 256 |
| **Sum** | **566** | **993** | **519** | **4409** | **3047** | **3017** |

## What went wrong with Syzygy

Most common first:

1. **Too slow with many jobs** (kutt, tududi failed; kaneo and pingvin-share-x needed a second attempt or a workaround). Syzygy runs every timer in between, one by one. When an app had loaded a native add-on, even an unused one, Syzygy also waited 25 ms after every job.
2. **False alarm** (kutt, enclosed). The parent process of `node --watch` and `tsx --watch` was reported as not on the clock.

## After the fixes

We fixed both causes, and the mistakes found in review (below), then ran Syzygy again on six of the apps. **This does not change the verdict.** Only Syzygy was run again, we already knew these apps, and it was one run each.

| App | Correct | Clocks | Jobs | Setup | Total | First run | Version |
|---|---|---|---|---|---|---|---|
| kutt | ✅ | ✅ | ✅ | 202 | 347 | ❌ 1049 | `3f99d9e` |
| tududi | ✅ | ✅ | ✅ | 83 | 1152 | ❌ 1068 | `3f99d9e` |
| kaneo | ✅ | ✅ | ✅ | 79 | 1149 | ✅ 844 | `3f99d9e` |
| zipline | ✅ | ✅ | ✅ | 22 | 111 | ✅ 369 | `ac048b9` |
| pingvin-share-x | ✅ | ✅ | ✅ | 21 | 48 | ✅ 733 | `ac048b9` |
| enclosed | ✅ | ✅ | ✅ ³ | 10 | 64 | ✅ 92 | `ac048b9` |

- **tududi and kaneo are still slow.** Both used nearly the whole 20 minutes and stopped just short of the planned end (day 13.8 of 14, day 14.0 of 15), after the events being tested. In kaneo the agent also switched off a timer that queries the database every second.
- **kutt, tududi and kaneo were not run on the final version**, spliit and uptime-kuma not since the first round.
- ³ 192 of 192 hourly runs. In an earlier rerun (`3f99d9e`) one was skipped. The app's scheduler, node-cron 3, checks the time a little less than once a second and does nothing if it steps over the exact second. We measured a larger drift with plain Node on a real clock, so this can happen in real life too.

## What review found

Separate agents tried to break the safety rules and to get a false "Done". They, and our own checks afterwards, found real ones. All of these are fixed and have tests:

- A move could end as a success although the app had exited, or a job was still waiting for a slow local server, a worker thread, a gzip stream, or a file being closed.
- A normal Postgres on any port but 5432, or a short-lived Python helper, could stay on real time unnoticed.
- Name lookups made through the app's own resolver, and some ways of setting a remote database or production mode, got past the safety checks.
- An app with WebSocket pings could make a move crawl, and a clustered app could get it stuck.

The fault with files was in the version used for the official test. It let some jobs overlap the next one; the results above were still judged correct from the app's data.

What we know still gets past is listed in [guard-limits.md](../src/guard-limits.md) and under "Known gaps" in the [README](../README.md).

## Things to know about this test

- The other two setups usually jumped close to the interesting moment and let the app run there. That was allowed, and it is quick. The jobs in between don't run that way: in kutt, both deleted the link a day late.
- The test machine's disk filled up for a while during the kutt and tududi runs, in all three setups. In kutt, Syzygy was too slow to finish regardless.
- pingvin-share-x's web page needs more memory than a test box had, so only its server was used.
- tududi needs Postgres at the pinned commit; the list says SQLite.
- The agents could see Syzygy's README but not these results or the graders.
