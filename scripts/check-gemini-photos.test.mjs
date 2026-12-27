import { describe, expect, it } from "vitest";
import { inspectionCases, photoCases, scorePhotoRun } from "./part-photo-fixtures.mjs";

const run = () => photoCases.map(({ expected }, i) => ({
  expected, top: expected, model: "gemini-test", provider: "gemini", runId: String(i),
  evidence: ["Visible feature"], fitment: "needs_vehicle_context", crop: true,
}));

describe("Gemini development photo checks", () => {
  it("keeps the two sets separate and catches a switch of selected regions on the same photo", () => {
    const rows = run().map((row, i) => ({ ...row, expected: inspectionCases[i].expected, top: inspectionCases[i].expected }));
    expect(scorePhotoRun(rows).passed).toBe(false);
    expect(scorePhotoRun(rows, inspectionCases).passed).toBe(true);
    [rows[4].top, rows[5].top] = [rows[5].top, rows[4].top];
    expect(scorePhotoRun(rows, inspectionCases)).toMatchObject({ passed: false, misses: ["Brake caliper", "Brake rotor"] });
  });

  it("counts primary family names and deliberate synonyms across the full run", () => {
    const rows = run();
    rows[1].top = "Engine oil DIPSTICK handle";
    rows[4].top = "Front tyre";
    rows[5].top = "upper control-arm";
    expect(scorePhotoRun(rows)).toMatchObject({ matched: 6, total: 6, crop: true, passed: true });
  });

  it("rejects a successful HTTP response naming a neighbor even if other fields mention the target", () => {
    const rows = run();
    Object.assign(rows[2], { top: "Front Bumper", name: "Grille", evidence: ["Grille above bumper"] });
    rows[3].top = "Front Wheel / Wheel Cover";
    expect(scorePhotoRun(rows)).toMatchObject({
      matched: 4, misses: ["Grille", "Wheel and tire assembly"], passed: false,
    });
  });

  it("keeps errors and missing attempts in the denominator", () => {
    const rows = run().slice(0, 2);
    rows.push({ expected: "Grille", status: 502, error: "incomplete_response" });
    expect(scorePhotoRun(rows)).toMatchObject({
      matched: 2, total: 6, failures: ["Grille"], missing: ["Wheel and tire assembly", "Tire", "Suspension control arm"], passed: false,
    });
  });

  it.each([
    { provider: "simulator" }, { evidence: [] }, { evidence: [" "] }, { fitment: "supported" },
    { fitment: "possible" }, { crop: false }, { runId: "1" }, { model: "" }, { error: "quota" },
  ])("cannot pass a partial or inconsistent record %j", change => {
    const rows = run();
    Object.assign(rows[0], change);
    expect(scorePhotoRun(rows).passed).toBe(false);
  });

  it("rejects extra, duplicate and empty logs", () => {
    const rows = run();
    expect(scorePhotoRun([...rows, rows[0]]).passed).toBe(false);
    expect(scorePhotoRun([...rows, { expected: "Unknown" }]).passed).toBe(false);
    expect(scorePhotoRun([]).passed).toBe(false);
  });
});
