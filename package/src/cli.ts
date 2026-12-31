#!/usr/bin/env node
// `npx syzygy-motion init`: shows the change to the Vite config, asks, and only then makes it.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { LINE, setup } from './server/config.ts';
import { diff } from './server/edit.ts';
import { inspect, installed } from './server/project.ts';

const color = process.stdout.isTTY && !process.env.NO_COLOR, paint = (n: number, t: string) => (color ? `\x1b[${n}m${t}\x1b[0m` : t), say = (t = '') => console.log(t);
const BY_HAND = `\nTo add it yourself, put this in your Vite config:\n\n  ${LINE}\n\n  plugins: [syzygy(), …the plugins you have]\n`;

async function init(): Promise<number> {
  const got = inspect(process.cwd()); if (!got.project) { say(`${got.why}\nNothing was changed.`); return 1 } const { root, react, vite, motion } = got.project;
  if (!installed(root, 'syzygy-motion')) { say('Syzygy isn’t installed in this project yet. Run this first:\n\n  npm install -D syzygy-motion\n\nNothing was changed.'); return 1 }
  const s = setup(root); if (!s.file) { if ('done' in s && s.done) { say(`${s.why} Start your project as usual, and look for the small “Animate” button in the corner.`); return 0 } say(`${s.why} Nothing was changed.${BY_HAND}`); return 1 }
  say(`React ${react} and Vite ${vite}. Animations will be saved ${motion ? `with ${motion.from === 'framer-motion' ? 'Framer Motion' : 'Motion'}, which this project has` : 'as CSS'}.\n\nThis is the change to ${paint(1, path.relative(root, s.file))}:\n`);
  for (const part of diff(s.before, s.after)) { for (const l of part) say(l.kind === ' ' ? `    ${l.text}` : paint(l.kind === '+' ? 32 : 31, `  ${l.kind} ${l.text}`)); say() }
  if (!process.argv.includes('--yes')) {
    if (!process.stdin.isTTY) { say('Nothing was changed, because there is nobody to ask here. Run it in a terminal, or add --yes if you agree.'); return 1 }
    const io = createInterface({ input: process.stdin, output: process.stdout }), a = await io.question('Make this change? (y/N) '); io.close(); if (!/^y(es)?$/i.test(a.trim())) { say('Nothing was changed.'); return 1 }
  }
  if (readFileSync(s.file, 'utf8') !== s.before) { say('The file changed in the meantime, so nothing was changed. Run this again.'); return 1 }
  writeFileSync(s.file, s.after); say(`Done. Start your project as usual, such as with “npm run dev”, and look for the small “Animate” button in the corner.\nIt is only there while you develop. Commit your work before you save the first animation.`); return 0;
}
const what = process.argv[2]; if (what === 'init') process.exitCode = await init(); else { say('Usage: npx syzygy-motion init\n\nAdds Syzygy to the Vite config of this project. It shows the change and asks first.'); process.exitCode = what && !/^(-h|--help|help)$/.test(what) ? 1 : 0 }
