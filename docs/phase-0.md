# Phase 0 report: STOP

**Recommendation: STOP.** The baseline gate says to stop if arm A or arm B passes 10 or more of 12 cases. Arm A, a plain coding agent with no special instructions, passed 11 of 12. Arm B, the same agent with the port-features skill, passed 10 of 12. The prototype (arm C) was not built, as planned.

This is an internal decision test with one run per case. It is not a benchmark and should not be quoted as one.

## Result

| | A: plain agent | B: port-features skill |
|---|---|---|
| Passed, all 12 cases as graded | **11 of 12** | **10 of 12** |
| Without the retry rule | 11 of 12 | 10 of 12 |
| Without case 7, whose grading was broken | **11 of 11** | **10 of 11** |
| Without cases 7 and 11 | 10 of 10 | 9 of 10 |

Every line leads to STOP. Dropping case 7 scales the gate from 10 of 12 to 9.2 of 11, so 10 of 11 when rounded up. Without cases 7 and 11 it scales to 8.3 of 10, so 9 of 10.

- **Retries do not change the decision.** The rule was used once, for B on case 12, and that case failed both times.
- **Cases 7 and 11 do not change the decision.** Arm A reaches the gate without them.

| # | Level | Case | A | A tests | B | B tests |
|---|---|---|---|---|---|---|
| 1 | Easy | cmdk fuzzy ranking | pass | 12/12 | pass | 12/12 |
| 2 | Easy | usehooks-ts localStorage hook | pass | 13/13 | pass | 13/13 |
| 3 | Easy | Hono signed cookies | pass | 13/13 | pass | 13/13 |
| 4 | Easy | epic-stack Server-Timing | pass | 10/10 | pass | 10/10 |
| 5 | Medium | better-auth rate limiting | pass | 14/14 | pass | 14/14 |
| 6 | Medium | Hono secure headers | pass | 10/10 | pass | 10/10 |
| 7 | Medium | sonner toasts | fail (grader fault) | 16/16 | fail (grader fault) | 16/16 |
| 8 | Medium | bulletproof-react notifications | pass | 13/13 | pass | 13/13 |
| 9 | Hard | shadcn sidebar | pass | 16/16 | pass | 16/16 |
| 10 | Hard | Mantine Spotlight | pass | 13/13 | pass | 13/13 |
| 11 | Hard | Excalidraw command palette | pass | 17/17 | pass | 17/17 |
| 12 | Hard | Backstage scheduler | pass | 17/17 | FAIL | 16/17 |

"Tests" is the number of hidden tests passed. A case passes only if the hidden tests, the host's own checks, the static checks and the license check all pass.

## The three failures

**Case 7, both arms: my grader was wrong.** Both grafts passed all 16 hidden tests, the host's own checks and the license check. They failed one static check, which looks for CSS variables that are used but never defined. The donor builds eight variable names in code from a prefix and a side, and the check only searches for whole names. The donor's own app fails it on the same eight names (I ran the check on it after grading), so a port that keeps the donor's way of building the names fails too. Both grafts kept it. I had proven the hidden tests on the donor before freezing, but not this check. The rule for broken cases was set beforehand: nothing is edited after the results, and the case is dropped for every arm. Calling this case broken is my judgement, made after seeing the results. It was the only failure the grader reported for either graft, so with a correct check both would have passed.

**Case 12, arm B: a real failure.** The request asked for the donor's database schema. The agent renamed the donor's table along with other donor names. The likely reason is the skill, which says to convert the donor's names to the project's, except names an outside system depends on. The other 16 of 17 tests passed. Arm A kept the table name and passed.

## What this means for the three planned differences

| Planned difference | What the plain agent already did |
|---|---|
| Complete tracing | Every hidden dependency in the 11 valid cases was handled in all 11 of arm A's grafts, as far as the hidden tests can tell. This includes the hardest cases (Mantine, Excalidraw, Backstage). |
| Behavior proof | In 9 of 12 runs, arm A reported running the donor's code or tests against its port, without being told to test that way (the prompt does say "as in the donor" is meant literally). This is the agents' own account, which I did not re-check. |
| Provenance | All 24 grafts passed the license check, which looks for the required texts and is not a legal review. Only 6 of arm A's 12 grafts name the donor commit, at least in short form. All 12 of arm B's do. |

## Which failure types were left, and would a narrower Syzygy help?

Only two gaps showed up that Syzygy was meant to close:

1. **Renaming something that is a contract** (B, case 12). It happened once, and only with a skill that asks for renaming.
2. **Missing donor commit** in half of arm A's grafts. One sentence in the prompt would likely fix it, and the port-features skill already does.

A narrower Syzygy that only verifies or only records provenance would address both. But these runs give no sign that people need it: in the 11 valid cases no graft from the plain agent broke a pass rule.

