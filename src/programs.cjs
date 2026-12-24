'use strict';
// Which programs can't follow the virtual clock, and the list of those that ran on real time.
// A process may be gone long before anyone looks, so each is written down as it starts: by the
// guard in the Node process that starts it, or by python/sitecustomize.py from inside Python.
const fs = require('node:fs');
const path = require('node:path');

const { appendFileSync, readFileSync, statSync } = fs; // an app may mock these later
const reportFile = (clockFile) => `${clockFile}.realtime`;

// ---- what a program is -------------------------------------------------------

const PYTHON = /^(python|pypy)[\d.]*$/;
const SHELL = /^(sh|bash|dash|zsh)$/;
// Never worth a mention: they only wait or pass text on, or (esbuild) never read the date.
const HARMLESS = /^(node(js)?|sh|bash|dash|zsh|env|sleep|cat|tee|ps|esbuild)$/;

const cache = new Map();

function resolveProgram(file, env, cwd) {
  const from = cwd ? path.resolve(String(cwd)) : process.cwd();
  if (file.includes('/')) return path.resolve(from, file);
  for (const dir of String(env?.PATH ?? '/usr/bin:/bin').split(':')) {
    const full = path.resolve(from, dir || '.', file);
    try {
      fs.accessSync(full, fs.constants.X_OK);
      if (statSync(full).isFile()) return full;
    } catch { /* not there */ }
  }
  return null;
}

function read(fd, at, length) {
  const buffer = Buffer.alloc(length);
  return buffer.subarray(0, fs.readSync(fd, buffer, 0, length, at));
}

// An ELF program without a loader ignores LD_PRELOAD. So does Go, which reads the time without
// the C library even when it is linked to it; its build-id note gives it away.
function elf(fd, head) {
  const wide = head[4] === 2;
  if (head[5] !== 1) return ''; // big-endian: not looked into
  const table = wide ? Number(head.readBigUInt64LE(0x20)) : head.readUInt32LE(0x1c);
  const size = head.readUInt16LE(wide ? 0x36 : 0x2a);
  const count = head.readUInt16LE(wide ? 0x38 : 0x2c);
  if (!size || !count || count > 200) return '';
  const headers = read(fd, table, size * count);
  let loader = false;
  for (let at = 0; at + size <= headers.length; at += size) {
    const type = headers.readUInt32LE(at);
    if (type === 3) loader = true; // PT_INTERP
    if (type !== 4) continue; // PT_NOTE
    const offset = wide ? Number(headers.readBigUInt64LE(at + 8)) : headers.readUInt32LE(at + 4);
    const length = wide ? Number(headers.readBigUInt64LE(at + 32)) : headers.readUInt32LE(at + 16);
    const align = (wide ? Number(headers.readBigUInt64LE(at + 48)) : headers.readUInt32LE(at + 28)) === 8 ? 8 : 4;
    const notes = read(fd, offset, Math.min(length, 4096));
    const up = (n) => Math.ceil(n / align) * align;
    for (let n = 0; n + 12 <= notes.length;) {
      const name = notes.readUInt32LE(n);
      if (name === 4 && notes.toString('latin1', n + 12, n + 16) === 'Go\0\0') return 'go';
      n = up(up(n + 12 + name) + notes.readUInt32LE(n + 4));
    }
  }
  return loader ? '' : 'static';
}

// What the file itself says, read once per file.
function look(file) {
  try {
    const stat = statSync(file);
    const key = `${file}|${stat.mtimeMs}|${stat.size}|${stat.mode}`;
    let info = cache.get(key);
    if (info) return info;
    // The loader drops LD_PRELOAD for a program that takes on another user or group.
    const raised = (stat.mode & 0o4000 && stat.uid !== process.getuid?.())
      || (stat.mode & 0o2000 && stat.mode & 0o010 && stat.gid !== process.getgid?.());
    info = { why: raised ? 'setuid' : '' };
    try {
      const fd = fs.openSync(file, 'r');
      try {
        const head = read(fd, 0, 256);
        if (head.toString('latin1', 0, 2) === '#!') {
          info.shebang = head.toString('utf8', 2).split('\n')[0].trim().split(/\s+/);
        } else if (!raised && head.toString('latin1', 0, 4) === '\x7fELF' && !/^ld[-.]/.test(path.basename(file))) {
          info.why = elf(fd, head);
        }
      } finally {
        fs.closeSync(fd);
      }
    } catch { /* may be run but not read */ }
    if (cache.size > 2000) cache.clear();
    cache.set(key, info);
    return info;
  } catch {
    return null;
  }
}

const cannotFollow = (file) => look(file)?.why ?? '';

// -I, -E and -S make Python skip its environment or site files, sitecustomize.py with them.
function isolated(args) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!/^-./.test(arg) || /^-[cm]/.test(arg)) return false;
    if (/^-[A-Za-z]*[IES]/.test(arg)) return true;
    if (arg === '-W' || arg === '-X') i++;
  }
  return false;
}

// Enough to tell which script it was, and no more: arguments can hold secrets.
function pythonName(program, args) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-m') return `${program} -m ${args[i + 1]}`;
    if (/^-[A-Za-z]*c/.test(arg)) return `${program} -c`;
    if (arg === '-W' || arg === '-X') i++;
    else if (!arg.startsWith('-')) return `${program} ${path.basename(arg)}`;
  }
  return program;
}

