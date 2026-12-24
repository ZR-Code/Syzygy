'use strict';
// The client side of the virtual clock: Date, timers, performance, the step
// window of an advance, and what goes into the timeline.

const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');
const timers = require('node:timers');
const timerPromises = require('node:timers/promises');
const { syncBuiltinESMExports } = require('node:module');
const { fileURLToPath } = require('node:url');
const activity = require('./activity.cjs');

// The originals, saved before anything is patched.
const RealDate = Date;
const realDateNow = Date.now.bind(Date);
const nativeSetTimeout = setTimeout;
const nativeSetInterval = setInterval;
const nativeClearTimeout = clearTimeout;
const nativeSetImmediate = setImmediate;
const perfNow = performance.now.bind(performance);
const nativeHrtime = process.hrtime.bind(process);
const nativeHrtimeBig = process.hrtime.bigint.bind(process.hrtime);
const { openSync, readSync, closeSync, fstatSync, writeFileSync, renameSync } = fs;
const { threadId } = require('node:worker_threads');

const SRC_DIR = __dirname + path.sep;
const TIMEOUT_MAX = 2 ** 31 - 1;
// Rows sent per name and advance before only counting. Runs that printed or
// failed have their own allowance, so silent runs never crowd them out.
const MAX_ROWS = 100;
const MAX_SILENT_ROWS = 20;

let fd = -1;
let clockFile = '';
let layer = 'js';
let send = () => {};
let root = process.cwd();
let advancing = false;

// ---- the clock file ------------------------------------------------------

const readBuffer = Buffer.alloc(32);

// The file is never rewritten, only replaced whole, so no reader (libfaketime
// included) can see old and new digits mixed and read a time that never was.
function readOffset() {
  if (fstatSync(fd).nlink === 0) {
    closeSync(fd);
    fd = openSync(clockFile, 'r');
  }
  const n = readSync(fd, readBuffer, 0, 31, 0);
  const seconds = parseFloat(readBuffer.toString('latin1', 0, n));
  return Number.isFinite(seconds) ? Math.round(seconds * 1000) : 0;
}

function writeOffset(ms) {
  const next = `${clockFile}.${process.pid}.${threadId}`;
  writeFileSync(next, `+${(ms / 1000).toFixed(6).padStart(17, '0')}\n`);
  renameSync(next, clockFile);
}

// Under libfaketime every native Date.now() reopens the clock file, so inside a
// step window our own time comes from the monotonic clock, which stays real.
let base = 0;

function calibrate() {
  base = realDateNow() - readOffset() - perfNow();
}

// Virtual time in epoch ms. Under libfaketime the native Date is already moved.
function vnow() {
  if (layer !== 'faketime') return realDateNow() + readOffset();
  return win ? base + perfNow() + readOffset() : realDateNow();
}

// Move the clock forward so that now >= due. Never backwards.
function setNow(due) {
  const offset = readOffset();
  // The extra millisecond covers what calibrating lost to rounding.
  const want = layer === 'faketime' ? Math.ceil(due - base - perfNow()) + 1 : Math.ceil(due - realDateNow());
  if (want > offset) writeOffset(want);
}

// ---- Date and friends ----------------------------------------------------

function makeDate(Base, now) {
  function Date(...args) {
    if (!new.target) return new Base(now()).toString();
    return Reflect.construct(Base, args.length ? args : [now()], new.target);
  }
  Object.setPrototypeOf(Date, Base);
  Date.prototype = Base.prototype;
  Object.defineProperty(Date, 'length', { value: 7, configurable: true });
  Object.defineProperty(Date, 'now', { value: { now: () => now() }.now, writable: true, configurable: true });
  Object.defineProperty(Base.prototype, 'constructor', { value: Date, writable: true, configurable: true });
  return Date;
}

