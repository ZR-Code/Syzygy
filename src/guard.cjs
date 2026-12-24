'use strict';
// Blocks every outside connection from a Node process or worker, and keeps children under Syzygy.
// What it cannot stop is listed in guard-limits.md.

const net = require('node:net');
const dns = require('node:dns');
const fs = require('node:fs');
const dgram = require('node:dgram');
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');
const workerThreads = require('node:worker_threads');
const { fileURLToPath } = require('node:url');
const { syncBuiltinESMExports } = require('node:module');
const { canonicalHost, isLocalHost, parseAllow } = require('./scan.cjs');
const programs = require('./programs.cjs');

const UNREACH = -os.constants.errno.ENETUNREACH;
const PYTHON = path.join(__dirname, 'python'); // see python/sitecustomize.py
const MAX_KEYS = 500;
let installed = false;

// Keep name, length, promisify hints and other own properties of the function we replace.
function replace(target, key, make) {
  const original = target[key];
  if (typeof original !== 'function') return;
  const wrapper = make(original);
  for (const k of Reflect.ownKeys(original)) {
    if (k === 'prototype') continue;
    try { Object.defineProperty(wrapper, k, Object.getOwnPropertyDescriptor(original, k)); } catch { /* fixed */ }
  }
  target[key] = wrapper;
}

function binding(name) {
  try { return process.binding(name); } catch { return null; }
}

const unquote = (s) => s.replace(/"((?:\\.|[^"\\])*)"/g, (_, inner) => inner.replace(/\\(.)/g, '$1'));

