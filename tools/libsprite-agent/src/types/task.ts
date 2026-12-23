/**
 * Task schema for the headless LibreSprite agent.
 *
 * These types describe the JSON task files that drive a headless LibreSprite
 * instance (translated to headless JS in Tasks 3-4). Validation is hand-rolled
 * and returns { ok, task | error }. No runtime dependencies are added beyond
 * what package.json lists.
 *
 * Ruling on framesMeta[].name: the engine has no frame-name surface
 * (no setFrameName / frameName anywhere in src/); frame identity is
 * index-based and names live on tags. framesMeta[].name is therefore treated
 * as "create/attach a tag with this name on this frame index": it is accepted
 * and forwarded to the tag surface (NewFrameTag / FrameTagProperties), not
 * treated as a frame field.
 */

export interface Tag {
  /** Tag name. Required; an empty name is a no-op in headless NewFrameTag. */
  name: string;
  /** 1-based first frame of the tag (inclusive). */
  from?: number;
  /** 1-based last frame of the tag (inclusive). */
  to?: number;
  /** Animation direction: forward | reverse | pingpong (-> ani-dir "mirror"). */
  dir?: "forward" | "reverse" | "pingpong";
  /** Tag color. */
  color?: string;
}

export interface FrameMeta {
  id?: string;
  /**
   * Frame name. The engine has no per-frame name surface; this name is
   * forwarded to the tag surface as "attach a tag with this name on this
   * frame index" (see type comment above).
   */
  name?: string;
  duration?: number;
}

export interface Palette {
  name?: string;
  /** Palette entries as #hex strings. */
  colors: string[];
}

export interface ExportOptions {
  formats?: string[];
  sheet?: boolean;
}

export interface DrawOpBase {
  frame: number;
}

export interface PutImageDataOp extends DrawOpBase {
  op: "putImageData";
  layer: number;
  /** Base64-encoded pixel bytes. */
  bytes: string;
}

export interface PutPixelOp extends DrawOpBase {
  op: "putPixel";
  x: number;
  y: number;
  /** Palette index (string) or a #hex color. */
  color: string;
}

export interface ClearOp extends DrawOpBase {
  op: "clear";
  layer: number;
  /** Palette index (string) or a #hex color. */
  color: string;
}

export type DrawOp = PutImageDataOp | PutPixelOp | ClearOp;

export interface CreateSpriteTask {
  task: "create-sprite";
  output: string;
  width: number;
  height: number;
  frames?: number;
  fps?: number;
  palette?: Palette;
  draw?: DrawOp[];
  framesMeta?: FrameMeta[];
  tags?: Tag[];
  export?: ExportOptions;
}

export interface DrawTask {
  task: "draw";
  asset: string;
  draw: DrawOp[];
}

export interface AnimateTask {
  task: "animate";
  asset: string;
  frames?: number;
  fps?: number;
  framesMeta?: FrameMeta[];
  tags?: Tag[];
}

export interface ExportTask {
  task: "export";
  asset: string;
  formats: string[];
  sheet?: boolean;
}

export type Task = CreateSpriteTask | DrawTask | AnimateTask | ExportTask;

export type ValidationResult =
  | { ok: true; task: Task }
  | { ok: false; error: string };

function isString(v: unknown): v is string {
  return typeof v === "string";
}

function isNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function validatePalette(p: unknown): Palette | undefined {
  if (!isPlainObject(p)) return undefined;
  if (!Array.isArray(p.colors)) return undefined;
  if (!p.colors.every(isString)) return undefined;
  return p as unknown as Palette;
}

function hexColorInPalette(color: string, palette: Palette | undefined): boolean {
  if (!palette) return false;
  const lower = color.toLowerCase();
  return palette.colors.some((c) => c.toLowerCase() === lower);
}

function base64DecodedLength(s: string): number {
  const clean = s.replace(/[^A-Za-z0-9+/=]/g, "");
  const padding = (clean.match(/=+$/) || [""])[0].length;
  return Math.floor((clean.length * 3) / 4) - padding;
}

