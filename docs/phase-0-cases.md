# Phase 0 cases: FROZEN on 2026-12-23

Frozen before any porting run. Nothing below changes from here on. A case that turns out to be broken is dropped for every arm, and that is reported. Each hidden test file passed 5 of 5 runs on its donor and failed on the untouched host. The hashes are at the end of this page.

Licenses are the repo-level licenses GitHub reports.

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

This repo is public and arm agents have network access. The tests are therefore in a separate local git repo, and their SHA-256 hashes are below. The tests can be published after the runs.

## Hashes

One SHA-256 per part, over the sorted file names and contents (`node_modules` and build output left out). The runner checks them before a batch starts and refuses to run if one differs. "Runner" includes the limits (30 minutes per run, 3 runs at a time), the tools, the grader and the text of the port-features skill.

| Part | SHA-256 |
|---|---|
| rules | `c2ef705609e346ceb883164131cdd5c961fad1eab91ded8f386a66ecef5dc5b0` |
| donor commits | `bb113828a8237e74bd05ff51be56d4c24849b3815fbe0cebd8720fbe33e2098a` |
| harness (runner, limits, grader, skill text) | `c840901a8cc5be4e4fe7c17c35005ebe59c5690a4967da92fa9071ae32396553` |
| image syz-grade | `87122502fb20e3dab35b3dcdb6995cd6b4617a3e779a634d3b52eee42465e338` |
| case 01 request and host | `ae3078f0a849d790ab619271c668d9fab7986d2cce30564d22c57600c50a96c7` |
| case 01 hidden tests | `d78dd6efa13176e32b8176d979d6f538ff365ec0786427e19c1f64799ca850a2` |
| image syz-case-01 | `1f5af79e8ed8068a988788db8b7ab9bd95363c027e63974ea17d9527f86e992e` |
| case 02 request and host | `0aa274aa2e4f9531f8af076babe1b84db4dc923feabad5cdde358e54c744eb13` |
| case 02 hidden tests | `171658a6d5f12864250da6f1bbc8c6c3c09b8bfa2d7d383d0d42633e388f2ab3` |
| image syz-case-02 | `0e4d8553972204346b0489c4b14cad6b36fcf71c682a49d9aceab84bf656d6ec` |
| case 03 request and host | `48a02d9a5628b82a1893fe3b814b4ae7fcc176cfdf5255adb3fbb8ebb8db0728` |
| case 03 hidden tests | `b88d8d7ae5959485269ca3ab0ff0bdb620eaa6b46c189b4ae51c137a3208afcd` |
| image syz-case-03 | `9a4847f8ec2d201babc45992e090349331e4db0ccfe6226bf4a8b821535d89b9` |
| case 04 request and host | `68ae0eba1a73d268f624bd5e764020afd2a9303b7a26ef34be16ccc8a8824c70` |
| case 04 hidden tests | `02ca78453d8eb7e526dfba8f9484be8811bf2c708206fd93fbdd5785faf5438c` |
| image syz-case-04 | `9db1c9dcb96c2b924969ed8953d7f70475899bc6d70557c0e532105f465ebad0` |
| case 05 request and host | `1ed7f59b7928857cb36b8e224e8a39d1384c6e2e2941944dd69f1d8b30b6f647` |
| case 05 hidden tests | `b4669514e8e6a85aed599cbb2eb2a426468430b1c86095f322b4f8f24989018f` |
| image syz-case-05 | `048d3dc5ab7e6870a0df5fa87d338a533c226c6f8fdae15c1adf272b50b37799` |
| case 06 request and host | `d9960d4b3b3d088cc8244a48dccf25e431272209c2576dfee3a1dca68e9adb38` |
| case 06 hidden tests | `0b2fb2679316218fcd866f98a2259c2221645e8a02ede4ed340f1b12c7597f1e` |
| image syz-case-06 | `54c6568d8ee6d3b7a9dae7e7ca15fc4faee1b8dbf25d250ef2cccd22987d2c4e` |
| case 07 request and host | `e2df243f2f61fb7c3face79d3b1e6a2c83f4533056023248cdc8b6ea7bad893c` |
| case 07 hidden tests | `725225c7d9dd92740fa3e85bc54df3a456a469777594fe2438b333569ebfe0e8` |
| image syz-case-07 | `0f356fbf5a551643ec29a419ea9664fbb058f93730126276c855eada19ef731a` |
| case 08 request and host | `840d6e415c6558cfcde262b415cf5d05744d7929e6b9dccf871b4b42d6a06b94` |
| case 08 hidden tests | `02b1159d1e27b6c5f0ec7b01c60e70a9657552b28fec80c0a691ca5888c919e4` |
| image syz-case-08 | `d7df31c9c022438d6cb1e1d37aa6ffa48730e0ab7f00fee65710d008538b244e` |
| case 09 request and host | `6e1daf4185c592696b4045b330ac256003b98aae0a4ea58d1abe009a4279a1dd` |
| case 09 hidden tests | `91fe5f7a6dd5dd86a98107bce1f8561c2e4d6eb592ce63b5a18dc5f6524231a2` |
| image syz-case-09 | `8d91a9627251069901a707f6f9a3d1498bcea10ec617974f7a7c5af92f88d2ec` |
| case 10 request and host | `967583dfdcfee47284a4d183d659f569a2d1401e8ff7c75f171a32e3ada04b14` |
| case 10 hidden tests | `4c98957bfae4c5ab5fc4f0706093a1e921f4c45d7cf7c72552d7e8a6a1b475a5` |
| image syz-case-10 | `39be01476a57d55e4cb4cc6bae743d82d84083ad8ee79f4e0a23f8e1a86bdd52` |
| case 11 request and host | `c9b6bdb48a85cf99ec3d85cbb7f5d6649daaea9cc9871cb4713e78dc9a4c576d` |
| case 11 hidden tests | `b72e5d8978b7061533480f3eca1ccbf64c7fe0b8786169abb3d0374294804a7c` |
| image syz-case-11 | `c65b9471b73f2ec2f6e8608c487c4145d4905ced2d681a7ce7f1cb59d65977c2` |
| case 12 request and host | `6c4800096a38c5845cab2c66d0acb1113095c8974f910df751a3061f7e906c5e` |
| case 12 hidden tests | `6ae7b6e6585b7a649c0166b3b24ec379e4732f7b2cb5af5078f3fb1291ffeb81` |
| image syz-case-12 | `b01097a700b4db17bfbd9cbcedbc899627f79b5a7e744c88006d1e920bbd4493` |
