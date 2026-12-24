// The `syzygy run` process: starts the app, owns the clock, and answers the
// other commands over its socket.
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findRun } from './control.mjs';
import { formatDuration } from './duration.mjs';
import { clockLine, faketimeEnv, findFaketime, pythonPath } from './faketime.mjs';
import programs from './programs.cjs';
import scan from './scan.cjs';
import { DATA_WARNING } from './report.mjs';
import { watchdog } from './watchdog.mjs';

const PRELOAD = fileURLToPath(new URL('./preload.cjs', import.meta.url));
const AGREE_WITHIN = 2000;
// A worker that has not said it is blocked gets this long to answer.
const SILENT_AFTER = 100;
const SETTLE_LIMIT = Number(process.env.SYZYGY_SETTLE_MS) || 30_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const say = (text) => process.stderr.write(`syzygy: ${text}\n`);

// Parts written separately; Syzygy still runs if one of them is absent.
async function optional(file) {
  try {
    return await import(file);
  } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && String(error.message).includes(file.slice(2))) return null;
    throw error;
  }
}

function nodeOptionsWith(preload, existing) {
  const quoted = /[\s"\\]/.test(preload) ? `"${preload.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : preload;
  return [`--require=${quoted}`, existing].filter(Boolean).join(' ');
}

function processList() {
  return new Promise((resolve) => {
    execFile('ps', ['-A', '-o', 'pid=,ppid=,args='], { maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
      if (error) return resolve([]);
      resolve(stdout.split('\n').map((line) => {
        const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
        return m ? { pid: Number(m[1]), ppid: Number(m[2]), args: m[3] } : null;
      }).filter(Boolean));
    });
  });
}

// The exact words of a command line where the system gives them.
function argvOf({ pid, args }) {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean);
  } catch {
    return args.split(' ');
  }
}

function descendants(list, root) {
  const found = [];
  const queue = [root];
  while (queue.length) {
    const parent = queue.shift();
    for (const p of list) {
      if (p.ppid === parent) {
        found.push(p);
        queue.push(p.pid);
      }
    }
  }
  return found;
}

// Node options that take their value as the next word.
const TAKES_VALUE = /^(-r|--require|--import|--loader|--experimental-loader|-C|--conditions|--env-file|--env-file-if-exists|--title|--watch-path|--watch-kill-signal)$/;

// Is this the parent half of `node --watch`? Node runs no code of the app in it,
// not even preloads, so it cannot join the clock. The flag must be one of Node's
// own: after the script name it is just an argument to the app.
function isWatchMode(argv) {
  const node = argv.findIndex((a) => /(^|\/)node(js)?$/.test(a));
  if (node < 0) return false;
  let watching = false;
  for (let i = node + 1; i < argv.length && argv[i].startsWith('-') && argv[i] !== '--'; i += 1) {
    if (/^(-e|--eval|-p|--print)$/.test(argv[i])) return false;
    if (/^--watch(-path)?(=|$)/.test(argv[i])) watching = true;
    if (TAKES_VALUE.test(argv[i])) i += 1;
  }
  return watching;
}

// The environment the safety check should judge: with --postgres the app gets
// our local database in place of whatever its own settings say.
export function startEnv(env, options) {
  if (!options.postgres) return env;
  const port = String(options.pgPort || 5432);
  const url = `postgresql://127.0.0.1:${port}/app`;
  return {
    ...env,
    DATABASE_URL: url,
    PGHOST: '127.0.0.1',
    PGPORT: port,
    PGUSER: options.pgUser || 'postgres',
    PGPASSWORD: 'managed',
    PGDATABASE: options.pgDatabase || 'app',
    ...(options.pgEnv ? { [options.pgEnv]: url } : {}),
  };
}

const isProduction = (value) => String(value).trim().toLowerCase() === 'production';

