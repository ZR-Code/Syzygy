'use strict';
// Tracks the outside work this thread has started, so an advance can wait for it
// ("settled") before time moves again. Nothing here changes what the app does.

const net = require('node:net');
const asyncHooks = require('node:async_hooks');
const childProcess = require('node:child_process');
const diagnostics = require('node:diagnostics_channel');
const workerThreads = require('node:worker_threads');
const { syncBuiltinESMExports } = require('node:module');
const addons = require('./addons.cjs');

const kClient = Symbol('syzygy.client');
const kLast = Symbol('syzygy.last');
const kAt = Symbol('syzygy.at');
const kOneWay = Symbol('syzygy.oneWay');
const kPort = Symbol('syzygy.port');
const kIgnore = Symbol('syzygy.ignore');
const kLocalPipe = Symbol('syzygy.localPipe');

const realNow = performance.now.bind(performance);
const ONE_WAY_AFTER = 2000;
const STUCK_AFTER = 5000;
const ADDON_QUIET = 25; // also in the controller
const DB_PORTS = new Set([5432, 3306, 27017, 6379]);
const REQUESTS = /^(FSReqCallback|FSReqPromise|GetAddrInfoReqWrap|GetNameInfoReqWrap|QueryWrap|TCPConnectWrap|PipeConnectWrap|ConnectWrap|WriteWrap|ShutdownWrap|FileHandleCloseReq|SendWrap)$/;
const NOT_OUTSIDE = new Set(['PROMISE', 'Timeout', 'Immediate', 'TickObject', 'Microtask', 'TIMERWRAP']);
const LOOPBACK = /^(localhost|127\.|::1|::ffff:127\.|0\.0\.0\.0|::$)/;

const sockets = new Set();
const servers = new Set();
const children = new Set();
const threadPool = new Set();
const addonWork = new Map(); // async work a native addon started -> when
const dbPorts = new Set();
const requests = new Map(); // fetch requests whose response has not ended
const notes = [];

let lastActivity = realNow();
let advancing = false;
let native = false; // some addon is loaded, which may talk to a database itself
let blind = false; // one that cannot be watched: always assume it may be working
let addonCalled = false; // one was called and may be working where we cannot see it
let inAddon = 0;
let covered = 0; // async work started from inside addon calls, ever
let addonIdle = 0; // quiet seen since the last activity
let addonSeen = 0; // when we last looked
let nativeQueries = 0;
let nativeDatabase = null;
// What the timer callback that just ran started.
let outside = false;
let needsOthers = false;
let peers = new Set();
let stuck = { key: '', since: 0 };
// Holds a write back until something is ready (Postgres being told the time).
let gate = () => null;

function touch() {
  lastActivity = realNow();
}

function started(others) {
  outside = true;
  if (others) needsOthers = true;
  touch();
}

// Unix sockets are mostly tools talking to their own helpers (tsx, dev servers),
// with no request and reply to wait for. Only database sockets are tracked; the
// rest just count as recent activity.
const DB_PIPE = /\.s\.PGSQL\.(\d+)|mysql|redis|mongo/i;

function tracked(socket) {
  if (socket[kIgnore] || !(socket[kClient] || socket.server)) return false;
  if (!socket[kClient]) socket[kLocalPipe] ??= typeof socket.server.address?.() === 'string';
  if (socket[kLocalPipe]) {
    touch();
    return false;
  }
  return true;
}

function toPeer(port, host) {
  return peers.has(port) && (!host || LOOPBACK.test(host));
}

