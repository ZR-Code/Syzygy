'use strict';
// Tracks the outside work this thread has started, so an advance can wait for it
// ("settled") before time moves again. Nothing here changes what the app does.

const net = require('node:net');
const asyncHooks = require('node:async_hooks');
const childProcess = require('node:child_process');
const workerThreads = require('node:worker_threads');
const { syncBuiltinESMExports } = require('node:module');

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
const DB_PORTS = new Set([5432, 3306, 27017, 6379]);
const REQUESTS = /^(FSReqCallback|FSReqPromise|GetAddrInfoReqWrap|GetNameInfoReqWrap|QueryWrap|TCPConnectWrap|PipeConnectWrap|ConnectWrap|WriteWrap|ShutdownWrap|FileHandleCloseReq|SendWrap)$/;
const NOT_OUTSIDE = new Set(['PROMISE', 'Timeout', 'Immediate', 'TickObject', 'Microtask', 'TIMERWRAP']);
const LOOPBACK = /^(localhost|127\.|::1|::ffff:127\.|0\.0\.0\.0|::$)/;

const sockets = new Set();
const servers = new Set();
const children = new Set();
const threadPool = new Set();
const dbPorts = new Set();
const notes = [];

let lastActivity = realNow();
let advancing = false;
let native = false;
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
        this[kLast] = undefined;
        this[kOneWay] = false;
        if (!this[kLocalPipe]) sockets.add(this);
        if (DB_PORTS.has(port)) dbPorts.add(port);
        // The first request follows the connect a moment later.
        this.once('connect', touch);
        this.once('secureConnect', touch);
        started(toPeer(port, typeof host === 'string' ? host : undefined));
      }
    } catch { /* never break the app */ }
    return connect.apply(this, args);
  };

  const onWrite = (socket) => {
    try {
      if (!tracked(socket)) return;
      sockets.add(socket);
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
        this[kLast] = chunk === null ? 'end' : 'r';
        this[kAt] = realNow();
        touch();
      }
    } catch { /* never break the app */ }
    return push.call(this, chunk, ...rest);
  };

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
    native = true;
    return dlopen.apply(this, args);
  };
  syncBuiltinESMExports();
}

const hook = asyncHooks.createHook({
  init(id, type) {
    if (NOT_OUTSIDE.has(type)) return;
    // Crypto and other thread-pool jobs are not listed by getActiveResourcesInfo.
    if (type.endsWith('REQUEST')) threadPool.add(id);
    started(type === 'WORKER' || type === 'PROCESSWRAP');
  },
  before(id) {
    if (threadPool.size) threadPool.delete(id);
  },
  destroy(id) {
    if (threadPool.size) threadPool.delete(id);
  },
});

function begin() {
  advancing = true;
  children.clear();
  notes.length = 0;
  threadPool.clear();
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

function waitingSockets() {
  const list = [];
  const now = realNow();
  for (const s of sockets) {
    if (s.destroyed) {
      sockets.delete(s);
      continue;
    }
    if (s.connecting || s[kOneWay]) continue;
    const waiting = s[kClient] ? s[kLast] === 'w' && !s.readableEnded : s[kLast] === 'r' && !s.writableEnded;
    if (!waiting) continue;
    if (now - s[kAt] > ONE_WAY_AFTER) {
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
  const immediates = process.getActiveResourcesInfo().filter((t) => t === 'Immediate').length;
  const list = busy();
  if (immediates) list.push('setImmediate');
  const cpu = process.cpuUsage();
  return {
    busy: list,
    waiting,
    quiet: realNow() - lastActivity,
    native,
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
    busy().length === 0 &&
    runningChildren().length === 0 &&
    (!native || realNow() - lastActivity >= 25)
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