export async function runController({ projectDir = process.cwd(), command, options = {} }) {
  projectDir = path.resolve(projectDir);
  const running = findRun(projectDir);
  if (running && running.projectDir === projectDir) {
    say('already running in this project (stop it with: syzygy stop)');
    return 1;
  }

  for (const value of options.allow ?? []) {
    try {
      scan.parseAllow(value);
    } catch (error) {
      say(`refusing to start: ${error.message}`);
      return 2;
    }
  }

  const safety = await optional('./safety.mjs');
  if (safety) {
    const { refusals, warnings } = await safety.checkStart({ env: startEnv(process.env, options), cwd: projectDir, command });
    for (const w of warnings) say(`warning: ${w}`);
    if (refusals.length) {
      for (const r of refusals) say(`refusing to start: ${r}`);
      return 2;
    }
  } else say('warning: safety checks are not installed');

  const stateDir = path.join(projectDir, '.syzygy');
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(stateDir, '.gitignore'), '*\n');
  // The clock file is replaced for every timer that fires: on Linux, in memory.
  let clockDir = stateDir;
  if (process.platform === 'linux') {
    try {
      clockDir = mkdtempSync('/dev/shm/syzygy-');
      chmodSync(clockDir, 0o755);
    } catch { /* no /dev/shm: the project folder will do */ }
  }
  const clockFile = path.join(clockDir, 'clock');
  const timelineFile = path.join(stateDir, 'timeline.jsonl');
  writeFileSync(clockFile, clockLine(0), { mode: 0o644 });
  programs.createReport(clockFile); // processes that ran on real time, see programs.cjs
  writeFileSync(timelineFile, '', { mode: 0o600 });
  const socketDir = mkdtempSync(path.join(os.tmpdir(), 'syzygy-'));
  const socketPath = path.join(socketDir, 'c.sock');

  const maxCallbacks = Number(options.maxCallbacks) || 5_000_000;
  const maxMinutes = Number(options.maxMinutes) || 10;
  const startedAt = new Date().toISOString();

  // ---- the clock -----------------------------------------------------------

  const readOffset = () => Math.round(parseFloat(readFileSync(clockFile, 'latin1')) * 1000) || 0;
  // Replaced, never rewritten: no reader can see half of each value.
  const writeOffset = (ms) => {
    const next = `${clockFile}.controller`;
    writeFileSync(next, clockLine(ms), { mode: 0o644 });
    renameSync(next, clockFile);
  };
  const vnow = () => Date.now() + readOffset();
  const moveTo = (time) => {
    const want = Math.ceil(time - Date.now());
    if (want > readOffset()) writeOffset(want);
  };

  let postgres = null;
  let proxy = null;
  let app = null;
  let appStarted = false;
  let appExit = null;
  let advancing = false;
  let resetting = false;
  let stopping = false;
  let confirmed = false;
  let refused = ''; // why the run is being stopped, if it is
  // About the advance in progress.
  let died = null; // the app, or part of it, is gone: { why, at }
  let summary = null; // notes that belong in the result
  let appeared = null; // processes it would have refused
  let runsApp = false; // there was a process that is more than a package manager
  let finished;
  const done = new Promise((resolve) => { finished = resolve; });

  // ---- timeline ------------------------------------------------------------

  let eventSeq = 0;
  let collected = null; // rows of the advance in progress
  let totals = null; // per timer name
  const rowsByName = new Map();
  const recentLines = [];

  function record(event, client) {
    const row = { vt: Math.round(event.vt ?? vnow()), seq: ++eventSeq, ...event };
    row.vt = Math.round(row.vt);
    if (client) row.client = client.thread ? `${client.pid}:${client.thread}` : String(client.pid);
    if (row.kind === 'log') {
      // A parent that forwards its child's output must not list it twice.
      const twin = recentLines.find((r) => r.detail === row.detail && r.client !== row.client && Math.abs(r.vt - row.vt) < 5000);
      if (twin) return;
      recentLines.push(row);
      if (recentLines.length > 50) recentLines.shift();
    }
    const key = `${row.kind} ${row.name ?? ''}`;
    const seen = (rowsByName.get(key) ?? 0) + 1;
    rowsByName.set(key, seen);
    if (seen <= 200) {
      try {
        appendFileSync(timelineFile, `${JSON.stringify(row)}\n`);
      } catch { /* the project folder went away */ }
    }
    if (summary && row.kind === 'warn' && row.summary) summary.add(row.detail);
    if (collected && collected.length < 5000) collected.push(row);
    if (collected && row.kind === 'error') collected.errors += 1;
  }

  // ---- clients -------------------------------------------------------------

  const clients = new Map();
  let nextClient = 0;
  let nextRequest = 0;

  function ask(client, t, extra = {}, timeout = SETTLE_LIMIT) {
    if (!clients.has(client.id)) return Promise.resolve({ gone: true });
    const id = ++nextRequest;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        client.pending.delete(id);
        resolve({ timedOut: true });
      }, timeout);
      client.pending.set(id, (value) => {
        clearTimeout(timer);
        resolve(value);
      });
      tell(client.socket, { t, id, postgres: pgInfo(), ...extra });
    });
  }

  const onClock = () => [...clients.values()].filter((c) => !c.failed);

  // The answer, or null if it has not come in time. The request stays queued.
  const within = (promise, ms) => new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then((value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });

  // A process is waited for. A worker may be blocked for ever by design (an idle
  // pool), so it only gets a moment, and none if it said it was blocking.
  async function askStatus(client) {
    client.asking ??= ask(client, 'status').then((reply) => {
      client.asking = null;
      client.silent = false; // it does answer, if late: give it time again
      return reply;
    });
    if (!client.thread) return client.asking;
    if (client.blocked) return { silent: true };
    const reply = await within(client.asking, client.silent ? 2 : SILENT_AFTER);
    client.silent = !reply;
    return reply && !reply.timedOut ? reply : { silent: true };
  }

  // For what is not worth waiting on a blocked worker for.
  const askBriefly = async (client, t, timeout, patience = 500) => {
    const asked = ask(client, t, {}, timeout);
    if (!client.thread) return asked;
    return within(asked, client.blocked ? 0 : patience);
  };

  // To a process that may have just exited. A failed write through the stream
  // would destroy it with that process's last messages (its counts, its exit
  // code) still unread, so write the descriptor and let the read side end it.
  function tell(socket, message) {
    if (socket.destroyed) return;
    const data = Buffer.from(`${JSON.stringify(message)}\n`);
    const fd = socket._handle?.fd;
    if (socket.writableLength || !(fd >= 0)) return void socket.write(data);
    let at = 0;
    try {
      at = writeSync(fd, data);
    } catch (error) {
      if (error.code !== 'EAGAIN') return;
    }
    if (at < data.length) socket.write(data.subarray(at));
  }

  function addClient(socket, hello) {
    const client = {
      id: ++nextClient,
      socket,
      pending: new Map(),
      pid: hello.pid,
      thread: hello.thread,
      script: hello.script,
      layer: hello.layer,
      passive: hello.passive,
      failed: hello.failed,
      scan: hello.scan,
      listening: [],
      nextDue: null,
      main: false, // part of the app as it was when the advance began
      bye: null,
      blocked: false, // a worker in a long Atomics.wait
    };
    clients.set(client.id, client);
    tell(socket, { t: 'welcome', advancing, postgres: pgInfo() });
    if (hello.failed) say(`warning: process ${hello.pid} (${hello.script}) is not on the clock: ${hello.failed}`);
    if (hello.guardError) say(`warning: outside network is not blocked in process ${hello.pid}: ${hello.guardError}`);
    if (advancing) record({ kind: 'process', name: client.script, detail: `started (pid ${client.pid}${client.thread ? `, worker ${client.thread}` : ''})` }, client);
    if (isProduction(client.scan?.nodeEnv)) sawProduction(client);
    return client;
  }

  const productionText = (client) =>
    `NODE_ENV is "production" in ${client.script} (pid ${client.pid}). Start the app with its development command (for Next.js \`next dev\`, not \`next start\`)`;

  // Seen while the app is just running: it is not run at all. During an advance
  // the advance fails, and says so.
  function sawProduction(client) {
    if (advancing) return void appeared?.add(productionText(client));
    if (stopping || refused) return;
    refused = productionText(client);
    say(`refusing to run: ${refused}`);
    shutdown(2);
  }

  // A process or worker is gone during an advance. Was it one the app needs?
  function lost(client) {
    if (!advancing || stopping || died) return;
    const { bye, thread } = client;
    const who = `${thread ? `worker ${thread} of ` : ''}${client.script} (pid ${client.pid})`;
    let why = '';
    if (bye && bye.code !== 0) why = `${who} exited with code ${bye.code}`;
    else if (!thread && client.pid === app?.pid) why = bye ? 'the app exited with code 0' : 'the app was killed';
    else if (client.main && !bye) why = `${who} was killed`;
    else if (client.main && !bye.drained) why = `${who} called process.exit`;
    else if (runsApp && !thread && !client.passive && !onClock().some((c) => !c.passive)) why = `no Node process of the app is left on the clock, ${who} exited`;
    if (why) died = { why, at: bye?.vt ?? vnow() };
  }

  function dropClient(client) {
    clients.delete(client.id);
    lost(client);
    for (const resolve of client.pending.values()) resolve({ gone: true });
    client.pending.clear();
    if (advancing) record({ kind: 'process', name: client.script, detail: `exited (pid ${client.pid}${client.thread ? `, worker ${client.thread}` : ''})` }, client);
  }

  function clientMessage(client, message) {
    if (message.t === 'res') {
      const resolve = client.pending.get(message.id);
      client.pending.delete(message.id);
      resolve?.(message);
    } else if (message.t === 'push') {
      pushClock()
        .catch((error) => record({ kind: 'warn', detail: `could not set the Postgres clock: ${error.message}` }))
        .then(() => tell(client.socket, { t: 'pushed', offset: pushedOffset }));
    } else if (message.t === 'blocked') {
      client.blocked = message.on;
    } else if (message.t === 'bye') {
      client.bye = message;
      for (const [port, database] of message.dbPorts ?? []) seenDbPorts.set(port, database);
    } else if (message.t === 'production') {
      client.scan = { ...client.scan, nodeEnv: 'production' };
      sawProduction(client);
    } else if (message.t === 'event') {
      record(message.event, client);
    } else if (message.t === 'counts' && totals) {
      for (const c of message.counts) {
        const t = totals.get(c.name);
        if (!t) totals.set(c.name, { ...c });
        else {
          t.runs += c.runs;
          t.didSomething += c.didSomething;
          t.first = Math.min(t.first, c.first);
          t.last = Math.max(t.last, c.last);
        }
      }
    }
  }

  // ---- settled -------------------------------------------------------------

  async function poll(list) {
    const replies = await Promise.all(list.map(async (client) => {
      const reply = await askStatus(client);
      if (!reply.gone && !reply.timedOut && !reply.silent) {
        client.nextDue = reply.nextDue;
        client.listening = reply.listening;
        for (const [port, database] of reply.dbPorts) seenDbPorts.set(port, database);
        if (reply.nativeDatabase && !faketimeLib) nativeDbs.add(reply.nativeDatabase);
      }
      return { client, reply };
    }));
    // "No longer waiting for a caller" is only true if the caller is not one of
    // ours that is still waiting at its end.
    const asking = new Set();
    for (const { reply } of replies) for (const s of reply.waiting ?? []) if (!s.server) asking.add(s.local);
    for (const { client, reply } of replies) {
      for (const note of reply.notes ?? []) {
        if (note.caller && asking.has(note.caller)) continue;
        record({ kind: 'warn', summary: true, detail: note.text ?? note }, client);
      }
    }
    return replies.filter((r) => !r.reply.gone);
  }

  const seenDbPorts = new Map(); // port -> which database
  const nativeDbs = new Set();

  // Managed Postgres reads a clock file of its own, which we write for it.
  let pushedOffset = 0;
  const needsPush = () => Boolean(postgres) && postgres.needsPush !== false;
  async function pushClock() {
    if (!postgres) return;
    const offset = readOffset();
    await postgres.setOffset(offset);
    pushedOffset = offset;
  }
  const pgInfo = () => (needsPush() ? { port: postgres.port, offset: pushedOffset } : null);

  let inFlight = false; // at the last look, something was still going on somewhere
  let stuckOn = []; // why it was not settled, last time it was not

  // Waits until no client has outside work in flight. Returns why not, if not.
  async function settle(strict = false, halt = {}) {
    const started = performance.now();
    let pause = 1;
    let rechecked = false;
    for (;;) {
      if (died || halt.now) return { ok: true, blocked: false }; // nothing left worth waiting for
      const list = onClock();
      const began = performance.now();
      const replies = await poll(list);
      // Whoever took long may have sent something to one that had answered already.
      const slow = performance.now() - began > SILENT_AFTER;
      const ports = new Set(list.flatMap((c) => c.listening));
      const asking = new Set();
      for (const { reply } of replies) for (const s of reply.waiting ?? []) if (!s.server) asking.add(s.local);
      const byPid = new Map(list.map((c) => [c.pid, c]));
      const reasons = [];
      let blocked = false; // a request between our own processes is unanswered
      inFlight = replies.some(({ reply }) => reply.waiting?.length || reply.busy?.length || reply.children?.length || reply.workers?.length);
      const silent = new Set(replies.filter((r) => r.reply.silent).map((r) => r.client));
      const threads = new Map([...clients.values()].map((c) => [`${c.pid}:${c.thread}`, c]));
      // A request between our own processes may be waiting for a timer. Time may
      // move for that only when one is close: a sleep inside the request.
      const soon = !strict && list.some((c) => c.nextDue !== null && c.nextDue - vnow() <= 60_000);
      for (const { client, reply } of replies) {
        const who = `${client.script} (pid ${client.pid})${reply.job ? `, job ${reply.job}` : ''}`;
        if (reply.silent) {
          // Blocked and owing nothing is an idle pool. Computing with timers to
          // run is not idle.
          if (!client.blocked && client.nextDue !== null) reasons.push(`worker ${client.thread} of ${who} does not answer: it is busy running code`);
          continue;
        }
        if (reply.timedOut) {
          reasons.push(`${who} does not answer: it is busy running code`);
          continue;
        }
        for (const w of reply.workers ?? []) {
          const worker = threads.get(`${client.pid}:${w.thread}`);
          if (!worker || silent.has(worker)) reasons.push(`worker ${w.thread} of ${who} has not answered: it was started or sent a message and is still busy or blocked`);
        }
        let internal = 0;
        for (const s of reply.waiting) {
          // Two of our own processes waiting on each other: only time can move them.
          if (soon && s.loopback && (s.server ? asking.has(s.remote) : ports.has(s.remote))) internal += 1, blocked = true;
          else reasons.push(`${who} is waiting for ${s.server ? 'its answer to a caller to go out' : `a reply from port ${s.remote}`}`);
        }
        if (reply.busy.length) reasons.push(`${who} still has ${[...new Set(reply.busy)].join(', ')} running`);
        for (const child of reply.children) {
          const known = byPid.get(child.pid);
          if (known && (known.listening.length || known.nextDue !== null)) continue;
          if (known && child.age > 10_000) continue;
          reasons.push(`${who} is waiting for a child process (pid ${child.pid})`);
        }
        const need = internal ? 30 : reply.opaque ? 25 : 3;
        if (reply.quiet < need) reasons.push(`${who} was active a moment ago`);
        const now = performance.now();
        const wall = now - (client.cpuAt ?? now);
        if (wall >= 4 && wall < 1000 && reply.cpu - client.cpu > wall * 0.7) reasons.push(`${who} is still computing`);
        client.cpu = reply.cpu;
        client.cpuAt = now;
      }
      if (!reasons.length) {
        if (!slow || rechecked) return { ok: true, blocked };
        rechecked = true;
        continue;
      }
      rechecked = false;
      stuckOn = [...new Set(reasons)];
      if (performance.now() - started > SETTLE_LIMIT) return { ok: false, reasons: stuckOn };
      await sleep(pause);
      pause = Math.min(pause * 2, 10);
    }
  }

  // ---- clock checks --------------------------------------------------------

  async function checkClocks(patience = 10_000) {
    const entries = [];
    const refusals = [];
    for (const client of [...clients.values()]) {
      const name = client.thread ? `${client.script} worker ${client.thread}` : client.script;
      if (client.failed) {
        entries.push({ name, kind: 'node', pid: client.pid, offBy: null, ok: false, note: 'not on the clock' });
        continue;
      }
      const sent = vnow();
      const reply = await askBriefly(client, 'clock', patience);
      // A blocked worker: it reads the same clock as the rest of its process.
      if (!reply || reply.gone || (client.thread && reply.timedOut)) continue;
      if (reply.timedOut) {
        entries.push({ name, kind: 'node', pid: client.pid, offBy: null, ok: false, note: 'did not report its time' });
        continue;
      }
      const got = vnow();
      const offBy = reply.date < sent ? reply.date - sent : reply.date > got ? reply.date - got : 0;
      entries.push({ name, kind: 'node', pid: client.pid, passive: client.passive, offBy: Math.round(offBy), ok: Math.abs(offBy) <= AGREE_WITHIN, note: client.layer === 'faketime' ? 'libfaketime' : 'JavaScript layer' });
      client.scan = reply.scan;
    }
    for (const client of clients.values()) {
      if (isProduction(client.scan?.nodeEnv)) refusals.push(productionText(client));
      for (const db of client.scan?.remoteDbs ?? []) refusals.push(`${db.variable} points at a database that is not on this machine (${db.host})`);
    }
    if (postgres) {
      try {
        const sent = vnow();
        const time = await postgres.now();
        const got = vnow();
        const offBy = time < sent ? time - sent : time > got ? time - got : 0;
        entries.push({ name: 'postgres', kind: 'postgres', offBy: Math.round(offBy), ok: Math.abs(offBy) <= AGREE_WITHIN, note: 'managed' });
      } catch (error) {
        entries.push({ name: 'postgres', kind: 'postgres', offBy: null, ok: false, note: `no answer: ${error.message}` });
      }
    }
    for (const [port, database] of seenDbPorts) {
      if (port !== postgres?.port) {
        entries.push({ name: `${database} on port ${port}`, kind: 'database', offBy: null, ok: false, note: 'not on the clock' });
      }
    }
    entries.push(...(await strays()));
    return { entries, refusals: [...new Set(refusals)] };
  }

  // Processes of the app that never joined the clock.
  async function strays() {
    if (!app || appExit !== null) return [];
    const find = async () => {
      const known = new Set([...clients.values()].map((c) => c.pid));
      const list = await processList();
      const found = [...list.filter((p) => p.pid === app.pid), ...descendants(list, app.pid)].filter((p) => !known.has(p.pid));
      // A watch-mode supervisor is fine as long as what it supervises is on the clock.
      return found.filter((p) => !(isWatchMode(argvOf(p)) && list.some((child) => child.ppid === p.pid && known.has(child.pid))));
    };
    let unknown = await find();
    if (unknown.length) {
      await sleep(300);
      unknown = await find();
    }
    const out = [];
    for (const p of unknown) {
      let program = path.basename(p.args.split(' ')[0]);
      let mapped = false;
      try {
        program = path.basename(readlinkSync(`/proc/${p.pid}/exe`));
        mapped = readFileSync(`/proc/${p.pid}/maps`, 'latin1').includes('faketime');
      } catch { /* not Linux, or gone */ }
      // Shells only wait; compilers such as esbuild never look at the date.
      if (/^(sh|bash|dash|zsh|env|sleep|cat|tee|esbuild|ps)$/.test(program) || /esbuild|<defunct>/.test(p.args)) continue;
      const isNode = /^node(js)?$/.test(program);
      if (!isNode && ((mapped && !programs.cannotFollow(`/proc/${p.pid}/exe`)) || (faketimeLib && process.platform === 'darwin'))) continue;
      out.push({ name: `${program} (pid ${p.pid})`, kind: isNode ? 'node' : 'process', pid: p.pid, offBy: null, ok: false, note: 'not on the clock' });
    }
    return out;
  }

  // ---- advance -------------------------------------------------------------

  async function advance({ ms, yes, maxCallbacks: callbackLimit, maxMinutes: minuteLimit }) {
    const mostCallbacks = Number(callbackLimit) || maxCallbacks;
    const mostMinutes = Number(minuteLimit) || maxMinutes;
    let limit = ''; // the flag that would raise the limit we hit
    if (advancing || resetting) return { ok: false, exitCode: 1, message: 'another advance or reset is in progress' };
    if (!(ms > 0)) return { ok: false, exitCode: 1, message: 'nothing to advance' };
    if (!confirmed && !yes) {
      return {
        ok: false,
        exitCode: 2,
        needsConfirm: true,
        message: `Moving ${formatDuration(ms)} ahead runs every job that falls due. Jobs may change or delete data in your local database and files, and that is not undone by reset. Confirm with --yes.`,
      };
    }
    // The first advance always says what it may do, confirmed in advance or not.
    const warnings = confirmed ? [] : [DATA_WARNING];
    confirmed = true;
    advancing = true;
    const ranOnRealTime = programs.watch(clockFile);
    died = null;
    summary = new Set();
    appeared = new Set();
    runsApp = onClock().some((c) => !c.passive);
    collected = [];
    collected.errors = 0;
    stuckOn = [];
    totals = new Map();
    rowsByName.clear();
    recentLines.length = 0;
    const realStart = performance.now();
    let fired = 0;
    let from = vnow();
    let exitCode = 0;
    let stopped = '';
    let clocks = [];
    const fail = (code, text) => {
      exitCode ||= code;
      stopped ||= text;
    };

    // Everything that moves time runs under a watchdog of its own: whatever goes
    // wrong in there, the advance ends.
    const halt = { now: false };
    const moving = (async () => {
      try {
        for (let i = 0; !onClock().length && i < 100 && appExit === null; i += 1) await sleep(100);
        if (!onClock().length) {
          fail(appExit === null ? 3 : 1, appExit === null ? 'no Node process of the app is on the clock' : 'the app is not running');
        } else {
          await Promise.all(onClock().map(async (c) => {
          // What was given up right at the start belongs in the summary too.
          const reply = await askBriefly(c, 'advanceStart', SETTLE_LIMIT);
          for (const note of reply?.notes ?? []) record({ kind: 'warn', summary: true, detail: note.text ?? note }, c);
        }));
          const before = await checkClocks();
          clocks = before.entries;
          if (before.refusals.length) fail(2, `refused: ${before.refusals.join('; ')}`);
          else if (before.entries.some((e) => !e.ok && (e.kind === 'node' || e.kind === 'postgres') && e.offBy !== null)) fail(3, 'clocks disagree before the advance, so nothing was moved');
        }

        if (!exitCode) {
          const first = await settle(false, halt);
          if (!first.ok) fail(4, `did not settle before moving: ${first.reasons.join('; ')}`);
          for (const c of onClock()) c.main = !c.passive && !c.thread && (c.listening.length > 0 || c.nextDue !== null);
          runsApp ||= onClock().some((c) => !c.passive);
        }

        if (!exitCode) {
          from = vnow();
          let target = from + ms;
          let pushedUpTo = 0;
          let refreshed = performance.now();
          await pushClock();
          for (;;) {
            if (died || halt.now) break; // and time stays where it is
            if (fired >= mostCallbacks) {
              limit = '--max-callbacks';
              fail(4, `stopped at the limit of ${mostCallbacks.toLocaleString('en-US')} timer callbacks`);
              break;
            }
            if (performance.now() - realStart > mostMinutes * 60_000) {
              limit = '--max-minutes';
              fail(4, `stopped after ${mostMinutes} minute${mostMinutes === 1 ? '' : 's'} of real time`);
              break;
            }
            let owner = null;
            let others = Infinity;
            for (const c of onClock()) {
              if (c.nextDue === null || (c.thread && c.blocked)) continue;
              if (!owner || c.nextDue < owner.nextDue) {
                if (owner) others = Math.min(others, owner.nextDue);
                owner = c;
              } else others = Math.min(others, c.nextDue);
            }
            if (!owner || owner.nextDue > target) {
              // Look once more: something outside may have added a timer.
              const last = await settle(false, halt);
              if (!last.ok) {
                fail(4, `did not settle: ${last.reasons.join('; ')}`);
                break;
              }
              if (died) break;
              if (onClock().some((c) => !c.blocked && c.nextDue !== null && c.nextDue <= target)) continue;
              // A job due right at the end may still need a moment more to finish.
              const later = Math.min(...onClock().filter((c) => !c.blocked).map((c) => c.nextDue ?? Infinity));
              if (last.blocked && later <= from + ms + 60_000) {
                target = later;
                continue;
              }
              // A request between our own processes that is still open now must
              // get its answer too.
              if (last.blocked) {
                const strict = await settle(true, halt);
                if (!strict.ok) {
                  fail(4, `did not settle: ${strict.reasons.join('; ')}`);
                  break;
                }
                if (died) break;
                if (onClock().some((c) => !c.blocked && c.nextDue !== null && c.nextDue <= target)) continue;
              }
              if (halt.now) break;
              moveTo(target);
              await pushClock();
              break;
            }
            if (needsPush()) {
              moveTo(owner.nextDue);
              await pushClock();
              pushedUpTo = vnow();
            }
            const reply = await ask(owner, 'window', {
              limit: Math.min(others, target),
              max: mostCallbacks - fired,
              slice: 200,
              push: needsPush(),
              pushedUpTo,
              peers: onClock().filter((c) => c !== owner).flatMap((c) => c.listening),
              company: onClock().some((c) => c !== owner && !c.passive),
            });
            if (halt.now) break;
            if (reply.gone) {
              fired += owner.bye?.fired ?? 0; // what it ran before it went
              const next = await settle(false, halt);
              if (!next.ok) {
                fail(4, `did not settle: ${next.reasons.join('; ')}`);
                break;
              }
              continue;
            }
            if (reply.timedOut) {
              fail(4, `${owner.script} (pid ${owner.pid}) has been busy in one callback for ${SETTLE_LIMIT / 1000} s`);
              break;
            }
            fired += reply.fired;
            owner.nextDue = reply.nextDue;
            if (reply.reason === 'push') {
              moveTo(owner.nextDue);
            } else if (reply.reason === 'outside' || (inFlight && onClock().length > 1) || performance.now() - refreshed > 500) {
              const next = await settle(false, halt);
              refreshed = performance.now();
              if (!next.ok) {
                fail(4, `did not settle: ${next.reasons.join('; ')}`);
                break;
              }
            }
          }
        }
      } catch (error) {
        if (!halt.now) fail(1, `internal error: ${error.message}`);
      }
    })();
    const stallMs = SETTLE_LIMIT + 5_000;
    const dog = watchdog({ progress: () => `${fired} ${readOffset()}`, stallMs, maxMs: mostMinutes * 60_000 + 2_000 });
    const gaveUp = await Promise.race([moving, dog.fired]);
    dog.stop();
    if (gaveUp) {
      halt.now = true;
      const waiting = [...clients.values()].filter((c) => c.pending.size && !c.blocked).map((c) => `${c.script} (pid ${c.pid}) has not answered`);
      const why = [...new Set([...stuckOn, ...waiting])].join('; ');
      if (gaveUp === 'max') {
        limit = '--max-minutes';
        fail(4, `stopped after ${mostMinutes} minute${mostMinutes === 1 ? '' : 's'} of real time${why ? `: ${why}` : ''}`);
      } else {
        fail(4, `no progress for ${stallMs / 1000} s${why ? `: ${why}` : ''}`);
      }
    }

    await sleep(20); // let an exit that has happened be heard
    const to = vnow();
    try {
      if (exitCode !== 2 && clocks.length) {
        const after = await checkClocks(halt.now ? 2_000 : 10_000);
        clocks = after.entries;
        for (const text of after.refusals) appeared.add(text);
      }
      if (exitCode !== 2 && appeared.size) fail(2, `during the advance a process appeared that Syzygy refuses to move: ${[...appeared].join('; ')}`);
    } catch (error) {
      fail(1, `could not check the clocks: ${error.message}`);
    }
    if (died) fail(1, `${died.why} at ${new Date(died.at).toISOString()} (app time), during the advance; time stopped there`);
    else if (appExit !== null) fail(1, `the app exited with code ${appExit} during the advance`);
    else if (stopping) fail(1, 'Syzygy was stopped during the advance');
    advancing = false;
    // Each client flushes its events and totals before it answers.
    await Promise.all(onClock().map((c) => askBriefly(c, 'advanceEnd', halt.now ? 2_000 : 5_000, 2_000)));

    const counts = [...totals.values()].sort((a, b) => b.runs - a.runs);
    const events = collected.sort((a, b) => a.vt - b.vt || a.seq - b.seq);
    const errors = collected.errors;
    collected = null;
    totals = null;

    if (limit && to < from + ms) {
      // Seconds are as fine as anyone wants to read or type here.
      const got = formatDuration(Math.floor((to - from) / 1000) * 1000);
      const left = formatDuration(Math.ceil((from + ms - to) / 1000) * 1000).replaceAll(' ', '');
      stopped += `. Got ${got} of ${formatDuration(ms)}. What ran stays done and the clock stays there, so running the same advance again continues from that point (and goes that much past this target); \`syzygy advance ${left}\` ends where this one would have. ${limit} N raises the limit`;
    }
    if (exitCode === 4 && counts.length) {
      stopped += `. Busiest: ${counts.slice(0, 3).map((c) => `${c.name} (${c.runs.toLocaleString('en-US')} runs)`).join(', ')}`;
    }
    if (errors) fail(1, `${errors} error${errors > 1 ? 's' : ''} in the app during the advance`);
    warnings.push(...summary);
    summary = null;
    for (const name of nativeDbs) {
      warnings.push(`${name} is native code and libfaketime is not installed: times it makes itself (now(), CURRENT_TIMESTAMP, column defaults) stay on real time`);
    }
    // Those that have exited by now are only in the list they wrote themselves into.
    if (exitCode !== 2 && clocks.length) {
      const ran = ranOnRealTime(new Set(clocks.filter((c) => !c.ok).map((c) => c.pid)));
      clocks.push(...ran.entries);
      warnings.push(...ran.warnings);
    }
    const wrong = clocks.filter((c) => !c.ok);
    if (wrong.length) {
      const text = `clocks disagree: ${wrong.map((c) => `${c.name} ${c.offBy === null ? c.note : `is off by ${formatDuration(Math.abs(c.offBy))}`}`).join(', ')}`;
      if (exitCode === 0 || (exitCode === 1 && !died)) {
        exitCode = 3;
        stopped = stopped ? `${text}; also ${stopped}` : text;
      }
    }
    const targetReached = clocks.length > 0 && to >= from + ms - 50;
    // Success is only ever said about a target that was reached and a clock that
    // was looked at.
    if (!exitCode && !(targetReached && clocks.some((c) => c.ok && c.offBy !== null && !c.passive))) {
      exitCode = 3;
      stopped = targetReached ? 'no clock of the app could be checked at the end' : 'the target time was not reached';
    }
    const realSeconds = (performance.now() - realStart) / 1000;
    const message = exitCode
      ? `FAILED: ${stopped}${targetReached ? '' : ` (the clock is at ${new Date(to).toISOString()}, target not reached)`}`
      : `Done: ${fired.toLocaleString('en-US')} timer run${fired === 1 ? '' : 's'} in ${realSeconds.toFixed(1)} s, all clocks agree.`;
    record({ vt: to, kind: 'clock', detail: message });
    if (appExit !== null && !stopping) setTimeout(() => shutdown(appExit), 300);
    return { ok: exitCode === 0, exitCode, from, to, targetReached, fired, counts, events, clocks, warnings, message };
  }

  // ---- the app -------------------------------------------------------------

  let faketimeLib = null;
  let added = {}; // variables Syzygy adds to the app's environment

  function startApp() {
    appExit = null;
    appStarted = false;
    const env = { ...process.env, ...added };
    delete env.FAKETIME;
    const child = spawn(command[0], command.slice(1), {
      cwd: projectDir,
      env,
      stdio: 'inherit',
      // Its own process group only without a terminal, so Ctrl-C and stdin keep working.
      detached: !process.stdin.isTTY,
    });
    app = child;
    child.on('spawn', () => { appStarted = true; });
    child.on('error', (error) => {
      say(`could not start "${command[0]}": ${error.message}`);
      appExit = 127;
      shutdown(127);
    });
    child.on('exit', (code, signal) => {
      if (child !== app) return;
      appExit = code ?? (signal ? 128 + (os.constants.signals[signal] ?? 0) : 1);
      if (advancing && !stopping) died ??= { why: `the app exited with code ${appExit}`, at: vnow() };
      if (!advancing && !resetting && !stopping) shutdown(appExit);
    });
  }

  async function killApp() {
    if (!app?.pid) return;
    const root = app.pid;
    const found = new Set([root]);
    const collect = async () => {
      for (const p of descendants(await processList(), root)) found.add(p.pid);
      for (const c of clients.values()) if (c.pid !== process.pid) found.add(c.pid);
    };
    const signal = (name) => {
      for (const pid of found) {
        try {
          process.kill(pid, name);
        } catch { /* gone */ }
      }
      if (!process.stdin.isTTY) {
        try {
          process.kill(-root, name);
        } catch { /* gone */ }
      }
    };
    const alive = () => [...found].some((pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    });
    await collect();
    signal('SIGTERM');
    for (let i = 0; i < 30 && alive(); i += 1) await sleep(100);
    await collect();
    if (alive()) signal('SIGKILL');
    for (let i = 0; i < 20 && alive(); i += 1) await sleep(50);
  }

  // A `stop` that arrives while something else is already shutting down (a
  // refusal, a signal) still gets its answer: left waiting, its connection
  // would keep both processes alive.
  const unanswered = [];
  let gone = false;
  async function shutdown(code, answer) {
    if (answer) {
      if (gone) return void answer();
      unanswered.push(answer);
    }
    if (stopping) return;
    stopping = true;
    await killApp();
    try {
      await proxy?.close();
    } catch { /* closing */ }
    try {
      await postgres?.stop();
    } catch (error) {
      say(`could not stop Postgres: ${error.message}`);
    }
    rmSync(path.join(stateDir, 'state.json'), { force: true });
    gone = true;
    for (const reply of unanswered.splice(0)) reply();
    server.close();
    if (clockDir !== stateDir) rmSync(clockDir, { recursive: true, force: true });
    rmSync(socketDir, { recursive: true, force: true });
    setTimeout(() => finished(code), 100);
  }

  async function reset() {
    if (advancing || resetting) return { ok: false, message: 'another advance or reset is in progress' };
    resetting = true;
    try {
      await killApp();
      clients.clear();
      seenDbPorts.clear();
      writeOffset(0);
      pushedOffset = 0;
      await postgres?.reset();
      confirmed = false; // the next advance asks again
      record({ kind: 'clock', detail: 'reset: clock back to real time, app restarted' });
      startApp();
    } finally {
      resetting = false;
    }
    return { ok: true, message: 'Clock is back to real time and the app was restarted. Data changes made while time was ahead are NOT undone.' };
  }

  function status() {
    return {
      running: true,
      projectDir,
      command,
      startedAt,
      now: vnow(),
      realNow: Date.now(),
      offsetMs: readOffset(),
      advancing,
      confirmed,
      refused: refused || undefined,
      appStarted,
      appPid: app?.pid ?? null,
      libfaketime: Boolean(faketimeLib),
      postgres: postgres ? { port: postgres.port, container: postgres.container } : null,
      clients: [...clients.values()].map((c) => ({ pid: c.pid, thread: c.thread, script: c.script, layer: c.layer ?? null, listening: c.listening, onClock: !c.failed })),
    };
  }

  // ---- commands ------------------------------------------------------------

  async function commandMessage(socket, message) {
    const answer = (value) => !socket.destroyed && socket.write(`${JSON.stringify(value)}\n`);
    try {
      switch (message.cmd) {
        case 'status': {
          // Ports are only known once asked.
          if (!advancing) await poll(onClock().filter((c) => !c.passive));
          answer({ t: 'result', result: status() });
          break;
        }
        case 'advance':
          answer({ t: 'result', result: await advance(message) });
          break;
        case 'timeline': {
          const since = Number(message.since) || 0;
          const rows = readFileSync(timelineFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((r) => r.vt >= since);
          answer({ t: 'result', result: { rows: rows.sort((a, b) => a.vt - b.vt || a.seq - b.seq) } });
          break;
        }
        case 'env':
          answer({ t: 'result', result: { env: added } });
          break;
        case 'reset':
          answer({ t: 'result', result: await reset() });
          break;
        case 'stop':
          if (advancing) say('stopping during an advance');
          // Answer only when the app and Postgres are really gone.
          await shutdown(0, () => answer({ t: 'result', result: { ok: true, message: 'Stopped the app and Syzygy.' } }));
          break;
        default:
          answer({ t: 'error', message: `unknown command: ${message.cmd}` });
      }
    } catch (error) {
      answer({ t: 'error', message: error.message });
    }
  }

  const server = net.createServer((socket) => {
    let buffer = '';
    let client = null;
    socket.setEncoding('utf8');
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        if (message.t === 'hello') client = addClient(socket, message);
        else if (client) clientMessage(client, message);
        else if (message.cmd) commandMessage(socket, message);
      }
    });
    socket.on('close', () => client && clients.has(client.id) && dropClient(client));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, resolve);
  });

  try {
    faketimeLib = await findFaketime(process.env);
    added = {
      NODE_OPTIONS: nodeOptionsWith(PRELOAD, process.env.NODE_OPTIONS),
      SYZYGY_SOCKET: socketPath,
      SYZYGY_CLOCK: clockFile,
      SYZYGY_ROOT: projectDir,
      SYZYGY_EPOCH: `${Date.now()}:${process.hrtime.bigint()}`,
      SYZYGY_ALLOW: JSON.stringify(options.allow ?? []),
      ...(faketimeLib ? faketimeEnv(faketimeLib, clockFile, process.env) : { PYTHONPATH: pythonPath(process.env) }),
    };
    if (options.postgres) {
      const module = await optional('./postgres.mjs');
      if (!module) throw new Error('--postgres is not available in this build');
      postgres = await module.startPostgres({
        projectDir,
        image: options.pgImage,
        port: options.pgPort ? Number(options.pgPort) : undefined,
        user: options.pgUser,
        password: options.pgPassword,
        database: options.pgDatabase,
        clockFile,
        log: say,
      });
      Object.assign(added, postgres.env);
      if (options.pgEnv) added[options.pgEnv] = postgres.url;
    }
    const proxyModule = await optional('./proxy.mjs');
    if (proxyModule) {
      proxy = await proxyModule.startProxy({
        allow: options.allow ?? [],
        onBlocked: (target) => record({ kind: 'blocked', name: typeof target === 'string' ? target : `${target.host}:${target.port}`, detail: 'blocked by the proxy' }),
      });
      for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy']) added[name] = proxy.url;
      added.NO_PROXY = added.no_proxy = 'localhost,127.0.0.1,::1';
    }
  } catch (error) {
    say(error.message);
    await shutdown(1);
    return done;
  }

  writeFileSync(path.join(stateDir, 'state.json'), JSON.stringify({ pid: process.pid, socket: socketPath, startedAt, command }), { mode: 0o600 });
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(name, () => shutdown(name === 'SIGINT' ? 130 : 143));
  say(`app runs on a virtual clock (${faketimeLib ? 'libfaketime' : 'JavaScript layer'}). Move it with: syzygy advance 1d`);
  startApp();
  return done;
}
