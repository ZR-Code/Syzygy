# What the network block does not stop

The block is a guard against accidents (a job that mails real customers or charges a real card while time is moved), not a sandbox. Code that wants to get out can. Only a network namespace or a firewall could promise more.

**Covered** (tested in `test/edge/guard.test.mjs`, Node 24 and 26): TCP, TLS, HTTP, HTTPS, HTTP/2, `fetch`, `WebSocket`, UDP and DNS from Node processes and workers, including custom `lookup` and agents, happy eyeballs, IPv4-mapped and numeric address spellings, ESM imports, `process.binding('tcp_wrap'/'udp_wrap')`, and children or workers started with their own `env`. Non-Node children that honour proxy variables are refused by the local proxy (`test/edge/proxy.test.mjs`: curl, Python `urllib`, git).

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

## Allowed by design, and able to relay outward

- **Loopback services.** A local mail relay, an HTTP or SOCKS proxy, a VPN client, an SSH tunnel (`ssh -L`) or a cloud SQL proxy on `localhost` forwards wherever it is configured to. The database check sees `localhost` and accepts it.
- **Unix sockets.** Including the Docker socket: an app that can use it can start a container with full network access.
- **Docker.** Containers the app starts, `docker compose` services, and the managed Postgres itself are outside the guard. SQL such as `COPY ... TO PROGRAM`, `dblink` or `postgres_fdw` can reach out from the database.
- **Allowed hosts.** `--allow` trusts the host for any protocol. Once an allowed name has been looked up, its addresses are allowed too, so other sites on the same shared address (a CDN) can be reached by address.
- **The machine's other addresses.** Only loopback is local: the machine's own LAN address is treated as outside.
