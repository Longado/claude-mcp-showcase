#!/usr/bin/env node
// Entry point: Claude Desktop / Claude Code start this file and talk to it over stdio.
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { loadConfig, openDatabase } from './config.ts';
import { createServer } from './server.ts';

const config = loadConfig();
const db = await openDatabase(config);

serveStdio(() => createServer(db, config), {
  // stdout is the protocol channel, so logs go to stderr.
  onerror: (err) => console.error('[shop-db]', err.message),
});

console.error(`[shop-db] ready: ${db.dialect}, read-only, max ${config.maxRows} rows per query`);
