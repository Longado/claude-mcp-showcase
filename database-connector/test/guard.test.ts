import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertReadOnlySql, ReadOnlyViolation } from '../src/guard.ts';

test('allows plain SELECT and WITH queries', () => {
  assert.equal(assertReadOnlySql('SELECT * FROM orders;'), 'SELECT * FROM orders');
  assert.ok(assertReadOnlySql('  with t as (select 1 as x) select x from t'));
  assert.ok(assertReadOnlySql('(SELECT 1) UNION (SELECT 2)'));
});

test('ignores forbidden words inside strings, quoted names and comments', () => {
  assert.ok(assertReadOnlySql("SELECT * FROM orders WHERE status = 'delete me; drop table x'"));
  assert.ok(assertReadOnlySql('SELECT "update" FROM t -- insert here\n'));
  assert.ok(assertReadOnlySql('SELECT 1 /* ; DROP TABLE orders */'));
  assert.ok(assertReadOnlySql("SELECT $$; delete$$ AS s"));
  assert.ok(assertReadOnlySql("SELECT 'it''s; fine'"));
});

test('rejects writes, DDL and non-SELECT statements', () => {
  for (const sql of [
    'DELETE FROM orders',
    'UPDATE customers SET name = 1',
    'INSERT INTO products VALUES (1)',
    'DROP TABLE orders',
    'PRAGMA query_only = OFF',
    "ATTACH DATABASE 'x.db' AS x",
    'WITH gone AS (DELETE FROM orders RETURNING *) SELECT * FROM gone',
    'SELECT * INTO backup FROM orders',
    'SELECT pg_sleep(100)',
    'EXPLAIN SELECT 1',
    '',
  ]) {
    assert.throws(() => assertReadOnlySql(sql), ReadOnlyViolation, sql);
  }
});

test('rejects stacked statements', () => {
  assert.throws(() => assertReadOnlySql('SELECT 1; DELETE FROM orders'), /one statement/);
  assert.throws(() => assertReadOnlySql('SELECT 1; SELECT 2'), /one statement/);
});

test('rejects unterminated quotes and comments', () => {
  assert.throws(() => assertReadOnlySql("SELECT 'oops"), ReadOnlyViolation);
  assert.throws(() => assertReadOnlySql('SELECT 1 /* oops'), ReadOnlyViolation);
});
