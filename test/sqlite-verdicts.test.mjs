import path from 'node:path';
import { tmp } from './fixtures/helpers.mjs';
import { verdictTests } from './fixtures/verdicts.mjs';

verdictTests('SQLite', async () => {
  const file = path.join(tmp(), 'shop.db');
  return { kind: 'sqlite', where: file, dbUrl: `sqlite:${file}` };
});