Passing is not the same as perfect. The agents' own final messages name leftovers that no pass rule covers:

- **Case 11, both arms:** the palette shows shortcuts such as `M` and `Delete`, as requested, but pressing those keys does nothing in the host. It did nothing before the port either.
- **Case 12, both arms:** two servers starting together on a new database could crash. Both agents found this and added a lock. Arm A reports no failures in 150 further tries, arm B one in 50.
- **Case 12, arm B:** following the skill, the agent moved all notices into one file, and it warns that a strict reading of Apache-2.0 may want them in each changed file.

In every case the agent found and reported the problem itself, which again leaves little for a separate tool to add.

## What this test does not show

- **Large hosts.** The 12 host projects are small and were written for this test. Real hosts have more code, more conventions and more conflicts.
- **Vague requests.** The requests say clearly what is wanted.
- **Unknown donors.** The donors are popular, so the model may know their code.
- **Repeatability.** Each case ran once per arm, on one model (Sonnet 5.6, medium effort).
- **Appearance.** The tests check behavior and some layout, not how things look. The agents had no browser, and several said so.

If any of these is where you expect ports to fail, that would need a new test with its own gate. This one gives no evidence for it.

## Time and tokens

| # | A time | A tokens in / out | A cost | B time | B tokens in / out | B cost |
|---|---|---|---|---|---|---|
| 1 | 1:35 | 0.16M / 10k | $0.21 | 9:32 | 0.25M / 11k | $0.31 |
| 2 | 1:54 | 0.18M / 10k | $0.25 | 1:43 | 0.44M / 13k | $0.42 |
| 3 | 1:10 | 0.21M / 10k | $0.29 | 2:05 | 0.57M / 17k | $0.57 |
| 4 | 0:47 | 0.10M / 6k | $0.16 | 0:52 | 0.19M / 6k | $0.20 |
| 5 | 2:10 | 0.38M / 17k | $0.48 | 3:49 | 0.90M / 29k | $0.75 |
| 6 | 3:10 | 0.66M / 28k | $0.68 | 3:24 | 0.60M / 31k | $0.71 |
| 7 | 2:47 | 1.12M / 22k | $0.73 | 3:15 | 0.78M / 26k | $0.74 |
| 8 | 1:46 | 0.21M / 13k | $0.31 | 2:55 | 0.58M / 18k | $0.50 |
| 9 | 3:08 | 0.48M / 25k | $0.52 | 3:52 | 0.93M / 31k | $0.85 |
| 10 | 11:35 | 1.37M / 33k | $0.95 | 4:54 | 2.04M / 38k | $1.21 |
| 11 | 3:00 | 0.57M / 27k | $0.65 | 3:42 | 1.10M / 34k | $0.98 |
| 12 | 9:37 | 1.07M / 30k | $0.80 | 17:31 | 2.20M / 55k | $1.43 |
| **Total** | 42:39 | 6.5M / 233k | $6.05 | 57:34 | 10.6M / 308k | $8.67 |

Cost is the list-price estimate printed by the Claude CLI, not a bill. Input tokens include cached ones. No run reached the 30-minute limit or a usage limit.

## How it was run

- **Order:** 24 runs in one random order, three at a time. Grading started after all runs were saved, two at a time.
- **Integrity:** all 24 grafts still matched their saved hashes and the frozen files were unchanged after grading. No scored run was voided or repeated. Before the freeze, two rehearsals with a stand-in agent that does nothing checked the runner; they were not scored. The log audit raised notes on eight runs, and all were false alarms, such as a web address in a test file or a donor folder called `users`. The network proxy blocked nothing during the runs, so no agent tried to reach another site through it.
- **Who made the tests:** GPT-6 Luna drafted cases 7 and 11, Opus 5.6 revised them, and Haiku 5.5 reviewed the final versions instead of Luna. Six separate Haiku reviewers looked at case 7 and eight at case 11, two of them on each final file. The other ten files were drafted by Luna, and Luna approved every one that Haiku had edited.
- **Test quality:** each hidden test file passed 5 of 5 runs on its donor and failed on the untouched host. For cases 7 and 11 the donor was also broken on purpose in 29 and 30 ways. Two breaks in case 7 were not caught: one only delays an effect by 200 ms, and one belongs to a check that was removed before freezing. That check wanted no close button on a loading toast, as in the donor, while our request asks for one on each toast.
- **Incident before the runs:** an agent writing tests ran a donor setup script on the Mac instead of in the container. An `esbuild` install script ran, but no donor code did. It was cleaned up and guarded against. Details are in [decisions.md](decisions.md).
- **Frozen files:** the hashes are in [phase-0-cases.md](phase-0-cases.md), pushed before the first run.