function patchDate() {
  globalThis.Date = makeDate(RealDate, vnow);

  const dtf = Intl.DateTimeFormat.prototype;
  const format = Object.getOwnPropertyDescriptor(dtf, 'format');
  const bound = new WeakMap();
  Object.defineProperty(dtf, 'format', {
    configurable: true,
    get() {
      let fn = bound.get(this);
      if (!fn) {
        const original = format.get.call(this);
        fn = (date) => original(date === undefined ? vnow() : date);
        bound.set(this, fn);
      }
      return fn;
    },
  });
  const formatToParts = dtf.formatToParts;
  dtf.formatToParts = function (date) {
    return formatToParts.call(this, date === undefined ? vnow() : date);
  };

  const T = globalThis.Temporal;
  if (T?.Now) {
    const instant = () => T.Instant.fromEpochMilliseconds(vnow());
    const zoned = (zone) => instant().toZonedDateTimeISO(zone ?? T.Now.timeZoneId());
    T.Now.instant = instant;
    T.Now.zonedDateTimeISO = zoned;
    T.Now.plainDateTimeISO = (zone) => zoned(zone).toPlainDateTime();
    T.Now.plainDateISO = (zone) => zoned(zone).toPlainDate();
    T.Now.plainTimeISO = (zone) => zoned(zone).toPlainTime();
  }

  // New vm contexts get their own Date; give it the same clock.
  const vm = require('node:vm');
  const inContext = `(function (now) { ${makeDate.toString()}; globalThis.Date = makeDate(Date, now); })`;
  const createContext = vm.createContext;
  const fix = (context) => {
    try {
      vm.runInContext(inContext, context)(vnow);
    } catch { /* a context that forbids code generation keeps real time */ }
    return context;
  };
  vm.createContext = function (object, options) {
    if (object !== undefined && vm.isContext(object)) return createContext.call(vm, object, options);
    return fix(createContext.call(vm, object, options));
  };
  vm.runInNewContext = function (code, object, options) {
    const opts = typeof options === 'string' ? { filename: options } : options;
    return vm.runInContext(code, vm.createContext(object, opts), opts);
  };
  vm.Script.prototype.runInNewContext = function (object, options) {
    return this.runInContext(vm.createContext(object, options), options);
  };
}

// The monotonic clock is left real for native code; JavaScript sees it jump too.
function patchMonotonic() {
  const offset0 = readOffset();
  const delta = () => readOffset() - offset0;
  performance.now = () => perfNow() + delta();
  const origin = performance.timeOrigin + (layer === 'js' ? offset0 : 0);
  Object.defineProperty(performance, 'timeOrigin', { get: () => origin, configurable: true });

  const bigint = () => nativeHrtimeBig() + BigInt(delta()) * 1000000n;
  const hrtime = function hrtime(since) {
    const [s, ns] = nativeHrtime();
    const d = delta();
    let seconds = s + Math.floor(d / 1000);
    let nanos = ns + (((d % 1000) + 1000) % 1000) * 1e6;
    if (nanos >= 1e9) { seconds += 1; nanos -= 1e9; }
    if (since === undefined) return [seconds, nanos];
    if (!Array.isArray(since) || since.length !== 2) return nativeHrtime(since); // same error as Node
    seconds -= since[0];
    nanos -= since[1];
    if (nanos < 0) { seconds -= 1; nanos += 1e9; }
    return [seconds, nanos];
  };
  hrtime.bigint = bigint;
  process.hrtime = hrtime;
}

// ---- the timer heap ------------------------------------------------------

const heap = [];
let refed = 0; // ref'd timers in the heap
let sequence = 0;
let lastId = 0;
const byId = new Map();
let keepAlive = null;
let running = null; // the timer whose callback is running

const before = (a, b) => a.due < b.due || (a.due === b.due && a.seq < b.seq);

function sift(i) {
  const t = heap[i];
  while (i > 0) {
    const up = (i - 1) >> 1;
    if (!before(t, heap[up])) break;
    heap[i] = heap[up];
    heap[i].index = i;
    i = up;
  }
  for (;;) {
    let down = i * 2 + 1;
    if (down >= heap.length) break;
    if (down + 1 < heap.length && before(heap[down + 1], heap[down])) down += 1;
    if (!before(heap[down], t)) break;
    heap[i] = heap[down];
    heap[i].index = i;
    i = down;
  }
  heap[i] = t;
  t.index = i;
}

function push(timer) {
  timer.seq = ++sequence;
  timer.index = heap.length;
  heap.push(timer);
  if (timer.refed) refed += 1;
  sift(timer.index);
}

function remove(timer) {
  const i = timer.index;
  if (i < 0) return;
  timer.index = -1;
  if (timer.refed) refed -= 1;
  const last = heap.pop();
  if (last !== timer) {
    heap[i] = last;
    last.index = i;
    sift(i);
  }
}

// During an advance the native timers are off, so this keeps the process alive
// exactly when a ref'd virtual timer would.
function keep() {
  if (advancing && refed > 0) {
    keepAlive ??= nativeSetInterval(() => {}, TIMEOUT_MAX);
  } else if (keepAlive) {
    nativeClearTimeout(keepAlive);
    keepAlive = null;
  }
}

