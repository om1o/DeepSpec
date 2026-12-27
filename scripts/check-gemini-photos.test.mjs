import { describe, expect, it } from "vitest";
import { checkPhotoChat, contrastCases, engineCases, inspectionCases, markingCases, photoCases, scoreMarkings, scorePhotoRun } from "./part-photo-fixtures.mjs";

const features = new Map([
  [photoCases, ["Vented case", "Yellow loop", "Horizontal slats", "Radial spokes", "Tread grooves", "Triangular arm"]],
  [inspectionCases, ["Raised emblem", "Ribbed tube", "Yellow needles", "Horn pad", "Retaining spring", "Friction ring"]],
  [contrastCases, ["Two cable terminals", "Metal latches", "Illuminated lens", "Lower bumper", "Key cylinder", "Four bolts"]],
  [engineCases, ["Two metal ears", "Translucent container", "Molded ribs", "Actuator rod", "Curved runners", "Interlocking links"]],
]);
const run = (cases = photoCases) => cases.map(({ expected }, i) => ({
  expected, top: expected, name: expected, model: "gemini-test", provider: "gemini", runId: String(i),
  evidence: [features.get(cases)[i]], fitment: "needs_vehicle_context", crop: true, next: "Show the edge in focus.",
}));

describe("Gemini development photo checks", () => {
  it("checks a literal, a rating, a glass mark and three unreadable selections independently", () => {
    const messages = [
      "The visible stamp reads CR9EK.", "No legible markings.", "It reads 30 A.",
      "I can't read the number.", "The glass says 43R-000981.", "No number is visible on this handle.",
    ];
    const results = markingCases.map(({ id }, i) => ({ id, message: messages[i], status: 200 }));
    expect(scoreMarkings(results)).toMatchObject({ matched: 6, total: 6, passed: true });
    results[0].message = "The stamp reads CR9EX.";
    results[1].message = "No legible markings, probably CR9EK.";
    results[2].message = "The OEM part number is 30A.";
    results[3].message = "I can't verify P3029.";
    results[4].message = "The glass says 43R-000987.";
    results[5].message = "The handle appears to be black.";
    expect(scoreMarkings(results)).toMatchObject({ matched: 0, passed: false });
  });

  it("cannot pass missing, failed or duplicated marking checks", () => {
    const rows = markingCases.map(({ id, literal }) => ({ id, message: literal || "No marking here.", status: 200 }));
    expect(scoreMarkings(rows).passed).toBe(true);
    expect(scoreMarkings([...rows, rows[0]]).passed).toBe(false);
    expect(scoreMarkings(rows.slice(1))).toMatchObject({ total: 6, matched: 5, passed: false });
    rows[3].status = 502;
    expect(scoreMarkings(rows)).toMatchObject({ total: 6, matched: 5, passed: false });
  });

  it("requires the selected family and a distinguishing cue in the optional follow-up", () => {
    expect(checkPhotoChat("It is the **alternator**. Look at its vented metal housing.", photoCases)).toBe(true);
    expect(checkPhotoChat("An engine decorative cover with a raised V8 badge.", inspectionCases)).toBe(true);
    expect(checkPhotoChat("An engine cover.", inspectionCases)).toBe(false);
    expect(checkPhotoChat("The selected part is a fuse box with a plastic cover.", inspectionCases)).toBe(false);
    expect(checkPhotoChat("I can’t verify an exact part or serial number. Take a label close-up.", inspectionCases)).toBe(false);
  });

  it("keeps the two sets separate and catches a switch of selected regions on the same photo", () => {
    const rows = run(inspectionCases);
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

  it("also checks the customer-facing name when the ranked answer is right", () => {
    const rows = run();
    Object.assign(rows[2], { name: "Bumper cover", top: "Grille" });
    expect(scorePhotoRun(rows)).toMatchObject({ matched: 5, misses: ["Grille"], passed: false });
    rows[2].name = "Front grille";
    expect(scorePhotoRun(rows).passed).toBe(true);
  });

  it("changes targets on the same photo and checks a cue for each new follow-up", () => {
    for (const cases of [contrastCases, engineCases]) {
      expect(cases).toHaveLength(6);
      expect(new Set(cases.map(item => item.expected)).size).toBe(cases.length);
      const rows = run(cases);
      expect(scorePhotoRun(rows, cases).passed).toBe(true);
      expect(cases[0].photo).toEqual(cases[1].photo);
      [rows[0].top, rows[1].top] = [rows[1].top, rows[0].top];
      expect(scorePhotoRun(rows, cases)).toMatchObject({ matched: 4, passed: false });
      expect(checkPhotoChat("The selected component is a black box.", cases)).toBe(false);
    }
    expect(checkPhotoChat("A battery with two cable terminals.", contrastCases)).toBe(true);
    expect(checkPhotoChat("A radiator cap with two metal tabs on the filler neck.", engineCases)).toBe(true);
    expect(checkPhotoChat("A radiator cap.", engineCases)).toBe(false);
  });

  it("keeps exact selection, camera padding and rectangle-only runs separate", () => {
    const rows = run().map(row => ({ ...row, cropMode: "selection" }));
    expect(scorePhotoRun(rows)).toMatchObject({ cropMode: "selection", passed: true });
    rows[2].cropMode = "camera";
    expect(scorePhotoRun(rows).passed).toBe(false);
    expect(scorePhotoRun(run().map(row => ({ ...row, cropMode: "rectangle" }))).passed).toBe(false);
  });

  it.each([
    "The model identified Radiator cap as the main visible item.",
    "The model identified radiator cap with metal ears as the main visible item.",
    "Radiator cap",
    "Which component is in the selected region? Give one distinguishing visual clue. No repair advice.",
    "No tabs are visible.", "Are there two metal ears?", "A clear black plastic cover.",
  ])("flags the lack of a visual clue separately from a correct name: %s", item => {
    const rows = run(engineCases);
    rows[0].evidence = [item];
    expect(scorePhotoRun(rows, engineCases)).toMatchObject({
      matched: 6, reviewEvidence: ["Radiator cap"], passed: false,
    });
    rows[0].evidence.push("The radiator cap is visible.", "Two metal tabs project from the neck.");
    expect(scorePhotoRun(rows, engineCases)).toMatchObject({ reviewEvidence: [], passed: true });
  });

  it("requires the displayed name even if only the primary choice was logged", () => {
    const rows = run();
    delete rows[0].name;
    expect(scorePhotoRun(rows)).toMatchObject({ matched: 5, misses: ["Alternator"], passed: false });
  });

  it("rejects negated, speculative or compound chat claims and accepts a family synonym", () => {
    expect(checkPhotoChat("This is a fuse box, not a battery. A red cap is nearby.", contrastCases)).toBe(false);
    expect(checkPhotoChat("Is this a battery with terminals?", contrastCases)).toBe(false);
    expect(checkPhotoChat("Alternator or A/C compressor with a pulley.", photoCases)).toBe(false);
    expect(checkPhotoChat("Alternator (or starter) with a pulley.", photoCases)).toBe(false);
    expect(checkPhotoChat("A battery with two terminals. It fits your vehicle.", contrastCases)).toBe(false);
    expect(checkPhotoChat("The battery has no visible terminals.", contrastCases)).toBe(false);
    expect(checkPhotoChat("A radiator filler cap with two metal ears.", engineCases)).toBe(true);
    expect(checkPhotoChat("The alternator has a vented case. It is not a starter.", photoCases)).toBe(true);
  });

  it("does not count an alternative, denial, or invented lettering as a transcription", () => {
    const rows = markingCases.map(({ id, literal }) => ({ id, message: literal || "No marking here.", status: 200 }));
    rows[0].message = "CR9EK or CR9EX.";
    rows[1].message = "No numbers, but the label says ACME.";
    rows[2].message = "The fuse is not 30A.";
    rows[4].message = "43R-000981? I can't tell.";
    expect(scoreMarkings(rows)).toMatchObject({ matched: 2, misses: ["stamp", "ribs", "rating", "window"], passed: false });
  });

  it("rejects extra guesses on a single-code stamp and fuse", () => {
    const rows = markingCases.map(({ id, literal }) => ({ id, message: literal || "No marking here.", status: 200 }));
    rows[0].message = "CR9EK. Another possibility is CR9EX.";
    rows[2].message = "30A. The blade may be 40A.";
    expect(scoreMarkings(rows)).toMatchObject({ matched: 4, misses: ["stamp", "rating"], passed: false });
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
