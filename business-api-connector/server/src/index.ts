#!/usr/bin/env node
// MCP server: connects Claude to the company's internal REST API over stdio.
// Config comes from the env section of your Claude config (never hard-coded):
//   API_BASE_URL    e.g. http://127.0.0.1:4010
//   API_TOKEN       bearer token for the API
//   API_TIMEOUT_MS  optional, default 8000

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ApiClient } from "./api.js";
import { registerTools } from "./tools.js";

const api = new ApiClient({
  baseUrl: process.env.API_BASE_URL,
  token: process.env.API_TOKEN,
  timeoutMs: Number(process.env.API_TIMEOUT_MS) || 8000,
});

// stdout is the MCP channel, so all logging goes to stderr.
if (!process.env.API_BASE_URL || !process.env.API_TOKEN) {
  console.error("internal-api MCP: API_BASE_URL and API_TOKEN should be set; tools will report an error until they are.");
}

const server = new McpServer({ name: "internal-api", version: "1.0.0" });
registerTools(server, api);
await server.connect(new StdioServerTransport());
