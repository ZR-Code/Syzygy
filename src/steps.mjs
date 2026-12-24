// Writes a small script that redoes one finding by itself.
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { openDb } from './db/index.mjs';
import { makeRunner } from './replay.mjs';
import { parseApp, checkEnv } from './util.mjs';
import { emptyNoise, summarize } from './effect.mjs';
import { describeRequest, describeResponse, exampleLines } from './report.mjs';

export function writeSteps(store, id, verdict) {
  const name = `steps/${id}.mjs`;
  const mode = verdict === 'REVIEW' ? 'inARow' : 'together';
  const self = JSON.stringify(import.meta.url);
  const source = `// Redoes ${id}: puts the data back, sends the request twice, prints what changed.
// Usage: node ${id}.mjs [together|row]
import { redo } from ${self};
await redo(new URL('..', import.meta.url), ${JSON.stringify(id)}, process.argv[2] === 'row' ? 'inARow' : process.argv[2] === 'together' ? 'together' : ${JSON.stringify(mode)});
`;
  store.writeText(name, source);
  return store.file(name);
}

export async function redo(rootUrl, id, mode) {
  checkEnv();
  const store = openStore(fileURLToPath(rootUrl).replace(/\/$/, ''));
  const session = store.session();
  const action = store.action(id);
  const db = await openDb(session.db);
  const start = await db.checkpoint(store.root);
  try {
    const runner = makeRunner({ store, db, target: parseApp(session.app), action });
    if (store.read(`results/${id}.json`)?.repaired) runner.repairFromEarlierPages();
    await runner.idle(1200); // learn what changes by itself
    const result = mode === 'inARow' ? await runner.inARow() : await runner.together(0);
    console.log(`Data put back to just before ${id}, then this was sent twice ${mode === 'inARow' ? 'in a row' : 'at the same moment'}:`);
    console.log(describeRequest(action.request));
    result.replies.forEach((r, i) => console.log(`reply ${i + 1}: ${describeResponse(r)}`));
    console.log(`sending it once changed: ${summarize(action.effect)}`);
    console.log(`this time it changed:    ${summarize(result.effect)}`);
    for (const [table, e] of Object.entries(result.effect))
      console.log(exampleLines({ try: 1, table, rows: e.insRows.slice(0, 4), updates: e.updRows.slice(0, 3), deleted: e.delRows.slice(0, 3) }).slice(1).join('\n'));
  } finally {
    await db.restore(start, store.root, emptyNoise()).catch((e) => console.error(e.message));
    db.close();
  }
}
