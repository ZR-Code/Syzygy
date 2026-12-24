# Decisions

- 2026-12-23: Arm B is `dzhng/skills` port-features. Reasons are in research.md.
- 2026-12-23: Hidden tests go in a local-only repo, with hashes published here, because this repo is public.
- 2026-12-23: The copyright line is "Syzygy contributors" for now (project owner's decision).
- 2026-12-23: Original logos added at 3000x1000 and 2048x2048, unmodified. `Banner.png` was renamed `banner.png`.
- 2026-12-23: Public history was rewritten once, before the cases were frozen, to put the first two commits under the ZR-Code identity (project owner's decision). Files, dates and messages are unchanged. It will not be rewritten again.
- 2026-12-23: Case answers (hidden dependencies, pass rules, tests) stay in the private local repo until the runs finish.
- 2026-12-23: Case 5 changed before freezing: better-auth's rate limiter replaces Hono's ETags, so that three cases do not come from one donor (project owner's request).
- 2026-12-23: If a hidden test fails, the whole test file runs once more, and a test counts as passed if it passed in either run. This guards against timing luck, applies to every arm, and was set before any run.
- 2026-12-23: Incident, before any porting run. An agent writing tests ran one donor app's setup script on the Mac instead of in the container. It installed `esbuild` 0.28.2 from npm, whose install script ran, and then stopped. No donor code ran. The leftovers were removed, and setup scripts now refuse to run outside a container. A search of the agent logs for similar commands found no other case.
- 2026-12-23: Haiku 5.5 reviewed the hidden tests of cases 7 and 11 instead of GPT-6 Luna, which had reached its usage limit (project owner's decision). Luna drafted them, Opus 5.6 revised them, and separate Haiku reviewers checked the final files against the donor source. No Luna review is claimed for those final versions.
- 2026-12-23: Cases 7 and 11 were also tested by breaking the donor on purpose, 29 and 30 ways. The tests catch every break except two in case 7: one only delays an effect by 200 ms, and one is the check described next.
- 2026-12-23: One check was removed from case 7 before freezing, because our request and the donor disagree on it and a graft that follows either is right. Details follow after the runs.
- 2026-12-23: The donor copy in every run now includes its git history, for all arms. The port-features skill reads it, and withholding it would have handicapped arm B.
- 2026-12-23: Each finished graft is hashed and made read-only when its run ends. Grading starts only after all runs are saved, two at a time, so that other runs do not slow the browser tests.
- 2026-12-23: All 12 cases frozen before any porting run. No case was dropped, so the gates stay at 10 of 12 (baseline) and 3 more cases than the better baseline (prototype). Hashes are in phase-0-cases.md.
- 2026-12-23: Baseline gate applied: STOP. Arm A passed 11 of 12 and arm B 10 of 12, so arm C was not built. See phase-0.md.
- 2026-12-23: Case 7 is recorded as broken and dropped for both arms. One static check rejects the donor's own code. The frozen files were not edited, and the gate result is the same with or without the case.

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
