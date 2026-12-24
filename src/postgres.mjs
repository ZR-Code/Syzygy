// A disposable Postgres in Docker, on the same virtual clock (libfaketime inside the container).
// The offset is written into the container over one long-lived `docker exec`, so no bind mounts:
// it behaves the same on Linux and where Docker runs in a VM.
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';

export const DEFAULT_IMAGE = 'postgres:17';
const CLOCK = '/syzygy/clock';
const LIB = '/syzygy/libfaketime.so.1';
const WAIT = '/syzygy/wait.so';
const CLAIM = '/syzygy/claimed';
const CLAIM_SECONDS = 30;

// The container's first process. Postgres starts only once Syzygy has attached the session whose
// end shuts it down; a run that is killed before that leaves a container that just exits.
const WAIT_FOR_OWNER = `trap 'exit 1' INT TERM
i=0
while [ ! -e ${CLAIM} ]; do
  i=$((i+1))
  [ "$i" -le ${CLAIM_SECONDS * 10} ] || exit 1
  sleep 0.1
done
exec "$@"`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const clockLine = (ms) => `+${(ms / 1000).toFixed(6).padStart(17, '0')}`;

function docker(args, { env, input, timeout = 120_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'], timeout });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => reject(e.code === 'ENOENT'
      ? new Error('Docker is needed for --postgres, but the `docker` command was not found. Install Docker (or Colima) and try again.')
      : e));
    child.on('close', (code) => {
      if (code === 0) return resolve(out.trim());
      reject(Object.assign(new Error(`docker ${args[0]} failed: ${err.trim().split('\n').slice(-6).join('\n') || `exit ${code}`}`), { stderr: err }));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

// libfaketime switches faking off while a thread sits in one of its wrapped wait calls, so a signal
// handler that runs then reads REAL time: with the clock ahead, statement_timeout, lock_timeout and
// deadlock checks fire late by the whole offset. These send the relative waits straight to the kernel.
const WAIT_C = `#define _GNU_SOURCE
#include <poll.h>
#include <signal.h>
#include <sys/epoll.h>
#include <sys/select.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>

int epoll_pwait(int fd, struct epoll_event *ev, int max, int ms, const sigset_t *mask) {
  return syscall(SYS_epoll_pwait, fd, ev, max, ms, mask, _NSIG / 8);
}
int epoll_wait(int fd, struct epoll_event *ev, int max, int ms) {
  return epoll_pwait(fd, ev, max, ms, 0);
}
int ppoll(struct pollfd *fds, nfds_t n, const struct timespec *timeout, const sigset_t *mask) {
  struct timespec left;
  if (timeout) left = *timeout;
  return syscall(SYS_ppoll, fds, n, timeout ? &left : 0, mask, _NSIG / 8);
}
int poll(struct pollfd *fds, nfds_t n, int ms) {
  struct timespec t = { ms / 1000, (ms % 1000) * 1000000L };
  return ppoll(fds, n, ms < 0 ? 0 : &t, 0);
}
int select(int n, fd_set *r, fd_set *w, fd_set *e, struct timeval *tv) {
  struct timespec t = { 0, 0 };
  if (tv) { t.tv_sec = tv->tv_sec; t.tv_nsec = tv->tv_usec * 1000; }
  int rc = syscall(SYS_pselect6, n, r, w, e, tv ? &t : 0, 0);
  if (tv) { tv->tv_sec = t.tv_sec; tv->tv_usec = t.tv_nsec / 1000; }
  return rc;
}
int nanosleep(const struct timespec *req, struct timespec *rem) {
  return syscall(SYS_nanosleep, req, rem);
}
`;

function dockerfile(base) {
  return `FROM ${base} AS shim
USER root
RUN set -e; \\
    if command -v apk >/dev/null; then apk add --no-cache gcc musl-dev linux-headers; \\
    else rm -f /etc/apt/sources.list.d/pgdg*; apt-get update; apt-get install -y --no-install-recommends gcc libc6-dev; fi
COPY wait.c /tmp/wait.c
RUN gcc -shared -fPIC -O2 -o /tmp/wait.so /tmp/wait.c

FROM ${base}
USER root
RUN set -e; \\
    if command -v apk >/dev/null; then apk add --no-cache libfaketime; \\
    else rm -f /etc/apt/sources.list.d/pgdg*; apt-get update; apt-get install -y --no-install-recommends libfaketime; rm -rf /var/lib/apt/lists/*; fi; \\
    mkdir -p /syzygy; \\
    ln -s "$(find /usr/lib /usr/local/lib -name libfaketime.so.1 | head -n 1)" ${LIB}; \\
    test -e ${LIB}; \\
    echo '${clockLine(0)}' > ${CLOCK}; chmod 644 ${CLOCK}
COPY --from=shim /tmp/wait.so ${WAIT}
`;
}

// A build container can't see a proxy on 127.0.0.1, or a name only this machine resolves.
async function proxyRoute(variables) {
  const flags = new Set();
  for (const name of variables.filter((k) => !/no_proxy/i.test(k))) {
    let host;
    try { host = new URL(process.env[name]).hostname.replace(/^\[|\]$/g, ''); } catch { continue; }
    if (/^(localhost|127\.|::1$)/.test(host)) flags.add('--network=host');
    else if (!isIP(host)) {
      const found = await lookup(host, { family: 4 }).catch(() => null);
      if (found) flags.add(`--add-host=${host}:${found.address}`);
    }
  }
  return [...flags];
}

async function buildImage(base, log) {
  if (!/^[\w./:@-]+$/.test(base)) throw new Error(`not a Docker image name: ${base}`);
  const text = dockerfile(base);
  const tag = `syzygy-postgres:${createHash('sha256').update(text).update(WAIT_C).digest('hex').slice(0, 16)}`;
  try {
    await docker(['image', 'inspect', '--format', '{{.Id}}', tag]);
    return tag;
  } catch { /* build it */ }
  log(`building the Postgres image from ${base} (first time only)`);
  const dir = mkdtempSync(path.join(tmpdir(), 'syzygy-image-'));
  try {
    writeFileSync(path.join(dir, 'Dockerfile'), text);
    writeFileSync(path.join(dir, 'wait.c'), WAIT_C);
    // Pass the machine's proxy to the build; these build args are not kept in the image.
    const proxies = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy']
      .filter((k) => process.env[k]);
    await docker(['build', '-t', tag, ...proxies.flatMap((k) => ['--build-arg', k]), ...await proxyRoute(proxies), dir], { timeout: 600_000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return tag;
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

const mine = new Set(); // containers this process is using

// Containers left by a run of this project that died.
async function removeLeftovers(project, log) {
  const rows = await docker(['ps', '-a', '--filter', `label=syzygy.project=${project}`,
    '--format', '{{.ID}} {{.Label "syzygy.pid"}} {{.Label "syzygy.host"}} {{.Names}}']);
  for (const row of rows.split('\n').filter(Boolean)) {
    const [id, pid, host] = row.split(' ');
    const name = row.slice(row.lastIndexOf(' ') + 1);
    if (mine.has(name) || (host === hostname() && Number(pid) !== process.pid && pidAlive(Number(pid)))) continue;
    log('removing a Postgres container left over from an earlier run');
    await docker(['rm', '-f', '-v', id]).catch(() => {});
  }
}

// A long-lived process answering one line of output per line of input, in order.
function lineSession(args, env) {
  // Its own process group: Ctrl-C in the terminal must not take the database down under the app.
  const child = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'], detached: true, env: { ...process.env, ...env } });
  const waiting = [];
  let buffer = '';
  let errors = '';
  let dead = false;
  const die = () => {
    dead = true;
    for (const w of waiting.splice(0)) w.reject(new Error(`lost the connection to the Postgres container ${errors.trim().slice(-300)}`));
  };
  child.stdout.on('data', (d) => {
    buffer += d;
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) waiting.shift()?.resolve(line);
    }
  });
  child.stderr.on('data', (d) => { errors = (errors + d).slice(-2000); });
  child.stdin.on('error', die);
  child.on('error', die);
  child.on('close', die);
  return {
    get dead() { return dead; },
    ask(line, timeout = 15_000) {
      if (dead) return Promise.reject(new Error('lost the connection to the Postgres container'));
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('the Postgres container did not answer'));
          child.kill('SIGKILL');
        }, timeout);
        waiting.push({
          resolve: (v) => { clearTimeout(timer); resolve(v); },
          reject: (e) => { clearTimeout(timer); reject(e); },
        });
        child.stdin.write(`${line}\n`);
      });
    },
    close() {
      dead = true;
      child.stdin.end();
      child.kill();
    },
  };
}

