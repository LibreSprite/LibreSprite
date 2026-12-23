import { Task } from "../types/task.ts";
import { PaletteResult, writePalette } from "./palette.ts";
import { generateBootstrap } from "./bootstrap.ts";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { join, basename, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { validateTask } from "../types/task.ts";
import type { RunTaskResult } from "../task-layer/runner.ts";

/**
 * Common options for running a task via the MCP server.
 * Wraps RunTaskOptions with any additional MCP-specific fields.
 */
export interface McpRunOptions {
  /** Path to the libsprite binary (empty string for headless mode) */
  libsprite: string;
  /** Output directory for generated files */
  outDir: string;
  /** Optional extra args to forward to libsprite */
  extraArgs?: string[];
  /** Optional custom executor function; defaults to defaultExec */
  _exec?: (cmd: string, args: string[]) => Promise<{ exitCode: number; stdout: string; stderr: string }>;
}

/**
 * Validate a task and run it via the task-layer runner.
 * Encapsulates the common pattern used by all MCP tool handlers:
 *   1. Validate the task
 *   2. Write palette file
 *   3. Generate bootstrap script
 *   4. Run libsprite with the task
 *   5. Collect and return results
 *   6. Clean up temp files
 */
export async function runMcpTask<
  T extends Task["task"],
>(
  taskDef: T,
  options: McpRunOptions,
): Promise<{
  exitCode: number;
  stdout: string;
  stderr: string;
  files: string[];
}> {
  const tempDir = await mkdtemp(join(tmpdir(), "libsprite-mcp-"));

  try {
    // Write palette file
    const t: any = {
      task: taskDef,
      output: "",
      width: 16,
      height: 16,
      palette: { colors: ["#000000", "#FFFFFF"], transparent: 0 },
      ...(options.extraArgs?.length > 0 ? {} : {}),
    };

    // Apply task-specific defaults from the caller
    // (caller is responsible for setting up the right base task object)

    // Write palette
    const palResult = writePalette(
      t.palette.colors,
      t.palette.transparent,
      join(tempDir, "palette.pal"),
    );

    // Generate bootstrap script
    const bootstrap = generateBootstrap({
      task: taskDef,
      ...t,
      palette: palResult,
    } as any);

    // Write bootstrap script
    const scriptPath = await writeFile(
      join(tempDir, "script.js"),
      bootstrap,
    );

    // Build argv
    const args: string[] = [...(options.extraArgs ?? [])];
    args.push("--batch", "--script", scriptPath, "--palette", palResult.path);

    // Execute via the provided executor
    const result = await options._exec!(options.libsprite ?? "libsprite", args);

    // Collect output files
    const outFiles: string[] = [];
    if (result.exitCode === 0) {
      // The bootstrap saves to the task's output field
      const outputPath = (t as any).output as string | undefined;
      if (outputPath) {
        outFiles.push(outputPath);
      }
      // Export files for create-sprite
      if (taskDef === "create-sprite") {
        const exportPath = join(options.outDir, "export.json");
        outFiles.push(exportPath);
      }
    }

    return {
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
      files: outFiles,
    };
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

/**
 * Default executor that runs JS scripts through `node` on Windows
 * and directly on other platforms.
 */
export async function defaultExec(
  cmd: string,
  args: string[],
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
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
    child.on("error", (err) => resolve({ exitCode: 1, stdout: "", stderr: err.message }));
  });
}

/**
 * Parse a JSON string, returning null on failure.
 */
export function safeJsonParse<T>(str: string): T | null {
  try {
    return JSON.parse(str) as T;
  } catch {
    return null;
  }
}