// The program a start would really run, through PATH and shebang lines:
// { python, isolated, why, name }, or null when there is no telling.
function inspect(file, args, env, cwd, depth = 0) {
  const full = resolveProgram(String(file), env, cwd);
  const info = full && look(full);
  if (!info) return null;
  const rest = (args || []).slice(1).map(String);
  const program = path.basename(full);
  let real = program;
  try { real = path.basename(fs.realpathSync(full)); } catch { /* keep the name */ }
  if (PYTHON.test(program) || PYTHON.test(real)) {
    return { python: true, isolated: isolated(rest), why: 'python', name: pythonName(program, rest) };
  }
  if (info.shebang && depth < 3) {
    const [first, ...words] = info.shebang;
    let interpreter = first;
    if (path.basename(first) === 'env') {
      while (words.length && /^(-|\w+=)/.test(words[0])) words.shift();
      interpreter = words.shift();
    }
    if (interpreter) return inspect(interpreter, [interpreter, ...words, full, ...rest], env, cwd, depth + 1);
  }
  return { python: false, why: info.why, name: program };
}

// The programs a `sh -c` command line names first. Python there reports itself.
function shellPrograms(file, args, env, cwd) {
  if (!SHELL.test(path.basename(String(file)))) return [];
  const at = (args || []).indexOf('-c');
  if (at < 0 || typeof args[at + 1] !== 'string') return [];
  return args[at + 1].slice(0, 4000).split(/&&|\|\||[;|&\n()]/).slice(0, 20).flatMap((segment) => {
    const words = segment.trim().split(/\s+/);
    while (words.length && /^(\w+=.*|exec|nohup|time|command)$/.test(words[0])) words.shift();
    const word = (words[0] || '').replace(/^["']|["']$/g, '');
    if (!word || /[$`<>*?"'=]/.test(word)) return [];
    const found = inspect(word, [word], env, cwd);
    return found && !found.python && found.why ? [found] : [];
  });
}

// What to write down about a start, as [{ kind, name }]. `preloaded`: libfaketime is in use.
function realTime(found, preloaded) {
  if (!found) return [];
  if (found.python) return [{ kind: 'python', name: found.name }];
  if (HARMLESS.test(found.name)) return [];
  const kind = found.why || (preloaded ? '' : 'nolib');
  return kind ? [{ kind, name: found.name }] : [];
}

// ---- the list ------------------------------------------------------------

function report(clockFile, pid, kind, name) {
  try {
    appendFileSync(reportFile(clockFile), `${pid}\t${kind}\t${String(name).replace(/[^\x20-\x7e]/g, '?').slice(0, 100)}\n`);
  } catch { /* never break the app */ }
}

function createReport(clockFile) {
  fs.writeFileSync(reportFile(clockFile), '');
  fs.chmodSync(reportFile(clockFile), 0o622); // a child running as another user can still add itself
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

const WHY = {
  static: 'statically linked, so the virtual clock does not reach it',
  go: 'a Go program, which reads the time past the virtual clock',
  setuid: 'setuid, so the system drops the clock library',
  nolib: 'libfaketime is not installed',
};

// Called when an advance begins; the function it returns, at the end, gives what ran on real
// time in between, including what was already running when it began.
function watch(clockFile) {
  const rows = () => {
    try {
      return readFileSync(reportFile(clockFile), 'utf8').split('\n').filter(Boolean).map((line) => {
        const [pid, kind, name] = line.split('\t');
        return { pid: Number(pid), kind, name };
      }).filter((r) => r.pid > 0 && r.name);
    } catch {
      return [];
    }
  };
  const before = rows();
  const running = before.filter((r) => alive(r.pid));
  return (known = new Set()) => {
    const seen = new Map([...running, ...rows().slice(before.length)].map((r) => [r.pid, r]));
    const failed = new Map(); // Python, and anything still running: the clocks disagree
    const passed = new Map(); // gone again: a warning
    for (const r of seen.values()) {
      if (known.has(r.pid) || /esbuild/.test(r.name)) continue;
      const staying = r.kind !== 'python' && alive(r.pid);
      const group = r.kind === 'python' || staying ? failed : passed;
      const key = `${r.kind}\t${r.name}`;
      const entry = group.get(key) ?? { ...r, staying, count: 0 };
      entry.count += 1;
      group.set(key, entry);
    }
    return {
      entries: [...failed.values()].map((r) => ({
        name: `${r.name} (pid ${r.pid}${r.count > 1 ? ` and ${r.count - 1} more` : ''})`,
        kind: 'process',
        pid: r.pid,
        offBy: null,
        ok: false,
        note: r.staying ? 'not on the clock' : 'ran on real time',
      })),
      warnings: [...passed.values()].map((r) =>
        `ran on real time during the advance: ${r.name} (${WHY[r.kind] ?? r.kind})${r.count > 1 ? `, ${r.count} times` : ''}. That is harmless if it never reads the date.`),
    };
  };
}

module.exports = { cannotFollow, createReport, inspect, realTime, report, shellPrograms, watch };
