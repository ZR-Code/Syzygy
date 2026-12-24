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

## Programs that can't follow the virtual clock

- **Python.** `time.sleep` fails with `OSError` under libfaketime 0.9.10, so Python runs on real time: Node starts it without the library (following `PATH` and shebang lines, with or without `-I`, `-E`, `-S`), and a `sitecustomize` module restarts a Python started by a shell. Either way it is written down, and an advance during which it ran ends with exit 3 and names it, also when it has already exited.
- **Static, Go and setuid programs** never see the library. Started by Node during an advance, one that is still running at the end fails it (exit 3); one that has exited is a warning with its name, because many never read the date. `esbuild` is not mentioned. Without libfaketime, any native program Node starts is treated the same way.

Perl, Ruby, Bash, `sleep`, `date`, git and curl work under the library.

Not noticed, so an advance can say the clocks agree although something read real time:

- A static, Go or setuid program that exits again and was started by anything but Node: by a shell script, `make`, Python or another program. Of a `sh -c` command line only the program names written in it are looked at, not variables, substitutions or scripts it calls.
- The same for a child of a Python that was started with `-I`, `-E` or `-S`: it gets no library.
- Python that does not load our `sitecustomize` when a shell starts it: embedded in another program, or run with `PYTHONPATH` replaced or the environment cleared. A shell starting Python with `-I`, `-E` or `-S` keeps the library; it is on the virtual clock but `time.sleep` may fail, and without libfaketime it is on real time unnoticed.
- Programs whose capabilities (not a setuid bit) make the system drop the library, big-endian binaries, and a Go program whose build-id note was stripped.
- Other programs that sleep until an absolute monotonic time could break as Python does. Only the ones listed above were tried.

## Managed Postgres

A run killed between `docker create` and the container's start leaves a container that was never started. The next run of the same project removes it. A container that was started but not claimed by its run stops itself after 30 seconds.

## Env files

Files named to `node --env-file`, `dotenv`, `env-cmd`, `dotenvx` and `dotenv/config` are read. Other loaders, and files a script or the app chooses at run time, are not.
