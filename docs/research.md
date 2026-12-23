# Existing tools (checked 2026-12-23)

Short search of the web and GitHub repo and code search. It is not exhaustive. Nothing below was executed: findings come from reading READMEs, skill files and source.

| Name | What it does | Active? | Complete tracing | Behavior proof | Provenance |
|---|---|---|---|---|---|
| [Code Transplant](https://github.com/rudycelekli/code-transplant) (Apache-2.0 per its README, 2 stars) | Extracts a named TypeScript export with the compiler API, then compares it with the unchanged donor | Two commits, last pushed 2026-10-07 | Partial: `.ts` only, and refuses package dependencies, mutable module state and unknown effects | Yes, on a corpus the user supplies | Yes in the capsule, if the caller supplies revision and license |
| [port-features](https://github.com/dzhng/skills/blob/HEAD/skills/implement/port-features/SKILL.md) (MIT, 1,552 stars in its repo) | Agent skill: pin, read history, copy, naturalize, diff back | Repo pushed 2026-12-22 | Instructions only | Carries donor tests over; no recorded donor/graft comparison | Notices file with license and ported paths |
| [ck:xia](https://github.com/bestagentkits/ck-skills/blob/c43ccb23614277ff4d2da02874334ac4f2e688b6/plugins/ck-skills/skills/xia/SKILL.md) (MIT per ClaudSkills) | Agent skill: analysis and porting plan | Not checked | Instructions only | No | Commit SHA in a source manifest |
| [transplant-code](https://github.com/ErrDivine/LiteCode/blob/HEAD/skills/system/codex/transplant-code/SKILL.md) | Agent skill: copy first, adapt the seam, port tests | Not checked | Instructions only | Ports donor tests | "Preserve headers" instruction |
| [hive-assimilate](https://github.com/LiamVisionary/hivemindos/blob/HEAD/packaged-skills/auto-install/hive-assimilate/SKILL.md) | Agent skill: search for reusable code before building | Not checked | No | No | Notes on origin |

## Conclusion

Nothing found delivers all three differences, so the stop rule is not triggered.

Code Transplant is the closest by far. It shares the idea and nearly the tagline ("Move the feature. Keep the evidence."). It covers named TypeScript functions and constants with statically resolvable local dependencies, starting with parsers: its first proof is date-fns' `parseISO`. It has no agent, no license gate, and no writing into a host: the user writes the adapter. It does not handle UI, styles, packages, config or databases.

Behavior proof is **not** unique to Syzygy. Code Transplant already compares a donor and its transplanted code on a shared corpus, and software transplantation research did so earlier. What could set Syzygy apart is breadth and doing the adaptation.

## Arm B

**port-features.** It is self-contained, implements the change rather than only planning it, and is maintained. ck:xia explicitly does not implement code. Code Transplant rejects most of the cases by design.
