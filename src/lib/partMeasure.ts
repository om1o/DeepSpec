export type Point = { x: number; y: number };
export type PhotoSize = { width: number; height: number };
export type LengthReading = { reading: string; unit: string; method: string; instrument: "DeepSpec photo ruler" | "iPhone Measure" };

const millimeters: Record<string, number> = { mm: 1, cm: 10, in: 25.4 };
const rounded = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3, useGrouping: false });

export function equivalentLengths({ reading, unit }: LengthReading) {
  const mm = Number(reading) * millimeters[unit];
  return Object.keys(millimeters).filter(key => key !== unit)
    .map(key => rounded.format(mm / millimeters[key]) + " " + key).join(" · ");
}

export function parseLength(input: string) {
  const text = input.trim().replace(",", ".");
  if (!/^(?:\d{1,9}(?:\.\d{1,6})?|\.\d{1,6})$/.test(text)) return null;
  const value = Number(text);
  return value > 0 ? value : null;
}

// Points are fractions of the original image. Always restore the aspect ratio before comparing spans.
export function photoDistance(a: Point, b: Point, { width, height }: PhotoSize) {
  if (![width, height].every(value => Number.isFinite(value) && value > 0)
    || ![a.x, a.y, b.x, b.y].every(value => value >= 0 && value <= 1)) return null;
  const pixels = Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  // Small spans make even one misplaced tap dominate the scale.
  return pixels >= Math.max(8, Math.max(width, height) / 20) ? pixels : null;
}

export function lengthReading(input: string, unit: string, photo?: { points: Point[]; size: PhotoSize }): LengthReading | null {
  const length = parseLength(input);
  if (!length || !Object.hasOwn(millimeters, unit)) return null;
  if (!photo) return {
    reading: input.trim().replace(",", "."), unit,
    instrument: "iPhone Measure", method: "Approximate length entered manually from the iPhone Measure app.",
  };

  const { points, size } = photo;
  if (points.length !== 4) return null;
  const reference = photoDistance(points[0], points[1], size);
  const part = photoDistance(points[2], points[3], size);
  if (!reference || !part) return null;
  return {
    reading: rounded.format(length * part / reference), unit,
    instrument: "DeepSpec photo ruler",
    method: `Approximate length from a ${length} ${unit} reference in the same photo. Assumes a flat surface and a straight-on view.`
  };
}
