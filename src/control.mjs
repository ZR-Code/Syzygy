// Talking to a running `syzygy run`: newline-delimited JSON over its Unix socket.
import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/syzygy.mjs', import.meta.url));

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

// Looks for a running Syzygy in projectDir or one of its parents.
export function findRun(projectDir = process.cwd()) {
  let dir = path.resolve(projectDir);
  for (;;) {
    try {
      const state = JSON.parse(readFileSync(path.join(dir, '.syzygy', 'state.json'), 'utf8'));
      if (state.pid && alive(state.pid)) return { ...state, projectDir: dir };
    } catch { /* not here */ }
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

export function request(projectDir, message, { onEvent } = {}) {
  const run = findRun(projectDir);
  if (!run) return Promise.reject(new Error('Syzygy is not running here. Start it with: syzygy run -- <your dev command>'));
  return new Promise((resolve, reject) => {
    const socket = net.connect(run.socket);
    let buffer = '';
    let done = false;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      socket.destroy();
      fn(value);
    };
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(`${JSON.stringify(message)}\n`));
    socket.on('data', (chunk) => {
      buffer += chunk;
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.t === 'event') onEvent?.(msg.event);
        else if (msg.t === 'result') finish(resolve, msg.result);
        else if (msg.t === 'error') finish(reject, new Error(msg.message));
      }
    });
    socket.on('error', (e) => finish(reject, new Error(`cannot reach Syzygy: ${e.message}`)));
    socket.on('close', () => finish(reject, new Error('Syzygy closed the connection (did the app exit?)')));
  });
}

export function runArgs(options = {}) {
  const args = [];
  const flag = (name, value) => value !== undefined && value !== null && args.push(name, String(value));
  if (options.postgres) args.push('--postgres');
  flag('--pg-image', options.pgImage);
  flag('--pg-port', options.pgPort);
  flag('--pg-user', options.pgUser);
  flag('--pg-database', options.pgDatabase);
  flag('--pg-env', options.pgEnv);
  for (const a of options.allow ?? []) args.push('--allow', a);
  flag('--max-callbacks', options.maxCallbacks);
  flag('--max-minutes', options.maxMinutes);
  return args;
}

// Starts `syzygy run` in the background. Resolves with its status once the app is up.
export async function startDetached({ projectDir = process.cwd(), command, options = {} }) {
  if (!command?.length) throw new Error('no command to run');
  const dir = path.join(path.resolve(projectDir), '.syzygy');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(dir, '.gitignore'), '*\n');
  if (findRun(projectDir)?.projectDir === path.resolve(projectDir)) {
    throw new Error('Syzygy is already running in this project (stop it with: syzygy stop)');
  }
  const logFile = path.join(dir, 'app.log');
  const fd = openSync(logFile, 'w', 0o600);
  const child = spawn(process.execPath, [BIN, 'run', ...runArgs(options), '--', ...command], {
    cwd: projectDir,
    detached: true,
    // In the environment, not the arguments: the process list shows those.
    env: options.pgPassword ? { ...process.env, SYZYGY_PG_PASSWORD: String(options.pgPassword) } : process.env,
    stdio: ['ignore', fd, fd],
  });
  closeSync(fd);
  let exit = null;
  child.on('exit', (code) => { exit = code ?? 1; });
  child.unref();

  const started = Date.now();
  let firstClient = 0;
  let processes = 0;
  let changed = 0;
  // Pulling a Postgres image can take minutes the first time.
  const limit = options.postgres ? 600_000 : 60_000;
  while (Date.now() - started < limit) {
    if (exit !== null) {
      const tail = readFileSync(logFile, 'utf8').trim().split('\n').slice(-20).join('\n');
      throw Object.assign(new Error(`syzygy run stopped with code ${exit}:\n${tail}`), { exitCode: exit });
    }
    if (findRun(projectDir)) {
      try {
        const status = await request(projectDir, { cmd: 'status' });
        if (status.clients.length) firstClient ||= Date.now();
        if (status.clients.length !== processes) {
          processes = status.clients.length;
          changed = Date.now();
        }
        const listening = status.clients.some((c) => c.listening.length);
        // A refused run is on its way out: wait for that, and report it.
        // Not while processes are still appearing: a child started with
        // NODE_ENV=production may say so just after its parent listens.
        const ready = listening || (firstClient && Date.now() - firstClient > 2000);
        if (!status.refused && status.appStarted && ready && Date.now() - changed > 750) return status;
      } catch { /* not ready yet */ }
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`syzygy run did not start in time; see ${logFile}`);
}