function install() {
  const proto = net.Socket.prototype;
  const connect = proto.connect;
  proto.connect = function syzygyConnect(...args) {
    try {
      if (!this[kIgnore]) {
        let a = args[0];
        if (Array.isArray(a)) a = a[0];
        const pipe = typeof a === 'object' && a ? a.path : typeof a === 'string' && !(Number(a) >= 0) ? a : undefined;
        const database = pipe ? DB_PIPE.exec(String(pipe)) : null;
        const port = pipe ? Number(database?.[1]) || 0 : Number(typeof a === 'object' && a ? a.port : a) || 0;
        const host = typeof a === 'object' && a ? a.host : args[1];
        this[kLocalPipe] = Boolean(pipe) && !database;
        this[kClient] = true;
        this[kPort] = port;
        // Waiting from the start: with SMTP or MySQL the server speaks first.
        this[kLast] = 'connect';
        this[kAt] = realNow();
        this[kOneWay] = false;
        if (!this[kLocalPipe]) sockets.add(this);
        if (DB_PORTS.has(port)) dbPorts.add(port);
        // The first request follows the connect a moment later.
        const connected = () => {
          this[kAt] = realNow();
          touch();
        };
        this.once('connect', connected);
        this.once('secureConnect', connected);
        started(toPeer(port, typeof host === 'string' ? host : undefined));
      }
    } catch { /* never break the app */ }
    return connect.apply(this, args);
  };

  const onWrite = (socket) => {
    try {
      if (!tracked(socket)) return;
      sockets.add(socket);
      // It answered after all, or speaks for the first time: not one-way.
      if (!socket[kClient] || socket[kLast] === 'connect') socket[kOneWay] = false;
      socket[kLast] = 'w';
      socket[kAt] = realNow();
      if (socket[kClient]) started(toPeer(socket.remotePort ?? socket[kPort], socket.remoteAddress));
      else touch();
    } catch { /* never break the app */ }
  };
  const wrap = (original) => function syzygyWrite(...args) {
    onWrite(this);
    let ready = null;
    try {
      if (this[kClient]) ready = gate(this.remotePort ?? this[kPort]);
    } catch { /* never break the app */ }
    if (!ready) return original.apply(this, args);
    ready.then(() => original.apply(this, args));
  };
  proto._write = wrap(proto._write);
  proto._writev = wrap(proto._writev);
  const push = proto.push;
  proto.push = function syzygyPush(chunk, ...rest) {
    try {
      if (tracked(this)) {
        sockets.add(this);
        if (this[kClient]) this[kOneWay] = false;
        this[kLast] = chunk === null ? 'end' : 'r';
        this[kAt] = realNow();
        touch();
      }
    } catch { /* never break the app */ }
    return push.call(this, chunk, ...rest);
  };

  // fetch on a reused connection writes its request a turn or two later, so the
  // call itself counts as the start of outside work.
  const fetch = globalThis.fetch;
  if (typeof fetch === 'function') {
    globalThis.fetch = function syzygyFetch(input, init) {
      if (advancing) {
        let others = false;
        try {
          const url = new URL(typeof input === 'string' ? input : input?.url ?? String(input));
          others = toPeer(Number(url.port), url.hostname.replace(/^\[|\]$/g, ''));
        } catch { /* fetch reports a bad address itself */ }
        started(others);
      }
      return fetch.apply(this, arguments);
    };
  }

  // A streamed response has not ended just because its first bytes arrived.
  diagnostics.subscribe('undici:request:create', ({ request }) => {
    try {
      const url = new URL(String(request.origin));
      requests.set(request, {
        remote: Number(url.port) || (url.protocol === 'https:' ? 443 : 80),
        loopback: LOOPBACK.test(url.hostname.replace(/^\[|\]$/g, '')),
        at: realNow(),
      });
    } catch { /* never break the app */ }
  });
  const heard = ({ request }) => {
    const open = requests.get(request);
    if (open) open.at = realNow();
    touch();
  };
  const over = ({ request }) => {
    if (requests.delete(request)) touch();
  };
  diagnostics.subscribe('undici:request:headers', heard);
  diagnostics.subscribe('undici:request:trailers', over);
  diagnostics.subscribe('undici:request:error', over);

  const listen = net.Server.prototype.listen;
  net.Server.prototype.listen = function syzygyListen(...args) {
    servers.add(this);
    return listen.apply(this, args);
  };

  const spawn = childProcess.ChildProcess?.prototype.spawn;
  if (spawn) {
    childProcess.ChildProcess.prototype.spawn = function syzygySpawn(...args) {
      const result = spawn.apply(this, args);
      try {
        if (advancing) {
          children.add({ child: this, at: realNow(), unrefed: false });
          started(true);
        }
      } catch { /* never break the app */ }
      return result;
    };
    const unref = childProcess.ChildProcess.prototype.unref;
    childProcess.ChildProcess.prototype.unref = function syzygyUnref(...args) {
      for (const c of children) if (c.child === this) c.unrefed = true;
      return unref.apply(this, args);
    };
  }

  // Messages to another thread or process mean someone else has to get a turn.
  const wrapSend = (owner, name) => {
    const original = owner?.[name];
    if (typeof original !== 'function') return;
    owner[name] = function syzygySend(...args) {
      if (advancing) started(true);
      return original.apply(this, args);
    };
  };
  wrapSend(workerThreads.MessagePort?.prototype, 'postMessage');
  wrapSend(workerThreads.Worker?.prototype, 'postMessage');
  wrapSend(childProcess.ChildProcess?.prototype, 'send');
  if (process.send) wrapSend(process, 'send');

  const dlopen = process.dlopen;
  process.dlopen = function syzygyDlopen(...args) {
    const result = dlopen.apply(this, args);
    try {
      const file = String(args[1]);
      const pkg = addons.packagePath(file);
      if (!addons.NO_SERVER.test(pkg)) native = true;
      const database = /query_engine|sqlite|libsql|duckdb/i.exec(file);
      if (database) nativeDatabase = database[0] === 'query_engine' ? 'Prisma engine' : database[0];
      // sqlite3 reports its queries to async_hooks; better-sqlite3 is synchronous.
      if (database?.[0] === 'query_engine') {
        if (!trackEngine(args[0])) blind = true;
      } else if (!/(better_sqlite3|node_sqlite3)[^\\/]*\.node$/.test(file) && !addons.PURE.test(pkg)) {
        if (!addons.watch(args[0], { call: addonCall, hidden: () => { blind = true; } })) blind = true;
      }
    } catch {
      native = true;
      blind = true;
    }
    return result;
  };
  syncBuiltinESMExports();
}