export async function startPostgres({
  projectDir = process.cwd(), image, port, user = 'postgres', password, database = 'app', clockFile, log = () => {},
} = {}) {
  try {
    await docker(['version', '--format', '{{.Server.Version}}'], { timeout: 20_000 });
  } catch (e) {
    throw new Error(/was not found/.test(e.message) ? e.message
      : `Docker is needed for --postgres, but it is not reachable. Is it running? (${e.message.split('\n').pop()})`);
  }
  // The variable keeps a chosen password out of the process list.
  const secret = password || process.env.SYZYGY_PG_PASSWORD || randomBytes(18).toString('hex');
  let real = path.resolve(projectDir);
  try { real = realpathSync(real); } catch { /* keep */ }
  const project = createHash('sha256').update(real).digest('hex').slice(0, 16);
  await removeLeftovers(project, log);
  const tag = await buildImage(image || DEFAULT_IMAGE, log);

  let offset = 0;
  if (clockFile) {
    try {
      const seconds = Number(readFileSync(clockFile, 'utf8').trim());
      if (seconds > 0) offset = Math.round(seconds * 1000);
    } catch { /* no clock yet */ }
  }

  const faketime = {
    LD_PRELOAD: `${WAIT} ${LIB}`,
    FAKETIME_TIMESTAMP_FILE: CLOCK,
    FAKETIME_NO_CACHE: '1',
    FAKETIME_DONT_FAKE_MONOTONIC: '1',
    DONT_FAKE_MONOTONIC: '1',
    NO_FAKE_STAT: '1',
    // Without this the server hangs: the root entrypoint's shared memory can't be opened by user postgres.
    FAKETIME_DISABLE_SHM: '1',
  };
  const [entrypoint, cmd] = (await docker(['image', 'inspect', '--format', '{{json .Config.Entrypoint}}\n{{json .Config.Cmd}}', tag]))
    .split('\n').map((line) => JSON.parse(line) || []);
  const container = `syzygy-pg-${project.slice(0, 8)}-${randomBytes(4).toString('hex')}`;
  // --rm and rm -v: no container or anonymous volume is left behind.
  await docker(['run', '-d', '--rm', '--name', container,
    '--label', 'syzygy=1', '--label', `syzygy.project=${project}`, '--label', `syzygy.pid=${process.pid}`,
    '--label', `syzygy.host=${hostname()}`,
    '-p', `127.0.0.1:${port ? Number(port) : ''}:5432`,
    '-e', 'POSTGRES_USER', '-e', 'POSTGRES_PASSWORD', '-e', 'POSTGRES_DB',
    ...Object.entries(faketime).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
    '--entrypoint', 'sh', tag, '-c', WAIT_FOR_OWNER, 'sh', ...entrypoint, ...cmd], { env: { POSTGRES_USER: user, POSTGRES_PASSWORD: secret, POSTGRES_DB: database } });

  mine.add(container);
  let writer;
  let reader;
  let stopped = false;
  const remove = async () => {
    stopped = true;
    mine.delete(container);
    writer?.close();
    reader?.close();
    await docker(['rm', '-f', '-v', container]).catch((e) => {
      if (!/No such container|already in progress/i.test(e.stderr || '')) throw e;
    });
    // With --rm the daemon may still be removing it.
    for (let i = 0; i < 100; i++) {
      if (!(await docker(['ps', '-aq', '--filter', `name=^${container}$`]))) return;
      await sleep(100);
    }
  };

  // Writes in place at position 0 (1<>): a reader never sees an empty or half file.
  // It claims the container; if Syzygy dies, stdin closes and the container shuts itself down.
  // The signal is repeated because a process 1 still starting up may ignore the first.
  const openWriter = () => lineSession(['exec', '-i', '-u', 'root', container, 'sh', '-c',
    `: > ${CLAIM}; while IFS= read -r l; do printf '%s\\n' "$l" 1<> ${CLOCK} && echo ok; done; while kill -INT 1 2>/dev/null; do sleep 1; done`]);
  // Connected to `postgres`, so the app can still drop and recreate its own database.
  const openReader = () => lineSession(['exec', '-i', '-e', 'PGPASSWORD', container,
    'psql', '-X', '-q', '-A', '-t', '-h', '127.0.0.1', '-U', user, '-d', 'postgres'], { PGPASSWORD: secret });

  let queue = Promise.resolve();
  const serial = (fn) => {
    const result = queue.then(() => {
      if (stopped) throw new Error('Postgres has been stopped');
      return fn();
    });
    queue = result.catch(() => {});
    return result;
  };

  const write = async (ms) => {
    if (!Number.isFinite(ms) || ms < 0) throw new Error(`not a clock offset: ${ms}`);
    if (!writer || writer.dead) writer = openWriter();
    if ((await writer.ask(clockLine(ms))) !== 'ok') throw new Error('could not set the Postgres clock');
    offset = ms;
  };
  const query = async () => {
    for (let attempt = 0; ; attempt++) {
      if (!reader || reader.dead) reader = openReader();
      try {
        const value = Number(await reader.ask('select extract(epoch from clock_timestamp()) * 1000;', 5000));
        if (!Number.isFinite(value)) throw new Error('unreadable answer from Postgres');
        return value;
      } catch (e) {
        reader.close();
        // A session timeout or a restart inside Postgres closes it; try once more.
        if (attempt >= 2) throw e;
      }
    }
  };

  let mapped;
  try {
    // Claim it before anything else (this also sets the clock Postgres will start on).
    await serial(() => write(offset));
    mapped = Number((await docker(['port', container, '5432/tcp'])).split('\n')[0].split(':').pop());
    // TCP only answers once first-time setup is over.
    const deadline = Date.now() + 90_000;
    let logs = '';
    for (;;) {
      try {
        await docker(['exec', container, 'pg_isready', '-q', '-h', '127.0.0.1', '-U', user, '-d', database]);
        break;
      } catch {
        logs = await docker(['logs', '--tail', '8', container]).then((o) => o, () => logs);
        const running = await docker(['ps', '-q', '--filter', `name=^${container}$`]);
        if (!running || Date.now() > deadline) throw new Error(`Postgres did not start.\n${logs.replaceAll(secret, '***')}`);
        await sleep(200);
      }
    }
    await serial(query);
  } catch (e) {
    await remove().catch(() => {});
    throw e;
  }

  const env = {
    DATABASE_URL: `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(secret)}@127.0.0.1:${mapped}/${encodeURIComponent(database)}`,
    PGHOST: '127.0.0.1',
    PGPORT: String(mapped),
    PGUSER: user,
    PGPASSWORD: secret,
    PGDATABASE: database,
  };

  return {
    url: env.DATABASE_URL,
    env,
    port: mapped,
    container,
    setOffset: (ms) => serial(() => write(ms)),
    now: () => serial(query),
    reset: () => serial(() => write(0)),
    stop: remove,
  };
}
