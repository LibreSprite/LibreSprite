#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { stdin } from "node:process";
import { validateTask } from "../types/task.ts";
import { runTask, RunTaskOptions, RunTaskResult } from "../task-layer/runner.ts";

interface CliOptions {
  libsprite?: string;
  outDir?: string;
  file?: string;
  extraArgs: string[];
}

function parseArgs(args: string[]): CliOptions {
  const opts: CliOptions = { extraArgs: [] };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--libsprite" && i + 1 < args.length) {
      opts.libsprite = args[++i];
    } else if (arg === "--out-dir" && i + 1 < args.length) {
      opts.outDir = args[++i];
    } else if (arg === "--file" && i + 1 < args.length) {
      opts.file = args[++i];
    } else if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    } else {
      opts.extraArgs.push(arg);
    }
  }
  return opts;
}

function printHelp(): void {
  console.error(`
Usage: libsprite-task [options]

Options:
  --libsprite <path>   Path to libsprite binary (required)
  --out-dir <path>     Output directory for generated files (required)
  --file <path>        Read task JSON from file instead of stdin
  --help, -h           Show this help

The task JSON is read from stdin (default) or from --file.

Outputs a JSON result object to stdout:
  { "exitCode": number, "stdout": string, "stderr": string, "files": string[] }
`);
}

async function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    stdin.setEncoding("utf-8");
    stdin.on("data", (chunk) => {
      data += chunk;
    });
    stdin.on("end", () => {
      resolve(data);
    });
    stdin.on("error", (err) => {
      reject(err);
    });
  });
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));

  if (!opts.libsprite) {
    console.error("Error: --libsprite is required");
    printHelp();
    process.exit(1);
  }

  if (!opts.outDir) {
    console.error("Error: --out-dir is required");
    printHelp();
    process.exit(1);
  }

  let taskJson: string;
  if (opts.file) {
    try {
      taskJson = await readFile(opts.file, "utf-8");
    } catch (err) {
      console.error(`Error reading task file: ${err}`);
      process.exit(1);
    }
  } else {
    taskJson = await readStdin();
  }

  let task: unknown;
  try {
    task = JSON.parse(taskJson);
  } catch (err) {
    console.error(`Error parsing JSON: ${err}`);
    process.exit(1);
  }

  const validateResult = validateTask(task);
  if (!validateResult.ok) {
    console.error(`Validation error: ${validateResult.error}`);
    process.exit(1);
  }

  const runOptions: RunTaskOptions = {
    libsprite: opts.libsprite,
    outDir: opts.outDir,
    extraArgs: opts.extraArgs,
  };

  const result: RunTaskResult = await runTask(validateResult.task, runOptions);

  console.log(JSON.stringify(result));
}

main().catch((err) => {
  console.error(`Fatal error: ${err}`);
  process.exit(1);
});