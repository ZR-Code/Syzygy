import test from 'node:test';
import { hasPostgres, startPostgres } from './fixtures/helpers.mjs';
import { verdictTests } from './fixtures/verdicts.mjs';

if (hasPostgres()) {
  verdictTests('PostgreSQL', async () => {
    const pg = await startPostgres();
    return { kind: 'postgres', where: pg.url, dbUrl: pg.url, stop: pg.stop };
  });
} else {
  test('PostgreSQL verdicts', { skip: 'initdb not found' }, () => {});
}