function disarm(timer) {
  if (timer.native) nativeClearTimeout(timer.native);
  timer.native = null;
}

// Between advances one native timer carries each virtual one, so ordering,
// ref/unref and keeping the process alive are exactly Node's.
function arm(timer, wait) {
  if (advancing) {
    if (!keepAlive) keep();
    return;
  }
  if (timer.repeat && wait === timer.delay) {
    timer.native = nativeSetInterval(onNative, wait, timer);
  } else {
    timer.native = nativeSetTimeout(onFirst, Math.min(Math.max(wait, 1), TIMEOUT_MAX), timer);
  }
  if (!timer.refed) timer.native.unref();
}

function onFirst(timer) {
  timer.native = null;
  if (timer.repeat && !timer.dead && !advancing) {
    timer.native = nativeSetInterval(onNative, timer.delay, timer);
    if (!timer.refed) timer.native.unref();
  }
  onNative(timer);
}

function onNative(timer) {
  if (timer.dead || advancing) return;
  remove(timer);
  if (timer.repeat) {
    timer.due = vnow() + timer.delay;
    push(timer);
  }
  invoke(timer, () => {});
}

function invoke(timer, after) {
  const parent = running;
  running = timer;
  timer.firing = true;
  try {
    Reflect.apply(timer.fn, timer, timer.args);
  } finally {
    running = parent;
    timer.firing = false;
    after();
    if (!timer.repeat && timer.index < 0) done(timer);
  }
}

function done(timer) {
  timer.dead = true;
  if (timer.id) byId.delete(timer.id);
}

function clear(timer) {
  remove(timer);
  disarm(timer);
  done(timer);
  if (keepAlive && refed === 0) keep();
}

class Timeout {
  constructor(fn, delay, args, repeat, name, pkg) {
    this.fn = fn;
    this.delay = delay;
    this.args = args;
    this.repeat = repeat;
    this.name = name;
    this.pkg = pkg;
    this.due = 0;
    this.seq = 0;
    this.index = -1;
    this.refed = true;
    this.dead = false;
    this.firing = false;
    this.native = null;
    this.id = 0;
  }

  ref() {
    if (!this.refed) {
      this.refed = true;
      if (this.index >= 0) refed += 1;
      this.native?.ref();
      if (advancing) keep();
    }
    return this;
  }

  unref() {
    if (this.refed) {
      this.refed = false;
      if (this.index >= 0) refed -= 1;
      this.native?.unref();
      if (advancing) keep();
    }
    return this;
  }

  hasRef() {
    return this.refed;
  }

  refresh() {
    if (this.dead && !this.firing) return this;
    this.dead = false;
    remove(this);
    disarm(this);
    this.due = vnow() + this.delay;
    push(this);
    arm(this, this.delay);
    return this;
  }

  close() {
    clear(this);
    return this;
  }

  [Symbol.toPrimitive]() {
    if (!this.id) {
      this.id = ++lastId + 1_000_000;
      if (!this.dead) byId.set(this.id, this);
    }
    return this.id;
  }

  [Symbol.dispose ?? Symbol.for('nodejs.dispose')]() {
    clear(this);
  }
}

// ---- who created a timer -------------------------------------------------

function callSites(below) {
  const had = Object.prototype.hasOwnProperty.call(Error, 'prepareStackTrace');
  const prepare = Error.prepareStackTrace;
  const limit = Error.stackTraceLimit;
  const holder = {};
  try {
    Error.stackTraceLimit = 14;
    Error.prepareStackTrace = (_, sites) => sites;
    Error.captureStackTrace(holder, below);
    const sites = holder.stack;
    return Array.isArray(sites) ? sites : [];
  } catch {
    return [];
  } finally {
    try {
      Error.stackTraceLimit = limit;
      if (had) Error.prepareStackTrace = prepare;
      else delete Error.prepareStackTrace;
    } catch { /* frozen intrinsics */ }
  }
}

const shortNames = new Map();

function classify(file) {
  let known = shortNames.get(file);
  if (known !== undefined) return known;
  let name = file;
  try {
    if (name.startsWith('file:')) name = fileURLToPath(name);
  } catch { /* keep as is */ }
  if (name.startsWith('node:') || name.startsWith(SRC_DIR) || !path.isAbsolute(name)) known = null;
  else {
    const at = name.lastIndexOf('/node_modules/');
    if (at >= 0) {
      const parts = name.slice(at + 14).split('/');
      known = { pkg: parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0] };
    } else known = { file: path.relative(root, name) };
  }
  shortNames.set(file, known);
  return known;
}