// A call that started async work Node knows about is followed until that work
// is done. Any other call may have left something running out of sight, and is
// given a moment of quiet.
function addonCall(run) {
  const before = covered;
  inAddon += 1;
  try {
    return run();
  } finally {
    inAddon -= 1;
    if (covered === before) {
      addonCalled = true;
      if (advancing) started(false);
      else touch();
    }
  }
}

// Has any addon had time to finish what it may be doing? Only time we saw pass
// counts: on a busy machine the whole process can be stopped for longer than the
// quiet we ask for, and then the addon's thread has not run either.
function addonsQuiet() {
  if (!blind && !addonCalled) return true;
  const now = realNow();
  addonIdle = lastActivity >= addonSeen ? 0 : addonIdle + Math.min(now - addonSeen, 10);
  addonSeen = now;
  if (addonIdle < ADDON_QUIET) return false;
  addonCalled = false;
  return true;
}

// Prisma's library engine answers from its own threads, which nothing in Node
// lists. Its methods return promises, so count those instead of waiting longer.
function trackEngine(module) {
  const exported = module.exports;
  const Engine = exported?.QueryEngine;
  if (typeof Engine !== 'function') return false;
  class Tracked extends Engine {}
  const done = () => {
    nativeQueries -= 1;
    touch();
  };
  for (const name of Object.getOwnPropertyNames(Engine.prototype)) {
    const method = Object.getOwnPropertyDescriptor(Engine.prototype, name).value;
    if (name === 'constructor' || typeof method !== 'function') continue;
    Object.defineProperty(Tracked.prototype, name, {
      configurable: true,
      writable: true,
      value(...args) {
        const result = method.apply(this, args);
        if (typeof result?.then !== 'function') return result;
        nativeQueries += 1;
        if (advancing) started(false);
        return result.then(
          (value) => {
            done();
            return value;
          },
          (error) => {
            done();
            throw error;
          },
        );
      },
    });
  }
  const properties = Object.getOwnPropertyDescriptors(exported);
  properties.QueryEngine = { value: Tracked, enumerable: true, writable: true, configurable: true };
  module.exports = Object.create(Object.getPrototypeOf(exported), properties);
  return true;
}

const hook = asyncHooks.createHook({
  init(id, type) {
    if (NOT_OUTSIDE.has(type)) return;
    // Node's own types are in capitals; an addon names its work otherwise.
    if (inAddon && !/^[A-Z0-9_]+$/.test(type)) {
      addonWork.set(id, realNow());
      covered += 1;
    }
    // Crypto and other thread-pool jobs are not listed by getActiveResourcesInfo.
    if (type.endsWith('REQUEST') || type.startsWith('sqlite3.')) threadPool.add(id);
    started(type === 'WORKER' || type === 'PROCESSWRAP');
  },
  before(id) {
    if (threadPool.size) threadPool.delete(id);
    if (addonWork.size) addonWork.delete(id);
  },
  destroy(id) {
    if (threadPool.size) threadPool.delete(id);
    if (addonWork.size) addonWork.delete(id);
  },
});

function begin() {
  advancing = true;
  children.clear();
  notes.length = 0;
  threadPool.clear();
  addonWork.clear();
  hook.enable();
}

function end() {
  advancing = false;
  hook.disable();
}

// Forget what earlier callbacks did, before the next one runs.
function mark() {
  outside = false;
  needsOthers = false;
}

