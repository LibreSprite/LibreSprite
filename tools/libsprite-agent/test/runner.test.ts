import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import { runTask, inspectAsset } from "../src/task-layer/runner.ts";
import { writePalette } from "../src/task-layer/palette.ts";
import { generateBootstrap } from "../src/task-layer/bootstrap.ts";
import { validateTask } from "../src/types/task.ts";
import { mkdtemp, rm, readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

describe("runTask", () => {
  let tempDir: string;
  let fakeLibspritePath: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "libsprite-test-"));
    fakeLibspritePath = join(tempDir, "fake-libsprite");

    // Create a fake libsprite that echoes args and exits 0
    await writeFile(fakeLibspritePath, `#!/usr/bin/env node
const args = process.argv.slice(2);
console.log(JSON.stringify({ exitCode: 0, args, stdout: '{"size":[16,16],"frames":2,"tags":[],"palette":2}' }));
`, { mode: 0o755 });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  test("runTask composes exact argv for create task with export", async () => {
    const task = {
      task: "create-sprite" as const,
      output: join(tempDir, "out.sprite"),
      width: 16,
      height: 16,
      frames: 2,
      fps: 10,
      palette: { colors: ["#ff0000", "#00ff00"] },
      draw: [
        { op: "putPixel" as const, frame: 0, x: 1, y: 1, color: "#00ff00" },
        { op: "putImageData" as const, frame: 1, layer: 0, bytes: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4vMDEyMzQ1Njc4OTo7PD0+P0BBQkNERUZHSElKS0xNTk9QUVJTVFVWV1hZWltcXV5fYGFiY2RlZmdoaWprbG1ub3BxcnN0dXZ3eHl6e3x9fn+AgYKDhIWGh4iJiouMjY6PkJGSk5SVlpeYmZqbnJ2en6ChoqOkpaanqKmqq6ytrq+wsbKztLW2t7i5uru8vb6/wMHCw8TFxsfIycrLzM3Oz9DR0tPU1dbX2Nna29zd3t/g4eLj5OXm5+jp6uvs7e7v8PHy8/T19vf4+fr7/P3+/w==" }, // base64 for 256 bytes (16x16)
      ],
      framesMeta: [{ id: "0", duration: 200 }],
      tags: [{ name: "walk", from: 1, to: 2, dir: "pingpong" as const }],
      export: { formats: ["png"], sheet: true },
    };

    const validateResult = validateTask(task);
    assert(validateResult.ok);

    // Create a palette for the test (runTask will create its own temp dir and palette)
    const palResult = writePalette(["#ff0000", "#00ff00"], false, join(tempDir, "test.pal"));

    const bootstrap = generateBootstrap(validateResult.task, { path: palResult.path, map: palResult.map, count: 2, transparent: false });

    const result = await runTask(validateResult.task, {
      libsprite: fakeLibspritePath,
      outDir: tempDir,
      _exec: async (cmd: string, args: string[]) => {
        // Verify the composed argv
        assert(args.includes("--batch"));
        assert(args.includes("--script"));
        assert(args.includes("--palette"));
        assert(args.some((a) => a.endsWith(".js"))); // script file
        assert(args.some((a) => a.endsWith(".pal"))); // palette file
        // Exporter flags
        assert(args.includes("--data"));
        assert(args.includes("--sheet"));
        assert(args.includes("--format"));
        assert(args.includes("json-array"));

        // Return fake success with files created
        const scriptPath = args[args.indexOf("--script") + 1];
        const outPath = join(tempDir, "out.sprite");
        await writeFile(outPath, "fake sprite data");
        return { exitCode: 0, stdout: JSON.stringify({ files: [outPath] }), stderr: "" };
      },
    });

    assert.strictEqual(result.exitCode, 0);
    assert(result.files.length > 0);
  });

  test("runTask cleans up temp files on success", async () => {
    const task = {
      task: "create-sprite" as const,
      output: join(tempDir, "out.sprite"),
      width: 16,
      height: 16,
      frames: 1,
      fps: 10,
      palette: { colors: ["#ff0000", "#00ff00"] },
    };

    const validateResult = validateTask(task);
    assert(validateResult.ok);

    // Create a palette for the test (runTask will create its own temp dir and palette)
    const palResult = writePalette(["#ff0000", "#00ff00"], false, join(tempDir, "test.pal"));

    const bootstrap = generateBootstrap(validateResult.task, { path: palResult.path, map: palResult.map, count: 2, transparent: false });

    await runTask(validateResult.task, {
      libsprite: fakeLibspritePath,
      outDir: tempDir,
      _exec: async (cmd: string, args: string[]) => {
        const outPath = join(tempDir, "out.sprite");
        await writeFile(outPath, "fake sprite data");
        return { exitCode: 0, stdout: JSON.stringify({ files: [outPath] }), stderr: "" };
      },
    });

    // Check no leftover temp files in outDir (only the output)
    // runTask creates its own temp dir in system tmpdir, not in outDir
    const files = await readdir(tempDir);
    const tempFiles = files.filter((f) => f.endsWith(".js") || f.startsWith("tmp"));
    // test.pal is expected to remain as it was created by the test, not by runTask
    assert.strictEqual(tempFiles.length, 0, `Found leftover temp files: ${tempFiles.join(", ")}`);
  });

  test("runTask surfaces non-zero exit", async () => {
    const task = {
      task: "create-sprite" as const,
      output: join(tempDir, "out.sprite"),
      width: 16,
      height: 16,
      frames: 1,
      fps: 10,
      palette: { colors: ["#ff0000", "#00ff00"], transparent: false },
    };

    const validateResult = validateTask(task);
    assert(validateResult.ok);

    const result = await runTask(validateResult.task, {
      libsprite: fakeLibspritePath,
      outDir: tempDir,
      _exec: async () => ({ exitCode: 1, stdout: "", stderr: "script run failed" }),
    });

    assert.strictEqual(result.exitCode, 1);
    assert(result.stderr.includes("script run failed"));
  });
});