function describe(sites) {
  let pkg = null;
  for (const site of sites) {
    const file = site.getFileName();
    if (!file) continue;
    const known = classify(file);
    if (!known) continue;
    if (known.pkg) pkg ??= known.pkg;
    else {
      const at = `${known.file}:${site.getLineNumber()}`;
      return { name: pkg ? `${at} (${pkg})` : at, pkg };
    }
  }
  // A library re-arming its own timer keeps the name it got from your code.
  if (running && (!pkg || running.pkg === pkg)) return { name: running.name, pkg: running.pkg };
  return { name: pkg ?? 'timer', pkg };
}

// ---- the timer functions -------------------------------------------------

function coerce(delay) {
  let ms = Number(delay);
  if (ms >= 1 && ms <= TIMEOUT_MAX) return Math.trunc(ms);
  if (ms > TIMEOUT_MAX) {
    process.emitWarning(`${ms} does not fit into a 32-bit signed integer.\nTimeout duration was set to 1.`, 'TimeoutOverflowWarning');
  }
  return 1;
}

function create(fn, delay, args, repeat, sites) {
  const { name, pkg } = describe(sites);
  const ms = coerce(delay ?? 1);
  const timer = new Timeout(fn, ms, args, repeat, name, pkg);
  timer.due = vnow() + (advancing ? paced(name, ms) : ms);
  push(timer);
  arm(timer, ms);
  return timer;
}

// Node's own modules keep real timers: their timeouts guard real sockets.
const fromNode = (sites) => sites[0]?.getFileName()?.startsWith('node:') === true;

function setTimeoutV(callback, delay, ...args) {
  if (typeof callback !== 'function') return nativeSetTimeout(callback, delay); // Node's own error
  const sites = callSites(setTimeoutV);
  if (fromNode(sites)) return nativeSetTimeout(callback, delay, ...args);
  return create(callback, delay, args, false, sites);
}

function setIntervalV(callback, delay, ...args) {
  if (typeof callback !== 'function') return nativeSetInterval(callback, delay);
  const sites = callSites(setIntervalV);
  if (fromNode(sites)) return nativeSetInterval(callback, delay, ...args);
  return create(callback, delay, args, true, sites);
}

function clearTimeoutV(timer) {
  if (timer instanceof Timeout) return clear(timer);
  if ((typeof timer === 'number' || typeof timer === 'string') && byId.has(Number(timer))) return clear(byId.get(Number(timer)));
  nativeClearTimeout(timer);
}

function clearIntervalV(timer) {
  clearTimeoutV(timer);
}

function abortError(signal) {
  const error = new Error('The operation was aborted', { cause: signal.reason });
  error.name = 'AbortError';
  error.code = 'ABORT_ERR';
  return error;
}

