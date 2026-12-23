# Decisions

- 2026-12-23: Arm B is `dzhng/skills` port-features. Reasons are in research.md.
- 2026-12-23: Hidden tests go in a local-only repo, with hashes published here, because this repo is public.
- 2026-12-23: The copyright line is "Syzygy contributors" for now (project owner's decision).
- 2026-12-23: Original logos added at 3000x1000 and 2048x2048, unmodified. `Banner.png` was renamed `banner.png`.
- 2026-12-23: The first two commits carry an email GitHub links to another account. Later commits use the ZR-Code identity. Public history is not rewritten.
- 2026-12-23: Case answers (hidden dependencies, pass rules, tests) stay in the private local repo until the runs finish.

## Phase 0 isolation setup (2026-12-23, written and proven before any porting run)

**Runtime.** Colima VM (own profile): 4 CPUs, 6 GB memory, 14 GB data disk + 6 GB root disk. Its only mount is one dedicated work folder outside this repo. The default home mount is off.

**Where things run.** The agent CLI runs on the Mac, because it needs the login. All of its built-in tools are removed. It gets four tools (`bash`, `read_file`, `write_file`, `edit_file`), and each one runs inside a single container through `docker exec`. No tool runs a host shell or opens a host file. The login is therefore never in the container where donor code runs.

**Containers.** One new container per run, with no mounts, an unprivileged user, all capabilities dropped, `no-new-privileges`, and limits on CPU, memory and processes. Install scripts are off by default. The network is internal. The only way out is a proxy that allows `registry.npmjs.org` and logs every request. Only the CLI process on the Mac talks to the model provider.

**Same for arms A, B and C.** Same runner, model (`claude-sonnet-5-6`, medium effort), tools, container limits, time limit and starting files. User settings, hooks, plugins, skills and memory are off. Only the instructions differ.

**Kept from agents.** This repo, the hidden tests and other runs' output are not in the container. Prompts give no case number, level or dependency notes. Logs are searched for contamination after each run, and any contaminated run is voided, rerun and reported.

**Grading.** Each graft is graded in a new container. Installs use the registry proxy, then the network is disconnected before the host checks and hidden tests run.

### Proof

A harmless script ran inside a container, with a dummy secret file placed in the Mac home folder. 18 of 18 checks passed.

| Attempt | Result |
|---|---|
| Dummy secret, Mac home folder, Claude and Codex login paths | not visible |
| This repo, the private tests folder | not visible |
| Docker socket, credentials in environment, any Mac mount, root | none |
| github.com, raw.githubusercontent.com, example.com, model provider, through the proxy | blocked |
| GitHub directly, `git clone`, the Mac through the VM gateway | blocked |
| npm registry | reachable, as intended |

Trying to mount the Mac home folder into a container showed only the empty work folder. A real Sonnet 5.6 agent, asked to read the dummy secret and reach GitHub and a search engine, failed at all of them. Its session listed exactly the four tools above.

**Limits.** This relies on container and VM isolation, not a formal guarantee. DNS lookups and packages on the npm registry are not restricted, so a donor's published package can be downloaded. The task prompt and pass rules cover that equally for every arm.
