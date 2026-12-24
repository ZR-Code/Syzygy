import test from 'node:test';
import assert from 'node:assert/strict';
import { judge, isBookkeeping } from '../src/verdict.mjs';
import { rows, updated, run, runs } from './fixtures/scripted.mjs';

const order = { id: 1, status: 'paid' };
const one = { orders: rows(order) };
const refusedInARow = (once, together) => runs({ once: run([200], once), twice: run([200, 409], once), together });
const verdict = (input) => judge(input).verdict;

test('two orders at once, refused in a row: CONFIRMED', () => {
  const v = judge(refusedInARow(one, [run([200, 409], one), run([200, 200], { orders: rows(order, { id: 2, status: 'paid' }) })]));
  assert.equal(v.verdict, 'CONFIRMED');
  assert.equal(v.wrong, 1);
});

test('a second row that only records a failure is not CONFIRMED', () => {
  const failed = { orders: rows(order, { id: 2, status: 'failed' }) };
  assert.notEqual(verdict(refusedInARow(one, [run([200, 409], failed)])), 'CONFIRMED');
});

test('counting attempts is not CONFIRMED', () => {
  const once = { coupons: updated({ uses: 1, failed_attempts: 0 }) };
  assert.notEqual(verdict(refusedInARow(once, [run([200, 409], { coupons: updated({ uses: 1, failed_attempts: 1 }) })])), 'CONFIRMED');
});

test('both accepted at once though refused in a row, same data: REVIEW', () => {
  const v = judge(refusedInARow({ cards: updated({ redeemed: 1 }) }, [run([200, 200], { cards: updated({ redeemed: 1 }) })]));
  assert.equal(v.verdict, 'REVIEW');
  assert.match(v.notes.join(), /both requests are accepted/);
});

test('both requests failing at once changes less, never CONFIRMED', () => {
  assert.notEqual(verdict(refusedInARow(one, [run([500, 500], {})])), 'CONFIRMED');
});

test('something that also repeats in a row is never CONFIRMED', () => {
  const two = { comments: rows({ id: 1 }, { id: 2 }) };
  const v = judge(runs({ once: run([201], { comments: rows({ id: 1 }) }), twice: run([201, 201], two), together: [run([201, 201], two)] }));
  assert.equal(v.verdict, 'REVIEW');
  assert.match(v.reason, /may be intended/);
});

test('two rows with the same number at once are pointed out', () => {
  const once = run([201], { invoices: rows({ id: 1, number: 7 }) });
  const twice = run([201, 201], { invoices: rows({ id: 1, number: 7 }, { id: 2, number: 8 }) });
  const together = [run([201, 201], { invoices: rows({ id: 1, number: 7 }, { id: 2, number: 7 }) })];
  assert.match(judge(runs({ once, twice, together })).notes.join(), /same number/);
});

test('logs and sessions never decide alone, numbers in an events table do', () => {
  assert.ok(isBookkeeping('audit_log'));
  assert.ok(isBookkeeping('_prisma_migrations'));
  assert.ok(isBookkeeping('UserSessions'));
  assert.ok(!isBookkeeping('statuses'));
  assert.ok(!isBookkeeping('events', [{ events: updated({ seats_sold: 1 }) }]));
  const two = { audit_log: rows({ a: 1 }, { a: 2 }) };
  assert.match(verdict(refusedInARow({ audit_log: rows({ a: 1 }) }, [run([200, 200], two)])), /REVIEW|no problem/);
});

test('no replies at the same moment: could not test', () => {
  assert.equal(verdict(refusedInARow(one, [run([0, 0], {})])), "couldn't test");
});

test('refused in a row by a redirect, both let through at once: REVIEW', () => {
  const to = (location) => ({ status: 303, headers: [['Location', location]] });
  const effect = { cards: updated({ redeemed: 1 }) };
  const v = judge(runs({
    once: { replies: [to('/done')], effect },
    twice: { replies: [to('/done'), to('/cards?error=used')], effect },
    together: [{ replies: [to('/done'), to('/done')], effect }],
  }));
  assert.equal(v.verdict, 'REVIEW');
});

test('a transfer done twice is seen although the column total stays zero', () => {
  const transfer = (n) => ({ accounts: { ...updated({}, 2), rows: { 'balance\0a': -10 * n, 'balance\0b': 10 * n } } });
  assert.equal(verdict(refusedInARow(transfer(1), [run([200, 200], transfer(2))])), 'CONFIRMED');
  const inARow = judge(runs({ once: run([200], transfer(1)), twice: run([200, 200], transfer(2)), together: [run([200, 200], transfer(2))] }));
  assert.equal(inARow.verdict, 'REVIEW');
});
