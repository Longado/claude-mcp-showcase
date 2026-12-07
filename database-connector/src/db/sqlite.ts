import { existsSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { ColumnInfo, DbAdapter, QueryResult, Row, TableInfo } from './adapter.ts';

/** SQLite via Node's built-in node:sqlite. The file is opened read-only. */
export class SqliteAdapter implements DbAdapter {
  readonly dialect = 'SQLite' as const;
  #db: DatabaseSync;

  constructor(path: string) {
    if (!existsSync(path)) {
      throw new Error(`SQLite file not found: ${path}. Run "npm run seed" to create the sample database.`);
    }
    // Read-only at the connection level: SQLite rejects every write.
    this.#db = new DatabaseSync(path, { readOnly: true });
    this.#db.exec('PRAGMA query_only = ON');
  }

  async listTables(): Promise<TableInfo[]> {
    const names = this.#db
      .prepare(`SELECT name FROM sqlite_schema WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name`)
      .all() as { name: string }[];
    return names.map(({ name }) => {
      const { n } = this.#db.prepare(`SELECT COUNT(*) AS n FROM "${name.replaceAll('"', '""')}"`).get() as { n: number };
      return { name, rows: n };
    });
  }

  async describeTable(table: string): Promise<ColumnInfo[] | null> {
    const known = (await this.listTables()).some((t) => t.name === table);
    if (!known) return null;
    const q = `"${table.replaceAll('"', '""')}"`;
    const cols = this.#db.prepare(`PRAGMA table_info(${q})`).all() as {
      name: string; type: string; notnull: number; pk: number;
    }[];
    const fks = this.#db.prepare(`PRAGMA foreign_key_list(${q})`).all() as {
      from: string; table: string; to: string;
    }[];
    return cols.map((c) => {
      const fk = fks.find((f) => f.from === c.name);
      return {
        name: c.name,
        type: c.type || 'ANY',
        nullable: c.notnull === 0 && c.pk === 0,
        primaryKey: c.pk > 0,
        ...(fk ? { references: `${fk.table}.${fk.to}` } : {}),
      };
    });
  }

  async select(sql: string, params: unknown[], maxRows: number): Promise<QueryResult> {
    const stmt = this.#db.prepare(sql);
    const columns = stmt.columns().map((c) => c.name);
    const rows: Row[] = [];
    let truncated = false;
    // Stream rows and stop at the limit instead of loading everything.
    for (const row of stmt.iterate(...(params as SQLInputValue[]))) {
      if (rows.length === maxRows) { truncated = true; break; }
      rows.push(row as Row);
    }
    return { columns, rows, truncated };
  }

  async close(): Promise<void> {
    this.#db.close();
  }
}
