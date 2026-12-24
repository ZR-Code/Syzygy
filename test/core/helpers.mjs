import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BIN = fileURLToPath(new URL('../../bin/syzygy.mjs', import.meta.url));
export const DEMO = fileURLToPath(new URL('../../examples/trial-demo/', import.meta.url));
export const HOUR = 3_600_000;

// Each scenario runs with libfaketime (when the machine has it) and without.
export const LAYERS = process.env.SYZYGY_NO_FAKETIME === '1' ? ['js'] : ['auto', 'js'];

export function project(files, { layer = 'auto', env = {}, bin = BIN } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'syz-t-'));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), content);
  }
  const base = { ...process.env, TZ: 'UTC', ...(layer === 'js' ? { SYZYGY_NO_FAKETIME: '1' } : {}), ...env };
  delete base.NODE_TEST_CONTEXT;
  base.PATH = `${path.dirname(process.execPath)}${path.delimiter}${base.PATH}`;

  const cli = (args) => new Promise((resolve) => {
    execFile(process.execPath, [bin, ...args], { cwd: dir, env: base, timeout: 90_000, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({ code: error ? (error.code ?? 1) : 0, stdout, stderr });
    });
  });
  const read = (name) => (existsSync(path.join(dir, name)) ? readFileSync(path.join(dir, name), 'utf8') : '');

  return {
    dir,
    cli,
    read,
    lines: (name) => read(name).split('\n').filter(Boolean),
    async start(command = ['node', 'app.js'], runArgs = []) {
      const result = await cli(['run', '--detach', ...runArgs, '--', ...command]);
      if (result.code) throw new Error(`run failed: ${result.stderr}${result.stdout}`);
    },
    async advance(span, extra = ['--yes']) {
      const result = await cli(['advance', span, '--json', ...extra]);
      try {
        return JSON.parse(result.stdout);
      } catch {
        throw new Error(`advance: ${result.code} ${result.stdout}${result.stderr}${read('.syzygy/app.log')}`);
      }
    },
    async close() {
      await cli(['stop']);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
