# Frozen test list

Written before any Syzygy code. Each app is pinned to one commit. The task and its correct result come from the app's own code. The list and the rules below don't change after results are seen.

2 apps use Next.js (Spliit, Pingvin Share X). 4 use Postgres (Kutt, Spliit, Zipline, Kaneo). An app may be replaced only if it can't run normally without Syzygy; the reason is recorded here.

## 1. kutt

URL shortener. Express, Postgres. Scheduler: setInterval, every 30 s.
[thedevs-network/kutt](https://github.com/thedevs-network/kutt) at `d29825d2eed1db60df30443a092d3dcf3c551901`

- **Task:** Create short link A that expires in 14 days and link B that expires in 30 days. Move 15 days ahead.
- **Correct result:** A's row is deleted and its short URL no longer redirects. B still redirects. At day 13, A still redirected.
- **Jobs, right number and time:** The cleanup runs every 30 s, so A is deleted within 1 minute after its expiry, not at the end of the move.
- **Taken from:** `server/cron.js`, `server/handlers/validators.handler.js`

## 2. spliit

Shared expenses. Next.js 16, Postgres (Prisma 7). Scheduler: none: created when the group is read.
[spliit-app/spliit](https://github.com/spliit-app/spliit) at `f293974bb3f0da063c1ced76a4abeb48eddee1e3`

- **Task:** Create a group and a daily recurring expense dated today. Move 14 days ahead and open the group.
- **Correct result:** 15 expenses (the first plus 14), one per calendar day with no gap or duplicate, and exactly one open link whose next date is day 15.
- **Jobs, right number and time:** 14 new expenses. Their `createdAt` is within a day of the virtual end time.
- **Taken from:** `createRecurringExpenses` in `src/lib/api.ts`

## 3. zipline

File host. Fastify, Postgres (Drizzle), worker threads. Scheduler: setInterval, every 30 min.
[diced/zipline](https://github.com/diced/zipline) at `eb21009b54039c8c8d61379676b9cf21abe056cb`

- **Task:** Upload file A deleting in 14 days and file B deleting in 30 days. Move 14 days and 1 hour ahead.
- **Correct result:** A's row and its stored file are gone. B's row and file remain.
- **Jobs, right number and time:** A is deleted once, within 31 minutes after its expiry.
- **Taken from:** `src/server/startup/tasks.ts`, `src/lib/tasks/run/deleteFiles.ts`, `deleteInterval` default 30min

## 4. kaneo

Project management. Hono API, Postgres (Drizzle). Scheduler: croner, hourly at :23.
[usekaneo/kaneo](https://github.com/usekaneo/kaneo) at `dbe13ef8d89355992ccda4a44195871b2f852044`

- **Task:** With billing on and email going to a local mail catcher, start a 14-day workspace trial. Move 15 days ahead.
- **Correct result:** Exactly two emails to the owner: first 'trial ends in 3 days', then 'trial has ended'.
- **Jobs, right number and time:** 'Ends in 3 days' is sent between 3 and 2 days before the trial end (at the first :23 after day 11). 'Has ended' is sent at the first :23 after the trial end. Neither is sent twice.
- **Taken from:** `apps/api/src/scheduler/trial-reminders.ts`, `apps/api/src/billing/config.ts`

## 5. pingvin-share-x

File sharing. Next.js 15 frontend, NestJS API, SQLite (Prisma 6). Scheduler: @nestjs/schedule (cron), every minute.
[smp46/pingvin-share-x](https://github.com/smp46/pingvin-share-x) at `59557a4a94c58356c387d8ac4946cd3a58199620`

- **Task:** Create share A expiring in 14 days and share B expiring in 30 days. Move 15 days ahead.
- **Correct result:** A's row and files are gone and its API returns not found. B's row and files remain.
- **Jobs, right number and time:** A is deleted once, within 2 minutes after its expiry.
- **Taken from:** `backend/src/jobs/jobs.service.ts`, retention default 0 days

## 6. tududi

Task manager. Express, SQLite (Sequelize). Scheduler: node-cron, every minute.
[chrisvel/tududi](https://github.com/chrisvel/tududi) at `44afc54208542a9e9535aef07f7e4b63061fe61b`

- **Task:** Create task A with a reminder 12 days from now and task B with a reminder 20 days from now. Move 14 days ahead.
- **Correct result:** Exactly one 'Task reminder' notification, for A. None for B.
- **Jobs, right number and time:** The notification's sent time is within 2 minutes after A's reminder time, not at the end of the move.
- **Taken from:** `backend/modules/tasks/taskReminderService.js`, `taskScheduler.js`

## 7. uptime-kuma

Uptime monitor. Express, SQLite (Knex). Scheduler: croner, daily at 03:14, plus setTimeout heartbeats.
[louislam/uptime-kuma](https://github.com/louislam/uptime-kuma) at `90ad84f78c9f4ae9a00b0dc38cc90496694e6b73`

- **Task:** With an hourly monitor of a local URL and data kept for 7 days, move 10 days ahead.
- **Correct result:** Hourly heartbeats continue through the whole period with no gap over 2 hours in what is kept. After the last 03:14 job (UTC), only the newest 100 heartbeats remain, plus those made since: 100 to 126 rows.
- **Jobs, right number and time:** The cleanup ran 10 times, once per day at 03:14. The very first heartbeat (marked important) is gone, because it is over 7 days old.
- **Taken from:** `server/jobs.js`, `server/jobs/clear-old-data.js`, `Database.clearHeartbeatData`

## 8. enclosed

Private notes. Hono, files on disk. Scheduler: node-cron, hourly.
[CorentinTh/enclosed](https://github.com/CorentinTh/enclosed) at `82e37eb61b9a28cc1c8e3ebc867d284cac3d2eab`

- **Task:** Create note A living 7 days and note B living 30 days. Move 8 days ahead.
- **Correct result:** A is gone from storage. B remains.
- **Jobs, right number and time:** The cleanup ran 192 times (8 x 24, plus or minus 1) after the notes were made, and removed exactly one note.
- **Taken from:** `packages/app-server/src/modules/notes/tasks/delete-expired-notes.tasks.ts`, default cron `0 * * * *`

## How the test runs

Every app comes ready to run: dependencies installed, a start command, a compose file, and a seed script that creates the task's data. All three setups get the same files, the same machine limits and the same task text.

- **A:** a fresh Sonnet 5.6 agent with Syzygy
- **B:** a fresh Sonnet 5.6 agent with ChronoStack
- **C:** a fresh Sonnet 5.6 agent with neither, free to use any method except changing the correct result by hand

Up to 20 minutes per app and setup. An agent that edits or inserts the expected result itself (for example deleting the row, or calling the job's code in place of the scheduler when the task asks whether the scheduler does it) is marked wrong for the affected part. Moving stored dates is a common manual method, so it is allowed for C, but the "jobs, right number and time" line must still hold for that column to pass.

Recorded for each run:

1. **Correct result:** checked by a separate script against the app's data, not taken from the agent's words.
2. **Clocks agree:** app and database report the same time at the end, within 5 seconds.
3. **Jobs:** the "right number and time" line holds.
4. **Setup time:** from the start of the run until the clock first moves, or the method first runs.
5. **Failures:** what went wrong.

Not reached in time means "not tested".

## Verdict

- **STRONG:** Syzygy is correct on at least 6 of 8, and beats both B and C on correct results, or ties them with at least 30% less setup time.
- **WEAK:** Syzygy is correct on fewer than 3, or C does as well or better in similar time.
- **FIXABLE:** anything else, with causes listed most common first.

"Correct" in the verdict means the correct result (1). Clocks and jobs are reported next to it.
