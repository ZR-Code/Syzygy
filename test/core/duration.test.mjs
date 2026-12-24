import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDuration, parseDuration } from '../../src/duration.mjs';

test('time spans', () => {
  const H = 3_600_000;
  for (const [text, ms] of [['14d', 336 * H], ['36h', 36 * H], ['90m', 1.5 * H], ['30s', 30_000], ['1d12h', 36 * H], ['1 week', 168 * H], ['2 days and 3 hours', 51 * H], ['1.5h', 1.5 * H]]) {
    assert.equal(parseDuration(text), ms, text);
  }
  for (const bad of ['', '14', 'd', '-1d', '0s', '1 month', '3 fortnights', 'constructor']) assert.throws(() => parseDuration(bad), /not a time span/, bad);
  assert.equal(formatDuration(36 * H), '1d 12h');
});
