import { writeFileSync } from "node:fs";

export interface PaletteResult {
  path: string;
  map: Record<string, number>;
  count: number;
  transparent: boolean;
}

/**
 * Write a JASC-PAL palette file from an array of #hex colors.
 *
 * @param colors Array of #rrggbb hex color strings
 * @param transparent Whether the palette has a transparent index (sprite-level flag, not in file)
 * @param dest Output file path
 * @returns { path, map (lowercased hex -> index), count, transparent }
 */
export function writePalette(
  colors: string[],
  transparent: boolean,
  dest: string,
): PaletteResult {
  // Validate and parse hex colors
  const seen = new Set<string>();
  const uniqueColors: string[] = [];
  const map: Record<string, number> = {};

  for (const hex of colors) {
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) {
      throw new Error(`Invalid color "${hex}": must be #rrggbb`);
    }
    const lower = hex.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      map[lower] = uniqueColors.length;
      uniqueColors.push(lower);
    }
  }

  // Build JASC-PAL content
  const lines: string[] = [];
  lines.push("JASC-PAL");
  lines.push("0100");
  lines.push(String(uniqueColors.length));
  for (const hex of uniqueColors) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    lines.push(`${r} ${g} ${b}`);
  }

  const content = lines.join("\n") + "\n";
  writeFileSync(dest, content, "utf-8");

  return {
    path: dest,
    map,
    count: uniqueColors.length,
    transparent,
  };
}