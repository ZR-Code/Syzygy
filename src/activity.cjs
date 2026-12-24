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
const kBefore = Symbol('syzygy.before'); // open before this advance began
const kStale = Symbol('syzygy.stale'); // and unanswered at that moment
const kAnswered = Symbol('syzygy.answered'); // it has replied to something we sent
const kUpgraded = Symbol('syzygy.upgraded'); // speaks WebSocket now
const kSize = Symbol('syzygy.size'); // of the last write
const kBeat = Symbol('syzygy.beat'); // size of a message seen to get no reply
const kDatabase = Symbol('syzygy.database'); // which one it talks to, if any
const kDeaf = Symbol('syzygy.deaf'); // did not answer a ping in time

const nativeSetImmediate = setImmediate;
const realNow = performance.now.bind(performance);
const ONE_WAY_AFTER = 2000;
const STUCK_AFTER = 5000;
const ADDON_QUIET = 25; // also in the controller
const DB_PORTS = new Map([[5432, 'Postgres'], [3306, 'MySQL'], [27017, 'MongoDB'], [6379, 'Redis']]);
const REQUESTS = /^(FSReqCallback|FSReqPromise|GetAddrInfoReqWrap|GetNameInfoReqWrap|QueryWrap|TCPConnectWrap|PipeConnectWrap|ConnectWrap|WriteWrap|ShutdownWrap|SendWrap|\w*Req(Wrap)?)$/; // CloseReq: a FileHandle closing
const NOT_OUTSIDE = new Set(['PROMISE', 'Timeout', 'Immediate', 'TickObject', 'Microtask', 'TIMERWRAP']);
const LOOPBACK = /^(localhost|127\.|::1|::ffff:127\.|0\.0\.0\.0|::$)/;

const sockets = new Set();
const servers = new Set();
const children = new Set();
const threadPool = new Set();
const fileJobs = new Set(); // whole reads and writes in Node 26, which does not list them
const immediates = new Set(); // the app's, not ours
let ownImmediate = false;
const addonWork = new Map(); // async work a native addon started -> when
const dbPorts = new Map(); // port -> which database
const requests = new Map(); // HTTP requests whose response has not ended
let databasePort = 0; // of managed Postgres
let company = false; // other processes or threads of the app are on the clock
const pairs = new WeakMap(); // MessagePort -> the other end of its channel
const links = new WeakMap(); // MessagePort -> the worker holding the other end
const workers = new Map(); // Worker -> { thread, owes }
const pinged = new Map(); // socket -> when we pinged another process of ours on it
let reminded = new WeakSet(); // known heartbeats already mentioned in this advance
let inHttp2 = false;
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
let compiling = 0; // promises of work Node does not list at all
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

// A worker that was started, or sent something, owes an answer until it sends
// anything back. It only matters when it cannot say for itself that it is done.
function workerRecord(worker) {
  let record = workers.get(worker);
  if (!record) {
    record = { thread: worker.threadId, owes: false };
    workers.set(worker, record);
    worker.once('exit', () => {
      workers.delete(worker);
      touch();
    });
  }
  return record;
}

function answered(record) {
  if (!record) return;
  record.owes = false;
  touch();
}

