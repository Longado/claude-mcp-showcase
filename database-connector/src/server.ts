import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { Config } from './config.ts';
import type { DbAdapter } from './db/adapter.ts';
import { assertReadOnlySql } from './guard.ts';

// Every tool here only reads. These hints let Claude apps skip "are you sure?" prompts for writes.
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

const ok = (data: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(data) }] });
const fail = (message: string): ToolResult => ({ content: [{ type: 'text', text: message }], isError: true });

async function guarded(fn: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await fn();
  } catch (err) {
    // Database errors go back to Claude so it can fix its SQL and retry.
    return fail(err instanceof Error ? err.message : String(err));
  }
}

const quoteIdent = (table: string) =>
  table.split('.').map((part) => `"${part.replaceAll('"', '""')}"`).join('.');

/** Timestamps as 'YYYY-MM-DD HH:MM:SS' (UTC), the format the sample DB stores and Postgres accepts. */
const sqlTime = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');

export const PERIODS = ['this_month', 'last_month', 'last_7_days', 'last_30_days', 'last_90_days', 'year_to_date', 'all_time'] as const;
export type Period = (typeof PERIODS)[number];

/** Turn a named period into a [from, to) window in UTC. */
export function periodWindow(period: Period, now = new Date()): { from: string; to: string } {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const day = 86_400_000;
  const startOfToday = Date.UTC(y, m, now.getUTCDate());
  const tomorrow = new Date(startOfToday + day);
  const window = (from: number | Date, to: number | Date) => ({ from: sqlTime(new Date(from)), to: sqlTime(new Date(to)) });
  switch (period) {
    case 'this_month': return window(Date.UTC(y, m, 1), tomorrow);
    case 'last_month': return window(Date.UTC(y, m - 1, 1), Date.UTC(y, m, 1));
    case 'last_7_days': return window(startOfToday - 6 * day, tomorrow);
    case 'last_30_days': return window(startOfToday - 29 * day, tomorrow);
    case 'last_90_days': return window(startOfToday - 89 * day, tomorrow);
    case 'year_to_date': return window(Date.UTC(y, 0, 1), tomorrow);
    case 'all_time': return window(Date.UTC(1970, 0, 1), tomorrow);
  }
}

export function createServer(db: DbAdapter, config: Pick<Config, 'maxRows'>, now: () => Date = () => new Date()): McpServer {
  const server = new McpServer(
    { name: 'shop-db', version: '1.0.0' },
    {
      instructions:
        `Read-only access to the company's sales database (${db.dialect}). ` +
        'For revenue-by-customer questions call top_customers first. For anything else: ' +
        'list_tables, then describe_table for the tables you need, then run_select_query. ' +
        'Order dates live in orders.ordered_at (UTC). Amounts are in USD. ' +
        'Revenue = SUM(order_items.quantity * order_items.unit_price) for orders whose status is not cancelled or refunded.',
    },
  );

  server.registerTool(
    'list_tables',
    {
      title: 'List tables',
      description: 'List every table and view in the database with its row count. Call this first to see what data exists.',
      annotations: READ_ONLY,
    },
    () => guarded(async () => ok({ dialect: db.dialect, tables: await db.listTables() })),
  );

  server.registerTool(
    'describe_table',
    {
      title: 'Describe a table',
      description:
        'Show the columns of one table (name, type, nullable, primary key, foreign key target) plus 3 sample rows. ' +
        'Call this before writing SQL against a table so column names and value formats are right.',
      inputSchema: z.object({
        table: z.string().min(1).describe('Table name exactly as returned by list_tables, e.g. "orders"'),
      }),
      annotations: READ_ONLY,
    },
    ({ table }) =>
      guarded(async () => {
        const columns = await db.describeTable(table);
        if (!columns) return fail(`Unknown table "${table}". Call list_tables to see the available tables.`);
        const sample = await db.select(`SELECT * FROM ${quoteIdent(table)}`, [], 3);
        return ok({ table, columns, sample_rows: sample.rows });
      }),
  );

  server.registerTool(
    'run_select_query',
    {
      title: 'Run a read-only SQL query',
      description:
        `Run one ${db.dialect} SELECT (or WITH … SELECT) query and get the rows back as JSON. ` +
        'Writes, DDL and multiple statements are rejected; the connection itself is read-only. ' +
        `At most ${config.maxRows} rows are returned, so aggregate (GROUP BY, SUM, COUNT) in SQL instead of fetching raw rows. ` +
        'If the result says truncated: true, narrow the query. On an error, read the message, fix the SQL and try again.',
      inputSchema: z.object({
        sql: z.string().min(1).describe('A single SELECT or WITH query. No trailing commentary.'),
        max_rows: z.number().int().positive().max(config.maxRows).optional()
          .describe(`Row limit for this call (default and maximum ${config.maxRows}).`),
      }),
      annotations: READ_ONLY,
    },
    ({ sql, max_rows }) =>
      guarded(async () => {
        const statement = assertReadOnlySql(sql);
        const result = await db.select(statement, [], Math.min(max_rows ?? config.maxRows, config.maxRows));
        return ok({ row_count: result.rows.length, truncated: result.truncated, columns: result.columns, rows: result.rows });
      }),
  );

  server.registerTool(
    'top_customers',
    {
      title: 'Top customers by revenue',
      description:
        'Rank customers by revenue (USD) for a period, by orders.ordered_at; cancelled and refunded orders are excluded. ' +
        'Returns customer_id, contact name, company, country, segment, order count and revenue, and the exact date window used. ' +
        'To see what those customers bought, follow up with run_select_query on order_items joined to products, filtered by the returned customer_ids and the same window.',
      inputSchema: z.object({
        period: z.enum(PERIODS).default('last_month').describe('Calendar window, in UTC. "last_month" = the previous full calendar month.'),
        limit: z.number().int().min(1).max(50).default(10).describe('How many customers to return (1-50).'),
      }),
      annotations: READ_ONLY,
    },
    ({ period, limit }) =>
      guarded(async () => {
        const { from, to } = periodWindow(period, now());
        const result = await db.select(
          `SELECT c.id AS customer_id, c.name AS contact_name, c.company, c.country, c.segment,
                  COUNT(DISTINCT o.id) AS orders,
                  ROUND(SUM(oi.quantity * oi.unit_price), 2) AS revenue
           FROM customers c
           JOIN orders o ON o.customer_id = c.id
           JOIN order_items oi ON oi.order_id = o.id
           WHERE o.status NOT IN ('cancelled', 'refunded')
             AND o.ordered_at >= ? AND o.ordered_at < ?
           GROUP BY c.id, c.name, c.company, c.country, c.segment
           ORDER BY revenue DESC
           LIMIT ?`,
          [from, to, limit],
          limit,
        );
        return ok({ period, window: { from, to_exclusive: to }, customers: result.rows });
      }),
  );

  return server;
}
