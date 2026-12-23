# Phase 0 cases: PROPOSED, NOT FROZEN

Licenses are the repo-level licenses GitHub reports. File-level checks, exact entry files and host projects are still to do. A case is frozen only after its hidden tests pass on the donor.

| # | Level | Donor @ commit | License | Request | Host | Hidden dependencies |
|---|---|---|---|---|---|---|
| 1 | Easy | dip/cmdk @ `dd2250ed` | MIT | "the fuzzy ranking the command menu uses" | CommonJS JavaScript, node:test | None expected |
| 2 | Easy | juliencrn/usehooks-ts @ `61949134` | MIT | "the local storage hook that stays in sync between components" | React in JavaScript, Jest | Two sibling hooks, custom window event |
| 3 | Easy | honojs/hono @ `602ee776` | MIT | "signed cookies" | Express, ESM JavaScript | Shared utils, Web Crypto |
| 4 | Easy | epicweb-dev/epic-stack @ `41ff2b3d` | MIT | "the Server-Timing helper" | Fastify, TypeScript | Type from a cache package; no donor test found |
| 5 | Medium | better-auth/better-auth @ `6e557aa6` | MIT | "rate limiting, including working out who the client is" | Koa, TypeScript | Kept private until the runs finish |
| 6 | Medium | honojs/hono @ `602ee776` | MIT | "secure headers with CSP nonces" | Fastify, TypeScript | Permissions-policy types, base64 util, per-request state |
| 7 | Medium | emilkowalski/sonner @ `0d32cb4c` | MIT | "the stacked toasts" | React + CSS Modules | Global store, large stylesheet, icons |
| 8 | Medium | alan2207/bulletproof-react @ `9506629e` | MIT | "the notifications" | React + Redux Toolkit + plain CSS | zustand, nanoid, lucide, Tailwind classes |
| 9 | Hard | shadcn-ui/ui @ `b37b8de8` | MIT | "the collapsible sidebar" | React + CSS Modules, no Tailwind | Six UI components, mobile hook, theme variables, cookie |
| 10 | Hard | mantinedev/mantine @ `d0a9be1a` | MIT | "the spotlight search" | React + plain CSS, no Mantine | Mantine core, theme context, store, 20+ CSS variables |
| 11 | Hard | excalidraw/excalidraw @ `c2afe49b` | MIT | "the command palette with fuzzy search" | React, its own dialog and i18n | jotai, i18n, app context, actions, SCSS variables |
| 12 | Hard | backstage/backstage @ `c0844327` | Apache-2.0 + NOTICE | "the task scheduler that runs a job once across instances" | Express + knex + SQLite | Three database migrations, tracing, plugin API, NOTICE |

## Known risks

- Case 12: the full Backstage install is very large. The plan is a small harness with only the packages the scheduler needs.
- Case 11: most of the palette is tied to Excalidraw's actions. Pass rules must say exactly which behavior counts.
- Cases 3 and 6 share a donor, so they are less independent than they look. Case 5 did too until it was replaced before freezing.

## Keeping hidden tests hidden

This repo is public and arm agents have network access. The tests will therefore be committed to a separate local git repo before any run, with a SHA-256 manifest committed here. The tests can be published after the runs.
