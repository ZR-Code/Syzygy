# Test results

**Official verdict: WEAK**, by the rules frozen in [test-list.md](test-list.md) before any code was written. Syzygy got 6 of 8 apps right. ChronoStack got 8 of 8. An agent with no time tool also got 8 of 8, in less total time.

Run on 2026-12-24, with commit `db30671`. Each cell is one run by a fresh Claude Sonnet 5.6 agent, up to 20 minutes, inside an isolated Linux (arm64) container. The three setups of one app ran side by side. A separate script judged the app's data; the agents' own claims were not used. One run per cell, so small time differences mean little.

- **A:** Syzygy
- **B:** ChronoStack v0.1.0-alpha.10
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

## Things to know about this test

- The other two setups usually jumped close to the interesting moment and let the app run there. That was allowed, and it is quick. The jobs in between don't run that way: in kutt, both deleted the link a day late.
- The test machine's disk filled up for a while during the kutt and tududi runs, in all three setups. In kutt, Syzygy was too slow to finish regardless.
- pingvin-share-x's web page needs more memory than a test box had, so only its server was used.
- tududi needs Postgres at the pinned commit; the list says SQLite.
- The agents could see Syzygy's README but not these results or the graders.