function validateDrawOps(
  ops: unknown[],
  width: number | undefined,
  height: number | undefined,
  palette: Palette | undefined,
): string | null {
  if (!Array.isArray(ops)) return "draw must be an array";
  for (const op of ops) {
    if (!isPlainObject(op)) return "draw op must be an object";
    if (!isString(op.op)) return "draw op missing op";
    switch (op.op) {
      case "putImageData": {
        if (!isNumber(op.frame)) return "putImageData: frame must be a number";
        if (!isNumber(op.layer)) return "putImageData: layer must be a number";
        if (!isString(op.bytes)) return "putImageData: bytes must be a string";
        if (width !== undefined && height !== undefined) {
          const decoded = base64DecodedLength(op.bytes);
          if (decoded !== width * height) {
            return `putImageData: bytes length ${decoded} !== ${width * height} (width×height)`;
          }
        }
        break;
      }
      case "putPixel": {
        if (!isNumber(op.frame)) return "putPixel: frame must be a number";
        if (!isNumber(op.x)) return "putPixel: x must be a number";
        if (!isNumber(op.y)) return "putPixel: y must be a number";
        if (!isString(op.color)) return "putPixel: color must be a string";
        if (width !== undefined && height !== undefined) {
          if (op.x < 0 || op.x >= width || op.y < 0 || op.y >= height) {
            return `putPixel: (${op.x},${op.y}) out of bounds for ${width}x${height}`;
          }
        }
        if (op.color.startsWith("#") && !hexColorInPalette(op.color, palette)) {
          return `putPixel: color ${op.color} not in palette`;
        }
        break;
      }
      case "clear": {
        if (!isNumber(op.frame)) return "clear: frame must be a number";
        if (!isNumber(op.layer)) return "clear: layer must be a number";
        if (!isString(op.color)) return "clear: color must be a string";
        if (op.color.startsWith("#") && !hexColorInPalette(op.color, palette)) {
          return `clear: color ${op.color} not in palette`;
        }
        break;
      }
      default:
        return `unknown draw op: ${op.op}`;
    }
  }
  return null;
}

function validateFramesMeta(list: unknown, which: string): string | null {
  if (!Array.isArray(list)) return `${which}: framesMeta must be an array`;
  for (const m of list) {
    if (!isPlainObject(m)) return `${which}: framesMeta entries must be objects`;
    if (m.id !== undefined && !isString(m.id)) return `${which}: framesMeta id must be a string`;
    if (m.name !== undefined && !isString(m.name)) return `${which}: framesMeta name must be a string`;
    if (m.duration !== undefined && (!isNumber(m.duration) || m.duration <= 0)) {
      return `${which}: framesMeta duration must be > 0`;
    }
  }
  return null;
}

function validateTags(list: unknown, which: string): string | null {
  if (!Array.isArray(list)) return `${which}: tags must be an array`;
  for (const tag of list) {
    if (!isPlainObject(tag)) return `${which}: tags entries must be objects`;
    if (!isString(tag.name) || tag.name === "") {
      return `${which}: tag name must be non-empty`;
    }
    if (tag.from !== undefined && !isNumber(tag.from)) return `${which}: tag from must be a number`;
    if (tag.to !== undefined && !isNumber(tag.to)) return `${which}: tag to must be a number`;
    if (
      tag.dir !== undefined &&
      !["forward", "reverse", "pingpong"].includes(tag.dir as string)
    ) {
      return `${which}: tag dir must be forward|reverse|pingpong`;
    }
    if (tag.color !== undefined && !isString(tag.color)) {
      return `${which}: tag color must be a string`;
    }
  }
  return null;
}