function optionGroups(text) {
  const tokens = String(text || '').match(/(?:[^\s"]+|"(?:\\.|[^"\\])*")+/g) || [];
  const groups = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const eq = t.match(/^(--require|--import|-r)=(.*)$/);
    if (/^(--require|--import|-r)$/.test(t) && i + 1 < tokens.length) {
      groups.push({ load: true, value: unquote(tokens[i + 1]), raw: `${t} ${tokens[++i]}` });
    } else if (eq) groups.push({ load: true, value: unquote(eq[2]), raw: t });
    else groups.push({ load: false, raw: t });
  }
  return groups;
}

function isOurs(value) {
  let file = value;
  try { if (value.startsWith('file:')) file = fileURLToPath(value); } catch { return false; }
  return path.dirname(path.resolve(file)) === __dirname;
}

// Add our --require/--import to the child's NODE_OPTIONS; everything it asked for stays.
function mergeNodeOptions(child, keep) {
  const loads = optionGroups(keep).filter((g) => g.load);
  const mine = loads.filter((g) => isOurs(g.value));
  const have = new Set(optionGroups(child).filter((g) => g.load).map((g) => g.value));
  const missing = (mine.length ? mine : loads).filter((g) => !have.has(g.value)).map((g) => g.raw);
  return [...missing, child || ''].join(' ').trim();
}

function mergeList(child, keep) {
  const split = (s) => String(s || '').split(/[:\s]+/).filter(Boolean);
  return [...new Set([...split(keep), ...split(child)])].join(':');
}

function mergeEnv(env, keep) {
  const out = { ...env };
  for (const [k, v] of Object.entries(keep || {})) {
    if (v === undefined || v === null) continue;
    if (k === 'NODE_OPTIONS') out[k] = mergeNodeOptions(out[k], v);
    else if (k === 'LD_PRELOAD' || k === 'DYLD_INSERT_LIBRARIES') out[k] = mergeList(out[k], v);
    else out[k] = String(v);
  }
  // The file that keeps Python working under libfaketime, and makes it say when it is not on the clock.
  if ((keep?.FAKETIME_TIMESTAMP_FILE || keep?.SYZYGY_CLOCK) && !String(out.PYTHONPATH || '').split(':').includes(PYTHON)) {
    out.PYTHONPATH = [PYTHON, out.PYTHONPATH].filter(Boolean).join(':');
  }
  return out;
}

// Sets the child's environment, and returns what to write down about it once it has a pid:
// the programs that will run on real time.
function prepare(options, keep) {
  const env = {};
  for (const pair of options.envPairs || []) {
    const at = pair.indexOf('=', 1);
    if (at > 0) env[pair.slice(0, at)] = pair.slice(at + 1);
  }
  const out = mergeEnv(env, keep);
  let notes = [];
  try {
    const found = programs.inspect(options.file, options.args, out, options.cwd);
    const preloaded = Boolean(keep?.FAKETIME_TIMESTAMP_FILE);
    notes = [...programs.realTime(found, preloaded),
      ...programs.shellPrograms(options.file, options.args, out, options.cwd).flatMap((f) => programs.realTime(f, preloaded))];
    // Python can't be relied on under libfaketime, so it is started without it.
    if (found?.python && preloaded) {
      for (const k of ['LD_PRELOAD', 'DYLD_INSERT_LIBRARIES']) {
        if (out[k] === undefined) continue;
        // sitecustomize.py gives the programs this Python starts the library back.
        if (!found.isolated && out[k].includes('faketime')) out.SYZYGY_PYTHON_PRELOAD = `${k}=${out[k]}`;
        out[k] = out[k].split(/[:\s]+/).filter((p) => !path.basename(p).includes('faketime')).join(':');
      }
    }
  } catch { /* never stop a child from starting */ }
  options.envPairs = Object.entries(out).map(([k, v]) => `${k}=${v}`);
  return (pid) => {
    if (!keep?.SYZYGY_CLOCK || !(pid > 0)) return;
    for (const n of notes) programs.report(keep.SYZYGY_CLOCK, pid, n.kind, n.name);
  };
}

function install({ emit = () => {}, allow = [], childEnv = () => ({}) } = {}) {
  if (installed) return;
  installed = true;

  // Values are checked before the run starts; a bad one here just allows nothing.
  const rules = (allow || []).flatMap((value) => {
    try { return [parseAllow(value)]; } catch { return []; }
  });
  const approved = new Map(); // address of an allowed name -> ports, or null for any
  const counts = new Map();

  const rulesFor = (host, port) => rules.filter((r) => r.host === host && (port === undefined || r.port === undefined || r.port === port));
  const allowed = (host, port) => rulesFor(host, port).length > 0;
  const isApproved = (host, port) => {
    if (!approved.has(host)) return false;
    const ports = approved.get(host);
    return ports === null || port === undefined || ports.has(port);
  };
  const permitted = (host, port) => isLocalHost(host) || allowed(host, port) || isApproved(host, port);

  function approve(name, address) {
    const matching = rulesFor(name);
    const key = canonicalHost(address);
    if (matching.some((r) => r.port === undefined) || approved.get(key) === null) approved.set(key, null);
    else approved.set(key, new Set([...(approved.get(key) || []), ...matching.map((r) => r.port)]));
  }

  // A permitted name may still resolve somewhere else: check the answers.
  function badAnswer(name, answers, port) {
    const list = [].concat(answers).map((a) => (a && typeof a === 'object' ? a.address : a));
    if (allowed(name, port)) {
      for (const a of list) if (typeof a === 'string') approve(name, a);
      return null;
    }
    return list.find((a) => typeof a === 'string' && !permitted(canonicalHost(a), port)) || null;
  }

  function blocked(host, port, how) {
    let shown = String(host).replace(/[^\x21-\x7e]/g, '?');
    shown = shown.slice(shown.lastIndexOf('@') + 1).split(/[/?#]/)[0].slice(0, 253);
    const target = port === undefined ? shown : `${shown.includes(':') ? `[${shown}]` : shown}:${port}`;
    let key = `${how} ${target}`;
    if (!counts.has(key) && counts.size >= MAX_KEYS) key = `${how} (more destinations)`;
    const n = (counts.get(key) || 0) + 1;
    counts.set(key, n);
    // first time, then 10, 100, 1000 ...
    if (/^10*$/.test(String(n))) {
      const name = key.slice(how.length + 1);
      try { emit({ kind: 'blocked', name, detail: n === 1 ? how : `${how}, ${n} times`, count: n }); } catch { /* never break the app */ }
    }
    const err = new Error(`Syzygy blocked an outside connection to ${target}. To allow it, start with --allow ${shown}`);
    err.code = 'ENETUNREACH';
    err.errno = UNREACH;
    err.syscall = how === 'DNS lookup' ? 'getaddrinfo' : 'connect';
    if (how === 'DNS lookup') err.hostname = shown;
    else { err.address = shown; err.port = port; }
    return err;
  }

  // ---- TCP, TLS, HTTP, HTTP/2, fetch: all of them end here.
  const isPipeName = (v) => typeof v === 'string' && !(Number(v) >= 0);
  const validPort = (p) => (typeof p === 'number' || (typeof p === 'string' && p.trim() !== '')) && Number.isInteger(Number(p)) && Number(p) >= 0 && Number(p) <= 65535;

  replace(net.Socket.prototype, 'connect', (original) => function connect(...args) {
    let options;
    let cb;
    const first = args[0];
    if (Array.isArray(first) && Object.getOwnPropertySymbols(first).some((s) => s.description === 'normalizedArgs')) {
      [options, cb] = first;
    } else {
      if (typeof first === 'object' && first !== null) options = first;
      else if (isPipeName(first)) options = { path: first };
      else options = typeof args[1] === 'string' ? { port: first, host: args[1] } : { port: first };
      cb = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null;
    }
    if (!options) return original.apply(this, args);
    const { path: pipe, port, lookup } = options;
    const host = options.host || 'localhost';
    // Anything Node itself will reject goes straight to Node, so it throws as usual.
    if (!pipe && (!validPort(port) || typeof host !== 'string' || (lookup !== undefined && typeof lookup !== 'function'))) {
      return original.apply(this, args);
    }
    // Pin what we checked, so Node reads the same values.
    const pinned = Object.create(options);
    const pin = (k, v) => Object.defineProperty(pinned, k, { value: v, enumerable: true, writable: true, configurable: true });
    pin('path', pipe);
    const call = () => (cb ? original.call(this, pinned, cb) : original.call(this, pinned));
    if (pipe) return call();
    pin('port', port);
    pin('host', host);
    const name = canonicalHost(host);
    const number = Number(port);
    if (!permitted(name, number)) {
      const err = blocked(name, number, 'connection');
      // Fail the way a real connect does: later, with an 'error' event.
      if (this.destroyed && this._undestroy) this._undestroy();
      this.connecting = true;
      setImmediate(() => {
        if (this.destroyed) return;
        this.connecting = false;
        // There is no handle yet, so Node would emit 'close' at once and without its hadError
        // flag. A real socket closes a turn later, after HTTP has passed the error on; clients
        // that give up on 'close' (got) would otherwise never see why.
        const emit = this.emit;
        this.emit = function (event, ...rest) {
          if (event !== 'close') return emit.call(this, event, ...rest);
          this.emit = emit;
          setImmediate(() => emit.call(this, event, true));
          return true;
        };
        this.destroy(err);
      });
      return this;
    }
    if (!net.isIP(host)) {
      const resolve = lookup || ((h, o, done) => dns.lookup(h, o, done));
      pin('lookup', (hostname, opts, done) => resolve(hostname, opts, function (err, address, family) {
        if (err) return done.apply(this, arguments);
        const bad = badAnswer(name, address, number);
        if (bad) return done.call(this, blocked(bad, number, 'connection'));
        return done.call(this, err, address, family);
      }));
    }
    return call();
  });

  // Last line: the address libuv is given (covers process.binding and odd lookups).
  const tcp = binding('tcp_wrap');
  for (const method of ['connect', 'connect6']) {
    if (!tcp) break;
    replace(tcp.TCP.prototype, method, (original) => function (req, address, port) {
      if (permitted(canonicalHost(address), port)) return original.apply(this, arguments);
      blocked(address, port, 'connection');
      return UNREACH;
    });
  }

  // ---- UDP
  const defaultHost = (socket) => (socket.type === 'udp6' ? '::1' : '127.0.0.1');
  const failUdp = (socket, err, cb, mustEmit) => setImmediate(() => {
    if (cb) cb.call(socket, err);
    else if (mustEmit || socket.listenerCount('error')) socket.emit('error', err);
  });
  replace(dgram.Socket.prototype, 'connect', (original) => function connect(port, address, callback) {
    const cb = typeof address === 'function' ? address : callback;
    const host = typeof address === 'string' && address ? address : defaultHost(this);
    if (!validPort(port) || permitted(canonicalHost(host), Number(port))) return original.apply(this, arguments);
    failUdp(this, blocked(canonicalHost(host), Number(port), 'UDP'), cb, true);
  });
  replace(dgram.Socket.prototype, 'send', (original) => function send(buffer, offset, length, port, address, callback) {
    let connected = false;
    try { this.remoteAddress(); connected = true; } catch { /* not connected */ }
    if (connected) return original.apply(this, arguments);
    const full = address || (port && typeof port !== 'function');
    const toPort = full ? port : offset;
    const toHost = full ? address : length;
    const host = typeof toHost === 'string' && toHost ? toHost : defaultHost(this);
    if (!validPort(toPort) || permitted(canonicalHost(host), Number(toPort))) return original.apply(this, arguments);
    const last = arguments[arguments.length - 1];
    // A datagram nobody is listening for is dropped silently, like a real unreachable one.
    failUdp(this, blocked(canonicalHost(host), Number(toPort), 'UDP'), typeof last === 'function' ? last : null, false);
  });
  const udp = binding('udp_wrap');
  if (udp) {
    for (const method of ['send', 'send6']) {
      replace(udp.UDP.prototype, method, (original) => function (req, list, count, port, address) {
        if (arguments.length < 6 || permitted(canonicalHost(address), port)) return original.apply(this, arguments);
        blocked(address, port, 'UDP');
        return UNREACH;
      });
    }
    for (const method of ['connect', 'connect6']) {
      replace(udp.UDP.prototype, method, (original) => function (address, port) {
        if (permitted(canonicalHost(address), port)) return original.apply(this, arguments);
        blocked(address, port, 'UDP');
        return UNREACH;
      });
    }
  }

  // ---- DNS: outside names are never sent to a resolver.
  const later = (err) => new Promise((_, reject) => setImmediate(reject, err));
  // A *.localhost name the hosts file doesn't list would be sent to the DNS server.
  function unlisted(name) {
    if (!name.endsWith('.localhost')) return false;
    try {
      return !fs.readFileSync('/etc/hosts', 'utf8').split('\n')
        .some((line) => line.split('#')[0].trim().toLowerCase().split(/\s+/).slice(1).includes(name));
    } catch { return true; }
  }
  function loopbackAnswer(options) {
    const family = typeof options === 'number' ? options : options?.family;
    const six = family === 6 || family === 'IPv6';
    const answer = { address: six ? '::1' : '127.0.0.1', family: six ? 6 : 4 };
    return options?.all ? [answer] : answer;
  }

  replace(dns, 'lookup', (original) => function lookup(hostname, options, callback) {
    const cb = typeof options === 'function' ? options : callback;
    if (!hostname || typeof hostname !== 'string' || typeof cb !== 'function' || net.isIP(hostname)) {
      return original.apply(this, arguments);
    }
    const name = canonicalHost(hostname);
    if (!permitted(name)) {
      setImmediate(cb, blocked(name, undefined, 'DNS lookup'));
      return {};
    }
    if (unlisted(name)) {
      const answer = loopbackAnswer(typeof options === 'function' ? undefined : options);
      if (Array.isArray(answer)) setImmediate(cb, null, answer);
      else setImmediate(cb, null, answer.address, answer.family);
      return {};
    }
    const done = function (err, address) {
      if (!err) {
        const bad = badAnswer(name, address);
        if (bad) return cb.call(this, blocked(bad, undefined, 'DNS lookup'));
      }
      return cb.apply(this, arguments);
    };
    return typeof options === 'function' ? original.call(this, hostname, done) : original.call(this, hostname, options, done);
  });
  replace(dns.promises, 'lookup', (original) => function lookup(hostname, options) {
    if (!hostname || typeof hostname !== 'string' || net.isIP(hostname)) return original.apply(this, arguments);
    const name = canonicalHost(hostname);
    if (!permitted(name)) return later(blocked(name, undefined, 'DNS lookup'));
    if (unlisted(name)) return new Promise((done) => setImmediate(done, loopbackAnswer(options)));
    return original.apply(this, arguments).then((result) => {
      const bad = badAnswer(name, result);
      if (bad) throw blocked(bad, undefined, 'DNS lookup');
      return result;
    });
  });

  // c-ares sends its own packets, past every check above. So a resolver query is only made
  // when the resolver's servers are the system's own, this machine, or allowed.
  const SystemResolver = dns.Resolver; // before any wrapping: instances still read the system setup
  const serverAddress = (text) => {
    const m = String(text).match(/^\[(.*)\](?::(\d+))?$/) || String(text).match(/^([^:]*):(\d+)$/);
    return { host: canonicalHost(m ? m[1] : text), port: Number(m?.[2] || 53) };
  };
  function outsideServer(resolver) {
    let servers;
    let system;
    try {
      servers = (typeof resolver?.getServers === 'function' ? resolver : dns).getServers();
      system = new SystemResolver().getServers();
    } catch { return null; }
    return servers.filter((s) => !system.includes(s)).map(serverAddress)
      .find((s) => !isLocalHost(s.host) && !allowed(s.host, s.port)) || null;
  }

  // What a local name (or a loopback address, reversed) answers, with no query at all.
  function localAnswer(key, name, args) {
    if (key === 'reverse') return ['localhost'];
    const type = key === 'resolve4' ? 'A' : key === 'resolve6' ? 'AAAA' : key === 'resolve' ? (typeof args[1] === 'string' ? args[1] : 'A') : '';
    const address = type === 'A' ? '127.0.0.1' : type === 'AAAA' ? '::1' : null;
    if (!address) return null;
    return [args[1]?.ttl ? { address, ttl: 0 } : address];
  }

  function guardQuery(target, key, promised) {
    replace(target, key, (original) => function (...args) {
      const [query] = args;
      const cb = args[args.length - 1];
      if (typeof query !== 'string' || (!promised && typeof cb !== 'function')) return original.apply(this, args);
      const name = canonicalHost(query);
      // reverse() and lookupService() take an address; the rest take a name.
      const fail = (err) => {
        if (promised) return later(err);
        setImmediate(cb, err);
        return {};
      };
      if (!permitted(name)) return fail(blocked(name, undefined, 'DNS lookup'));
      // lookupService goes through the system, not through a resolver's servers.
      if (key !== 'lookupService') {
        if (isLocalHost(name)) {
          const answer = localAnswer(key, name, args);
          if (!answer) {
            const none = Object.assign(new Error(`queryAny ENODATA ${name}`), { code: 'ENODATA', hostname: name });
            return fail(none);
          }
          if (promised) return new Promise((done) => setImmediate(done, answer));
          setImmediate(cb, null, answer);
          return {};
        }
        const server = outsideServer(this);
        if (server) return fail(blocked(server.host, server.port, 'DNS server'));
      }
      if (!allowed(name) || !/^resolve([46])?$/.test(key)) return original.apply(this, args);
      const note = (answers) => badAnswer(name, [].concat(answers).map((a) => (typeof a === 'string' ? a : a?.address)));
      if (promised) return original.apply(this, args).then((answers) => { note(answers); return answers; });
      args[args.length - 1] = function (err, answers) {
        if (!err) note(answers);
        return cb.apply(this, arguments);
      };
      return original.apply(this, args);
    });
  }
  const queryNames = (o) => Object.getOwnPropertyNames(o).filter((k) => /^(resolve\w*|reverse|lookupService)$/.test(k));
  for (const [target, promised] of [[dns, false], [dns.promises, true], [dns.Resolver.prototype, false], [dns.promises.Resolver.prototype, true]]) {
    for (let o = target; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
      for (const key of queryNames(o)) guardQuery(o, key, promised);
    }
  }

  // ---- Children and workers keep our preload, proxy and clock settings.
  replace(childProcess.ChildProcess.prototype, 'spawn', (original) => function spawn(options) {
    if (!options || typeof options !== 'object') return original.apply(this, arguments);
    const started = prepare(options, childEnv());
    const result = original.apply(this, arguments);
    started(this.pid);
    return result;
  });
  // spawnSync, execSync and execFileSync all end here.
  const sync = binding('spawn_sync');
  if (sync) {
    replace(sync, 'spawn', (original) => function spawn(options) {
      const started = prepare(options, childEnv());
      const result = original.apply(this, arguments);
      started(result?.pid);
      return result;
    });
  }
  // process.execve (Node 23.11+) replaces this process, with an env of the caller's choosing.
  replace(process, 'execve', (original) => function execve(file, args, env) {
    return original.call(this, file, args, mergeEnv(env === undefined ? process.env : env, childEnv()));
  });
  // A worker given its own env would otherwise start without the preload.
  workerThreads.Worker = new Proxy(workerThreads.Worker, {
    construct(Worker, args, newTarget) {
      const [file, options, ...rest] = args;
      if (options && typeof options.env === 'object' && options.env !== null) {
        args = [file, { ...options, env: mergeEnv(options.env, childEnv()) }, ...rest];
      }
      return Reflect.construct(Worker, args, newTarget);
    },
  });

  syncBuiltinESMExports();
}

module.exports = { install };
