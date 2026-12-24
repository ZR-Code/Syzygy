# What the network block does not stop

The block is a guard against accidents (a job that mails real customers or charges a real card while time is moved), not a sandbox. Code that wants to get out can. Only a network namespace or a firewall could promise more.

**Covered** (tested in `test/edge/guard.test.mjs`, Node 24 and 26): TCP, TLS, HTTP, HTTPS, HTTP/2, `fetch`, `WebSocket`, UDP and DNS from Node processes and workers, including custom `lookup` and agents, happy eyeballs, IPv4-mapped and numeric address spellings, ESM imports, `process.binding('tcp_wrap'/'udp_wrap')`, and children or workers started with their own `env`. A `dns.Resolver` or `setServers` pointing at a server the app chose is refused, and local names are answered without a query (`test/edge/gaps.test.mjs`). Non-Node children that honour proxy variables are refused by the local proxy (`test/edge/proxy.test.mjs`: curl, Python `urllib`, git).

## Ways around it, tested

- A non-Node program that ignores the proxy variables: `curl --noproxy '*'`, a raw Python socket, bash `/dev/tcp`.
- A shell that clears the environment before starting something: `env -i node ...`, `NODE_OPTIONS= node ...`. That child has no guard.

## Ways around it, not tested

- Native addons that open their own sockets (for example librdkafka, gRPC's C core, some database drivers, Prisma's query engine). They never pass through Node's `net`.
- Non-Node runtimes and compiled programs with raw sockets: Go, Rust, Java, PHP, `psql`, `redis-cli`, `ssh`, `ping`. Database and mail protocols ignore HTTP proxy variables, so a Python or Ruby worker with a remote SMTP or database address reaches it.
- DNS from non-Node programs. The proxy does not see name lookups.
- Lower-level Node internals: `process.binding('process_wrap')` (starts a child with any environment), `--expose-internals`, `process.dlopen`, experimental `node:quic`, SQLite extensions.
- A Node binary that ignores `NODE_OPTIONS` (single-executable apps, Electron with that fuse off), and Bun or Deno: none of them loads the guard.
- `process.binding` is deprecated. If a later Node removes it, the second-line checks on it (and the guard for `spawnSync`/`execSync`/`execFileSync`) silently stop applying.

- A resolver check compares with the servers the system gives a new resolver. A system resolver that forwards wherever it likes, or a server on loopback, is trusted.

## Allowed by design, and able to relay outward

- **Loopback services.** A local mail relay, an HTTP or SOCKS proxy, a VPN client, an SSH tunnel (`ssh -L`) or a cloud SQL proxy on `localhost` forwards wherever it is configured to. The database check sees `localhost` and accepts it.
- **Unix sockets.** Including the Docker socket: an app that can use it can start a container with full network access.
- **Docker.** Containers the app starts, `docker compose` services, and the managed Postgres itself are outside the guard. SQL such as `COPY ... TO PROGRAM`, `dblink` or `postgres_fdw` can reach out from the database.
- **Allowed hosts.** `--allow` trusts the host for any protocol. Once an allowed name has been looked up, its addresses are allowed too, so other sites on the same shared address (a CDN) can be reached by address.
- **The machine's other addresses.** Only loopback is local: the machine's own LAN address is treated as outside.

## Python and other programs on the virtual clock

Python's `time.sleep` fails with `OSError` under libfaketime 0.9.10. A `sitecustomize` module on `PYTHONPATH` notices this and restarts that Python without libfaketime: it keeps working, runs on real time, prints a line saying so, and the clock check reports it (exit 3). Python started with `-I`, `-E` or `-S` directly from Node is started without libfaketime instead. Perl, Ruby, Bash, `sleep`, `date`, git and curl did not have the problem.

Not covered:

- Python with `-I`, `-E` or `-S` started by a shell script, or as the dev command itself: it keeps libfaketime and `time.sleep` may fail. The same applies where something replaces `PYTHONPATH`, and to Python embedded in another program.
- A Python process that has already exited when the clocks are compared is not in that comparison. Only its own line on stderr says it ran on real time.
- Other programs that sleep until an absolute monotonic time could break the same way. Only the ones listed above were tried.

## Managed Postgres

A run killed between `docker create` and the container's start leaves a container that was never started. The next run of the same project removes it. A container that was started but not claimed by its run stops itself after 30 seconds.

## Env files

Files named to `node --env-file`, `dotenv`, `env-cmd`, `dotenvx` and `dotenv/config` are read. Other loaders, and files a script or the app chooses at run time, are not.
