import { test } from "node:test";
import assert from "node:assert";
import { validateTask } from "../src/types/task.ts";

test("create-sprite valid", () => {
  const result = validateTask({
    task: "create-sprite",
    output: "out.png",
    width: 32,
    height: 32,
    frames: 8,
    fps: 12,
    palette: { name: "demo", colors: ["#000000", "#ffffff"] },
    draw: [
      { op: "putImageData", frame: 0, layer: 0, bytes: Buffer.alloc(1024).toString("base64") },
    ],
    framesMeta: [{ id: "f1", name: "start", duration: 100 }],
    tags: [{ name: "idle", from: 1, to: 4, dir: "pingpong" }],
    export: { sheet: true },
  });
  assert.ok(result.ok, JSON.stringify(result));
  if (result.ok) {
    assert.strictEqual(result.task.task, "create-sprite");
    assert.strictEqual(result.task.width, 32);
    assert.strictEqual(result.task.height, 32);
  }
});

test("draw valid", () => {
  const result = validateTask({
    task: "draw",
    asset: "sprite.ase",
    draw: [
      { op: "putPixel", frame: 0, x: 5, y: 5, color: "0" },
      { op: "clear", frame: 1, layer: 0, color: "1" },
    ],
  });
  assert.ok(result.ok, JSON.stringify(result));
});

test("animate valid", () => {
  const result = validateTask({
    task: "animate",
    asset: "sprite.ase",
    frames: 4,
    fps: 24,
    tags: [{ name: "run", from: 1, to: 4, dir: "forward" }],
  });
  assert.ok(result.ok, JSON.stringify(result));
});

test("export valid", () => {
  const result = validateTask({
    task: "export",
    asset: "sprite.ase",
    formats: ["png", "gif"],
    sheet: true,
  });
  assert.ok(result.ok, JSON.stringify(result));
});

test("reject missing task", () => {
  const result = validateTask({ width: 10, height: 10 });
  assert.ok(!result.ok);
  if (!result.ok) assert.strictEqual(result.error, "missing task");
});

test("reject unknown task", () => {
  const result = validateTask({ task: "frobnicate" });
  assert.ok(!result.ok);
  if (!result.ok) assert.strictEqual(result.error, "unknown task: frobnicate");
});

test("reject width <= 0", () => {
  const result = validateTask({ task: "create-sprite", output: "o.png", width: 0, height: 10 });
  assert.ok(!result.ok);
  if (!result.ok) assert.strictEqual(result.error, "create-sprite: width must be > 0");
});

test("reject height <= 0", () => {
  const result = validateTask({ task: "create-sprite", output: "o.png", width: 10, height: -1 });
  assert.ok(!result.ok);
  if (!result.ok) assert.strictEqual(result.error, "create-sprite: height must be > 0");
});

test("reject unknown draw op", () => {
  const result = validateTask({
    task: "create-sprite",
    output: "o.png",
    width: 10,
    height: 10,
    draw: [{ op: "frobnicate", frame: 0 }],
  });
  assert.ok(!result.ok);
  if (!result.ok) assert.strictEqual(result.error, "unknown draw op: frobnicate");
});

test("reject putPixel out of bounds x", () => {
  const result = validateTask({
    task: "create-sprite",
    output: "o.png",
    width: 10,
    height: 10,
    draw: [{ op: "putPixel", frame: 0, x: 10, y: 5, color: "0" }],
  });
  assert.ok(!result.ok);
  if (!result.ok) assert.strictEqual(result.error, "putPixel: (10,5) out of bounds for 10x10");
});

test("reject putPixel out of bounds y", () => {
  const result = validateTask({
    task: "create-sprite",
    output: "o.png",
    width: 10,
    height: 10,
    draw: [{ op: "putPixel", frame: 0, x: 5, y: -1, color: "0" }],
  });
  assert.ok(!result.ok);
  if (!result.ok) assert.strictEqual(result.error, "putPixel: (5,-1) out of bounds for 10x10");
});

test("reject putImageData bytes length mismatch", () => {
  const result = validateTask({
    task: "create-sprite",
    output: "o.png",
    width: 4,
    height: 4,
    draw: [{ op: "putImageData", frame: 0, layer: 0, bytes: "AAAA" }],
  });
  assert.ok(!result.ok);
  if (!result.ok) assert.strictEqual(result.error, "putImageData: bytes length 3 !== 16 (width×height)");
});

test("reject hex color not in palette (putPixel)", () => {
  const result = validateTask({
    task: "create-sprite",
    output: "o.png",
    width: 10,
    height: 10,
    palette: { colors: ["#000000", "#ffffff"] },
    draw: [{ op: "putPixel", frame: 0, x: 0, y: 0, color: "#ff0000" }],
  });
  assert.ok(!result.ok);
  if (!result.ok) assert.strictEqual(result.error, "putPixel: color #ff0000 not in palette");
});

test("reject empty tag name", () => {
  const result = validateTask({
    task: "create-sprite",
    output: "o.png",
    width: 10,
    height: 10,
    tags: [{ name: "", from: 1, to: 4 }],
  });
  assert.ok(!result.ok);
  if (!result.ok) assert.strictEqual(result.error, "create-sprite: tag name must be non-empty");
});

test("accept framesMeta name (tag surface, not frame field)", () => {
  const result = validateTask({
    task: "create-sprite",
    output: "o.png",
    width: 10,
    height: 10,
    framesMeta: [{ id: "a", name: "start-frame" }],
  });
  assert.ok(result.ok, JSON.stringify(result));
});