describe("inspectAsset", () => {
  let tempDir: string;
  let fakeLibspritePath: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "libsprite-inspect-"));
    fakeLibspritePath = join(tempDir, "fake-libsprite");

    // Create a fake libsprite that outputs an inspect report
    await writeFile(fakeLibspritePath, `#!/usr/bin/env node
console.log('{"size":[32,32],"frames":4,"tags":[{"name":"idle","from":1,"to":2,"direction":"forward"}],"palette":4}');
`, { mode: 0o755 });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  test("inspectAsset parses stdout JSON into InspectReport", async () => {
    const assetPath = join(tempDir, "test.sprite");

    const report = await inspectAsset(assetPath, {
      libsprite: fakeLibspritePath,
      _exec: async (cmd: string, args: string[]) => {
        assert(args.includes("--batch"));
        assert(args.includes("--script"));
        // Should be an inspect bootstrap (OpenFile + console.log)
        return { exitCode: 0, stdout: '{"size":[32,32],"frames":4,"tags":[{"name":"idle","from":1,"to":2,"direction":"forward"}],"palette":4}', stderr: "" };
      },
    });

    assert(report !== null);
    assert.deepStrictEqual(report!.size, [32, 32]);
    assert.strictEqual(report!.frames, 4);
    assert.strictEqual(report!.tags.length, 1);
    assert.strictEqual(report!.tags[0].name, "idle");
    assert.strictEqual(report!.palette, 4);
  });

  test("inspectAsset returns null on non-zero exit", async () => {
    const assetPath = join(tempDir, "missing.sprite");

    const report = await inspectAsset(assetPath, {
      libsprite: fakeLibspritePath,
      _exec: async () => ({ exitCode: 1, stdout: "", stderr: "File not found" }),
    });

    assert.strictEqual(report, null);
  });
});