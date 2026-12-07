#!/usr/bin/env node
// Turns `claude -p … --output-format stream-json --verbose` into a short, readable log:
// which tools Claude called (with the SQL it wrote), what came back, and the final answer.
//   claude -p "question" --output-format stream-json --verbose … | node scripts/show.mjs
import readline from 'node:readline';

const c = (code) => (s) => `\x1b[${code}m${s}\x1b[0m`;
const dim = c('2'), bold = c('1'), cyan = c('36'), green = c('32'), red = c('31'), yellow = c('33');
const width = Math.min(process.stdout.columns || 100, 110);
const short = (name) => name.replace(/^mcp__[^_]+(?:-[^_]+)*__/, '');

function wrap(text, indent = '') {
  const out = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      if (line && (indent + line + ' ' + word).length > width) { out.push(indent + line); line = word; }
      else line = line ? `${line} ${word}` : word;
    }
    out.push(indent + line);
  }
  return out.join('\n');
}

// Put each main SQL clause on its own line so the query is readable on screen.
function formatSql(sql) {
  return sql
    .replace(/\s+/g, ' ')
    .replace(/\s+(FROM|JOIN|LEFT JOIN|WHERE|GROUP BY|HAVING|ORDER BY|LIMIT|UNION)\b/gi, '\n$1')
    .split('\n')
    .map((l) => wrap(l, '      ').replace(/^ {6}/, '    '))
    .join('\n');
}

function summarize(text) {
  try {
    const data = JSON.parse(text);
    if (data.customers) return `${data.customers.length} customers, ${data.window.from.slice(0, 10)} to ${data.window.to_exclusive.slice(0, 10)}`;
    if (data.tables) return `${data.tables.length} tables: ${data.tables.map((t) => t.name).join(', ')}`;
    if (data.columns && data.table) return `${data.columns.length} columns`;
    if ('row_count' in data) return `${data.row_count} rows${data.truncated ? ' (truncated)' : ''}`;
  } catch {}
  return text.slice(0, 80);
}

const rl = readline.createInterface({ input: process.stdin });

for await (const line of rl) {
  if (!line.trim()) continue;
  let ev;
  try { ev = JSON.parse(line); } catch { continue; }

  if (ev.type === 'system' && ev.subtype === 'init') {
    for (const s of ev.mcp_servers ?? []) {
      const tools = ev.tools.filter((t) => t.startsWith(`mcp__${s.name}__`)).map(short);
      const ok = s.status === 'connected';
      console.log((ok ? green('● ') : red('● ')) + bold(s.name) + dim(` ${s.status} · tools: ${tools.join(', ')}`));
    }
  } else if (ev.type === 'assistant') {
    for (const block of ev.message.content) {
      if (block.type === 'tool_use') {
        const { sql, ...rest } = block.input;
        const args = Object.keys(rest).length ? ' ' + dim(JSON.stringify(rest)) : '';
        console.log(`\n${cyan('→')} Claude calls ${bold(short(block.name))}${args}`);
        if (sql) console.log(yellow(formatSql(sql)));
      }
    }
  } else if (ev.type === 'user') {
    for (const block of ev.message.content ?? []) {
      if (block.type !== 'tool_result') continue;
      const raw = Array.isArray(block.content) ? block.content.map((b) => b.text ?? '').join('') : String(block.content);
      if (block.is_error) console.log(red(`  ✗ ${raw.replace(/^(Error:\s*)+/, '').slice(0, 100)}`) + dim('  (Claude retries)'));
      else console.log(green('  ← ') + dim(summarize(raw)));
    }
  } else if (ev.type === 'result') {
    console.log('\n' + bold('Answer') + '\n');
    console.log(wrap(ev.result ?? '(no answer)', '  '));
    console.log(dim(`\n  ${ev.num_turns} turns · ${(ev.duration_ms / 1000).toFixed(1)} s · read-only`));
  }
}
