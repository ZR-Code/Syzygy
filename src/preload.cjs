'use strict';
// Loaded into every Node process and worker of the app through NODE_OPTIONS.
// It must stay silent and must never crash the app: if anything here fails,
// that process runs on real time and the controller reports it.

(() => {
  const socketPath = process.env.SYZYGY_SOCKET;
  const clockPath = process.env.SYZYGY_CLOCK;
  const loaded = Symbol.for('syzygy.preload');
  if (!socketPath || !clockPath || globalThis[loaded]) return;
  globalThis[loaded] = true;

  try {
    start();
  } catch { /* real time for this process */ }

  function start() {
    const fs = require('node:fs');
    const net = require('node:net');
    const path = require('node:path');
    const { isMainThread, threadId } = require('node:worker_threads');
    const immediate = setImmediate;
    const every = setInterval; // Node's own, whatever happens to the global later
    const root = process.env.SYZYGY_ROOT || process.cwd();
    // libfaketime puts the names of its own shared memory here. A child that
    // inherits them depends on this process still being alive and readable.
    delete process.env.FAKETIME_SHARED;
    const childEnv = keptEnvironment();

    // Connected before anything is patched, and never keeps the app alive.
    const socket = net.connect(socketPath);
    socket.unref();
    socket.on('error', () => {});
    let connected = false;
    socket.once('connect', () => { connected = true; });
    const { writeSync } = fs;
    const pause = new Int32Array(new SharedArrayBuffer(4));
    const sleepThread = Atomics.wait;

    // Written at once where possible: what a process says on its way out would
    // otherwise sit in Node's queue and be lost with it.
    const send = (message) => {
      try {
        if (socket.destroyed) return;
        const fd = socket._handle?.fd;
        // A local socket is connected as soon as net.connect returns, so this
        // works even in a worker that blocks before its event loop ever turns.
        if (socket.writableLength || !(fd >= 0)) return void socket.write(`${JSON.stringify(message)}\n`);
        const data = Buffer.from(`${JSON.stringify(message)}\n`);
        for (let at = 0, tries = 0; at < data.length && tries < 5000; ) {
          try {
            at += writeSync(fd, data, at);
          } catch (error) {
            if (error.code !== 'EAGAIN') {
              if (!connected && !at) socket.write(data);
              return;
            }
            tries += 1;
            sleepThread(pause, 0, 0, 1);
          }
        }
      } catch { /* the controller is gone */ }
    };

    const hello = {
      t: 'hello',
      pid: process.pid,
      ppid: process.ppid,
      thread: threadId,
      script: process.argv[1] ? path.relative(root, process.argv[1]) : 'node',
      scan: scan(),
      guard: false,
    };

    let clock;
    let activity;
    let passive = false;
    try {
      // Package managers only wait for their child; their timers are left alone.
      passive = /[\\/](npm|npx|pnpm|pnpx|yarn|corepack)(-cli)?(\.[cm]?js)?$/.test(process.argv[1] ?? '');
      activity = require('./activity.cjs');
      clock = require('./clock.cjs');
      activity.ignore(socket);
      const layer = chooseLayer(fs);
      clock.install({ clockPath, layer, send, root, timers: !passive });
      activity.install();
      hello.layer = layer;
      hello.passive = passive;
    } catch (error) {
      hello.failed = String(error?.message ?? error).slice(0, 200);
    }

    try {
      require('./guard.cjs').install({
        emit: (event) => send({ t: 'event', event: { vt: clock?.vnow() ?? Date.now(), ...event } }),
        allow: JSON.parse(process.env.SYZYGY_ALLOW || '[]'),
        childEnv: () => ({ ...childEnv }),
      });
      hello.guard = true;
    } catch (error) {
      if (error?.code !== 'MODULE_NOT_FOUND') hello.guardError = String(error?.message ?? error).slice(0, 200);
    }

    send(hello);

    // A worker about to block until someone wakes it cannot answer. It says so,
    // or an idle pool (piscina, tinypool) would look like work that never ends.
    // A timed wait ends by itself, so that one is simply waited for.
    if (!isMainThread) {
      Atomics.wait = function syzygyWait(array, index, value, timeout) {
        const long = (timeout === undefined || timeout === Infinity) && Atomics.load(array, index) === value;
        if (long) {
          // A pool goes back to sleep from inside the step that ran its task.
          clock?.stepBlocks();
          send({ t: 'blocked', on: true });
        }
        try {
          return sleepThread.apply(Atomics, arguments);
        } finally {
          if (long) send({ t: 'blocked', on: false });
        }
      };
    }

    // The controller refuses production. An app or a script may only say so
    // after it has started, so keep looking.
    let toldProduction = false;
    const production = () => {
      if (toldProduction || String(process.env.NODE_ENV).trim().toLowerCase() !== 'production') return;
      toldProduction = true;
      send({ t: 'production' });
    };
    every(production, 250).unref();
    if (hello.failed) return;

    // Managed Postgres only learns the time when it is told. A query must not
    // overtake it, so writes to its port wait for that.
    let postgres = null; // { port, offset } during an advance
    let pushing = null;
    let pushed = () => {};
    const learn = (value) => {
      if (value !== undefined) postgres = value;
      if (value) activity.setDatabasePort(value.port);
    };
    activity.setGate((port) => {
      if (!postgres || port !== postgres.port || !clock.isAdvancing()) return null;
      if (pushing) return pushing;
      if (clock.readOffset() <= postgres.offset + 500) return null;
      pushing = new Promise((resolve) => {
        pushed = () => {
          pushing = null;
          resolve();
        };
        send({ t: 'push' });
      });
      return pushing;
    });

    const reply = (id, data) => send({ t: 'res', id, ...data });
    const status = (id) => immediate(() => {
      production(); // before the answer that may say the app is up
      reply(id, { ...activity.snapshot(), nextDue: clock.nextDue(), job: clock.job() });
    });
    // An app's own handler hides rejected jobs from the monitor below. Listen
    // alongside it, only when it exists, so crashing behaviour is unchanged.
    let listening = false;
    const rejected = (reason) => clock.recordError(reason);
    const enter = () => {
      if (!listening && process.listenerCount('unhandledRejection') > 0) {
        listening = true;
        process.on('unhandledRejection', rejected);
      }
      clock.enterAdvance({ captureLines: isMainThread && !passive });
    };

    const handle = (message) => {
      learn(message.postgres);
      switch (message.t) {
        case 'pushed':
          if (postgres) postgres.offset = message.offset;
          pushed();
          break;
        case 'welcome':
          if (message.advancing) enter();
          break;
        case 'advanceStart':
          enter();
          status(message.id);
          break;
        case 'status':
          status(message.id);
          break;
        case 'window':
          clock.runWindow(message, (result) => reply(message.id, result));
          break;
        case 'clock':
          reply(message.id, { date: clock.now(), scan: scan() });
          break;
        case 'advanceEnd':
          if (listening) process.removeListener('unhandledRejection', rejected);
          listening = false;
          clock.leaveAdvance();
          reply(message.id, {});
          break;
      }
    };

    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        try {
          handle(JSON.parse(line));
        } catch { /* never break the app */ }
      }
    });
    socket.on('close', () => {
      postgres = null;
      pushed();
      try {
        clock.leaveAdvance();
      } catch { /* never break the app */ }
    });

    process.on('uncaughtExceptionMonitor', (error) => {
      try {
        clock.recordError(error);
        if (process.listenerCount('uncaughtException') === 0) clock.flush();
      } catch { /* never break the app */ }
    });
    // Tells an ending by itself from process.exit() and from being killed.
    let drained = false;
    process.on('beforeExit', () => { drained = true; });
    process.on('exit', (code) => {
      try {
        const fired = clock.windowFired();
        clock.flush();
        send({ t: 'bye', code, drained, fired, vt: clock.vnow(), dbPorts: activity.databases() });
      } catch { /* never break the app */ }
    });
  }

  // libfaketime or the JavaScript layer: decided by looking at this process.
  function chooseLayer(fs) {
    const offset = Math.round(parseFloat(fs.readFileSync(clockPath, 'latin1')) * 1000) || 0;
    const [epoch, mono] = String(process.env.SYZYGY_EPOCH || '').split(':');
    if (offset > 10_000 && mono) {
      const real = Number(epoch) + Number(process.hrtime.bigint() - BigInt(mono)) / 1e6;
      const ahead = Date.now() - real;
      if (Math.abs(ahead - offset) < 5000) return 'faketime';
      if (Math.abs(ahead) < 5000) return 'js';
    }
    if (process.env.FAKETIME_TIMESTAMP_FILE !== clockPath) return 'js';
    try {
      const mapped = process.platform === 'linux'
        ? fs.readFileSync('/proc/self/maps', 'latin1').includes('faketime')
        : process.report.getReport().sharedObjects.some((name) => name.includes('faketime'));
      return mapped ? 'faketime' : 'js';
    } catch {
      return 'js';
    }
  }

  function scan() {
    try {
      return require('./scan.cjs').scanEnv(process.env);
    } catch {
      return null;
    }
  }

  // What a child process must keep to stay on the clock and behind the proxy.
  function keptEnvironment() {
    const keep = {};
    for (const [name, value] of Object.entries(process.env)) {
      if (/^(SYZYGY_|FAKETIME|DYLD_|LD_PRELOAD$|NODE_OPTIONS$|DONT_FAKE_MONOTONIC$|NO_FAKE_STAT$)|^(https?_proxy|no_proxy)$/i.test(name)) keep[name] = value;
    }
    return keep;
  }
})();
