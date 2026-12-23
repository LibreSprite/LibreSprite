#!/usr/bin/env tsx
import { runServer } from "../src/mcp/server.ts";

// Start the MCP server
runServer().catch((err) => {
  console.error(`MCP server fatal error: ${err}`);
  process.exit(1);
});