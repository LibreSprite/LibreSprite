import { test } from "node:test";
import assert from "node:assert";
import { writePalette } from "../src/task-layer/palette.ts";
import { mkdirSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function mktemp() {
  const dir = join(tmpdir(), `libsprite-palette-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

test("writePalette writes exact JASC-PAL body", () => {
  const dir = mktemp();
  const dest = join(dir, "test.pal");
  const result = writePalette(["#ff0000", "#00ff00"], false, dest);
  const content = readFileSync(dest, "utf-8");
  const lines = content.trim().split("\n");
  assert.strictEqual(lines[0], "JASC-PAL");
  assert.strictEqual(lines[1], "0100");
  assert.strictEqual(lines[2], "2");
  assert.strictEqual(lines[3], "255 0 0");
  assert.strictEqual(lines[4], "0 255 0");
  assert.strictEqual(lines.length, 5);
  assert.strictEqual(result.path, dest);
  assert.strictEqual(result.map["#ff0000"], 0);
  assert.strictEqual(result.map["#00ff00"], 1);
  assert.strictEqual(result.count, 2);
  rmSync(dir, { recursive: true });
});

test("writePalette map lowercases hex keys", () => {
  const dir = mktemp();
  const dest = join(dir, "test.pal");
  writePalette(["#FF0000", "#00FF00"], false, dest);
  const content = readFileSync(dest, "utf-8");
  const lines = content.trim().split("\n");
  assert.strictEqual(lines[3], "255 0 0");
  assert.strictEqual(lines[4], "0 255 0");
  rmSync(dir, { recursive: true });
});

test("writePalette de-duplicates colors", () => {
  const dir = mktemp();
  const dest = join(dir, "test.pal");
  const result = writePalette(["#ff0000", "#ff0000", "#00ff00"], false, dest);
  const content = readFileSync(dest, "utf-8");
  const lines = content.trim().split("\n");
  assert.strictEqual(lines[2], "2");
  assert.strictEqual(result.count, 2);
  rmSync(dir, { recursive: true });
});

test("writePalette throws on non-#rrggbb input", () => {
  const dir = mktemp();
  const dest = join(dir, "test.pal");
  assert.throws(() => writePalette(["ff0000", "#00ff00"], false, dest), /must be #rrggbb/);
  assert.throws(() => writePalette(["#ffff", "#00ff00"], false, dest), /must be #rrggbb/);
  assert.throws(() => writePalette(["#gggggg", "#00ff00"], false, dest), /must be #rrggbb/);
  assert.throws(() => writePalette(["red", "#00ff00"], false, dest), /must be #rrggbb/);
  rmSync(dir, { recursive: true });
});

test("writePalette handles empty array", () => {
  const dir = mktemp();
  const dest = join(dir, "test.pal");
  const result = writePalette([], false, dest);
  const content = readFileSync(dest, "utf-8");
  const lines = content.trim().split("\n");
  assert.strictEqual(lines[0], "JASC-PAL");
  assert.strictEqual(lines[1], "0100");
  assert.strictEqual(lines[2], "0");
  assert.strictEqual(lines.length, 3);
  assert.strictEqual(result.count, 0);
  rmSync(dir, { recursive: true });
});

test("writePalette transparent flag is returned but not in file", () => {
  const dir = mktemp();
  const dest = join(dir, "test.pal");
  const result = writePalette(["#ff0000", "#00ff00"], true, dest);
  const content = readFileSync(dest, "utf-8");
  const lines = content.trim().split("\n");
  assert.strictEqual(lines.length, 5);
  assert.strictEqual(result.transparent, true);
  rmSync(dir, { recursive: true });
});