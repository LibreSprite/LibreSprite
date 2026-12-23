import { Task } from "../types/task.ts";
import { PaletteResult, writePalette } from "./palette.ts";
import { generateBootstrap } from "./bootstrap.ts";
import { mkdtemp, rm, writeFile, readFile, readdir } from "node:fs/promises";
import { join, basename } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";

export interface RunTaskOptions {
  libsprite: string;
  outDir: string;
  extraArgs?: string[];
  _exec?: (cmd: string, args: string[]) => Promise<{ exitCode: number; stdout: string; stderr: string }>;
}

export interface RunTaskResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  files: string[];
}

export interface InspectReport {
  size: [number, number];
  frames: number;
  tags: Array<{ name: string; from: number; to: number; direction: string }>;
  palette: number;
}

export interface InspectAssetOptions {
  libsprite: string;
  _exec?: (cmd: string, args: string[]) => Promise<{ exitCode: number; stdout: string; stderr: string }>;
}

function defaultExec(cmd: string, args: string[]): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    // On Windows, spawning a .js script directly fails with ENOENT.
    // Run JS scripts through node so test doubles (fake libsprite) work cross-platform.
    const isJsScript = cmd.toLowerCase().endsWith(".js");
    const actualCmd = isJsScript ? "node" : cmd;
    const actualArgs = isJsScript ? [cmd, ...args] : args;
    const child = spawn(actualCmd, actualArgs, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("close", (code) => resolve({ exitCode: code ?? 1, stdout, stderr }));
    child.on("error", (err) => resolve({ exitCode: 1, stdout, stderr: err.message }));
  });
}

function makeTempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "libsprite-run-"));
}

async function writeTempFile(dir: string, prefix: string, content: string, ext: string): Promise<string> {
  const path = join(dir, `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  await writeFile(path, content);
  return path;
}

async function cleanupTempFiles(dir: string, keep: string[]): Promise<void> {
  try {
    const files = await readdir(dir);
    for (const f of files) {
      if (!keep.some((k) => f === basename(k))) {
        await rm(join(dir, f), { force: true });
      }
    }
  } catch {
    // ignore cleanup errors
  }
}

export async function runTask(
  task: Task,
  options: RunTaskOptions,
): Promise<RunTaskResult> {
  const { libsprite, outDir, extraArgs = [], _exec = defaultExec } = options;
  const tempDir = await makeTempDir();

  const filesToKeep: string[] = [];

  try {
    // Write palette file
    const t: any = task;
    const palResult = writePalette(t.palette.colors, t.palette.transparent, join(tempDir, "palette.pal"));

    // Generate bootstrap script
    const bootstrap = generateBootstrap(task, palResult);

    // Write bootstrap script
    const scriptPath = await writeTempFile(tempDir, "script", bootstrap, ".js");
    filesToKeep.push(scriptPath);

    // Build argv
    const args: string[] = [...extraArgs, "--batch", "--script", scriptPath, "--palette", palResult.path];

    // Export options for create-sprite
    if (t.task === "create-sprite" && t.export) {
      if (t.export.sheet) args.push("--sheet");
      if (t.export.formats?.includes("png")) args.push("--format", "png");
      args.push("--data", join(outDir, "export.json"));
      args.push("--format", "json-array");
    }

    // Execute
    const result = await _exec(libsprite, args);

    // Collect output files
    const outFiles: string[] = [];
    if (result.exitCode === 0) {
      // The bootstrap saves to t.output (create) or t.asset (draw/animate)
      const outputPath = t.task === "create-sprite" ? t.output : t.asset;
      if (outputPath) {
        outFiles.push(outputPath);
      }
      // Export files
      if (t.task === "create-sprite" && t.export) {
        const exportPath = join(outDir, "export.json");
        outFiles.push(exportPath);
      }
    }

    return { ...result, files: outFiles };
  } finally {
    await cleanupTempFiles(tempDir, filesToKeep);
  }
}

export async function inspectAsset(
  assetPath: string,
  options: InspectAssetOptions,
): Promise<InspectReport | null> {
  const { libsprite, _exec = defaultExec } = options;
  const tempDir = await makeTempDir();

  try {
    // Generate inspect bootstrap: OpenFile + console.log sprite info
    const inspectScript = `(function () {
  command.OpenFile({ filename: ${JSON.stringify(assetPath)} });
  const s = sprite;
  const tags = [];
  for (let i = 0; i < s.tagCount; i++) {
    const t = s.tag(i);
    tags.push({ name: t.name, from: t.fromFrame, to: t.toFrame, direction: t.aniDir === "mirror" ? "pingpong" : "forward" });
  }
  console.log(JSON.stringify({
    size: [s.width, s.height],
    frames: s.frameCount,
    tags,
    palette: s.colorMode === 1 ? s.palette.colors.length : 256
  }));
})();`;

    const scriptPath = await writeTempFile(tempDir, "inspect", inspectScript, ".js");

    const result = await _exec(libsprite, ["--batch", "--script", scriptPath]);

    if (result.exitCode !== 0) {
      return null;
    }

    try {
      const report = JSON.parse(result.stdout.trim());
      return report;
    } catch {
      return null;
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}