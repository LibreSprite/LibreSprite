import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { spawn, SpawnOptions } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BIN = join(process.cwd(), "src/bin/libsprite-task.ts");
const FAKE_LIB = join(process.cwd(), "test/fake-libsprite.js");
const TSX_CMD = ["node", join(process.cwd(), "node_modules/tsx/dist/cli.mjs")];

async function runCli(args: string[], stdin?: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    // Use local tsx binary via node to run the TypeScript binary since it has .ts imports
    const child = spawn(TSX_CMD[0], [TSX_CMD[1], BIN, ...args], {
      stdio: ["pipe", "pipe", "pipe"],
    } as SpawnOptions);

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));

    if (stdin) {
      child.stdin.write(stdin);
      child.stdin.end();
    }

    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

describe("CLI libsprite-task", () => {
  let tempDir: string;
  let fakeLibSpritePath: string;

  before(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "libsprite-cli-test-"));
    fakeLibSpritePath = join(tempDir, "fake-libsprite.js");

    const fakeScript = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log("fake libsprite");
  process.exit(0);
}
if (args.includes("--version")) {
  console.log("1.0.0");
  process.exit(0);
}
console.error("FAKE libsprite invoked with:", args.join(" "));
if (args.includes("--fail")) {
  process.exit(1);
}
process.exit(0);
`;
    await writeFile(fakeLibSpritePath, fakeScript);
  });

  after(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it("shows help with --help", async () => {
    const result = await runCli(["--help"]);
    assert.strictEqual(result.code, 0);
    assert.match(result.stderr, /Usage: libsprite-task/);
    assert.match(result.stderr, /--libsprite/);
    assert.match(result.stderr, /--out-dir/);
  });

  it("exits with error when --libsprite is missing", async () => {
    const result = await runCli(["--out-dir", tempDir], JSON.stringify({
      task: "create-sprite",
      output: "out.aseprite",
      width: 16,
      height: 16,
      palette: { colors: ["#000000", "#FFFFFF"], transparent: 0 },
      framesMeta: [{ id: "0" }],
      draw: [{ op: "clear", frame: 0, layer: 0, color: "#000000" }]
    }));
    assert.strictEqual(result.code, 1);
    assert.match(result.stderr, /--libsprite is required/);
  });

  it("exits with error when --out-dir is missing", async () => {
    const result = await runCli(["--libsprite", fakeLibSpritePath], JSON.stringify({
      task: "create-sprite",
      output: "out.aseprite",
      width: 16,
      height: 16,
      palette: { colors: ["#000000", "#FFFFFF"], transparent: 0 },
      framesMeta: [{ id: "0" }],
      draw: [{ op: "clear", frame: 0, layer: 0, color: "#000000" }]
    }));
    assert.strictEqual(result.code, 1);
    assert.match(result.stderr, /--out-dir is required/);
  });

  it("exits with error on invalid JSON", async () => {
    const result = await runCli(["--libsprite", fakeLibSpritePath, "--out-dir", tempDir], "not valid json");
    assert.strictEqual(result.code, 1);
    assert.match(result.stderr, /Error parsing JSON/);
  });

  it("exits with error on validation failure (missing required fields)", async () => {
    const result = await runCli(
      ["--libsprite", fakeLibSpritePath, "--out-dir", tempDir],
      JSON.stringify({ task: "create-sprite" })
    );
    assert.strictEqual(result.code, 1);
    assert.match(result.stderr, /Validation error/);
  });

  it("runs successfully with valid create task from stdin", async () => {
    const task = {
      task: "create-sprite",
      output: "out.aseprite",
      width: 16,
      height: 16,
      palette: { colors: ["#000000", "#FFFFFF"], transparent: 0 },
      framesMeta: [{ id: "0" }],
      draw: [{ op: "clear", frame: 0, layer: 0, color: "#000000" }],
    };
    const result = await runCli(
      ["--libsprite", fakeLibSpritePath, "--out-dir", tempDir],
      JSON.stringify(task)
    );
    assert.strictEqual(result.code, 0);
    const parsed = JSON.parse(result.stdout);
    assert.strictEqual(typeof parsed.exitCode, "number");
    assert.strictEqual(typeof parsed.stdout, "string");
    assert.strictEqual(typeof parsed.stderr, "string");
    assert.ok(Array.isArray(parsed.files));
    assert.match(parsed.stderr, /FAKE libsprite invoked/);
  });

  it("runs successfully with valid create task from --file", async () => {
    const task = {
      task: "create-sprite",
      output: "out.aseprite",
      width: 16,
      height: 16,
      palette: { colors: ["#000000", "#FFFFFF"], transparent: 0 },
      framesMeta: [{ id: "0" }],
      draw: [{ op: "clear", frame: 0, layer: 0, color: "#000000" }],
    };
    const taskFile = join(tempDir, "task.json");
    await writeFile(taskFile, JSON.stringify(task));

    const result = await runCli(["--libsprite", fakeLibSpritePath, "--out-dir", tempDir, "--file", taskFile]);
    assert.strictEqual(result.code, 0);
    const parsed = JSON.parse(result.stdout);
    assert.strictEqual(typeof parsed.exitCode, "number");
  });

  it("exits with error when --file does not exist", async () => {
    const result = await runCli([
      "--libsprite", fakeLibSpritePath,
      "--out-dir", tempDir,
      "--file", join(tempDir, "nonexistent.json")
    ]);
    assert.strictEqual(result.code, 1);
    assert.match(result.stderr, /Error reading task file/);
  });

  it("returns non-zero exit code when libsprite fails", async () => {
    const task = {
      task: "create-sprite",
      output: "out.aseprite",
      width: 16,
      height: 16,
      palette: { colors: ["#000000", "#FFFFFF"], transparent: 0 },
      framesMeta: [{ id: "0" }],
      draw: [{ op: "clear", frame: 0, layer: 0, color: "#000000" }],
    };
    const result = await runCli(
      ["--libsprite", fakeLibSpritePath, "--out-dir", tempDir, "--fail"],
      JSON.stringify(task)
    );
    assert.strictEqual(result.code, 0);
    const parsed = JSON.parse(result.stdout);
    assert.strictEqual(parsed.exitCode, 1);
  });

  it("outputs valid JSON result with files array", async () => {
    const task = {
      task: "create-sprite",
      output: "out.aseprite",
      width: 16,
      height: 16,
      palette: { colors: ["#000000", "#FFFFFF"], transparent: 0 },
      framesMeta: [{ id: "0" }],
      draw: [{ op: "clear", frame: 0, layer: 0, color: "#000000" }],
    };
    const result = await runCli(
      ["--libsprite", fakeLibSpritePath, "--out-dir", tempDir],
      JSON.stringify(task)
    );
    assert.strictEqual(result.code, 0);
    const parsed = JSON.parse(result.stdout);
    assert.ok("exitCode" in parsed);
    assert.ok("stdout" in parsed);
    assert.ok("stderr" in parsed);
    assert.ok("files" in parsed);
    assert.ok(Array.isArray(parsed.files));
  });
});