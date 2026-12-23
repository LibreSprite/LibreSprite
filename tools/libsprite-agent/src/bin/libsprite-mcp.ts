#!/usr/bin/env node
import { runServer, main } from "../mcp/server.ts";

// When run directly, call main() which starts the server
main().catch((err) => {
  console.error(`MCP server fatal error: ${err}`);
  process.exit(1);
});