function validateCreateSprite(t: Record<string, unknown>): ValidationResult {
  if (!isString(t.output)) {
    return { ok: false, error: "create-sprite: output required" };
  }
  if (!isNumber(t.width) || t.width <= 0) {
    return { ok: false, error: "create-sprite: width must be > 0" };
  }
  if (!isNumber(t.height) || t.height <= 0) {
    return { ok: false, error: "create-sprite: height must be > 0" };
  }
  const width = t.width as number;
  const height = t.height as number;

  if (t.frames !== undefined && (!isNumber(t.frames) || t.frames <= 0)) {
    return { ok: false, error: "create-sprite: frames must be > 0" };
  }
  if (t.fps !== undefined && (!isNumber(t.fps) || t.fps <= 0)) {
    return { ok: false, error: "create-sprite: fps must be > 0" };
  }

  const palette = t.palette !== undefined ? validatePalette(t.palette) : undefined;
  if (t.palette !== undefined && palette === undefined) {
    return { ok: false, error: "create-sprite: palette.colors required" };
  }

  if (t.draw !== undefined) {
    const err = validateDrawOps(t.draw as unknown[], width, height, palette);
    if (err) return { ok: false, error: err };
  }

  if (t.framesMeta !== undefined) {
    const err = validateFramesMeta(t.framesMeta, "create-sprite");
    if (err) return { ok: false, error: err };
  }

  if (t.tags !== undefined) {
    const err = validateTags(t.tags, "create-sprite");
    if (err) return { ok: false, error: err };
  }

  if (t.export !== undefined) {
    if (!isPlainObject(t.export)) return { ok: false, error: "create-sprite: export must be an object" };
    if (t.export.sheet !== undefined && typeof t.export.sheet !== "boolean") {
      return { ok: false, error: "create-sprite: export.sheet must be a boolean" };
    }
  }

  return { ok: true, task: t as unknown as Task };
}

function validateDraw(t: Record<string, unknown>): ValidationResult {
  if (!isString(t.asset)) return { ok: false, error: "draw: asset required" };
  if (t.draw === undefined) return { ok: false, error: "draw: draw required" };
  const err = validateDrawOps(t.draw as unknown[], undefined, undefined, undefined);
  if (err) return { ok: false, error: err };
  return { ok: true, task: t as unknown as Task };
}

function validateAnimate(t: Record<string, unknown>): ValidationResult {
  if (!isString(t.asset)) return { ok: false, error: "animate: asset required" };
  if (t.frames !== undefined && (!isNumber(t.frames) || t.frames <= 0)) {
    return { ok: false, error: "animate: frames must be > 0" };
  }
  if (t.fps !== undefined && (!isNumber(t.fps) || t.fps <= 0)) {
    return { ok: false, error: "animate: fps must be > 0" };
  }
  if (t.framesMeta !== undefined) {
    const err = validateFramesMeta(t.framesMeta, "animate");
    if (err) return { ok: false, error: err };
  }
  if (t.tags !== undefined) {
    const err = validateTags(t.tags, "animate");
    if (err) return { ok: false, error: err };
  }
  return { ok: true, task: t as unknown as Task };
}

function validateExport(t: Record<string, unknown>): ValidationResult {
  if (!isString(t.asset)) return { ok: false, error: "export: asset required" };
  if (
    !Array.isArray(t.formats) ||
    t.formats.length === 0 ||
    !t.formats.every(isString)
  ) {
    return { ok: false, error: "export: formats must be a non-empty array of strings" };
  }
  if (t.sheet !== undefined && typeof t.sheet !== "boolean") {
    return { ok: false, error: "export: sheet must be a boolean" };
  }
  return { ok: true, task: t as unknown as Task };
}

export function validateTask(task: unknown): ValidationResult {
  if (!isPlainObject(task)) {
    return { ok: false, error: "task must be an object" };
  }
  const t = task as Record<string, unknown>;
  if (!isString(t.task)) {
    return { ok: false, error: "missing task" };
  }
  switch (t.task) {
    case "create-sprite":
      return validateCreateSprite(t);
    case "draw":
      return validateDraw(t);
    case "animate":
      return validateAnimate(t);
    case "export":
      return validateExport(t);
    default:
      return { ok: false, error: `unknown task: ${t.task}` };
  }
}
