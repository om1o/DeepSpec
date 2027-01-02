import { describe, expect, it } from "vitest";
import { lengthReading, parseLength, photoDistance, type Point } from "./partMeasure";

const left = { x: 0.1, y: 0.2 };
const right = { x: 0.6, y: 0.2 };
const end = { x: 0.1, y: 0.7 };
const landscape = { width: 1200, height: 600 };

describe("part ruler", () => {
  it("accepts positive decimal lengths with a dot or comma and rejects ambiguous or unbounded values", () => {
    expect(parseLength(" 003,50 ")).toBe(3.5);
    expect(parseLength(".75")).toBe(0.75);
    for (const input of ["", ".", "0,00", "-1", "+2", "8cm", "2e4", "1/2", "3.1.4", "1,200.00", "1 3", "Infinity", "9".repeat(30)]) {
      expect(parseLength(input)).toBeNull();
    }
  });

  it("compares real image pixels in both directions, regardless of photo shape or resolution", () => {
    const points = [left, right, left, end];
    expect(lengthReading("100", "mm", { points, size: landscape })?.reading).toBe("50");
    expect(lengthReading("100", "mm", { points, size: { width: 600, height: 1200 } })?.reading).toBe("200");
    expect(lengthReading("2,5", "in", { points, size: { width: 2400, height: 1200 } })).toMatchObject({
      reading: "1.25", unit: "in", instrument: "DeepSpec photo ruler", method: expect.stringMatching(/approximate.*2.5 in/i),
    });
  });

  it("measures diagonals and reversed endpoints without an assumed part size", () => {
    const points = [right, left, { x: 0.25, y: 0.6 }, left];
    expect(photoDistance(points[2], left, landscape)).toBeCloseTo(300);
    expect(lengthReading("10", "cm", { points, size: landscape })?.reading).toBe("5");
    expect(lengthReading("10", "cm", { points: [left, right, left], size: landscape })).toBeNull();
  });

  it("withholds output for bad geometry, tiny spans, bad units or missing scale", () => {
    for (const bad of [left, { x: 0.12, y: 0.2 }, { x: 1.3, y: 0.2 }, { x: Number.NaN, y: 0 }]) {
      for (const points of [[left, bad, left, right], [right, left, left, bad]]) {
        expect(lengthReading("10", "cm", { points, size: landscape })).toBeNull();
      }
    }
    const points: Point[] = [left, right, left, end];
    for (const width of [0, -1, Infinity, NaN]) {
      expect(lengthReading("8", "in", { points, size: { width, height: 300 } })).toBeNull();
    }
    expect(lengthReading("", "mm", { points, size: landscape })).toBeNull();
    expect(lengthReading("10", "kg", { points, size: landscape })).toBeNull();
  });

  it("distinguishes typed iPhone readings and keeps their decimal precision", () => {
    expect(lengthReading("8,50", "cm")).toMatchObject({
      reading: "8.50", unit: "cm", instrument: "iPhone Measure", method: expect.stringMatching(/approximate.*manual/i),
    });
    expect(lengthReading("0", "cm")).toBeNull();
  });
});