function trackWorkers() {
  const { Worker, MessagePort, MessageChannel } = workerThreads;
  process.on('worker', (worker) => {
    const record = workerRecord(worker);
    if (advancing) record.owes = true;
  });
  // Pools talk over a channel of their own, one end of which they hand over.
  const Channel = class MessageChannelSeen extends MessageChannel {
    constructor() {
      super();
      pairs.set(this.port1, this.port2);
      pairs.set(this.port2, this.port1);
    }
  };
  workerThreads.MessageChannel = Channel;
  globalThis.MessageChannel = Channel;
  const sent = (record, args) => {
    if (!record) return;
    if (advancing) record.owes = true;
    const list = Array.isArray(args[1]) ? args[1] : args[1]?.transfer;
    if (Array.isArray(list)) for (const item of list) if (pairs.has(item)) links.set(pairs.get(item), record);
  };
  const before = (proto, record) => {
    const post = proto.postMessage;
    proto.postMessage = function syzygyPost(...args) {
      if (advancing) started(true);
      try {
        sent(record(this), args);
      } catch { /* never break the app */ }
      return post.apply(this, args);
    };
  };
  before(Worker.prototype, workerRecord);
  before(MessagePort.prototype, (port) => links.get(port));
  const emit = Worker.prototype.emit;
  Worker.prototype.emit = function syzygyEmit(name, ...rest) {
    if (name === 'message') answered(workers.get(this));
    return emit.call(this, name, ...rest);
  };
  // Node hands a message to a port's listeners through this, not dispatchEvent.
  const kDispatch = Symbol.for('nodejs.internal.kHybridDispatch');
  const dispatch = MessagePort.prototype[kDispatch];
  if (typeof dispatch === 'function') {
    MessagePort.prototype[kDispatch] = function syzygyDispatch(...args) {
      if (args[1] === 'message') answered(links.get(this));
      return dispatch.apply(this, args);
    };
  }
  const receive = workerThreads.receiveMessageOnPort;
  workerThreads.receiveMessageOnPort = function syzygyReceive(port) {
    const message = receive(port);
    if (message) answered(links.get(port));
    return message;
  };
}

// A WebSocket ping, pong, close, or a message of two bytes at most (socket.io's
// heartbeat): sent as a single small frame, and nothing anyone waits for.
function heartbeat(first, size) {
  if (!Buffer.isBuffer(first) || first.length < 2) return false;
  const opcode = first[0] & 0x0f;
  const length = first[1] & 0x7f;
  if (!(first[0] & 0x80) || length > 125 || size !== 2 + (first[1] & 0x80 ? 4 : 0) + length) return false;
  return opcode >= 8 || ((opcode === 1 || opcode === 2) && length <= 2);
}

// Has every ping been answered? A peer that stays silent is not asked again.
function awaitingPong() {
  const now = realNow();
  for (const [socket, at] of pinged) {
    if (!socket.destroyed && now - at <= 100) continue;
    pinged.delete(socket);
    socket[kDeaf] = true;
  }
  return pinged.size > 0;
}

// Which database a connection is to, by its first bytes: it can be on any port.
function clientSays(chunk) {
  if (typeof chunk === 'string') chunk = Buffer.from(chunk.slice(0, 24), 'latin1');
  if (!Buffer.isBuffer(chunk) || chunk.length < 8) return '';
  // Start-up, or the request to encrypt that may come before it.
  if ([196608, 196610, 80877103, 80877104].includes(chunk.readUInt32BE(4)) && chunk.readUInt32BE(0) >= 8 && chunk.readUInt32BE(0) <= 10_000) return 'Postgres';
  if (chunk.length >= 16 && [2004, 2012, 2013].includes(chunk.readUInt32LE(12)) && chunk.readUInt32LE(0) >= 16) return 'MongoDB';
  if (/^\*\d+\r\n\$\d+\r\n/.test(chunk.toString('latin1', 0, 24))) return 'Redis';
  return '';
}

function serverSays(chunk) {
  if (!Buffer.isBuffer(chunk) || chunk.length < 10) return '';
  // A greeting for protocol 10: its length, packet 0, then the version as text.
  return chunk[3] === 0 && chunk[4] === 10 && chunk.readUIntLE(0, 3) <= 1000 && /^\d+\.\d/.test(chunk.toString('latin1', 5, 12)) ? 'MySQL' : '';
}

function isTalkingTo(socket, database) {
  if (!database || socket[kDatabase]) return;
  socket[kDatabase] = database;
  dbPorts.set(socket[kPort], database);
}

// Prisma's own engine connects from native code, unseen here: go by its address.
function engineDatabases() {
  const found = [];
  for (const [name, value] of Object.entries(process.env)) {
    if (/shadow|direct|unpooled|non_?pooling/i.test(name)) continue;
    const kind = /^(postgres|mysql|mongodb)(ql)?:\/\//i.exec(value ?? '')?.[1].toLowerCase();
    if (!kind) continue;
    const [port, database] = { postgres: [5432, 'Postgres'], mysql: [3306, 'MySQL'], mongodb: [27017, 'MongoDB'] }[kind];
    const at = Number(/^[^/]*\/\/(?:[^/]*@)?(?:\[[^\]]*\]|[^:/?,]*):(\d+)/.exec(value)?.[1]) || port;
    if (at === databasePort) return; // the managed one
    found.push([at, database]);
  }
  for (const [port, database] of found) dbPorts.set(port, database);
}

