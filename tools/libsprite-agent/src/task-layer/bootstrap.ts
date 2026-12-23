import { Task } from "../types/task.ts";
import type { PaletteResult } from "./palette.ts";

/**
 * Resolve a draw-op color to a numeric palette index.
 *
 * - "#hex" keys are resolved through `pal.map` (lowercased); unknown hex throws
 *   before any script is emitted.
 * - Bare numeric strings are palette indices passed straight through (indexed
 *   sprites use packed color_t indices, never #hex).
 */
function resolveColorIndex(color: string, pal: PaletteResult): number {
  if (color.startsWith("#")) {
    const key = color.toLowerCase();
    const index = pal.map[key];
    if (index === undefined) {
      throw new Error(`color ${color} not in palette`);
    }
    return index;
  }
  const index = Number(color);
  if (!Number.isFinite(index)) {
    throw new Error(`invalid color "${color}"`);
  }
  return index;
}

function decodeBase64(bytes: string): number[] {
  return Array.from(Buffer.from(bytes, "base64"));
}

function aniDir(dir?: string): string | undefined {
  if (dir === "pingpong") return "mirror";
  return dir;
}

export function generateBootstrap(task: Task, pal: PaletteResult): string {
  const lines: string[] = [];
  lines.push("(function () {");

  const t: any = task;
  const isCreate = t.task === "create-sprite";

  // --- create a new sprite or open an existing asset ---
  if (isCreate) {
    lines.push(`  command.NewFile({ width: ${t.width}, height: ${t.height} });`);
    const frameCount = Math.max(1, t.frames ?? 1);
    for (let f = 1; f < frameCount; f++) {
      lines.push(`  command.NewFrame({ content: "empty" });`);
    }
  } else if (t.task === "draw" || t.task === "animate") {
    lines.push(`  command.OpenFile({ filename: ${JSON.stringify(t.asset)} });`);
  }

  // --- frame count ---
  let frameCount = 1;
  if (isCreate) {
    frameCount = Math.max(1, t.frames ?? 1);
  } else if (t.task === "animate") {
    frameCount = Math.max(1, t.frames ?? 1);
  } else if (t.task === "draw") {
    const maxFrame = (t.draw ?? []).reduce((m: number, o: any) => Math.max(m, o.frame), -1);
    frameCount = maxFrame < 0 ? 1 : maxFrame + 1;
  }

  // --- per-frame duration (0-based). Explicit framesMeta[].duration wins;
  //     global fps only seeds the default for frames without one. ---
  const framesMeta: any[] = t.framesMeta ?? [];
  const fps: number | undefined = t.fps;
  for (let F = 0; F < frameCount; F++) {
    let duration: number | undefined;
    if (framesMeta[F]?.duration !== undefined) {
      duration = framesMeta[F].duration;
    } else if (fps !== undefined) {
      duration = 1000 / fps;
    }
    if (duration !== undefined) {
      lines.push(`  sprite.setFrameDuration(${F}, ${duration});`);
    }
  }

  // --- draw ops, grouped per frame; GotoFrame is 1-based, cel is 0-based ---
  const opsByFrame = new Map<number, any[]>();
  for (const op of t.draw ?? []) {
    if (!opsByFrame.has(op.frame)) opsByFrame.set(op.frame, []);
    opsByFrame.get(op.frame)!.push(op);
  }
  for (const [F, ops] of opsByFrame) {
    lines.push(`  command.GotoFrame({ frame: ${F} + 1 });`);
    for (const op of ops) {
      const img = `sprite.layer(${op.layer ?? 0}).cel(${F}).image`;
      if (op.op === "putPixel") {
        const idx = resolveColorIndex(op.color, pal);
        lines.push(`  ${img}.putPixel(${op.x}, ${op.y}, ${idx});`);
      } else if (op.op === "putImageData") {
        const arr = decodeBase64(op.bytes);
        lines.push(`  ${img}.putImageData([${arr.join(", ")}]);`);
      } else if (op.op === "clear") {
        const idx = resolveColorIndex(op.color, pal);
        lines.push(`  ${img}.clear(${idx});`);
      }
    }
  }

  // --- tags: from/to passed through 1-based; pingpong -> "mirror" ---
  for (const tag of t.tags ?? []) {
    lines.push(`  command.NewFrameTag({ name: ${JSON.stringify(tag.name)} });`);
    const from = tag.from !== undefined ? tag.from : 1;
    const to = tag.to !== undefined ? tag.to : frameCount;
    const dir = aniDir(tag.dir);
    lines.push(
      `  command.FrameTagProperties({ name: ${JSON.stringify(tag.name)}, from: ${from}, to: ${to}` +
        (dir !== undefined ? `, "ani-dir": ${JSON.stringify(dir)}` : "") +
        ` });`,
    );
  }

  const output = isCreate ? t.output : t.asset;
  lines.push(`  sprite.saveAs(${JSON.stringify(output)});`);
  lines.push("})();");
  return lines.join("\n");
}