function sleep(delay, value, options = {}) {
  const { signal, ref = true } = options;
  if (signal?.aborted) return Promise.reject(abortError(signal));
  const sites = callSites(sleep);
  return new Promise((resolve, reject) => {
    let timer = null;
    const onAbort = () => {
      clear(timer);
      reject(abortError(signal));
    };
    timer = create(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(value);
    }, delay, [], false, sites);
    if (!ref) timer.unref();
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function* every(delay, value, options = {}) {
  const { signal, ref = true } = options;
  if (signal?.aborted) throw abortError(signal);
  let pending = 0;
  let wake = null;
  const timer = create(() => {
    pending += 1;
    wake?.();
  }, delay, [], true, callSites(every));
  if (!ref) timer.unref();
  const onAbort = () => wake?.();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    for (;;) {
      if (!pending && !signal?.aborted) await new Promise((resolve) => { wake = resolve; });
      if (signal?.aborted) throw abortError(signal);
      for (; pending > 0; pending -= 1) yield value;
    }
  } finally {
    clear(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

function patchTimers() {
  setTimeoutV[util.promisify.custom] = sleep;
  setIntervalV[util.promisify.custom] = every;
  const set = { setTimeout: setTimeoutV, setInterval: setIntervalV, clearTimeout: clearTimeoutV, clearInterval: clearIntervalV };
  for (const [name, fn] of Object.entries(set)) {
    globalThis[name] = fn;
    timers[name] = fn;
  }
  timerPromises.setTimeout = sleep;
  timerPromises.setInterval = every;
  if (timerPromises.scheduler) timerPromises.scheduler.wait = (delay, options) => sleep(delay, undefined, options);
  patchAbortTimeout();
  syncBuiltinESMExports();
}

// AbortSignal.timeout uses a timer inside Node, which would stay on real time:
// a job sleeping on it would never wake during an advance. It also keeps the
// real one, so a request that hangs is still given up as the app intends.
function patchAbortTimeout() {
  const real = globalThis.AbortSignal?.timeout;
  if (typeof real !== 'function') return;
  AbortSignal.timeout = function timeout(delay) {
    if (!Number.isInteger(delay) || delay < 0 || delay > TIMEOUT_MAX) return real.call(AbortSignal, delay);
    const controller = new AbortController();
    const outer = real.call(AbortSignal, delay);
    outer.addEventListener('abort', () => controller.abort(outer.reason), { once: true });
    setTimeoutV(() => controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), delay).unref();
    return controller.signal;
  };
}

// ---- the timeline --------------------------------------------------------

const stats = new Map(); // name -> runs in a row that did nothing
const counts = new Map(); // name -> totals of this advance
const warned = new Set();
let current = null; // the run that output and errors belong to
let looseLines = 0;
let outputPatched = false;
let printing = false;
let captureLines = true;

function emit(event) {
  send({ t: 'event', event: { vt: vnow(), ...event } });
}

function output(chunk) {
  if (!advancing) return;
  if (current) current.did = true;
  if (!captureLines) return;
  const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
  for (const raw of text.split('\n')) {
    // eslint-disable-next-line no-control-regex
    const line = raw.replace(/\x1b\[[0-9;]*m/g, '').trimEnd().slice(0, 300);
    if (!line) continue;
    if (current) {
      if (current.lines.length < 20) current.lines.push(line);
    } else if (looseLines++ < 500) emit({ kind: 'log', detail: line });
  }
}

function patchOutput() {
  if (outputPatched) return;
  outputPatched = true;
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write;
    stream.write = function (chunk, ...rest) {
      try {
        if (!printing) output(chunk);
      } catch { /* never break the app */ }
      printing = true;
      try {
        return write.call(this, chunk, ...rest);
      } finally {
        printing = false;
      }
    };
  }
  // Loggers such as pino write straight to the descriptor.
  for (const name of ['writeSync', 'write']) {
    const original = fs[name];
    fs[name] = function (target, chunk, ...rest) {
      if ((target === 1 || target === 2) && !printing) {
        try {
          output(chunk);
        } catch { /* never break the app */ }
      }
      return original.call(fs, target, chunk, ...rest);
    };
  }
  syncBuiltinESMExports();
}

function finishRun() {
  const run = current;
  if (!run) return;
  current = null;
  let total = counts.get(run.name);
  if (!total) counts.set(run.name, (total = { name: run.name, runs: 0, did: 0, first: run.vt, last: run.vt, sent: 0, silent: 0, tail: [] }));
  total.runs += 1;
  total.last = run.vt;
  if (!run.did) {
    stats.set(run.name, (stats.get(run.name) ?? 0) + 1);
    return;
  }
  stats.set(run.name, 0);
  total.did += 1;
  const event = { vt: run.vt, kind: 'timer', name: run.name, lines: run.lines, failed: run.failed };
  const loud = run.lines.length || run.failed;
  if (loud ? total.sent < MAX_ROWS : total.silent < MAX_SILENT_ROWS) {
    if (loud) total.sent += 1;
    else total.silent += 1;
    send({ t: 'event', event });
  } else if (loud) {
    total.tail.push(event);
    if (total.tail.length > 3) total.tail.shift();
  }
}

function flush() {
  finishRun();
  if (!counts.size) return;
  const list = [...counts.values()];
  counts.clear();
  for (const total of list) for (const event of total.tail) send({ t: 'event', event });
  send({ t: 'counts', counts: list.map(({ name, runs, did, first, last }) => ({ name, runs, didSomething: did, first, last })) });
}

function recordError(error) {
  const detail = String(error?.stack ?? error).split('\n').slice(0, 3).join(' | ').slice(0, 500);
  if (current) {
    current.did = true;
    current.failed = true;
  }
  emit({ kind: 'error', name: current?.name ?? running?.name, detail });
}

// ---- one step window -----------------------------------------------------

let win = null;

// A sub-second chain that keeps doing nothing is run once per virtual second.
function paced(name, delay) {
  if (delay >= 1000 || (stats.get(name) ?? 0) < 1000) return delay;
  if (!warned.has(name)) {
    warned.add(name);
    emit({ kind: 'warn', summary: true, name, detail: `${name} repeats every ${delay} ms without doing anything; now run once per virtual second, so it ran fewer times than it would have` });
  }
  return 1000;
}

function fire(timer) {
  finishRun();
  current = { name: timer.name, vt: vnow(), did: false, failed: false, lines: [] };
  remove(timer);
  const period = timer.repeat ? paced(timer.name, timer.delay) : 0;
  invoke(timer, () => {
    // A cleared interval is dead; a refreshed one is already back in the heap.
    if (timer.repeat && !timer.dead && timer.index < 0) {
      timer.due += period;
      push(timer);
    }
  });
}

function endWindow(reason) {
  const w = win;
  if (!w) return;
  win = null;
  if (reason !== 'outside') finishRun();
  keep();
  w.reply({ fired: w.fired, reason, nextDue: heap[0]?.due ?? null });
}

function step() {
  const w = win;
  if (!w) return;
  if (!advancing) return endWindow('stopped');
  const timer = heap[0];
  if (!timer || timer.due > w.limit) return endWindow('limit');
  if (w.fired >= w.max) return endWindow('max');
  if (w.fired && perfNow() - w.started > w.slice) return endWindow('slice');
  setNow(timer.due);
  // Writes from JavaScript to managed Postgres wait for the clock by themselves.
  // A native driver writes behind our back, so tell Postgres before its job runs.
  if (w.push && activity.usesNative() && timer.due > w.pushedUpTo && (stats.get(timer.name) ?? 0) < 3) return endWindow('push');
  activity.mark();
  w.fired += 1;
  try {
    fire(timer);
  } finally {
    // Runs after the callback's microtasks, next ticks and immediates (some
    // clients batch their writes there), even if it threw.
    nativeSetImmediate(nativeSetImmediate, afterStep);
  }
}

function afterStep() {
  const w = win;
  if (!w) return;
  if (keepAlive && refed === 0) keep();
  if (!activity.startedOutside()) return step();
  if (current) current.did = true;
  if (activity.needsOthers()) return endWindow('outside');
  settleHere(w, perfNow(), 0);
}

// Work that only involves this thread and outside services (a database, a file)
// is waited for here, without a round trip to the controller.
function settleHere(w, since, turns) {
  if (win !== w) return;
  if (activity.needsOthers()) return endWindow('outside');
  const quiet = activity.idle() ? turns + 1 : 0;
  if (quiet >= 3) return step();
  const waited = perfNow() - since;
  if (waited > 100) return endWindow('outside');
  if (waited > 20) nativeSetTimeout(settleHere, 1, w, since, quiet);
  else nativeSetImmediate(settleHere, w, since, quiet);
}

function runWindow(message, reply) {
  finishRun();
  activity.setPeers(message.peers ?? []);
  activity.setCompany(Boolean(message.company));
  calibrate();
  win = {
    limit: message.limit,
    max: message.max,
    slice: message.slice,
    push: message.push,
    pushedUpTo: message.pushedUpTo ?? 0,
    fired: 0,
    started: perfNow(),
    reply,
  };
  nativeSetImmediate(step);
}

// ---- entering and leaving an advance -------------------------------------

function enterAdvance(options) {
  if (advancing) return;
  advancing = true;
  captureLines = options?.captureLines !== false;
  looseLines = 0;
  warned.clear();
  patchOutput();
  for (const timer of heap) disarm(timer);
  activity.begin();
  keep();
}

function leaveAdvance() {
  if (!advancing) return;
  win = null;
  flush();
  advancing = false;
  activity.end();
  keep();
  const now = vnow();
  for (const timer of [...heap].sort((a, b) => (before(a, b) ? -1 : 1))) arm(timer, Math.max(1, timer.due - now));
}

function install(options) {
  clockFile = options.clockPath;
  fd = openSync(clockFile, 'r');
  layer = options.layer;
  send = options.send;
  root = options.root ?? root;
  if (layer === 'js') patchDate();
  patchMonotonic();
  if (options.timers) patchTimers();
}

module.exports = {
  install,
  enterAdvance,
  leaveAdvance,
  runWindow,
  stepBlocks: () => endWindow('outside'),
  flush,
  recordError,
  emit,
  vnow,
  readOffset,
  now: () => new Date().getTime(),
  nextDue: () => heap[0]?.due ?? null,
  isAdvancing: () => advancing,
  job: () => current?.name ?? null,
  windowFired: () => win?.fired ?? 0,
  layer: () => layer,
};
