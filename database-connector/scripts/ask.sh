#!/bin/sh
# Ask Claude Code one question, answered from the database through this MCP server.
#   ./scripts/ask.sh "Who were our top 5 customers by revenue last month?"
# Uses only the shop-db MCP server (no file or shell tools) and prints a readable log.
cd "$(dirname "$0")/.." || exit 1
claude -p "$1" \
  --mcp-config .mcp.json --strict-mcp-config \
  --tools "" --allowedTools "mcp__shop-db" \
  --append-system-prompt "You are answering in a terminal. Plain text, no markdown tables or headings, under 120 words." \
  --model "${CLAUDE_MODEL:-sonnet}" \
  --no-session-persistence \
  --output-format stream-json --verbose \
  | node scripts/show.mjs
