// End-to-end: start the real server over stdio (as Claude does) and call each tool.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { DatabaseSync } from 'node:sqlite';
import { seed } from '../scripts/seed.ts';
import { SqliteAdapter } from '../src/db/sqlite.ts';
import { periodWindow } from '../src/server.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'shop-db-test-'));
const dbFile = path.join(dir, 'shop.db');
const client = new Client({ name: 'test', version: '1.0.0' });

type Result = { isError?: boolean; content: { type: string; text?: string }[] };
async function call(name: string, args: Record<string, unknown> = {}) {
  const res = (await client.callTool({ name, arguments: args })) as Result;
  const text = res.content[0]?.text ?? '';
  return { isError: res.isError === true, text, json: res.isError ? null : JSON.parse(text) };
}

before(async () => {
  seed(dbFile);
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [path.join(import.meta.dirname, '..', 'src', 'index.ts')],
    env: { SQLITE_PATH: dbFile, MAX_ROWS: '50', PATH: process.env.PATH ?? '' },
  }));
});

after(async () => {
  await client.close();
  rmSync(dir, { recursive: true, force: true });
});

test('exposes the four tools, all marked read-only', async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ['describe_table', 'list_tables', 'run_select_query', 'top_customers']);
  for (const t of tools) assert.equal(t.annotations?.readOnlyHint, true, t.name);
});

test('list_tables and describe_table show the schema', async () => {
  const { json } = await call('list_tables');
  assert.deepEqual(json.tables.map((t: { name: string }) => t.name), ['customers', 'order_items', 'orders', 'products']);
  const orders = await call('describe_table', { table: 'orders' });
  const fk = orders.json.columns.find((c: { name: string }) => c.name === 'customer_id');
  assert.equal(fk.references, 'customers.id');
  assert.equal(orders.json.sample_rows.length, 3);
  const missing = await call('describe_table', { table: 'nope' });
  assert.ok(missing.isError);
});

test('run_select_query returns rows and respects the row limit', async () => {
  const small = await call('run_select_query', { sql: 'SELECT category, COUNT(*) AS n FROM products GROUP BY category' });
  assert.equal(small.json.truncated, false);
  assert.ok(small.json.rows.length > 3);
  const big = await call('run_select_query', { sql: 'SELECT * FROM order_items' });
  assert.equal(big.json.row_count, 50);
  assert.equal(big.json.truncated, true);
});

test('run_select_query refuses writes and leaves the data untouched', async () => {
  for (const sql of ['DELETE FROM orders', 'SELECT 1; DROP TABLE orders', 'UPDATE products SET unit_price = 0']) {
    const res = await call('run_select_query', { sql });
    assert.ok(res.isError, sql);
  }
  const db = new DatabaseSync(dbFile, { readOnly: true });
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM orders').get() as { n: number }).n, 450);
  db.close();
});

test('SQL errors come back as tool errors Claude can read', async () => {
  const res = await call('run_select_query', { sql: 'SELECT no_such_column FROM orders' });
  assert.ok(res.isError);
  assert.match(res.text, /no such column/);
});

test('top_customers ranks by revenue within the window', async () => {
  const { json } = await call('top_customers', { period: 'last_90_days', limit: 5 });
  assert.equal(json.customers.length, 5);
  const revenues = json.customers.map((c: { revenue: number }) => c.revenue);
  assert.deepEqual(revenues, [...revenues].sort((a, b) => b - a));
  // Cross-check the top customer with an independent query.
  const top = json.customers[0];
  const check = await call('run_select_query', {
    sql: `SELECT ROUND(SUM(oi.quantity * oi.unit_price), 2) AS revenue FROM orders o JOIN order_items oi ON oi.order_id = o.id
          WHERE o.customer_id = ${top.customer_id} AND o.status NOT IN ('cancelled','refunded')
            AND o.ordered_at >= '${json.window.from}' AND o.ordered_at < '${json.window.to_exclusive}'`,
  });
  assert.equal(check.json.rows[0].revenue, top.revenue);
});

test('the SQLite connection itself refuses writes, even without the statement check', async () => {
  const adapter = new SqliteAdapter(dbFile);
  await assert.rejects(adapter.select('DELETE FROM orders', [], 10), /readonly|read-only/i);
  await adapter.close();
});

test('periodWindow computes calendar windows in UTC', () => {
  const now = new Date('2026-03-15T12:00:00Z');
  assert.deepEqual(periodWindow('last_month', now), { from: '2026-02-01 00:00:00', to: '2026-03-01 00:00:00' });
  assert.deepEqual(periodWindow('last_month', new Date('2026-01-10T00:00:00Z')), { from: '2025-12-01 00:00:00', to: '2026-01-01 00:00:00' });
  assert.deepEqual(periodWindow('year_to_date', now), { from: '2026-01-01 00:00:00', to: '2026-03-16 00:00:00' });
});
