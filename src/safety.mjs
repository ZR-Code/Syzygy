// Refusals before anything starts: production, or a database that isn't on this machine.
// Messages name variables, files and hosts; never values.
import { readFileSync, statSync } from 'node:fs';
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

// Wrappers that load env files before starting the program. For each: flags naming a file,
// flags taking some other value, plain flags, and flags that let the file replace real values.
const WRAPPERS = {
  dotenv: { file: /^(-e|-f|--file)$/, value: /^(-v|-p)$/, plain: /^(--help|--debug|--quiet|-q|--no-expand|-o|--override|run)$/, override: /^(-o|--override)$/, files: [] },
  'env-cmd': { file: /^(-f|--file)$/, value: /^$/, plain: /^(--no-override|--silent|--verbose|--expand-envs|--use-shell|-x)$/, override: /^$/, files: [] },
  dotenvx: { file: /^(-f|--env-file)$/, value: /^(-e|--env|-l|--log-level)$/, plain: /^(run|--overload|--override|-o|--quiet|-q|--verbose|-v|--debug|-d|--strict|--no-ops)$/, override: /^(--overload|--override|-o)$/, files: [] },
};

function wrapperArgs(tool, rest, found, where) {
  const rules = WRAPPERS[tool];
  const bases = [];
  let cascade;
  let override = tool === 'env-cmd'; // env-cmd replaces what is set unless told not to
  for (let i = 0; i < rest.length; i++) {
    const [flag, ...joined] = rest[i].split('=');
    const inline = joined.length ? joined.join('=') : undefined;
    if (rest[i] === '--') break;
    if (tool === 'dotenv' && flag === '-c') {
      cascade = inline ?? (rest[i + 1] && !rest[i + 1].startsWith('-') ? rest[++i] : '');
    } else if (rules.file.test(flag)) {
      const file = inline ?? rest[++i];
      if (file) bases.push(file);
    } else if (rules.value.test(flag)) {
      const value = inline ?? rest[++i] ?? '';
      const set = /^(-v|-e|--env)$/.test(flag) && value.match(/^([A-Za-z_]\w*)=([\s\S]*)$/);
      if (set) found.assigned.push({ name: set[1], value: set[2], where });
    } else if (rules.plain.test(flag)) {
      if (rules.override.test(flag)) override = true;
      if (flag === '--no-override') override = false;
    } else if (flag.startsWith('-')) {
      found.unread.push(`Syzygy does not understand "${tool} ${flag}" (in ${where}); check which env files it loads.`);
      break;
    } else break; // the program it starts
  }
  return { bases, cascade, override };
}

function envFiles(tool, rest, cwd, found, where) {
  const named = [];
  const parsed = wrapperArgs(tool, rest, found, where);
  const { bases } = parsed;
  if (parsed.cascade !== undefined) {
    const env = parsed.cascade;
    for (const base of bases.length ? bases : ['.env']) {
      // Parts of a cascade are optional.
      for (const file of [env && `${base}.${env}.local`, `${base}.local`, env && `${base}.${env}`, base]) {
        if (file && read(path.resolve(cwd, file)) !== null) named.push(file);
      }
    }
  } else named.push(...bases);
  for (const file of named) found.named.push({ file: path.resolve(cwd, file), override: parsed.override });
}

// A shell script the command runs: `sh start.sh`, `bash ./start.sh`, `./start.sh`.
const SHELLS = new Set(['sh', 'bash', 'dash', 'zsh', 'ksh', 'source', '.']);

function shellScript(file, cwd, found, depth) {
  const full = path.resolve(cwd, file);
  if (found.seen.has(full)) return;
  found.seen.add(full);
  let text;
  try {
    const info = statSync(full);
    if (!info.isFile() || info.size > 256 * 1024) return;
    text = readFileSync(full, 'utf8');
  } catch { return; }
  // A file without the ending is a shell script only if its first line says so.
  if (!/\.(ba|z)?sh$/.test(full) && !/^#!.*\b(sh|bash|dash|zsh|ksh)\b/.test(text)) return;
  // Comments go; a # inside a word or quotes stays.
  const code = text.replace(/\\\r?\n/g, ' ').replace(/^((?:[^"'#\n]|"[^"\n]*"|'[^'\n]*'|(?<=\S)#)*)(?<!\S)#.*$/gm, '$1');
  walk(words(code), cwd, `the script ${path.basename(full)}`, found, depth + 1);
}

function look(segment, cwd, where, found, depth) {
  if (depth < DEPTH) {
    const program = segment.findIndex((word) => !/^[A-Za-z_]\w*=/.test(word) && !['exec', 'env', 'export'].includes(word));
    const name = segment[program] ?? '';
    if (SHELLS.has(path.basename(name))) {
      const rest = segment.slice(program + 1);
      // With -c the next word is the program itself, walked below.
      if (!rest.some((word) => /^-[a-z]*c[a-z]*$/.test(word))) {
        const file = rest.find((word) => !word.startsWith('-'));
        if (file) shellScript(file, cwd, found, depth);
      }
    } else if (name.includes('/') || name.endsWith('.sh')) {
      if (/\.sh$|^\.{0,2}\//.test(name) && !/\.(c|m)?[jt]sx?$/.test(name)) shellScript(name, cwd, found, depth);
    }
  }
  for (let i = 0; i < segment.length; i++) {
    const word = segment[i];
    const assign = word.match(/^([A-Za-z_]\w*)=([\s\S]*)$/);
    if (assign) found.assigned.push({ name: assign[1], value: assign[2], where });
    const tool = path.basename(word);
    if (Object.hasOwn(WRAPPERS, tool)) envFiles(tool, segment.slice(i + 1), cwd, found, where);
    // dotenvx has its own --env-file, read above.
    const envFile = word.match(/^--env-file(?:-if-exists)?(?:=(.*))?$/);
    if (envFile) found.named.push({ file: path.resolve(cwd, envFile[1] ?? segment[i + 1] ?? ''), optional: word.includes('-if-exists') });
    // node -r dotenv/config reads the file these name
    const config = word.match(/^(?:dotenv_config_path|DOTENV_CONFIG_PATH)=(.*)$/);
    if (config) found.named.push({ file: path.resolve(cwd, config[1]) });
    if (/^dotenv_config_override=(true|1)$/.test(word)) found.override = true;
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
  const found = { assigned: [], named: [], unread: [], seen: new Set() };
  // An argv array has no shell operators, but "a && b" inside one word is walked too.
  walk(argv, cwd, 'the command', found);
  if (env.DOTENV_CONFIG_PATH) found.named.push({ file: path.resolve(cwd, env.DOTENV_CONFIG_PATH) });
  warnings.push(...found.unread);
  for (const { file, optional } of found.named) {
    if (!optional && read(file) === null) warnings.push(`The env file ${path.relative(cwd, file) || file} named for this run could not be read, so it was not checked.`);
  }

  // Files, then the real environment on top, then what the command itself sets.
  const merged = {};
  const origin = {};
  const lower = [];
  const label = (file) => path.relative(cwd, file) || file;
  const files = [...found.named.map((n) => ({ file: n.file, label: label(n.file) })),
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
  // A file loaded with override replaces what the environment had.
  for (const { file, override } of found.named) {
    if (!override && !found.override) continue;
    for (const [name, entry] of Object.entries(parseEnvFile(read(file) ?? ''))) {
      effective[name] = entry.expand ? expand(entry.value, real) : entry.value;
      origin[name] = label(file);
    }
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
