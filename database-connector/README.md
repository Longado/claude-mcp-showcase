# Ask Claude about your database (read-only MCP server)

![Claude answering a sales question from the database](media/walkthrough.gif)

This is a small [MCP](https://modelcontextprotocol.io) server that connects Claude (Claude Desktop or Claude Code) to a SQL database. You ask a question in plain English; Claude looks at your tables, writes the SQL, runs it through this server and answers from your own data.

It can only **read**. It cannot change or delete anything.

This showcase ships with a made-up coffee-supply wholesaler (60 customers, 24 products, 450 orders over the last 6 months). Every name, company and email in it is fictional.

Questions you can ask:

- "Who were our top 5 customers by revenue last month, and what did they mainly buy?"
- "Which product categories grew the most since the summer?"
- "Which customers ordered in September but not since?"

## What Claude can do with it

| Tool | What it does |
|---|---|
| `list_tables` | Lists the tables and how many rows each has |
| `describe_table` | Shows a table's columns, keys and 3 sample rows |
| `run_select_query` | Runs one read-only `SELECT` query and returns up to 200 rows |
| `top_customers` | Shortcut: customers ranked by revenue for a period (last month, last 90 days, year to date…) |

The first three work on any database. `top_customers` is an example of a business shortcut: for your database, these are the 2–5 questions your team asks every week, written once and correct every time.

## Setup (about a minute)

You need [Node.js](https://nodejs.org) 22.18 or newer.

```bash
cd database-connector
npm install
npm run seed        # creates the sample database in data/shop.db
```

### Claude Code

```bash
claude mcp add shop-db -- node /full/path/to/database-connector/src/index.ts
```

Then start `claude` and ask a question. Run `/mcp` inside Claude Code to check that `shop-db` shows as connected.

### Claude Desktop

Open Claude Desktop → **Settings → Developer → Edit Config** (this opens `claude_desktop_config.json`) and add:

```json
{
  "mcpServers": {
    "shop-db": {
      "command": "node",
      "args": ["/full/path/to/database-connector/src/index.ts"]
    }
  }
}
```

Restart Claude Desktop and ask a question. Claude asks for your permission the first time it uses a tool.

- If Claude Desktop reports that it cannot find `node`, put the full path from `which node` (macOS) or `where node` (Windows) in `"command"`.
- On Windows, write paths with double backslashes, e.g. `"C:\\Users\\you\\database-connector\\src\\index.ts"`.

## Safety model

Claude never gets a write path to your data. Three independent checks stand between Claude and your database:

1. **Read-only connection.** SQLite is opened in read-only mode. On Postgres every query runs inside a `READ ONLY` transaction, and the session default is read-only too.
2. **Statement check.** Only a single `SELECT` or `WITH … SELECT` is accepted. `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, stacked statements (`…; DROP TABLE …`) and similar are rejected before they reach the database.
3. **Your database role** (Postgres). Connect as a user that only has `SELECT` rights (see below). Even if the first two checks had a bug, the database itself would refuse.

Limits:

- At most 200 rows go back to Claude per query (`MAX_ROWS`). Claude is told to add up and group in SQL instead of pulling raw tables.
- Postgres queries are stopped after 10 seconds (`QUERY_TIMEOUT_MS`).
- The server runs on your machine and talks to Claude over a local pipe. It opens no network port.
- Passwords live only in your Claude config (as an environment variable), never in this code.

Keep in mind: Claude does see the rows it queries. If some tables or columns are private (salaries, personal data), give the database user access only to the tables or views Claude should see.

## Using your own Postgres database

1. Create a read-only user (run once, as an admin, in `psql` or your database console):

   ```sql
   CREATE ROLE claude_readonly LOGIN PASSWORD 'choose-a-password';
   GRANT CONNECT ON DATABASE yourdb TO claude_readonly;
   GRANT USAGE ON SCHEMA public TO claude_readonly;
   GRANT SELECT ON ALL TABLES IN SCHEMA public TO claude_readonly;
   ```

2. Point the server at it with `DATABASE_URL`.

   Claude Code:

   ```bash
   claude mcp add mydb -e DATABASE_URL=postgres://claude_readonly:choose-a-password@localhost:5432/yourdb \
     -- node /full/path/to/database-connector/src/index.ts
   ```

   Claude Desktop:

   ```json
   {
     "mcpServers": {
       "mydb": {
         "command": "node",
         "args": ["/full/path/to/database-connector/src/index.ts"],
         "env": { "DATABASE_URL": "postgres://claude_readonly:choose-a-password@localhost:5432/yourdb" }
       }
     }
   }
   ```

   Supabase, Neon, RDS and other hosted Postgres work the same way: use the connection string they give you (add `?sslmode=require` if they ask for SSL).

3. Replace or remove `top_customers` in `src/server.ts`: it is written for the sample tables. `list_tables`, `describe_table` and `run_select_query` work on any schema as they are.

For a SQLite file of your own, set `SQLITE_PATH=/path/to/file.db` instead. Other databases (MySQL, SQL Server) need one small adapter file in `src/db/`.

## Settings

All settings are environment variables, set in the Claude config as shown above.

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | none | `postgres://…` connection string. If set, Postgres is used. |
| `SQLITE_PATH` | `data/shop.db` | SQLite file to open when `DATABASE_URL` is not set |
| `MAX_ROWS` | `200` | Most rows returned to Claude per query |
| `QUERY_TIMEOUT_MS` | `10000` | Postgres statement timeout |

## For developers

```text
src/index.ts        entry point (stdio transport)
src/server.ts       the four tools and their descriptions
src/guard.ts        the SELECT-only statement check
src/db/sqlite.ts    SQLite adapter (Node's built-in node:sqlite, no native modules)
src/db/postgres.ts  Postgres adapter (pg)
scripts/seed.ts     builds the sample database
scripts/ask.sh      asks Claude Code one question from the terminal (used for the recording)
test/               guard tests + end-to-end tests over stdio
```

```bash
npm test            # tests
npm run typecheck   # TypeScript check
./scripts/ask.sh "Which products sell best to offices?"
```

Built with the official MCP TypeScript SDK (`@modelcontextprotocol/server` v2). Node runs the TypeScript files directly, so there is no build step.
