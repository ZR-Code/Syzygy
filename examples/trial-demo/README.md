# trial-demo

A tiny app with no dependencies: a 14-day trial, a reminder on day 12 and a
nightly job at 03:00. It has no idea Syzygy exists.

Terminal 1, from this folder:

```sh
node ../../bin/syzygy.mjs run -- node server.js
```

Terminal 2, from this folder:

```sh
curl -X POST 'localhost:3000/signup' -d '{"email":"ada@example.com"}'
curl 'localhost:3000/account'                 # "trial":"active"
node ../../bin/syzygy.mjs advance 14d --yes   # two weeks, in seconds
curl 'localhost:3000/account'                 # "trial":"expired", reminder sent once
node ../../bin/syzygy.mjs stop
```

You will see the reminder once, at day 12, fourteen nightly runs at 03:00, and
the trial ending at day 14. Delete `data.json` to start again.

(If `syzygy` is on your PATH, use it in place of `node ../../bin/syzygy.mjs`.)
