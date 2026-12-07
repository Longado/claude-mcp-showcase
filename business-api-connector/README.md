# Claude + your internal business API

An MCP server that lets Claude work with a company's own REST API: find customers, see overdue invoices and failed payments, draft follow-up emails, and write a note back to the customer's account, with a confirmation step before anything is saved.

![Claude finding overdue invoices, drafting a follow-up and saving a note](media/walkthrough.gif)

The API here is a small stand-in (`mock-api/`) for "Tidewater Supply Co.", a made-up wholesaler. Every company, person and email in it is fictional. In a real project, the server points at your API instead.

## What Claude can do with it

| Tool | What it does | Changes data? |
|---|---|---|
| `search_customers` | Find customers by name, contact or email | No |
| `get_customer` | One customer with invoices, payment errors and notes | No |
| `list_overdue_invoices` | All unpaid invoices past their due date, largest first | No |
| `draft_followup_email` | A follow-up email built from the real invoice data. Returns text, sends nothing | No |
| `add_customer_note` | Add a note to a customer's account | Yes, only with `confirm: true` |

Example questions:
- "Which customers have overdue invoices over $1,000?"
- "Why did Northgate's last payment fail? Draft a friendly reminder."
- "Add a note to Bluefin Freight that we called them today."

## Try it (5 minutes)

Needs Node.js 20 or newer.

```bash
npm install
npm run build
npm run mock-api          # leave running: fictional API on http://127.0.0.1:4010
```

The mock API accepts the token `sample-token`. That is a sample value, not a secret.

### Claude Code

```bash
claude mcp add internal-api \
  -e API_BASE_URL=http://127.0.0.1:4010 \
  -e API_TOKEN=sample-token \
  -- node /full/path/to/business-api-connector/server/dist/index.js
```

Then start `claude` and ask one of the questions above.

### Claude Desktop

Settings → Developer → Edit Config, add this to `claude_desktop_config.json`, then restart Claude Desktop:

```json
{
  "mcpServers": {
    "internal-api": {
      "command": "node",
      "args": ["/full/path/to/business-api-connector/server/dist/index.js"],
      "env": {
        "API_BASE_URL": "http://127.0.0.1:4010",
        "API_TOKEN": "sample-token"
      }
    }
  }
}
```

Optional: `API_TIMEOUT_MS` (default 8000).

## Safety model

- **Your key stays with you.** The API token lives only in your own Claude config on your machine. It is not in the code or the repo.
- **Read by default.** Four of the five tools only read. Each tool is marked read-only or not, so Claude apps can show it.
- **Writes need confirmation.** `add_customer_note` first returns a preview and saves nothing. It writes only when called again with `confirm: true`, after you approve. Claude Desktop and Claude Code also ask you before each tool call unless you allow it.
- **Nothing is sent.** `draft_followup_email` returns a draft for you to review. It never emails anyone.
- **Clear errors.** If the API is down, slow or rejects the token, Claude gets a plain message such as "The API rejected the token (HTTP 401). Check API_TOKEN in your Claude config."
- **Local only.** The server talks to Claude over stdio; it opens no network port. The mock API listens on 127.0.0.1 only.

## Adapting to Stripe, HubSpot or your own API

Only `server/src/api.ts` knows the API. To connect another system:

1. Point the methods in `api.ts` at the real endpoints, for example Stripe `GET /v1/invoices?status=open` or HubSpot `POST /crm/v3/objects/notes`.
2. Use a restricted or test-mode key with the fewest permissions needed (Stripe restricted key, HubSpot private app with only the scopes used).
3. Keep or rename the tools in `server/src/tools.ts`. Keep the preview-then-confirm pattern for every tool that writes.

## Project layout

```
mock-api/        fictional internal API (plain Node, data in memory, resets on restart)
server/src/      the MCP server: api.ts (HTTP client), tools.ts (tools), index.ts (startup)
server/test/     tests for the confirm guard and API error handling (npm test)
scripts/show.mjs turns `claude -p --output-format stream-json` into readable lines (used for the video)
media/           walkthrough video and the vhs script that records it
example.mcp.json    MCP config used for the recording
```

## How the video was made

`vhs media/walkthrough.tape` runs a real, unedited Claude Code session against the mock API:

```bash
claude -p '<question>' --mcp-config example.mcp.json --allowedTools 'mcp__internal-api' \
  --output-format stream-json --verbose | node scripts/show.mjs
```

Built with the official [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk).
