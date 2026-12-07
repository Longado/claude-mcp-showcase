#!/usr/bin/env node
// Pretty-print `claude -p ... --output-format stream-json --verbose` for humans:
// one line per tool call, the first line of each tool result, then the final answer.
//
//   claude -p "question" --output-format stream-json --verbose ... | node scripts/show.mjs

import { createInterface } from "node:readline";

const tty = process.stdout.isTTY || process.env.FORCE_COLOR;
const c = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = c("1"), dim = c("2"), cyan = c("36"), yellow = c("33"), green = c("32"), red = c("31");

const short = (v, n = 48) => {
  const s = JSON.stringify(v);
  return s.length > n ? s.slice(0, n - 2) + "…\"" : s;
};
const args = (input = {}) =>
  Object.keys(input).length ? "{ " + Object.entries(input).map(([k, v]) => `${k}: ${short(v)}`).join(", ") + " }" : "";

// Light Markdown -> terminal: bold, headings, aligned tables, no code fences,
// and word-wrapping that keeps "> " quotes and list indents.
const visible = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, (_, t) => bold(t)).replace(/`([^`]+)`/g, "$1");

const table = (rows) => {
  const cells = rows
    .filter((r) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(r)) // drop |---|---|
    .map((r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim())));
  const widths = cells[0].map((_, i) => Math.max(...cells.map((r) => visible(r[i] ?? "").length)));
  return cells.map((r, n) => {
    const line = r.map((c, i) => c + " ".repeat(widths[i] - visible(c).length)).join("   ").trimEnd();
    return n === 0 ? bold(visible(line)) : line;
  });
};

const wrap = (line, width) => {
  if (visible(line).length <= width) return [line];
  const lead = visible(line).match(/^(\s*(?:>\s?)*(?:[-*]\s|\d+\.\s)?)/)[1];
  const next = lead.replace(/[-*]\s$|\d+\.\s$/, (m) => " ".repeat(m.length));
  const out = [];
  let cur = "";
  for (const word of line.split(" ")) {
    if (cur && visible(cur + " " + word).length > width) {
      out.push(cur);
      cur = next + word;
    } else cur = cur ? cur + " " + word : word;
  }
  return [...out, cur];
};

const md = (text, width = (process.stdout.columns || 100) - 1) => {
  const lines = text.split("\n").filter((l) => !/^\s*```/.test(l));
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*\|/.test(lines[i])) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
      i--;
      out.push(...table(rows));
    } else if (/^#{1,6}\s/.test(lines[i])) out.push(bold(lines[i].replace(/^#+\s*/, "")));
    else out.push(...wrap(inline(lines[i]), width));
  }
  return out.join("\n");
};

const pending = new Map(); // tool_use_id -> tool name (MCP calls only)

for await (const line of createInterface({ input: process.stdin })) {
  let ev;
  try {
    ev = JSON.parse(line);
  } catch {
    continue;
  }

  if (ev.type === "system" && ev.subtype === "init") {
    console.log();
    for (const s of ev.mcp_servers ?? []) {
      const n = (ev.tools ?? []).filter((t) => t.startsWith(`mcp__${s.name}__`)).length;
      const ok = s.status === "connected";
      console.log((ok ? green("●") : red("●")) + dim(` MCP server "${s.name}" ${s.status}${ok ? `, ${n} tools` : ""}`));
    }
    console.log();
  }

  if (ev.type === "assistant") {
    for (const block of ev.message?.content ?? []) {
      // Only show calls into MCP servers; skip Claude Code's own helpers (e.g. ToolSearch).
      if (block.type !== "tool_use" || !block.name.startsWith("mcp__")) continue;
      const name = block.name.replace(/^mcp__.+?__/, "");
      pending.set(block.id, name);
      const isWrite = block.input?.confirm === true;
      const arrow = isWrite ? yellow("→") : cyan("→");
      console.log(`${arrow} Claude calls ${bold(isWrite ? yellow(name) : name)} ${dim(args(block.input))}`);
    }
  }

  if (ev.type === "user") {
    for (const block of ev.message?.content ?? []) {
      if (block.type !== "tool_result" || !pending.has(block.tool_use_id)) continue;
      const raw = Array.isArray(block.content) ? block.content.map((p) => p.text ?? "").join("\n") : String(block.content ?? "");
      const first = raw.split("\n").find((l) => l.trim()) ?? "";
      console.log(`  ${block.is_error ? red("✗ " + first) : dim("← " + first)}`);
    }
  }

  if (ev.type === "result") {
    console.log();
    if (ev.is_error || ev.subtype !== "success") {
      console.log(red(`Run ended with: ${ev.subtype}${ev.result ? `\n${ev.result}` : ""}`));
    } else {
      console.log(bold(cyan("Claude:")));
      console.log(md(ev.result ?? "").trim());
    }
  }
}
