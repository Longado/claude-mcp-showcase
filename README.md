# Claude MCP showcase: connect Claude to your data and tools

Two working, production-style [MCP](https://modelcontextprotocol.io) servers that let Claude (Claude Code, Claude Desktop, claude.ai connectors) read and act on a business's own systems, safely.

| Project | What Claude can do | Safety |
|---|---|---|
| [database-connector](database-connector/) | Answer business questions from a SQL database (Postgres, or SQLite) | Read-only connection, single SELECT/WITH only, row limit, query timeout |
| [business-api-connector](business-api-connector/) | Work with an internal REST API: find overdue invoices, draft follow-ups, add notes to customer records | Token stays in your own config; reads by default; the one write action needs explicit confirmation |

### Database connector
![Claude answering a sales question from the database](database-connector/media/walkthrough.gif)

### Business API connector
![Claude finding overdue invoices, drafting a follow-up and saving a note](business-api-connector/media/walkthrough.gif)

Both walkthroughs are real, unedited Claude Code sessions. All company, customer and order data is fictional sample data.
