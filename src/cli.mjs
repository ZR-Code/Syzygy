import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openStore } from './store.mjs';
import { openDb, normalizeDbUrl } from './db/index.mjs';
import { startProxy } from './record.mjs';
import { checkAction } from './replay.mjs';
import { emptyNoise, summarize } from './effect.mjs';
import { listLines, checkLines, publicResult, showText, safePath } from './report.mjs';
import { writeSteps } from './steps.mjs';
import { checkEnv, parseApp, sleep, UserError } from './util.mjs';

const BIN = fileURLToPath(new URL('../bin/syzygy.mjs', import.meta.url));
const USAGE = `syzygy record --app http://localhost:3000 --db <postgres://...|sqlite:/path.db> [--port 4400] [--detach]
syzygy stop
syzygy list [--json]
syzygy check [a1 a2 ...] [--tries 20] [--quick] [--reset-cmd "..."] [--json]
syzygy show <id>
syzygy recheck <finding id>
syzygy reset <id>`;

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

export async function main(argv) {
  const { values: opt, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      app: { type: 'string' }, db: { type: 'string' }, port: { type: 'string' }, detach: { type: 'boolean' },
      json: { type: 'boolean' }, tries: { type: 'string' }, quick: { type: 'boolean' }, 'reset-cmd': { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  const [command, ...args] = positionals;
  const store = openStore();
  if (command === 'record') return record(store, opt, argv);
  if (command === 'stop') return stop(store);
  if (command === 'list') {
    store.session();
    const actions = store.actions(), noop = store.read('noop.json', []);
    if (!opt.json) return console.log(listLines(actions, noop));
    return console.log(JSON.stringify({
      actions: actions.map((a) => ({ id: a.id, method: a.method, path: safePath(a.path), status: a.response.status, effect: summarize(a.effect) })),
      changedNothing: noop.map((n) => ({ ...n, path: safePath(n.path) })),
    }, null, 2));
  }
  if (command === 'check') return check(store, args, opt);
  if (command === 'recheck') {
    const found = store.read('findings.json', {})[args[0]] ?? (/^a\d+$/.test(args[0] ?? '') ? args[0] : null);
    if (!found) throw new UserError(`no finding "${args[0] ?? ''}"`);
    return check(store, [found], opt);
  }
  if (command === 'show') {
    const id = store.read('findings.json', {})[args[0]] ?? args[0] ?? '';
    const action = store.action(id);
    const result = store.read(`results/${action.id}.json`);
    console.log(showText(action, result));
    if (result?.together) console.log(`\nRedo it by itself: node ${writeSteps(store, action.id, result.verdict)}`);
    return;
  }
  if (command === 'reset') {
    const action = store.action(args[0] ?? '');
    const db = await openDb(store.session().db);
    try { await db.restore(store.loadSnapshot(action.before), store.root, emptyNoise()); }
    finally { db.close(); }
    return console.log(`the database is back to just before ${action.id}`);
  }
  console.log(USAGE);
  if (command && command !== 'help') process.exitCode = 1;
}

async function record(store, opt, argv) {
  checkEnv();
  const session = store.read('session.json');
  if (session?.pid && session.pid !== process.pid && alive(session.pid))
    throw new UserError(`already recording (pid ${session.pid}); run "syzygy stop" first`);
  const app = opt.app ?? session?.app;
  const dbUrl = opt.db ? normalizeDbUrl(opt.db) : session?.db;
  if (!app || !dbUrl) throw new UserError('record needs --app and --db');
  parseApp(app);
  const port = Number(opt.port ?? 4400);
  store.init();

  if (opt.detach) {
    const out = fs.openSync(store.file('record.log'), 'w', 0o600);
    const child = spawn(process.execPath, [BIN, ...argv.filter((a) => a !== '--detach')], { detached: true, stdio: ['ignore', out, out] });
    let exited = false;
    child.on('exit', () => { exited = true; });
    for (let i = 0; i < 300 && !exited; i++) {
      const s = store.read('session.json');
      if (s?.pid === child.pid) {
        child.unref();
        return console.log(`recording in the background: send requests to http://127.0.0.1:${s.port}  (stop with: syzygy stop)`);
      }
      await sleep(100);
    }
    if (!exited) child.kill();
    throw new UserError(`could not start: ${fs.readFileSync(store.file('record.log'), 'utf8').trim()}`);
  }

  const proxy = await startProxy({ store, app, db: dbUrl, port, log: (line) => console.log(line) });
  store.write('session.json', { app, db: dbUrl, port: proxy.port, pid: process.pid });
  console.log(`recording: send requests to http://127.0.0.1:${proxy.port}  (they go to ${app})`);
  await new Promise((resolve) => ['SIGINT', 'SIGTERM'].forEach((s) => process.once(s, resolve)));
  await proxy.close();
  store.write('session.json', { app, db: dbUrl, port: proxy.port });
  process.exit(0);
}

async function stop(store) {
  const s = store.session();
  if (!s.pid || !alive(s.pid)) return console.log('not recording');
  process.kill(s.pid, 'SIGTERM');
  for (let i = 0; i < 100 && alive(s.pid); i++) await sleep(100);
  console.log('stopped');
}

async function check(store, ids, opt) {
  checkEnv();
  const session = store.session();
  const target = parseApp(session.app);
  const tries = Number(opt.tries ?? 20);
  if (!Number.isInteger(tries) || tries < 1) throw new UserError('--tries must be a positive number');
  const actions = ids.length ? ids.map((id) => store.action(id)) : store.actions();
  if (!actions.length) throw new UserError('no recorded actions to check');
  if (session.pid && alive(session.pid))
    console.error('note: still recording; do not send requests through the proxy while checking');

  const db = await openDb(session.db);
  const start = await db.checkpoint(store.root);
  let interrupted = false;
  const onSignal = () => { interrupted = true; console.error('stopping, putting the database back...'); };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  const results = [];
  try {
    for (const action of actions) {
      if (interrupted) break;
      let result;
      try {
        result = await checkAction({ store, db, target, action, tries, quick: opt.quick, resetCmd: opt['reset-cmd'] });
      } catch (e) {
        if (e.name !== 'UserError' || /restore|production/.test(e.message)) throw e;
        result = { id: action.id, method: action.method, path: action.path, verdict: "couldn't test", reason: e.message, notes: [], ms: 0 };
      }
      if (interrupted) break;
      const findings = store.read('findings.json', {});
      let finding = Object.keys(findings).find((f) => findings[f] === action.id);
      if (!finding && /^(CONFIRMED|REVIEW)/.test(result.verdict)) {
        finding = `f${Object.keys(findings).length + 1}`;
        store.write('findings.json', { ...findings, [finding]: action.id });
      }
      if (/^(CONFIRMED|REVIEW)/.test(result.verdict)) result.finding = finding;
      store.write(`results/${action.id}.json`, result);
      if (result.together) writeSteps(store, action.id, result.verdict);
      results.push(result);
      if (!opt.json) console.log(checkLines(result) + '\n');
    }
  } finally {
    await db.restore(start, store.root, emptyNoise()).catch(async (e) => {
      // Data that changes by itself never matches exactly; anything else is worth saying.
      console.error(`warning: putting the database back as it was before the check: ${e.message}`);
    });
    db.close();
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
  }
  if (opt.json) console.log(JSON.stringify(results.map(publicResult), null, 2));
  else {
    const count = (p) => results.filter((r) => r.verdict.startsWith(p)).length;
    console.log(`${count('CONFIRMED')} confirmed, ${count('REVIEW')} to review, ${count('no problem')} with no problem found, ${count("couldn't")} not tested. Details: syzygy show <id>`);
  }
}
