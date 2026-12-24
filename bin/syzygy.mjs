#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import os from 'node:os';
import { findRun, request, startDetached } from '../src/control.mjs';
import { parseDuration } from '../src/duration.mjs';
import { collapse, formatAdvance, formatRow, formatStatus, zone } from '../src/report.mjs';

const HELP = `Syzygy: fast-forward your app.

  syzygy run [options] -- <dev command>   start the app on a virtual clock
      --detach                            run in the background (log: .syzygy/app.log)
      --postgres [--pg-image postgres:16] [--pg-port N] [--pg-env NAME]
      [--pg-user U] [--pg-password P] [--pg-database D]
      (SYZYGY_PG_PASSWORD=P sets the password without it showing in the process list)
      --allow host[:port]                 permit one outside address (repeatable)
      --max-callbacks N  --max-minutes N  limits for one advance
  syzygy advance <time> [--yes] [--json]  move ahead: 14d, 36h, 90m, 1d12h, "1 week"
      --max-minutes N  --max-callbacks N  limits for this advance only
  syzygy status [--json]
  syzygy timeline [--json]
  syzygy reset                            back to real time and restart (data is not undone)
  syzygy stop
  syzygy exec -- <command>                run a command on the same clock and environment
  syzygy mcp                              MCP server over stdio
`;

const VALUE_FLAGS = {
  '--pg-image': 'pgImage', '--pg-port': 'pgPort', '--pg-user': 'pgUser', '--pg-password': 'pgPassword',
  '--pg-database': 'pgDatabase', '--pg-env': 'pgEnv', '--max-callbacks': 'maxCallbacks', '--max-minutes': 'maxMinutes',
};

function parseRun(args) {
  const options = { allow: [] };
  let detach = false;
  let i = 0;
  for (; i < args.length; i += 1) {
    let [flag, value] = args[i].startsWith('--') && args[i].includes('=') ? [args[i].slice(0, args[i].indexOf('=')), args[i].slice(args[i].indexOf('=') + 1)] : [args[i], undefined];
    if (flag === '--') {
      i += 1;
      break;
    }
    if (!flag.startsWith('-')) break;
    const take = () => {
      if (value !== undefined) return value;
      if (args[i + 1] === undefined || args[i + 1] === '--') throw new Error(`${flag} needs a value`);
      return args[(i += 1)];
    };
    if (flag === '--detach') detach = true;
    else if (flag === '--postgres') options.postgres = true;
    else if (flag === '--allow') options.allow.push(take());
    else if (Object.hasOwn(VALUE_FLAGS, flag)) options[VALUE_FLAGS[flag]] = take();
    else throw new Error(`unknown option for run: ${flag}`);
  }
  const command = args.slice(i);
  if (!command.length) throw new Error('nothing to run. Example: syzygy run -- npm run dev');
  return { options, command, detach };
}

async function advance(args) {
  const json = args.includes('--json');
  const yes = args.includes('--yes') || args.includes('-y');
  const limits = {};
  const words = [];
  for (let i = 0; i < args.length; i += 1) {
    const [flag, inline] = args[i].split('=', 2);
    if (flag === '--max-minutes' || flag === '--max-callbacks') {
      const value = Number(inline ?? args[++i]);
      if (!(value > 0)) throw new Error(`${flag} needs a number above zero`);
      limits[VALUE_FLAGS[flag]] = value;
    } else if (!['--json', '--yes', '-y'].includes(args[i])) words.push(args[i]);
  }
  const ms = parseDuration(words.join(' '));
  const message = { cmd: 'advance', ms, ...limits };
  let result = await request(process.cwd(), { ...message, yes });
  if (result.needsConfirm && process.stdin.isTTY && process.stderr.isTTY && !json) {
    const rl = createInterface({ input: process.stdin, output: process.stderr });
    const answer = await rl.question(`${result.message.replace(' Confirm with --yes.', '')}\nContinue? [y/N] `);
    rl.close();
    if (/^y(es)?$/i.test(answer.trim())) result = await request(process.cwd(), { ...message, yes: true });
  }
  if (json) console.log(JSON.stringify(result.events ? { ...result, events: collapse(result.events) } : result));
  else console.log(formatAdvance(result));
  return result.exitCode;
}

async function exec(args) {
  const command = args[0] === '--' ? args.slice(1) : args;
  if (!command.length) throw new Error('nothing to run. Example: syzygy exec -- node migrate.js');
  const { env } = await request(process.cwd(), { cmd: 'env' });
  const merged = { ...process.env, ...env };
  delete merged.FAKETIME;
  return new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), { stdio: 'inherit', env: merged });
    child.on('error', (error) => {
      console.error(`syzygy: could not run "${command[0]}": ${error.message}`);
      resolve(127);
    });
    child.on('exit', (code, signal) => resolve(code ?? 128 + (os.constants.signals[signal] ?? 0)));
  });
}

async function main([name, ...args]) {
  switch (name) {
    case 'run': {
      const { options, command, detach } = parseRun(args);
      // Take a password given as a flag out of the process list.
      if (options.pgPassword) process.title = 'syzygy run';
      if (detach) {
        const status = await startDetached({ projectDir: process.cwd(), command, options });
        console.log(`Started in the background. Output goes to .syzygy/app.log\n${formatStatus(status)}`);
        return 0;
      }
      const { runController } = await import('../src/controller.mjs');
      return runController({ projectDir: process.cwd(), command, options });
    }
    case 'advance':
      return advance(args);
    case 'status': {
      if (!findRun(process.cwd())) {
        console.log(args.includes('--json') ? '{"running":false}' : 'Syzygy is not running here.');
        return 1;
      }
      const status = await request(process.cwd(), { cmd: 'status' });
      console.log(args.includes('--json') ? JSON.stringify(status) : formatStatus(status));
      return 0;
    }
    case 'timeline': {
      const { rows } = await request(process.cwd(), { cmd: 'timeline' });
      if (args.includes('--json')) console.log(JSON.stringify(rows));
      else console.log(rows.length ? [`Times in ${zone()}`, ...collapse(rows, 40).map(formatRow)].join('\n') : 'Nothing has happened yet.');
      return 0;
    }
    case 'reset':
    case 'stop': {
      const result = await request(process.cwd(), { cmd: name });
      console.log(result.message);
      return result.ok ? 0 : 1;
    }
    case 'exec':
      return exec(args);
    case 'mcp': {
      const mcp = await import('../src/mcp.mjs');
      await (mcp.startMcp ?? mcp.serve ?? mcp.run ?? mcp.default)?.();
      return undefined;
    }
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      console.log(HELP);
      return 0;
    default:
      console.error(`syzygy: unknown command "${name}"\n\n${HELP}`);
      return 1;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    if (code !== undefined) process.exitCode = code;
  },
  (error) => {
    console.error(`syzygy: ${error.message}`);
    process.exitCode = error.exitCode || 1; // a refused start keeps its 2
  },
);
