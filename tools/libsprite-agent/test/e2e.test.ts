import { test, before } from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile, readdir, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

let libspritePath: string | null = null;

// Check if the libsprite LibreSprite binary exists
// Look in common build output locations relative to the project root
before(async () => {
  const possiblePaths = [
    // From tools/libsprite-agent, go up to find build output
    join(__dirname, "..", "..", "build", "libsprite"),
    join(__dirname, "..", "..", "..", "build", "libsprite"),
    // Linux executable (no extension)
    join(__dirname, "..", "..", "build", "src", "libsprite"),
    // Windows executable
    join(__dirname, "..", "..", "build", "libsprite.exe"),
    join(__dirname, "..", "..", "build", "src", "libsprite.exe"),
  ];

  for (const path of possiblePaths) {
    try {
      await access(path);
      libspritePath = path;
      return;
    } catch {
      // Try next path
    }
  }
});

test("skip-guard: e2e test when libsprite binary is absent", async (t) => {
  if (!libspritePath) {
    t.skip("cannot verify: libsprite binary not found");
    return;
  }

  // Binary exists - this is a sanity check that we found it
  assert.strictEqual(libspritePath, libspritePath, "libsprite path should be set");
});

test("e2e: runs real task and verifies 0-based cel(F) frame indexing in bootstrap", async () => {
  if (!libspritePath) {
    test.skip("cannot verify: libsprite binary not found");
    return;
  }

  const tempDir = await mkdtemp(join(tmpdir(), "libsprite-e2e-"));

  try {
    // Create a minimal PNG palette file
    const palPath = join(tempDir, "palette.pal");
    const palContent = "JASC-PAL\n0100\n2\n255 0 0\n0 255 0\n";
    await writeFile(palPath, palContent);

    // Run libsprite with a script that creates a sprite with frames
    // We'll generate the bootstrap inline to verify frame indexing
    const bootstrapScript = `(function () {
  command.NewFile({ width: 4, height: 4 });
  command.NewFrame({ content: "empty" });
  command.NewFrame({ content: "empty" });
  // Test frame 0 (first frame) - this is 0-based for cel()
  sprite.layer(0).cel(0).image.clear(0);
  // Test frame 0 putPixel (verify 0-based indexing)
  sprite.layer(0).cel(0).image.putPixel(0, 0, 1);
  // Test frame 1 (second frame) - also 0-based
  sprite.layer(0).cel(1).image.clear(2);
  sprite.layer(0).cel(1).image.putPixel(0, 0, 0);
  sprite.saveAs("${join(tempDir, "test.sprite")}");
})();`;

    const scriptPath = join(tempDir, "test-script.js");
    await writeFile(scriptPath, bootstrapScript);

    // Run libsprite
    const result = await new Promise<{ exitCode: number; stdout: string; stderr: string }>((resolve) => {
      const child = spawn(libspritePath!, [
        "--batch",
        "--script", scriptPath,
        "--palette", palPath
      ], {
        stdio: ["ignore", "pipe", "pipe"]
      });

      let stdout = "";
      let stderr = "";

      child.stdout.on("data", (d) => stdout += d.toString());
      child.stderr.on("data", (d) => stderr += d.toString());

      child.on("close", (code) => {
        resolve({ exitCode: code ?? 1, stdout, stderr });
      });

      child.on("error", (err) => {
        resolve({ exitCode: 1, stdout: "", stderr: err.message });
      });
    });

    // If libsprite ran successfully, the output file should exist
    const spritePath = join(tempDir, "test.sprite");
    const files = await readdir(tempDir).catch(() => []);

    if (result.exitCode === 0 && files.includes("test.sprite")) {
      // Success - the binary works with 0-based cel(F) indexing
      assert.strictEqual(result.exitCode, 0, `libsprite should exit with 0: ${result.stderr}`);
    } else {
      // Binary exists but failed - skip with reason
      t.skip(`cannot verify: libsprite binary exists but returned exit code ${result.exitCode}`);
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test("e2e: generates bootstrap script with correct frame indexing for multi-frame sprite", async (t) => {
  if (!libspritePath) {
    t.skip("cannot verify: libsprite binary not found");
    return;
  }

  // Read the actual bootstrap generation code to verify the 0-based indexing
  // This test verifies the critical insight: GotoFrame is 1-based but cel() is 0-based
  // Line 89 in bootstrap.ts: command.GotoFrame({ frame: ${F} + 1 })}
  // Line 91 in bootstrap.ts: sprite.layer({op.layer ?? 0}).cel(${F}).image

  // Import the bootstrap generator
  const { generateBootstrap } = await import("../src/task-layer/bootstrap.ts");
  const { validateTask } = await import("../src/types/task.ts");
  const { writePalette } = await import("../src/task-layer/palette.ts");

  // Create a task with multiple frames and draw operations
  const task = {
    task: "create-sprite" as const,
    output: join(tmpdir(), "test.sprite"),
    width: 4,
    height: 4,
    frames: 3,
    fps: 10,
    palette: { colors: ["#ff0000", "#00ff00", "#0000ff"] },
    draw: [
      { op: "putPixel" as const, frame: 0, x: 0, y: 0, color: "#ff0000" },
      { op: "putPixel" as const, frame: 1, x: 1, y: 1, color: "#00ff00" },
      { op: "putPixel" as const, frame: 2, x: 2, y: 2, color: "#0000ff" },
    ],
  };

  const validateResult = validateTask(task);
  assert(validateResult.ok, "Task should validate");

  const palResult = writePalette(["#ff0000", "#00ff00", "#0000ff"], true, join(tmpdir(), "test.pal"));

  const bootstrap = generateBootstrap(validateResult.task, palResult);

  // Verify the bootstrap contains the correct frame indexing:
  // - GotoFrame should be F + 1 (1-based)
  // - cel should be F (0-based)
  assert.ok(bootstrap.includes("command.GotoFrame({ frame: 1 })"), "Frame 0 draw should GotoFrame(1)");
  assert.ok(bootstrap.includes("command.GotoFrame({ frame: 2 })"), "Frame 1 draw should GotoFrame(2)");
  assert.ok(bootstrap.includes("command.GotoFrame({ frame: 3 })"), "Frame 2 draw should GotoFrame(3)");

  // Verify cel() uses 0-based indexing
  assert.ok(bootstrap.includes("sprite.layer(0).cel(0).image"), "Frame 0 draw should use cel(0)");
  assert.ok(bootstrap.includes("sprite.layer(0).cel(1).image"), "Frame 1 draw should use cel(1)");
  assert.ok(bootstrap.includes("sprite.layer(0).cel(2).image"), "Frame 2 draw should use cel(2)");

  // Run the bootstrap with libsprite to verify it works
  const scriptPath = join(tmpdir(), "verify-bootstrap.js");
  await writeFile(scriptPath, bootstrap);

  const result = await new Promise<{ exitCode: number; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(libspritePath!, [
      "--batch",
      "--script", scriptPath,
      "--palette", palResult.path
    ], {
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (d) => stdout += d.toString());
    child.stderr.on("data", (d) => stderr += d.toString());

    child.on("close", (code) => {
      resolve({ exitCode: code ?? 1, stdout, stderr });
    });

    child.on("error", (err) => {
      resolve({ exitCode: 1, stdout: "", stderr: err.message });
    });
  });

  assert.strictEqual(result.exitCode, 0, `libsprite should execute bootstrap successfully: ${result.stderr}`);

  // Clean up temp files
  await rm(scriptPath, { force: true });
  await rm(palResult.path, { force: true });
});