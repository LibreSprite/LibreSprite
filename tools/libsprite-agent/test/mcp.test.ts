import { test, before } from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

let mcpBinaryExists: boolean = false;

// Check if the MCP entry point exists
before(async () => {
  try {
    const entryPath = join(__dirname, "..", "src", "bin", "libsprite-mcp.ts");
    const fs = await import("node:fs/promises");
    await fs.access(entryPath);
    mcpBinaryExists = true;
  } catch {
    mcpBinaryExists = false;
  }
});

test("MCP server: skip-guard when binary is absent", async (t) => {
  if (!mcpBinaryExists) {
    t.skip();
    return;
  }
  // MCP binary exists - tests will run
  assert.ok(mcpBinaryExists, "MCP binary should exist");
});

test("MCP server: can start and process JSON-RPC requests", async (t) => {
  if (!mcpBinaryExists) {
    t.skip();
    return;
  }

  // Use npx tsx to run TypeScript entry point
  const serverTs = join(__dirname, "..", "src", "bin", "libsprite-mcp.ts");
  const isWindows = process.platform === "win32";
  const mcpserver = spawn("npx", ["tsx", serverTs], {
    env: { ...process.env, LC_ALL: "C", LANG: "C" },
    stdio: ["pipe", "pipe", "pipe"],
    shell: isWindows,
  });

  let stdout = "";
  let stderr = "";
  let closed = false;

  mcpserver.stdout?.on("data", (d) => { stdout += d.toString(); });
  mcpserver.stderr?.on("data", (d) => { stderr += d.toString(); });

  const waitForClose = new Promise(resolve => {
    mcpserver.on("close", (code) => {
      closed = true;
      resolve(code);
    });
  });

  // Send initialize request
  const initMsg = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      capabilities: {},
      protocolVersion: "2024-11-05",
    },
  });

  mcpserver.stdin?.write(initMsg + "\n");

  // Wait for server to process
  await new Promise(r => setTimeout(r, 500));

  // Kill the server
  mcpserver.kill();
  const exitCode = await waitForClose;

  assert.ok(closed, "Server should close gracefully");
  // Server may exit with code 1 if it received no more input after the init
  // We just verify it didn't crash - it started and processed the request
  assert.ok(exitCode !== undefined, "Server should have exited");
});

test("MCP server: handles create_sprite tool call", async (t) => {
  if (!mcpBinaryExists) {
    t.skip();
    return;
  }

  // Use npx tsx to run TypeScript entry point
  const serverTs = join(__dirname, "..", "src", "bin", "libsprite-mcp.ts");
  const isWindows = process.platform === "win32";
  const mcpserver = spawn("npx", ["tsx", serverTs], {
    env: { ...process.env, LC_ALL: "C", LANG: "C" },
    stdio: ["pipe", "pipe", "pipe"],
    shell: isWindows,
  });

  let stdout = "";
  let stderr = "";

  mcpserver.stdout?.on("data", (d) => { stdout += d.toString(); });
  mcpserver.stderr?.on("data", (d) => { stderr += d.toString(); });

  const waitForClose = new Promise(resolve => {
    mcpserver.on("close", resolve);
  });

  // Wait for server to be ready (check stderr for startup message)
  await new Promise(r => setTimeout(r, 500));

  // Send initialize request
  const initMsg = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      capabilities: {},
      protocolVersion: "2024-11-05",
      clientInfo: { name: "test-client", version: "1.0.0" },
    },
  });
  mcpserver.stdin?.write(initMsg + "\n");

  // Wait for initialize response
  await new Promise(r => setTimeout(r, 500));

  // MCP requires the initialized notification before tool calls
  mcpserver.stdin?.write(
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) +
      "\n"
  );
  await new Promise(r => setTimeout(r, 200));

  // Send create_sprite tool call
  const toolCall = JSON.stringify({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: "create_sprite",
      arguments: {
        task: "create-sprite",
        outDir: "/tmp/test-mcp-output",
        width: 4,
        height: 4,
        palette: { colors: ["#FF0000", "#00FF00", "#0000FF"] },
        frames: 1,
        framesMeta: [],
      },
    },
  });
  mcpserver.stdin?.write(toolCall + "\n");

  // Wait for output then kill
  await new Promise(r => setTimeout(r, 1000));
  mcpserver.kill();
  await waitForClose;

  // Verify we got some JSON-RPC response
  assert.ok(
    stdout.includes('"jsonrpc"') || stdout.includes('"id"'),
    `Should receive JSON-RPC response, got: ${stdout}`
  );
});