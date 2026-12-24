// Finds libfaketime on this machine and builds the environment that makes a
// process read its clock offset from our clock file.
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Holds sitecustomize.py, which keeps Python working beside the library.
const PYTHON = fileURLToPath(new URL('./python', import.meta.url));

function candidates() {
  const list = [];
  if (process.platform === 'linux') {
    const roots = ['/usr/lib', '/usr/local/lib', '/usr/lib64'];
    try {
      for (const d of readdirSync('/usr/lib')) if (d.endsWith('-linux-gnu')) roots.push(`/usr/lib/${d}`);
    } catch { /* no /usr/lib */ }
    for (const root of roots) {
      // The MT build is the thread-safe one, and Node is multithreaded.
      list.push(`${root}/faketime/libfaketimeMT.so.1`, `${root}/faketime/libfaketime.so.1`);
    }
  } else if (process.platform === 'darwin') {
    for (const root of ['/opt/homebrew/lib', '/usr/local/lib', '/opt/homebrew/opt/libfaketime/lib']) {
      list.push(`${root}/faketime/libfaketime.1.dylib`);
    }
  }
  return list;
}

export function clockLine(offsetMs) {
  return `+${(offsetMs / 1000).toFixed(6).padStart(17, '0')}\n`;
}

// Python runs our sitecustomize.py, with or without the library: it reports itself there.
export const pythonPath = (base = {}) => [PYTHON, base.PYTHONPATH].filter(Boolean).join(':');

export function faketimeEnv(lib, clockFile, base = {}) {
  const env = {
    FAKETIME_TIMESTAMP_FILE: clockFile,
    FAKETIME_NO_CACHE: '1',
    FAKETIME_DONT_FAKE_MONOTONIC: '1',
    DONT_FAKE_MONOTONIC: '1',
    NO_FAKE_STAT: '1',
    // Its shared memory is only for features we don't use, and a child running
    // as another user can hang on it.
    FAKETIME_DISABLE_SHM: '1',
    PYTHONPATH: pythonPath(base),
  };
  if (process.platform === 'darwin') {
    env.DYLD_INSERT_LIBRARIES = [lib, base.DYLD_INSERT_LIBRARIES].filter(Boolean).join(':');
    env.DYLD_FORCE_FLAT_NAMESPACE = '1';
  } else {
    env.LD_PRELOAD = [lib, base.LD_PRELOAD].filter(Boolean).join(':');
  }
  return env;
}

// Returns the library only if a Node started with it really sees a shifted clock.
export async function findFaketime(env = process.env) {
  if (env.SYZYGY_NO_FAKETIME === '1') return null;
  const list = env.SYZYGY_FAKETIME_LIB ? [env.SYZYGY_FAKETIME_LIB] : candidates();
  for (const lib of list) {
    if (existsSync(lib) && (await works(lib, env))) return lib;
  }
  return null;
}

async function works(lib, base) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'syzygy-probe-'));
  const file = path.join(dir, 'clock');
  writeFileSync(file, clockLine(86_400_000));
  const env = { ...base, ...faketimeEnv(lib, file, base) };
  delete env.NODE_OPTIONS;
  delete env.FAKETIME;
  try {
    return await new Promise((resolve) => {
      const before = Date.now();
      execFile(process.execPath, ['-e', 'process.stdout.write(String(Date.now()))'], { env, timeout: 10_000 }, (err, stdout) => {
        resolve(!err && Math.abs(Number(stdout) - before - 86_400_000) < 60_000);
      });
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
