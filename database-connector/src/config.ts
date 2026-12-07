import path from 'node:path';
import type { DbAdapter } from './db/adapter.ts';

export interface Config {
  /** postgres://… URL, or null to use SQLite. */
  databaseUrl: string | null;
  sqlitePath: string;
  /** Hard cap on rows returned to Claude per query. */
  maxRows: number;
  queryTimeoutMs: number;
}

const SAMPLE_DB = path.join(import.meta.dirname, '..', 'data', 'shop.db');

/**
 * All settings come from environment variables set in the Claude config.
 * Nothing secret lives in code.
 *
 *   DATABASE_URL      postgres://user:pass@host:5432/db   (uses Postgres)
 *   SQLITE_PATH       path to a .db file                   (default: data/shop.db)
 *   MAX_ROWS          rows per query, default 200
 *   QUERY_TIMEOUT_MS  Postgres statement timeout, default 10000
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const int = (name: string, fallback: number): number => {
    const raw = env[name]?.trim();
    if (!raw) return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer, got "${raw}"`);
    return n;
  };
  const url = env.DATABASE_URL?.trim() || null;
  if (url && !/^postgres(ql)?:\/\//.test(url)) {
    throw new Error('DATABASE_URL must start with postgres:// (use SQLITE_PATH for SQLite files).');
  }
  return {
    databaseUrl: url,
    sqlitePath: path.resolve(env.SQLITE_PATH?.trim() || SAMPLE_DB),
    maxRows: int('MAX_ROWS', 200),
    queryTimeoutMs: int('QUERY_TIMEOUT_MS', 10_000),
  };
}

export async function openDatabase(config: Config): Promise<DbAdapter> {
  if (config.databaseUrl) {
    const { PostgresAdapter } = await import('./db/postgres.ts');
    return new PostgresAdapter(config.databaseUrl, config.queryTimeoutMs);
  }
  const { SqliteAdapter } = await import('./db/sqlite.ts');
  return new SqliteAdapter(config.sqlitePath);
}
