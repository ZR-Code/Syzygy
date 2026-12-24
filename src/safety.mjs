// Refusals before anything starts: production, or a database that isn't on this machine.
// Messages name variables, files and hosts; never values.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import scan from './scan.cjs';

const { scanEnv } = scan;

// Highest precedence first, as Next.js and Vite read them in development.
const ENV_FILES = ['.env.development.local', '.env.local', '.env.development', '.env'];
const DEPTH = 6;

const read = (file) => {
  try { return readFileSync(file, 'utf8'); } catch { return null; }
};

function parseEnvFile(text) {
  const out = {};
  const line = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][\w.-]*)[ \t]*[=:][ \t]*("(?:\\[\s\S]|[^"\\])*"|'[^']*'|`[^`]*`|[^\r\n]*)/gm;
  for (const [, name, raw] of text.replace(/^\uFEFF/, '').matchAll(line)) {
    const quote = /^["'`]/.test(raw) && raw.length > 1 && raw.endsWith(raw[0]) ? raw[0] : '';
    const value = quote ? raw.slice(1, -1) : raw.replace(/\s+#.*$/, '').trim();
    out[name] = { value, expand: quote !== "'" };
  }
  return out;
}

// ${VAR}, $VAR and ${VAR:-default}, as dotenv-expand does.
function expand(value, lookup, depth = 0) {
  if (depth > 4) return value;
  return value.replace(/(?<!\\)\$(?:\{(\w+)(?::?-([^}]*))?\}|([A-Za-z_]\w*))/g, (_, braced, fallback, bare) => {
    const found = lookup(braced || bare);
    return found === undefined || found === '' ? fallback ?? '' : expand(found, lookup, depth + 1);
  });
}

