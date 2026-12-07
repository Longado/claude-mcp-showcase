import pg from 'pg';
import type { ColumnInfo, DbAdapter, QueryResult, TableInfo } from './adapter.ts';

// Return COUNT(*) / bigint and NUMERIC as JS numbers instead of strings (fine for analytics).
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => Number(v));

/** Turn `?` placeholders into Postgres `$1, $2, …`. Only used for the server's own queries. */
function toPgParams(sql: string, params: unknown[]): string {
  if (params.length === 0) return sql;
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
}

/**
 * PostgreSQL via `pg`. Every query runs inside a READ ONLY transaction with a
 * statement timeout, and the session default is read-only too. For a third
 * layer, connect as a database role that only has SELECT grants.
 */
export class PostgresAdapter implements DbAdapter {
  readonly dialect = 'PostgreSQL' as const;
  #pool: pg.Pool;
  #timeoutMs: number;

  constructor(connectionString: string, timeoutMs: number) {
    this.#timeoutMs = timeoutMs;
    this.#pool = new pg.Pool({
      connectionString,
      max: 4,
      options: `-c default_transaction_read_only=on -c statement_timeout=${timeoutMs}`,
    });
  }

  async #readOnly<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.#pool.connect();
    try {
      await client.query('BEGIN TRANSACTION READ ONLY');
      await client.query(`SET LOCAL statement_timeout = ${Number(this.#timeoutMs)}`);
      return await fn(client);
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
  }

  async listTables(): Promise<TableInfo[]> {
    return this.#readOnly(async (c) => {
      const { rows } = await c.query<{ name: string; rows: number | null }>(`
        SELECT CASE WHEN n.nspname = 'public' THEN cl.relname ELSE n.nspname || '.' || cl.relname END AS name,
               CASE WHEN cl.reltuples < 0 THEN NULL ELSE cl.reltuples::bigint END AS rows
        FROM pg_class cl JOIN pg_namespace n ON n.oid = cl.relnamespace
        WHERE cl.relkind IN ('r','v','m','p')
          AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%'
        ORDER BY 1`);
      return rows;
    });
  }

  async describeTable(table: string): Promise<ColumnInfo[] | null> {
    const [schema, name] = table.includes('.') ? table.split('.', 2) : ['public', table];
    return this.#readOnly(async (c) => {
      const cols = await c.query<{ name: string; type: string; nullable: boolean }>(
        `SELECT column_name AS name, data_type AS type, is_nullable = 'YES' AS nullable
         FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2
         ORDER BY ordinal_position`, [schema, name]);
      if (cols.rowCount === 0) return null;
      const keys = await c.query<{ column: string; kind: string; ref: string | null }>(
        `SELECT kcu.column_name AS column, tc.constraint_type AS kind,
                CASE WHEN tc.constraint_type = 'FOREIGN KEY'
                     THEN ccu.table_name || '.' || ccu.column_name END AS ref
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
         LEFT JOIN information_schema.constraint_column_usage ccu
           ON ccu.constraint_name = tc.constraint_name AND tc.constraint_type = 'FOREIGN KEY'
         WHERE tc.table_schema = $1 AND tc.table_name = $2
           AND tc.constraint_type IN ('PRIMARY KEY','FOREIGN KEY')`, [schema, name]);
      return cols.rows.map((col) => {
        const fk = keys.rows.find((k) => k.column === col.name && k.kind === 'FOREIGN KEY');
        return {
          ...col,
          primaryKey: keys.rows.some((k) => k.column === col.name && k.kind === 'PRIMARY KEY'),
          ...(fk?.ref ? { references: fk.ref } : {}),
        };
      });
    });
  }

  async select(sql: string, params: unknown[], maxRows: number): Promise<QueryResult> {
    return this.#readOnly(async (c) => {
      // Ask for one extra row to know whether the result was cut off.
      const wrapped = `SELECT * FROM (${toPgParams(sql, params)}) AS _q LIMIT ${Number(maxRows) + 1}`;
      const res = await c.query(wrapped, params);
      const truncated = res.rows.length > maxRows;
      return { columns: res.fields.map((f) => f.name), rows: res.rows.slice(0, maxRows), truncated };
    });
  }

  async close(): Promise<void> {
    await this.#pool.end();
  }
}
