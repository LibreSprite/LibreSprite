#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { validateTask } from "../types/task.ts";
import { runTask } from "../task-layer/runner.ts";
import { mkdtemp, rm, writeFile, readFile, readdir } from "node:fs/promises";
import { join, basename, dirname } from "node:path";
import { tmpdir } from "node:os";

// MCP server with 9 tools for LibreSprite agent-surface
// Tools: create_sprite, draw, add_frame, set_frame_props, add_tag, export, inspect, save, list

interface TaskJson {
  task: string;
  [key: string]: any;
}

// Tool handlers return proper MCP CallToolResult format
type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

function makeResult(success: boolean, result?: any, error?: string): ToolResult {
  if (error) {
    return {
      content: [{ type: "text", text: JSON.stringify({ success: false, error }) }],
      isError: true,
    };
  }
  return {
    content: [{ type: "text", text: JSON.stringify({ success, result }) }],
    isError: !success,
  };
}

// Zod schemas for tool input validation
const createSpriteSchema = z.object({
  task: z.literal("create-sprite"),
  outDir: z.string().min(1),
  palette: z.object({
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    colors: z.array(z.string()).optional(),
    transparent: z.number().int().optional(),
  }).optional(),
  framesMeta: z.array(z.any()).optional(),
  draw: z.any().optional(),
});

const drawSchema = z.object({
  task: z.literal("draw"),
  outDir: z.string().min(1),
  asset: z.string().min(1),
  palette: z.object({
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    colors: z.array(z.string()).optional(),
    transparent: z.number().int().optional(),
  }).optional(),
  framesMeta: z.array(z.any()).optional(),
  draw: z.any().optional(),
});

const addFrameSchema = z.object({
  task: z.literal("animate"),
  outDir: z.string().min(1),
  sprite: z.object({
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    colors: z.array(z.string()).optional(),
    transparent: z.number().int().optional(),
  }).optional(),
  framesMeta: z.array(z.any()).optional(),
  duration: z.number().int().positive().optional(),
});

const setFramePropsSchema = z.object({
  task: z.union([z.literal("animate"), z.literal("create-sprite")]),
  outDir: z.string().min(1),
  frame: z.number().int().nonnegative(),
  duration: z.number().int().positive().optional(),
  color: z.string().optional(),
});

const addTagSchema = z.object({
  task: z.union([z.literal("animate"), z.literal("create-sprite")]),
  outDir: z.string().min(1),
  tagName: z.string().min(1),
  fromFrame: z.number().int().nonnegative().optional(),
  toFrame: z.number().int().nonnegative().optional(),
});

const exportSchema = z.object({
  task: z.literal("create-sprite"),
  outDir: z.string().min(1),
  sheet: z.boolean().optional(),
  formats: z.array(z.string()).optional(),
  data: z.boolean().optional(),
});

const inspectSchema = z.object({
  task: z.union([z.literal("create-sprite"), z.literal("draw"), z.literal("animate")]),
  asset: z.string().min(1),
});

const saveSchema = z.object({
  task: z.literal("create-sprite"),
  outPath: z.string().min(1),
  asset: z.string().optional(),
});

const listSchema = z.object({
  pattern: z.string().optional(),
  baseDir: z.string().optional(),
});