function openRequests() {
  const list = [];
  const now = realNow();
  for (const [request, open] of requests) {
    if (advancing && now - open.at > ONE_WAY_AFTER) {
      requests.delete(request); // an event stream, or a body nobody reads
      notes.push(`a response from port ${open.remote} did not end for ${ONE_WAY_AFTER / 1000} s; no longer waiting for it`);
    } else list.push(open);
  }
  return list;
}

function waitingSockets() {
  const list = [];
  const now = realNow();
  for (const s of sockets) {
    if (s.destroyed) {
      sockets.delete(s);
      continue;
    }
    if (s.connecting || s[kOneWay]) continue;
    const waiting = s[kClient] ? (s[kLast] === 'w' || s[kLast] === 'connect') && !s.readableEnded : s[kLast] === 'r' && !s.writableEnded;
    if (!waiting) continue;
    if (advancing && now - s[kAt] > ONE_WAY_AFTER) {
      s[kOneWay] = true;
      notes.push(`a connection ${s[kClient] ? `to port ${s.remotePort ?? s[kPort] ?? '?'}` : 'from a caller'} got no answer for ${ONE_WAY_AFTER / 1000} s; no longer waiting for it`);
      continue;
    }
    list.push(s);
  }
  return list;
}

// Work in flight that is not a socket waiting for its reply.
function busy() {
  const list = [];
  for (const type of process.getActiveResourcesInfo()) if (REQUESTS.test(type)) list.push(type);
  if (threadPool.size) list.push('thread-pool work');
  if (nativeQueries) list.push('a database query');
  if (addonWork.size) {
    const now = realNow();
    // A listener that stays open is not work in progress; stop waiting for it, once.
    for (const [id, at] of addonWork) if (now - at > STUCK_AFTER && now - lastActivity > STUCK_AFTER) addonWork.delete(id);
    if (addonWork.size) list.push('native addon work');
  }
  for (const s of sockets) if (s.connecting && !s.destroyed) list.push('connecting');
  if (!list.length) {
    stuck.key = '';
    return list;
  }
  const key = list.join();
  const now = realNow();
  if (key !== stuck.key || now - lastActivity < STUCK_AFTER) {
    if (key !== stuck.key) stuck = { key, since: now };
    return list;
  }
  // The same request has sat there with nothing else happening: a pipe read or a watcher.
  if (now - stuck.since > STUCK_AFTER) return [];
  return list;
}

function runningChildren() {
  const list = [];
  for (const c of children) {
    if (c.child.exitCode !== null || c.child.signalCode !== null) children.delete(c);
    else if (!c.unrefed && c.child.pid) list.push({ pid: c.child.pid, age: realNow() - c.at });
  }
  return list;
}

function listening() {
  const ports = [];
  for (const server of servers) {
    const address = server.listening ? server.address() : null;
    if (address && typeof address === 'object') ports.push(address.port);
  }
  return ports;
}

function snapshot() {
  const waiting = waitingSockets().map((s) => ({
    server: !s[kClient],
    local: s.localPort ?? 0,
    remote: s.remotePort ?? s[kPort] ?? 0,
    loopback: LOOPBACK.test(s.remoteAddress ?? ''),
  }));
  for (const open of openRequests()) waiting.push({ server: false, local: 0, remote: open.remote, loopback: open.loopback });
  const immediates = process.getActiveResourcesInfo().filter((t) => t === 'Immediate').length;
  const list = busy();
  if (immediates) list.push('setImmediate');
  const cpu = process.cpuUsage();
  const opaque = blind || addonCalled;
  const quiet = realNow() - lastActivity;
  return {
    busy: list,
    waiting,
    quiet: addonsQuiet() ? quiet : Math.min(quiet, addonIdle),
    opaque,
    nativeDatabase,
    listening: listening(),
    children: runningChildren(),
    cpu: (cpu.user + cpu.system) / 1000,
    dbPorts: [...dbPorts],
    notes: notes.splice(0),
  };
}

// For settling inside one thread, without asking the controller.
function idle() {
  return (
    waitingSockets().length === 0 &&
    openRequests().length === 0 &&
    busy().length === 0 &&
    runningChildren().length === 0 &&
    addonsQuiet()
  );
}

module.exports = {
  install,
  begin,
  end,
  mark,
  idle,
  snapshot,
  listening,
  touch,
  ignore: (socket) => { socket[kIgnore] = true; },
  startedOutside: () => outside,
  needsOthers: () => needsOthers,
  setPeers: (ports) => { peers = new Set(ports); },
  setGate: (fn) => { gate = fn; },
  usesNative: () => native,
};
