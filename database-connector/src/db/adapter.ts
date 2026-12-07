/** The small surface every database backend implements. Add MySQL, MSSQL, etc. by implementing this. */

export type Row = Record<string, unknown>;

export interface TableInfo {
  name: string;
  /** Exact for SQLite; planner estimate for Postgres. */
  rows: number | null;
}

export interface ColumnInfo {
  name: string;
  type: string;
  nullable: boolean;
  primaryKey: boolean;
  /** "table.column" this column points to, if it is a foreign key. */
  references?: string;
}

export interface QueryResult {
  columns: string[];
  rows: Row[];
  /** True when the query had more rows than the limit and was cut off. */
  truncated: boolean;
}

export interface DbAdapter {
  /** Shown to Claude so it writes the right SQL flavour. */
  readonly dialect: 'SQLite' | 'PostgreSQL';
  listTables(): Promise<TableInfo[]>;
  /** Returns null if the table does not exist. */
  describeTable(table: string): Promise<ColumnInfo[] | null>;
  /**
   * Runs one read-only statement and returns at most `maxRows` rows.
   * Parameters use `?` placeholders in both dialects.
   */
  select(sql: string, params: unknown[], maxRows: number): Promise<QueryResult>;
  close(): Promise<void>;
}
