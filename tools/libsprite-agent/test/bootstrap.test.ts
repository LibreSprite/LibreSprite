import { test } from "node:test";
import assert from "node:assert";
import { generateBootstrap } from "../src/task-layer/bootstrap.ts";
import { writePalette } from "../src/task-layer/palette.ts";
import { validateTask } from "../src/types/task.ts";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdirSync, rmSync } from "node:fs";

function mktemp() {
  const dir = join(tmpdir(), `libsprite-bootstrap-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

test("generateBootstrap emits create-sprite script", () => {
  const width = 4;
  const height = 4;
  const bytes = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  const b64 = Buffer.from(bytes).toString("base64");
  const dir = mktemp();
  const pal = writePalette(["#000000", "#00ff00"], false, join(dir, "pal.pal"));

  const result = validateTask({
    task: "create-sprite",
    output: "out.png",
    width,
    height,
    frames: 2,
    fps: 12,
    palette: { name: "demo", colors: ["#000000", "#00ff00"] },
    draw: [
      { op: "putPixel", frame: 0, x: 1, y: 1, color: "#00ff00" },
      { op: "putImageData", frame: 1, layer: 0, bytes: b64 },
    ],
    framesMeta: [{ name: "start", duration: 200 }],
    tags: [{ name: "idle", from: 1, to: 4, dir: "pingpong" }],
  });
  assert.ok(result.ok, JSON.stringify(result));
  const script = generateBootstrap(result.task, pal);

  assert.ok(script.includes(`command.NewFile({ width: ${width}, height: ${height} })`));
  assert.ok(script.includes("GotoFrame({ frame: 0 + 1 })"));
  assert.ok(script.includes("putPixel(1, 1, 1)"));
  assert.ok(script.includes(`[${bytes.join(", ")}]`));
  assert.ok(script.includes('"ani-dir": "mirror"'));
  assert.ok(script.includes("sprite.setFrameDuration(0, 200)"));
  rmSync(dir, { recursive: true });
});

test("generateBootstrap throws on unknown hex color before generation", () => {
  const dir = mktemp();
  const pal = writePalette(["#000000", "#ffffff"], false, join(dir, "pal.pal"));

  const task = {
    task: "create-sprite",
    output: "out.png",
    width: 10,
    height: 10,
    palette: { colors: ["#000000", "#ffffff"] },
    draw: [{ op: "putPixel", frame: 0, x: 0, y: 0, color: "#ff0000" }],
  } as any;
  assert.throws(() => generateBootstrap(task, pal), /#ff0000/);
  rmSync(dir, { recursive: true });
});