const upgrades = (chunk) => chunk?.length >= 12 && String(chunk.slice(0, 12)) === 'HTTP/1.1 101';

// Follow an HTTP request until its response is complete.
function follow(request, entry) {
  // The app may run for days between advances: do not keep what has finished.
  if (requests.size > 200) for (const [other, open] of requests) if (open.over?.()) requests.delete(other);
  requests.set(request, entry);
  request.once('close', () => {
    if (requests.delete(request)) touch();
  });
}

function install() {
  const proto = net.Socket.prototype;
  const connect = proto.connect;
  proto.connect = function syzygyConnect(...args) {
    try {
      // HTTP/2 reads inside Node, unseen here: its streams are followed instead.
      if (inHttp2) this[kIgnore] = true;
      if (!this[kIgnore]) {
        let a = args[0];
        if (Array.isArray(a)) a = a[0];
        const pipe = typeof a === 'object' && a ? a.path : typeof a === 'string' && !(Number(a) >= 0) ? a : undefined;
        const database = pipe ? DB_PIPE.exec(String(pipe)) : null;
        const port = pipe ? Number(database?.[1]) || 0 : Number(typeof a === 'object' && a ? a.port : a) || 0;
        const host = typeof a === 'object' && a ? a.host : args[1];
        // A pipe opened during an advance is a request like any other, except
        // tsx's channel to its parent, which is never answered.
        this[kLocalPipe] = Boolean(pipe) && !database && (!advancing || /[\\/]tsx-[^\\/]*[\\/]/.test(pipe));
        this[kClient] = true;
        this[kPort] = port;
        // Waiting from the start: with SMTP or MySQL the server speaks first.
        this[kLast] = 'connect';
        this[kAt] = realNow();
        this[kOneWay] = false;
        this[kBefore] = !advancing;
        this[kStale] = false;
        this[kAnswered] = false;
        if (!this[kLocalPipe]) sockets.add(this);
        this[kDatabase] = DB_PORTS.get(port) ?? '';
        if (this[kDatabase]) dbPorts.set(port, this[kDatabase]);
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

  const onWrite = (socket, args) => {
    try {
      if (!tracked(socket)) return;
      sockets.add(socket);
      const [data] = args;
      const many = Array.isArray(data);
      const first = many ? data[0]?.chunk : data;
      const size = many ? data.reduce((sum, part) => sum + part.chunk.length, 0) : data?.length ?? 0;
      const local = LOOPBACK.test(socket.remoteAddress ?? '');
      if (socket[kClient] && socket[kLast] === 'connect') isTalkingTo(socket, clientSays(first));
      if (upgrades(first)) socket[kUpgraded] = true;
      if (socket[kUpgraded] && heartbeat(first, size)) {
        // A ping (socket.io's is a tiny message from the server). Another process
        // of ours must get its turn and answer before the next timer runs, or it
        // is dropped as dead.
        const asks = (first[0] & 0x0f) === 9 || (!socket[kClient] && (first[0] & 0x0f) < 8);
        if (advancing && asks && company && local && !socket[kDeaf]) {
          pinged.set(socket, realNow());
          started(false);
        } else touch();
        return;
      }
      if (advancing && socket[kBeat] === size) {
        // Left alone since an earlier time: each summary still says so.
        if (!reminded.has(socket)) {
          reminded.add(socket);
          notes.push(`a connection to port ${socket.remotePort ?? socket[kPort]} that was open before the advance sends messages nothing answers; no longer waiting for them`);
        }
        return void touch();
      }
      // Something else pushed to another process of ours: the same.
      if (socket[kUpgraded] && !socket[kClient] && company && local) started(true);
      socket[kSize] = size;
      // It answered after all, or speaks for the first time: not one-way.
      if (!socket[kClient] || socket[kLast] === 'connect') socket[kOneWay] = false;
      // A new question on a connection that answers questions is waited for.
      else if (advancing && (socket[kAnswered] || isHttp(socket))) socket[kOneWay] = socket[kStale] = false;
      socket[kLast] = 'w';
      socket[kAt] = realNow();
      if (socket[kClient]) started(toPeer(socket.remotePort ?? socket[kPort], socket.remoteAddress));
      else touch();
    } catch { /* never break the app */ }
  };
  const wrap = (original) => function syzygyWrite(...args) {
    onWrite(this, args);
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
      if (pinged.size && chunk && pinged.delete(this)) touch();
      if (chunk) this[kDeaf] = false;
      if (tracked(this) && this[kUpgraded] && chunk && heartbeat(chunk, chunk.length)) {
        touch();
      } else if (tracked(this)) {
        sockets.add(this);
        if (upgrades(chunk)) this[kUpgraded] = true;
        if (this[kClient]) {
          if (this[kLast] === 'connect') isTalkingTo(this, serverSays(chunk));
          this[kOneWay] = this[kStale] = false;
          if (this[kLast] === 'w') this[kAnswered] = true;
        }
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

  // A TLS socket laid over one of ours (STARTTLS, a database over TLS) is ours too.
  const tls = require('node:tls');
  const tlsConnect = tls.connect;
  tls.connect = function syzygyTlsConnect(...args) {
    const socket = tlsConnect.apply(this, args);
    try {
      const under = args.find((a) => a && typeof a === 'object' && a.socket)?.socket;
      if (under?.[kClient] && !under[kIgnore]) {
        for (const key of [kClient, kPort, kBefore, kAnswered, kDatabase]) socket[key] = under[key];
        socket[kLocalPipe] = under[kLocalPipe];
        socket[kStale] = socket[kOneWay] = false;
        socket[kLast] = 'r';
        socket[kAt] = realNow();
      }
    } catch { /* never break the app */ }
    return socket;
  };

  // HTTP/2 requests are followed from their stream.
  const http2 = require('node:http2');
  const http2Connect = http2.connect;
  const connect2 = function syzygyHttp2Connect(...args) {
    let session;
    inHttp2 = true;
    try {
      session = http2Connect.apply(this, args);
    } finally {
      inHttp2 = false;
    }
    try {
      session.socket[kIgnore] = true; // one the app handed in itself
      const url = new URL(String(args[0]?.href ?? args[0]));
      const remote = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
      const loopback = LOOPBACK.test(url.hostname.replace(/^\[|\]$/g, ''));
      const request = session.request;
      session.request = function syzygyRequest(...a) {
        const stream = request.apply(this, a);
        follow(stream, { remote, loopback, at: realNow(), before: !advancing, over: () => stream.destroyed || stream.closed || stream.state?.remoteClose === 1 });
        if (advancing) started(toPeer(remote, loopback ? undefined : url.hostname));
        return stream;
      };
    } catch { /* never break the app */ }
    return session;
  };
  for (const key of Object.getOwnPropertySymbols(http2Connect)) Object.defineProperty(connect2, key, Object.getOwnPropertyDescriptor(http2Connect, key));
  http2.connect = connect2;

  // node:http and node:https: the first bytes back are not the whole answer.
  diagnostics.subscribe('http.client.request.start', ({ request }) => {
    try {
      const host = String(request.getHeader('host') ?? '');
      const port = Number(/:(\d+)$/.exec(host)?.[1]) || (request.protocol === 'https:' ? 443 : 80);
      follow(request, {
        remote: port,
        loopback: LOOPBACK.test(host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '')),
        at: realNow(),
        before: !advancing,
        over: () => request.res?.complete || request.destroyed || request.closed,
      });
      if (advancing) started(toPeer(port));
    } catch { /* never break the app */ }
  });

  // A streamed response has not ended just because its first bytes arrived.
  diagnostics.subscribe('undici:request:create', ({ request }) => {
    try {
      const url = new URL(String(request.origin));
      requests.set(request, {
        remote: Number(url.port) || (url.protocol === 'https:' ? 443 : 80),
        loopback: LOOPBACK.test(url.hostname.replace(/^\[|\]$/g, '')),
        at: realNow(),
        before: !advancing,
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
  trackWorkers();
  trackZlib();
  trackPromises(WebAssembly, ['compile', 'instantiate', 'compileStreaming', 'instantiateStreaming']);
  trackPromises(globalThis.Blob?.prototype, ['arrayBuffer', 'bytes', 'text']);
  syncBuiltinESMExports();
}

// A compression stream works in the thread pool under one id for its whole life,
// so each write counts as a new piece of work; `before` in the hook ends it.
function trackZlib() {
  const zlib = require('node:zlib');
  const seen = new Set();
  for (const make of ['createGzip', 'createBrotliCompress', 'createBrotliDecompress', 'createZstdCompress', 'createZstdDecompress']) {
    try {
      const stream = zlib[make]();
      const proto = Object.getPrototypeOf(stream._handle);
      stream.close();
      if (seen.has(proto)) continue;
      seen.add(proto);
      const write = proto.write;
      proto.write = function syzygyZlibWrite(...args) {
        if (advancing) {
          threadPool.add(this.getAsyncId());
          started(false);
        }
        return write.apply(this, args);
      };
    } catch { /* not in this Node */ }
  }
}

function trackPromises(owner, names) {
  for (const name of names) {
    const original = owner?.[name];
    if (typeof original !== 'function') continue;
    const wrapped = { [name](...args) {
      const result = original.apply(this, args);
      if (typeof result?.then !== 'function') return result;
      compiling += 1;
      if (advancing) started(false);
      const over = () => {
        compiling -= 1;
        touch();
      };
      result.then(over, over);
      return result;
    } }[name];
    Object.defineProperty(owner, name, { ...Object.getOwnPropertyDescriptor(owner, name), value: wrapped });
  }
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
        if (name === 'connect' || name === 'query') engineDatabases();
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
  init(id, type, trigger, resource) {
    if (type === 'Immediate') {
      if (!ownImmediate) {
        immediates.add(id);
        outside = true; // but no sign of life: Node uses them for our messages too
      }
      return;
    }
    if (NOT_OUTSIDE.has(type)) return;
    // Node's own types are in capitals; an addon names its work otherwise.
    if (inAddon && !/^[A-Z0-9_]+$/.test(type)) {
      addonWork.set(id, realNow());
      covered += 1;
    }
    // Crypto and other thread-pool jobs are not listed by getActiveResourcesInfo.
    // An HTTP request is not one of them, whatever its name: it is followed by itself.
    if ((type.endsWith('REQUEST') && type !== 'HTTPCLIENTREQUEST') || type.startsWith('sqlite3.')) threadPool.add(id);
    if (type === 'FSREQCALLBACK' && /Job$/.test(resource?.constructor?.name)) fileJobs.add(id);
    started(type === 'WORKER' || type === 'PROCESSWRAP');
  },
  before(id) {
    if (threadPool.size) threadPool.delete(id);
    if (fileJobs.size) fileJobs.delete(id);
    if (immediates.size) immediates.delete(id);
    if (addonWork.size) addonWork.delete(id);
  },
  destroy(id) {
    if (threadPool.size) threadPool.delete(id);
    if (fileJobs.size) fileJobs.delete(id);
    if (immediates.size) immediates.delete(id);
    if (addonWork.size) addonWork.delete(id);
  },
});

function begin() {
  advancing = true;
  children.clear();
  notes.length = 0;
  reminded = new WeakSet();
  // What was already open and unanswered now may never be answered.
  for (const s of sockets) {
    if (!s[kClient]) continue;
    s[kBefore] = true;
    s[kOneWay] = false;
    s[kStale] = !s.destroyed && (s[kLast] === 'w' || s[kLast] === 'connect') && !s.readableEnded;
  }
  for (const open of requests.values()) open.before = true;
  threadPool.clear();
  fileJobs.clear();
  immediates.clear();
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
    if (open.over?.()) {
      requests.delete(request);
      touch();
    } else if (advancing && open.before && now - open.at > ONE_WAY_AFTER) {
      // An event stream or a long poll from before the advance. One that starts
      // during it is waited for like any other request.
      requests.delete(request);
      notes.push(`a request to port ${open.remote} that was open before the advance got no more answer for ${ONE_WAY_AFTER / 1000} s; no longer waiting for it`);
    } else list.push(open);
  }
  return list;
}

const isHttp = (s) => Boolean(s._httpMessage);
const isDatabase = (s) => Boolean(s[kDatabase]) || (databasePort && s[kPort] === databasePort);

// Only for what began before the advance, and for callers from outside: a
// request the app makes now is waited for until it is answered or the advance
// gives up and says so.
function mayGiveUp(s) {
  if (!s[kClient]) return true;
  if (!s[kBefore]) return false;
  if (s[kStale]) return true;
  if (isHttp(s) || isDatabase(s)) return false;
  // A few bytes on a connection from before is a heartbeat (AMQP, STOMP).
  return !s[kAnswered] || s[kSize] <= 8;
}

function waitingSockets() {
  const list = [];
  const now = realNow();
  for (const s of sockets) {
    if (s.destroyed || s[kIgnore]) {
      sockets.delete(s);
      continue;
    }
    if (s.connecting || s[kOneWay]) continue;
    const waiting = s[kClient] ? (s[kLast] === 'w' || s[kLast] === 'connect') && !s.readableEnded : s[kLast] === 'r' && !s.writableEnded;
    if (!waiting) continue;
    if (advancing && now - s[kAt] > ONE_WAY_AFTER && mayGiveUp(s)) {
      s[kOneWay] = true;
      const which = s[kClient]
        ? `a connection to port ${s.remotePort ?? s[kPort] ?? '?'} that was open before the advance`
        : `a caller on port ${s.localPort ?? '?'}`;
      const text = `${which} got no answer for ${ONE_WAY_AFTER / 1000} s; no longer waiting for it`;
      // The controller drops the note about a caller that is one of ours and is
      // still being waited for at its own end.
      notes.push(s[kClient] ? text : { caller: s.remotePort, text });
      if (s[kClient] && s[kSize] <= 8 && !isHttp(s) && !isDatabase(s)) {
        s[kBeat] = s[kSize];
        reminded.add(s);
      }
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
  if (fileJobs.size && !list.some((item) => item.startsWith('FS'))) list.push('FSJob');
  if (threadPool.size) list.push('thread-pool work');
  if (nativeQueries) list.push('a database query');
  if (compiling) list.push('WebAssembly or blob work');
  if (addonWork.size) {
    const now = realNow();
    // A listener that stays open is not work in progress; stop waiting for it, once.
    for (const [id, at] of addonWork) {
      // A database addon's work is a query: never given up here.
      if (nativeDatabase || now - at <= STUCK_AFTER || now - lastActivity <= STUCK_AFTER) continue;
      addonWork.delete(id);
      notes.push(`work in a native addon did not finish for ${STUCK_AFTER / 1000} s; no longer waiting for it`);
    }
    if (addonWork.size) list.push('native addon work');
  }
  for (const s of sockets) if (s.connecting && !s.destroyed) list.push('connecting');
  if (!list.length) {
    stuck.key = '';
    return list;
  }
  // Only a file read can sit for ever by design (a pipe, a watched file). A
  // connect, a query or a name lookup is waited for until the advance gives up.
  if (list.some((item) => !/^(FS|FileHandle)/.test(item))) return list;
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
  if (awaitingPong()) list.push('a heartbeat reply');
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
    workers: [...workers.values()].filter((w) => w.owes),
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
    immediates.size === 0 &&
    runningChildren().length === 0 &&
    !awaitingPong() &&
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
  // For our own waiting, which is not something the app started.
  setImmediate: (...args) => {
    ownImmediate = true;
    try {
      return nativeSetImmediate(...args);
    } finally {
      ownImmediate = false;
    }
  },
  setCompany: (value) => { company = value; },
  setGate: (fn) => { gate = fn; },
  databases: () => [...dbPorts],
  setDatabasePort: (port) => { databasePort = port; },
  usesNative: () => native,
};
