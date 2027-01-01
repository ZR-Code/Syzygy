#!/usr/bin/env node
// `npx syzygy-motion init` and `uninstall`: show the change to the Vite config, ask, and only then make it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { LINE, setup, without } from './server/config.ts';
import { diff } from './server/edit.ts';
import { homeOf, inspect, installed } from './server/project.ts';
import { forget } from './server/store.ts';

const color = process.stdout.isTTY && !process.env.NO_COLOR, paint = (n: number, t: string) => (color ? `\x1b[${n}m${t}\x1b[0m` : t), say = (t = '') => console.log(t);
const BY_HAND = `\nTo add it yourself, put this in your Vite config:\n\n  ${LINE}\n\n  plugins: [syzygy(), …the plugins you have]\n`;

/** Shows the change, and asks. */
async function agreed(s: { file: string; before: string; after: string }): Promise<boolean> {
  for (const part of diff(s.before, s.after)) { for (const l of part) say(l.kind === ' ' ? `    ${l.text}` : paint(l.kind === '+' ? 32 : 31, `  ${l.kind} ${l.text}`)); say() }
  if (!process.argv.includes('--yes')) {
    if (!process.stdin.isTTY) { say('Nothing was changed, because there is nobody to ask here. Run it in a terminal, or add --yes if you agree.'); return false }
    const io = createInterface({ input: process.stdin, output: process.stdout }), a = await io.question('Make this change? (y/N) '); io.close(); if (!/^y(es)?$/i.test(a.trim())) { say('Nothing was changed.'); return false }
  }
  if (readFileSync(s.file, 'utf8') !== s.before) { say('The file changed in the meantime, so nothing was changed. Run this again.'); return false }
  return true;
}

async function init(): Promise<number> {
  const got = inspect(process.cwd()); if (!got.project) { say(`${got.why}\nNothing was changed.`); return 1 } const { root, react, vite, motion } = got.project;
  if (!installed(root, 'syzygy-motion')) { say('Syzygy isn’t installed in this project yet. Run this first:\n\n  npm install -D syzygy-motion\n\nNothing was changed.'); return 1 }
  const s = setup(root); if (!s.file) { if ('done' in s && s.done) { say(`${s.why} Start your project as usual, and look for the small “Animate” button in the corner.`); return 0 } say(`${s.why} Nothing was changed.${BY_HAND}`); return 1 }
  say(`React ${react} and Vite ${vite}. Animations will be saved ${motion ? `with ${motion.from === 'framer-motion' ? 'Framer Motion' : 'Motion'}, which this project has` : 'as CSS'}.\n\nThis is the change to ${paint(1, path.relative(root, s.file))}:\n`);
  if (!await agreed(s)) return 1;
  writeFileSync(s.file, s.after); say(`Done. Start your project as usual, such as with “npm run dev”, and look for the small “Animate” button in the corner.\nIt is only there while you develop. Commit your work before you save the first animation.`); return 0;
}
/** Takes Syzygy out of the Vite config again. The package itself is for the package manager. */
async function uninstall(): Promise<number> {
  const root = homeOf(process.cwd()) ?? process.cwd(), up = (n: string) => { for (let d = root; ; d = path.dirname(d)) { if (existsSync(path.join(d, n))) return path.join(d, n); if (existsSync(path.join(d, '.git')) || d === path.dirname(d)) return null } }, locks = Object.entries({ 'pnpm-lock.yaml': 'pnpm remove', 'yarn.lock': 'yarn remove', 'bun.lock': 'bun remove', 'bun.lockb': 'bun remove', 'package-lock.json': 'npm uninstall' }).flatMap(([n, run]) => { const at = up(n); return at ? [{ at, run }] : [] }),
    by = (locks.find(l => readFileSync(l.at).includes('syzygy-motion')) /* some projects have more than one: the one it is in */ ?? locks[0])?.run ?? 'npm uninstall', then = `${by} syzygy-motion`;
  const s = without(root); if (!s.file) { if ('done' in s && s.done) { say(`${s.why} Nothing was changed.\n\nIf you added it by hand in another file, take it out there first. To take the package out as well:\n\n  ${then}`); return 0 } say(`${s.why} Nothing was changed.\n\nTo take it out yourself, remove the line that imports syzygy-motion and “syzygy()” from the list of plugins. Then run:\n\n  ${then}`); return 1 }
  say(`This is the change to ${paint(1, path.relative(root, s.file))}:\n`); if (!await agreed(s)) return 1; writeFileSync(s.file, s.after); forget(root);
  say(`Done. Now take the package out:\n\n  ${then}\n\nThe animations you saved stay in your code, and keep working. They can’t be undone from the page any more.`); return 0;
}
const what = process.argv[2]; if (what === 'init') process.exitCode = await init(); else if (what === 'uninstall') process.exitCode = await uninstall(); else { say('Usage:\n\n  npx syzygy-motion init        adds Syzygy to the Vite config of this project\n  npx syzygy-motion uninstall   takes it out again\n\nBoth show the change and ask first.'); process.exitCode = what && !/^(-h|--help|help)$/.test(what) ? 1 : 0 }
