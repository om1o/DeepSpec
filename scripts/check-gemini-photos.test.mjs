import { describe, expect, it } from "vitest";
import { checkPhotoChat, inspectionCases, photoCases, scorePhotoRun } from "./part-photo-fixtures.mjs";

const run = () => photoCases.map(({ expected }, i) => ({
  expected, top: expected, model: "gemini-test", provider: "gemini", runId: String(i),
  evidence: ["Visible feature"], fitment: "needs_vehicle_context", crop: true, next: "Show the edge in focus.",
}));

describe("Gemini development photo checks", () => {
  it("requires the selected family and a distinguishing cue in the optional follow-up", () => {
    expect(checkPhotoChat("It is the **alternator**. Look at its vented metal housing.", photoCases)).toBe(true);
    expect(checkPhotoChat("An engine decorative cover with a raised V8 badge.", inspectionCases)).toBe(true);
    expect(checkPhotoChat("An engine cover.", inspectionCases)).toBe(false);
    expect(checkPhotoChat("The selected part is a fuse box with a plastic cover.", inspectionCases)).toBe(false);
    expect(checkPhotoChat("I can’t verify an exact part or serial number. Take a label close-up.", inspectionCases)).toBe(false);
  });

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

  it("keeps exact selection, camera padding and rectangle-only runs separate", () => {
    const rows = run().map(row => ({ ...row, cropMode: "selection" }));
    expect(scorePhotoRun(rows)).toMatchObject({ cropMode: "selection", passed: true });
    rows[2].cropMode = "camera";
    expect(scorePhotoRun(rows).passed).toBe(false);
    expect(scorePhotoRun(run().map(row => ({ ...row, cropMode: "rectangle" }))).passed).toBe(false);
  });

  it.each([
    "A straight-on photo of the extracted dipstick wiped clean and re-inserted",
    "A clear photo of the underside mounting points if removal is performed.",
    "Perform a standard electrical charging system test with a multimeter or load tester.",
    "",
  ])("flags an unsuitable next step independently from the name match: %s", next => {
    const rows = run();
    rows[1].next = next;
    expect(scorePhotoRun(rows)).toMatchObject({ matched: 6, reviewActions: ["Oil dipstick"], passed: false });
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