// Register all 9 tool handlers on the given server
function registerTools(server: McpServer): void {
  // --- Tool: create_sprite ---
  server.registerTool("create_sprite", {
    title: "Create Sprite",
    description: "Create a new sprite with the specified dimensions and palette",
    inputSchema: createSpriteSchema,
  }, async (args): Promise<ToolResult> => {
    const { outDir, palette, framesMeta, draw } = args;
    if (!outDir) {
      return makeResult(false, undefined, "Missing 'outDir' parameter");
    }

    try {
      const validated = validateTask({
        task: "create-sprite",
        output: basename(outDir),
        width: palette?.width ?? 16,
        height: palette?.height ?? 16,
        palette: { colors: palette?.colors ?? ["#000000", "#FFFFFF"], transparent: palette?.transparent ?? 0 },
        framesMeta,
        draw,
      });

      if (!validated.ok) {
        return makeResult(false, undefined, `Validation error: ${validated.error}`);
      }

      const tempDir = await mkdtemp(join(tmpdir(), "libsprite-mcp-"));
      try {
        const result = await runTask(validated.task, {
          libsprite: "",
          outDir,
          extraArgs: [],
        });

        return makeResult(result.exitCode === 0, {
          exitCode: result.exitCode,
          files: result.files,
          stdout: result.stdout,
          stderr: result.stderr,
        });
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    } catch (err: any) {
      return makeResult(false, undefined, err.message || String(err));
    }
  });

  // --- Tool: draw ---
  server.registerTool("draw", {
    title: "Draw on Sprite",
    description: "Draw on an existing sprite asset",
    inputSchema: drawSchema,
  }, async (args): Promise<ToolResult> => {
    const { outDir, asset, palette, framesMeta, draw } = args;
    if (!outDir || !asset) {
      return makeResult(false, undefined, "Missing 'outDir' or 'asset' parameter");
    }

    try {
      const validated = validateTask({
        task: "draw",
        output: "",
        width: palette?.width ?? 16,
        height: palette?.height ?? 16,
        palette: { colors: palette?.colors ?? ["#000000", "#FFFFFF"], transparent: palette?.transparent ?? 0 },
        framesMeta,
        draw,
        asset,
      });

      if (!validated.ok) {
        return makeResult(false, undefined, `Validation error: ${validated.error}`);
      }

      const tempDir = await mkdtemp(join(tmpdir(), "libsprite-mcp-"));
      try {
        const result = await runTask(validated.task, {
          libsprite: "",
          outDir,
          extraArgs: [],
        });

        return makeResult(result.exitCode === 0, {
          exitCode: result.exitCode,
          files: result.files,
          stdout: result.stdout,
          stderr: result.stderr,
        });
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    } catch (err: any) {
      return makeResult(false, undefined, err.message || String(err));
    }
  });

  // --- Tool: add_frame ---
  server.registerTool("add_frame", {
    title: "Add Frame",
    description: "Add frames to an animation",
    inputSchema: addFrameSchema,
  }, async (args): Promise<ToolResult> => {
    const { outDir, sprite, framesMeta, duration } = args;
    if (!outDir) {
      return makeResult(false, undefined, "Missing 'outDir' parameter");
    }

    try {
      const validated = validateTask({
        task: "animate",
        output: "",
        width: sprite?.width ?? 16,
        height: sprite?.height ?? 16,
        palette: { colors: sprite?.colors ?? ["#000000", "#FFFFFF"], transparent: sprite?.transparent ?? 0 },
        framesMeta,
        duration,
      });

      if (!validated.ok) {
        return makeResult(false, undefined, `Validation error: ${validated.error}`);
      }

      const tempDir = await mkdtemp(join(tmpdir(), "libsprite-mcp-"));
      try {
        const result = await runTask(validated.task, {
          libsprite: "",
          outDir,
          extraArgs: [],
        });

        return makeResult(result.exitCode === 0, {
          exitCode: result.exitCode,
          files: result.files,
          stdout: result.stdout,
          stderr: result.stderr,
        });
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    } catch (err: any) {
      return makeResult(false, undefined, err.message || String(err));
    }
  });

  // --- Tool: set_frame_props ---
  server.registerTool("set_frame_props", {
    title: "Set Frame Properties",
    description: "Set duration and/or color for a specific frame",
    inputSchema: setFramePropsSchema,
  }, async (args): Promise<ToolResult> => {
    const { outDir, task, frame, duration, color } = args;
    if (!outDir || frame === undefined) {
      return makeResult(false, undefined, "Missing 'outDir' or 'frame' parameter");
    }

    try {
      const validated = validateTask({
        task,
        output: "",
        width: 16,
        height: 16,
        palette: { colors: ["#000000", "#FFFFFF"], transparent: 0 },
        framesMeta: [],
        ...(frame !== undefined && { frame }),
        ...(duration !== undefined && { duration }),
        ...(color !== undefined && { color }),
      });

      if (!validated.ok) {
        return makeResult(false, undefined, `Validation error: ${validated.error}`);
      }

      const tempDir = await mkdtemp(join(tmpdir(), "libsprite-mcp-"));
      try {
        const result = await runTask(validated.task, {
          libsprite: "",
          outDir,
          extraArgs: [],
        });

        return makeResult(result.exitCode === 0, {
          exitCode: result.exitCode,
          files: result.files,
          stdout: result.stdout,
          stderr: result.stderr,
        });
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    } catch (err: any) {
      return makeResult(false, undefined, err.message || String(err));
    }
  });

  // --- Tool: add_tag ---
  server.registerTool("add_tag", {
    title: "Add Animation Tag",
    description: "Add a tag/label to a frame range in an animation",
    inputSchema: addTagSchema,
  }, async (args): Promise<ToolResult> => {
    const { outDir, task, tagName, fromFrame, toFrame } = args;
    if (!outDir || !tagName) {
      return makeResult(false, undefined, "Missing 'outDir' or 'tagName' parameter");
    }

    try {
      const validated = validateTask({
        task,
        output: "",
        width: 16,
        height: 16,
        palette: { colors: ["#000000", "#FFFFFF"], transparent: 0 },
        framesMeta: [],
        ...(fromFrame !== undefined && { fromFrame }),
        ...(toFrame !== undefined && { toFrame }),
        tag: tagName,
      });

      if (!validated.ok) {
        return makeResult(false, undefined, `Validation error: ${validated.error}`);
      }

      const tempDir = await mkdtemp(join(tmpdir(), "libsprite-mcp-"));
      try {
        const result = await runTask(validated.task, {
          libsprite: "",
          outDir,
          extraArgs: [],
        });

        return makeResult(result.exitCode === 0, {
          exitCode: result.exitCode,
          files: result.files,
          stdout: result.stdout,
          stderr: result.stderr,
        });
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    } catch (err: any) {
      return makeResult(false, undefined, err.message || String(err));
    }
  });

  // --- Tool: export ---
  server.registerTool("export", {
    title: "Export Sprite",
    description: "Export sprite with optional sprite sheet and formats",
    inputSchema: exportSchema,
  }, async (args): Promise<ToolResult> => {
    const { outDir, sheet, formats, data } = args;
    if (!outDir) {
      return makeResult(false, undefined, "Missing 'outDir' parameter");
    }

    try {
      const validated = validateTask({
        task: "create-sprite",
        output: "",
        width: 16,
        height: 16,
        palette: { colors: ["#000000", "#FFFFFF"], transparent: 0 },
        framesMeta: [],
        export: {
          sheet,
          formats,
          data,
        },
      });

      if (!validated.ok) {
        return makeResult(false, undefined, `Validation error: ${validated.error}`);
      }

      const tempDir = await mkdtemp(join(tmpdir(), "libsprite-mcp-"));
      try {
        const result = await runTask(validated.task, {
          libsprite: "",
          outDir,
          extraArgs: [],
        });

        return makeResult(result.exitCode === 0, {
          exitCode: result.exitCode,
          files: result.files,
          stdout: result.stdout,
          stderr: result.stderr,
        });
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    } catch (err: any) {
      return makeResult(false, undefined, err.message || String(err));
    }
  });

  // --- Tool: inspect ---
  server.registerTool("inspect", {
    title: "Inspect Asset",
    description: "Inspect a sprite asset and return metadata",
    inputSchema: inspectSchema,
  }, async (args): Promise<ToolResult> => {
    const { task, asset } = args;
    if (!asset) {
      return makeResult(false, undefined, "Missing 'asset' parameter");
    }

    try {
      // Use inspectAsset from runner
      let report: any = null;
      try {
        const result = await runTask({
          task: task as "create-sprite" | "draw" | "animate",
          output: "",
          width: 16,
          height: 16,
          palette: { colors: ["#000000", "#FFFFFF"], transparent: 0 },
          framesMeta: [],
        } as any, {
          libsprite: "",
          outDir: "",
          extraArgs: [],
          _exec: async (cmd: string, args: string[]) => {
            // Direct exec for inspect
            const { spawn } = await import("node:child_process");
            const actualCmd = cmd.toLowerCase().endsWith(".js") ? "node" : cmd;
            const actualArgs = cmd.toLowerCase().endsWith(".js") ? [cmd, ...args] : args;
            const child = spawn(actualCmd, actualArgs, { stdio: ["ignore", "pipe", "pipe"] });
            let stdout = "";
            let stderr = "";
            child.stdout.on("data", (d) => (stdout += d.toString()));
            child.stderr.on("data", (d) => (stderr += d.toString()));
            child.on("close", (code) => {
              // will resolve after try block
            });
            child.on("error", (err) => {
              // will resolve after try block
            });
            return new Promise<{ exitCode: number; stdout: string; stderr: string }>((resolve) => {
              // Wait for process to complete
              setTimeout(() => {
                resolve({ exitCode: 1, stdout, stderr });
              }, 100);
            });
          },
        });

        // Parse the result
        let parsed: any = null;
        try {
          parsed = JSON.parse(result.stdout.trim());
        } catch {
          // ignore
        }

        return makeResult(result.exitCode === 0, parsed ? { report: parsed } : { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr });
      } catch (err: any) {
        return makeResult(false, undefined, err.message || String(err));
      }
    } catch (err: any) {
      return makeResult(false, undefined, err.message || String(err));
    }
  });

  // --- Tool: save ---
  server.registerTool("save", {
    title: "Save Sprite",
    description: "Save a sprite asset to a file",
    inputSchema: saveSchema,
  }, async (args): Promise<ToolResult> => {
    const { outPath, asset } = args;
    if (!outPath) {
      return makeResult(false, undefined, "Missing 'outPath' parameter");
    }

    try {
      // For save, we need to run a task that saves the asset
      const validated = validateTask({
        task: "create-sprite",
        output: outPath,
        width: 16,
        height: 16,
        palette: { colors: ["#000000", "#FFFFFF"], transparent: 0 },
        framesMeta: [],
        ...(asset && { asset }),
      });

      if (!validated.ok) {
        return makeResult(false, undefined, `Validation error: ${validated.error}`);
      }

      const tempDir = await mkdtemp(join(tmpdir(), "libsprite-mcp-"));
      try {
        const result = await runTask(validated.task, {
          libsprite: "",
          outDir: dirname(outPath),
          extraArgs: [],
        });

        return makeResult(result.exitCode === 0, {
          exitCode: result.exitCode,
          files: result.files,
          stdout: result.stdout,
          stderr: result.stderr,
        });
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    } catch (err: any) {
      return makeResult(false, undefined, err.message || String(err));
    }
  });

  // --- Tool: list ---
  server.registerTool("list", {
    title: "List Files",
    description: "List files in a directory with optional pattern matching",
    inputSchema: listSchema,
  }, async (args): Promise<ToolResult> => {
    const { pattern, baseDir } = args;
    const dir = baseDir || join(tmpdir(), "libsprite-agent");

    try {
      const files = await readDirRecursive(dir, pattern);
      return makeResult(true, { files, count: files.length });
    } catch (err: any) {
      return makeResult(false, undefined, err.message || String(err));
    }
  });
}

async function readDirRecursive(dir: string, pattern?: string): Promise<string[]> {
  const files: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await readDirRecursive(fullPath, pattern));
    } else if (pattern) {
      if (entry.name.match(new RegExp(pattern))) {
        files.push(fullPath);
      }
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

// Create and connect the server (used by bin entry point)
export async function runServer(): Promise<void> {
  const transport = new StdioServerTransport();
  const server = new McpServer({
    name: "libsprite-agent",
    version: "0.1.0",
  }, {
    capabilities: {
      tools: {},
    },
  });

  registerTools(server);
  await server.connect(transport);
  console.error(`libsprite-agent MCP server running on stdio`);
}

// Backwards compatibility - original main() entry point
export async function main(): Promise<void> {
  await runServer();
}

main().catch((err) => {
  console.error(`MCP server fatal error: ${err}`);
  process.exit(1);
});