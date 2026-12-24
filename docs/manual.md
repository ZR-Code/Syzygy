# syz: find double-tap bugs

A double-tap bug: the app refuses to do something twice in a row, but does it twice when two
identical requests arrive at the same moment. `syz` records your requests, replays them and
compares the database. It needs Node 24, an app and database on this machine, and for
PostgreSQL `psql` and a superuser connection. Never point it at production or data you need.

Below, `syz` means `node /path/to/syzygy/bin/syzygy.mjs`. Run it from one folder: it keeps its
state in `./.syzygy/` (it holds cookies and passwords; never share or commit it).

## 1. Set up so the limit allows exactly one use

One item left in stock, a coupon with one use, a balance for one payment, an unused invite.
Do this before recording: then a repeat in a row is refused and a repeat at the same moment
shows the problem.

## 2. Record, then send requests through the proxy

    syz record --app http://localhost:3000 --db postgres://user:pass@localhost:5432/app --detach
    syz record --app http://localhost:3000 --db sqlite:/path/to/app.db --detach     # SQLite

    curl -c jar -b jar -d 'email=a@b.c&password=pw' http://127.0.0.1:4400/login
    curl -c jar -b jar -d 'code=WELCOME' http://127.0.0.1:4400/redeem
    syz list          # a1, a2...: every request that changed data, and how
    syz stop

Each request that works is one action. If the app needs a form token, GET the form through the proxy first.

## 3. Check

    syz check                 # all actions; or: syz check a2 --tries 20
    syz show a2               # request, replies, changes, and a script that redoes the finding
    syz recheck f1            # after a fix

The app must be running. The database is rewound before every run and put back afterwards;
use nothing else on it meanwhile. If the app keeps state in memory (caches, sessions), add
`--reset-cmd "<restart command>"`. `--json` for machine reading, `--quick` stops at the first proof.
`syz reset a2` leaves the database as it was just before a2, for digging by hand.

## Reading the result

- **CONFIRMED**: a repeat in a row is refused or ignored, yet at the same moment both took effect.
  Fix it (a unique constraint, or one atomic `UPDATE ... WHERE`), then `recheck`.
- **REVIEW**: you decide. Either a repeat in a row also takes effect (may be intended, like adding a
  comment), or something odd happened at the same moment (read the notes: lost update, same number twice).
- **no problem found in N tries**: not proof that there is none. Check your setup from step 1.
- **couldn't test**: the reason is printed. Often the single replay differs from the recording:
  expired login, state in memory (use `--reset-cmd`), or a one-time value the tool could not refetch.

Only database changes are seen (not emails, outside services, files, Redis). Start over: `rm -rf .syzygy`.
