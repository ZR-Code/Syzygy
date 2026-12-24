#!/usr/bin/env node
import { main } from '../src/cli.mjs';

process.removeAllListeners('warning');
process.on('warning', (w) => { if (w.name !== 'ExperimentalWarning') console.error(w.message); });
main(process.argv.slice(2)).catch((e) => {
  console.error(`syzygy: ${e.name === 'UserError' ? e.message : e.stack}`);
  process.exitCode = 1;
});
