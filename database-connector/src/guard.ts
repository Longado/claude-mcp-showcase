/**
 * Statement check for SQL that Claude sends to run_select_query.
 *
 * This is the second line of defence. The first is that the database
 * connection itself is read-only (see src/db/*). Both must agree before
 * anything runs.
 */

export class ReadOnlyViolation extends Error {
  override name = 'ReadOnlyViolation';
}

// Words that never belong in a read-only query. Matched as whole words,
// outside string literals, quoted identifiers and comments.
const FORBIDDEN = [
  'insert', 'update', 'delete', 'merge', 'into',
  'create', 'alter', 'drop', 'truncate', 'grant', 'revoke',
  'attach', 'detach', 'pragma', 'vacuum', 'reindex', 'copy', 'call', 'execute',
  // Postgres functions with side effects or file access
  'set_config', 'pg_sleep', 'pg_terminate_backend', 'pg_cancel_backend',
  'pg_read_file', 'pg_read_binary_file', 'pg_ls_dir', 'lo_import', 'lo_export', 'dblink\\w*',
];
const FORBIDDEN_RE = new RegExp(`\\b(${FORBIDDEN.join('|')})\\b`, 'i');

/** Replace comments, string literals and quoted identifiers with blanks so keywords inside them are ignored. */
export function stripLiterals(sql: string): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (ch === '-' && next === '-') {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end;
      out += ' ';
    } else if (ch === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      if (end === -1) throw new ReadOnlyViolation('Unterminated /* comment.');
      i = end + 2;
      out += ' ';
    } else if (ch === "'" || ch === '"' || ch === '`') {
      // '...' string, "..." or `...` identifier; a doubled quote escapes itself
      let j = i + 1;
      for (;;) {
        if (j >= sql.length) throw new ReadOnlyViolation('Unterminated quote.');
        if (sql[j] === ch) {
          if (sql[j + 1] === ch) { j += 2; continue; }
          break;
        }
        j++;
      }
      out += ch === "'" ? "''" : '"x"';
      i = j + 1;
    } else if (ch === '$') {
      // Postgres dollar-quoted string: $tag$ ... $tag$
      const tag = /^\$[A-Za-z_]*\$/.exec(sql.slice(i))?.[0];
      if (tag) {
        const end = sql.indexOf(tag, i + tag.length);
        if (end === -1) throw new ReadOnlyViolation('Unterminated dollar-quoted string.');
        out += "''";
        i = end + tag.length;
      } else {
        out += ch;
        i++;
      }
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

/**
 * Throws ReadOnlyViolation unless `sql` is exactly one SELECT (or WITH … SELECT)
 * statement. Returns the statement without a trailing semicolon.
 */
export function assertReadOnlySql(sql: string): string {
  const trimmed = sql.trim().replace(/;\s*$/, '').trim();
  if (!trimmed) throw new ReadOnlyViolation('Query is empty.');

  const code = stripLiterals(trimmed);
  if (code.includes(';')) {
    throw new ReadOnlyViolation('Only one statement per call is allowed.');
  }
  const firstWord = /^\s*\(*\s*([A-Za-z]+)/.exec(code)?.[1]?.toLowerCase();
  if (firstWord !== 'select' && firstWord !== 'with') {
    throw new ReadOnlyViolation(`Only SELECT or WITH queries are allowed (got "${firstWord ?? '?'}").`);
  }
  const bad = FORBIDDEN_RE.exec(code);
  if (bad) {
    throw new ReadOnlyViolation(`"${bad[1].toUpperCase()}" is not allowed: this server is read-only.`);
  }
  return trimmed;
}