function words(command) {
  const out = [];
  for (const m of command.matchAll(/&&|\|\||[;|&()\n]|(?:[^\s;|&()"'\\]|\\.|"(?:\\.|[^"\\])*"|'[^']*')+/g)) {
    if (/^(&&|\|\||[;|&()\n])$/.test(m[0])) out.push(null);
    else out.push(m[0].replace(/"((?:\\.|[^"\\])*)"|'([^']*)'/g, (_, d, s) => d ?? s));
  }
  return out;
}

const RUNNERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const DIR_FLAG = /^(--prefix|--dir|--cwd|-C)(=(.*))?$/;

// Walks a command and the package.json scripts it starts.
// Collects NAME=value assignments, --env-file arguments and where each was written.
function walk(argv, cwd, where, found, depth = 0) {
  let segment = [];
  for (const word of [...argv, null]) {
    if (word !== null) {
      segment.push(word);
      continue;
    }
    if (segment.length) look(segment, cwd, where, found, depth);
    segment = [];
  }
}

function look(segment, cwd, where, found, depth) {
  for (let i = 0; i < segment.length; i++) {
    const word = segment[i];
    const assign = word.match(/^([A-Za-z_]\w*)=([\s\S]*)$/);
    if (assign) found.assigned.push({ name: assign[1], value: assign[2], where });
    const envFile = word.match(/^--env-file(?:-if-exists)?(?:=(.*))?$/);
    if (envFile) found.files.push(path.resolve(cwd, envFile[1] ?? segment[i + 1] ?? ''));
    // sh -c "...", concurrently "npm run a" "npm run b"
    if (/\s/.test(word) && !assign && depth < DEPTH) walk(words(word), cwd, where, found, depth + 1);
  }
  if (depth >= DEPTH) return;
  for (let i = 0; i < segment.length; i++) {
    const tool = path.basename(segment[i]);
    if (tool === 'run-s' || tool === 'run-p' || tool === 'npm-run-all') {
      for (const name of segment.slice(i + 1)) if (!name.startsWith('-')) script(name, cwd, found, depth);
      return;
    }
    if (!RUNNERS.has(tool)) continue;
    let dir = cwd;
    let ran = false;
    const rest = segment.slice(i + 1);
    for (let j = 0; j < rest.length; j++) {
      const flag = rest[j].match(DIR_FLAG);
      if (flag) {
        dir = path.resolve(cwd, flag[3] ?? rest[++j] ?? '.');
        continue;
      }
      if (rest[j].startsWith('-')) continue;
      if (rest[j] === 'run' || rest[j] === 'run-script' || rest[j] === 'exec' || rest[j] === 'x') {
        ran = true;
        continue;
      }
      // `yarn dev`, `pnpm dev`, `npm start`: a bare word may be a script too.
      if (ran || tool !== 'npm' || /^(start|test|t|stop|restart)$/.test(rest[j])) {
        script(rest[j] === 't' ? 'test' : rest[j], dir, found, depth);
      }
      return;
    }
  }
}

function script(name, cwd, found, depth) {
  const key = `${cwd}\0${name}`;
  if (found.seen.has(key)) return;
  found.seen.add(key);
  let scripts;
  try { scripts = JSON.parse(read(path.join(cwd, 'package.json'))).scripts; } catch { return; }
  const names = name.includes('*') ? Object.keys(scripts || {}).filter((s) => s.startsWith(name.split('*')[0])) : [`pre${name}`, name, `post${name}`];
  for (const n of names) {
    if (typeof scripts?.[n] === 'string') walk(words(scripts[n]), cwd, `package.json script "${n}"`, found, depth + 1);
  }
}

const isProduction = (v) => typeof v === 'string' && v.trim().toLowerCase() === 'production';

export function checkStart({ env = process.env, cwd = process.cwd(), command = [] } = {}) {
  const refusals = [];
  const warnings = [];
  const argv = Array.isArray(command) ? command.map(String) : words(String(command));
  const found = { assigned: [], files: [], seen: new Set() };
  // An argv array has no shell operators, but "a && b" inside one word is walked too.
  walk(argv, cwd, 'the command', found);

  // Files, then the real environment on top, then what the command itself sets.
  const merged = {};
  const origin = {};
  const lower = [];
  const files = [...found.files.map((f) => ({ file: f, label: path.relative(cwd, f) || f })),
    ...ENV_FILES.map((f) => ({ file: path.join(cwd, f), label: f }))];
  for (const { file, label } of files) {
    const text = read(file);
    if (text === null) continue;
    for (const [name, entry] of Object.entries(parseEnvFile(text))) {
      if (name in merged) lower.push({ name, entry, label });
      else {
        merged[name] = entry;
        origin[name] = label;
      }
    }
  }
  const real = (name) => (env[name] !== undefined ? env[name] : merged[name]?.value);
  const value = (entry) => (entry.expand ? expand(entry.value, real) : entry.value);

  const effective = {};
  for (const [name, entry] of Object.entries(merged)) effective[name] = value(entry);
  for (const [name, v] of Object.entries(env)) {
    if (v === undefined) continue;
    effective[name] = v;
    origin[name] = 'the environment';
  }
  for (const a of found.assigned) {
    // Any assignment to NODE_ENV=production counts, even if another one follows.
    if (a.name === 'NODE_ENV' && isProduction(a.value)) refusals.push(`NODE_ENV=production is set in ${a.where}. Syzygy only runs development setups.`);
    const v = expand(a.value, (n) => effective[n]);
    if (v === '') continue;
    effective[a.name] = v;
    origin[a.name] = a.where;
  }

  if (isProduction(effective.NODE_ENV) && !refusals.length) {
    refusals.push(`NODE_ENV=production is set in ${origin.NODE_ENV}. Syzygy only runs development setups.`);
  }
  for (const { variable, host } of scanEnv(effective).remoteDbs) {
    refusals.push(`${variable} in ${origin[variable]} points to a database that is not on this machine (host ${host}).`);
  }
  // A later .env file may be what a plain `dotenv` setup reads, so mention what was overridden.
  for (const { name, entry, label } of lower) {
    for (const { host } of scanEnv({ [name]: value(entry) }).remoteDbs) {
      warnings.push(`${name} in ${label} names an outside database (host ${host}); ${origin[name]} overrides it.`);
    }
  }
  return { refusals: [...new Set(refusals)], warnings: [...new Set(warnings)] };
}
