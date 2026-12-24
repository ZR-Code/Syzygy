import { sleep } from './util.mjs';
import { sameSnapshot } from './effect.mjs';

// Wait until the data stops changing: two equal looks 100 ms apart, at least 150 ms after the reply.
export async function settle(db, noise, since = Date.now()) {
  await sleep(60);
  let a = await db.snapshot();
  for (;;) {
    await sleep(100);
    const b = await db.snapshot();
    const age = Date.now() - since;
    if (age >= 150 && sameSnapshot(a, b, noise)) return { snap: b, stillChanging: false };
    if (age > 5000) return { snap: b, stillChanging: true };
    a = b;
  }
}
