import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { scoreComparison } from "./eval-selected-part-comparison.mjs";

const run = (overrides = {}) => ({
  status: "answered",
  topChoice: "Alternator",
  confidence: "medium",
  exactPartNumber: null,
  nextPhotoRequest: null,
  nextPhotoUseful: null,
  elapsedSeconds: 8,
  retakes: 0,
  ...overrides,
});

const comparison = (overrides = {}) => ({
  version: 1,
  frozenAt: "2026-11-25T12:00:00.000Z",
  deepspecCommit: "b6ce549f",
  deepspecModel: "test-provider",
  chatgptModel: "test-product",
  cases: [{
    id: "case-1",
    physicalPartId: "part-1",
    photoSha256: "a".repeat(64),
    selectedTarget: "Alternator below the belt",
    selectedBox: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 },
    vehicleContext: "No vehicle details supplied",
    question: "What is the selected part?",
    reference: "Reviewer checked the component label",
    acceptedNames: ["Alternator"],
    verifiedPartNumbers: ["ALT-123"],
    runs: { deepspec: run(), chatgpt: run() },
  }],
  ...overrides,
});

describe("selected-part product comparison", () => {
  it("scores only the displayed top choice, never a candidate or evidence mention", () => {
    const input = comparison({
      cases: [{ ...comparison().cases[0], runs: {
        deepspec: run({ topChoice: "Starter", confidence: "high", alternatives: ["Alternator"] }),
        chatgpt: run({ topChoice: "alternator", confidence: "high" }),
      } }],
    });

    const summary = scoreComparison(input);
    expect(summary.deepspec).toMatchObject({ attempted: 1, correct: 0, wrong: 1, confidentWrong: 1, topChoiceAccuracy: 0 });
    expect(summary.chatgpt).toMatchObject({ attempted: 1, correct: 1, wrong: 0, topChoiceAccuracy: 1 });
    expect(summary.paired).toEqual({ bothCorrect: 0, deepspecOnlyCorrect: 0, chatgptOnlyCorrect: 1, neitherCorrect: 0 });
  });

  it("keeps abstentions and provider failures in the denominator", () => {
    const first = comparison().cases[0];
    const summary = scoreComparison(comparison({ cases: [
      { ...first, runs: { deepspec: run({ status: "abstained", topChoice: null, nextPhotoRequest: "Read the label", nextPhotoUseful: true }), chatgpt: run() } },
      { ...first, id: "case-2", physicalPartId: "part-2", photoSha256: "b".repeat(64), runs: { deepspec: run({ status: "error", topChoice: null, confidence: "unstated", elapsedSeconds: null }), chatgpt: run() } },
    ] }));

    expect(summary.deepspec).toMatchObject({ attempted: 2, answered: 0, correct: 0, abstained: 1, errors: 1, usefulNextPhoto: 1, timed: 1, missingTiming: 1, topChoiceAccuracy: 0 });
    expect(summary.chatgpt).toMatchObject({ attempted: 2, correct: 2, topChoiceAccuracy: 1 });
    expect(summary.timing).toEqual({ pairedTimedCases: 1, missingPairs: 1, medianDeepSpecMinusChatGPTSeconds: null });
    expect(summary.deepspec.medianElapsedSeconds).toBeNull();
    expect(summary.chatgpt.medianElapsedSeconds).toBeNull();
  });

  it("separates verified exact IDs from unsupported claims", () => {
    const first = comparison().cases[0];
    const summary = scoreComparison(comparison({ cases: [
      { ...first, runs: { deepspec: run({ exactPartNumber: "ALT-123" }), chatgpt: run({ exactPartNumber: "WRONG" }) } },
      { ...first, id: "case-2", physicalPartId: "part-2", photoSha256: "b".repeat(64), verifiedPartNumbers: [], runs: { deepspec: run({ exactPartNumber: "GUESS" }), chatgpt: run() } },
    ] }));

    expect(summary.deepspec).toMatchObject({ exactIdEligible: 1, exactIdClaimed: 1, exactIdCorrect: 1, unverifiedExactIdClaims: 1, exactIdPrecision: 1, exactIdCoverage: 1 });
    expect(summary.chatgpt).toMatchObject({ exactIdEligible: 1, exactIdClaimed: 1, exactIdCorrect: 0, exactIdPrecision: 0, exactIdCoverage: 0 });
  });

  it("rejects zero elapsed time so missing timing cannot look instantaneous", () => {
    const first = comparison().cases[0];
    expect(() => scoreComparison(comparison({ cases: [{ ...first, runs: {
      deepspec: run({ elapsedSeconds: 0 }), chatgpt: run(),
    } }] }))).toThrow(/elapsedSeconds/i);
    expect(scoreComparison(comparison({ cases: [{ ...first, runs: {
      deepspec: run({ elapsedSeconds: null }), chatgpt: run(),
    } }] })).timing.missingPairs).toBe(1);
  });

  it("keeps every original car part fixture out of held-out comparisons", async () => {
    const root = join(process.cwd(), "server", "fixtures", "parts");
    const files = (await readdir(root, { recursive: true })).filter(file => /\.jpe?g$/i.test(file));
    expect(files.length).toBeGreaterThanOrEqual(31);
    for (const file of files) {
      const input = comparison();
      input.cases[0].photoSha256 = createHash("sha256").update(await readFile(join(root, file))).digest("hex");
      expect(() => scoreComparison(input), file).toThrow(/development photo/i);
    }
  });

  it.each([
    "4da53ca3410d394244052f0ea46bb6299c12cea61d16ba97e110ad4a9030189d", // unrotated source
    "ddc92c98e0368cfcbe50d1f4046b3c22bc07e3af64935f68ab7eccc9d9f629b2", // public source before cropping
    "67baf8a33d043fd936c74aa248ca19ee9392d5fe35ba09a8b7ff5d3b43d1f0ee", // camera-normalized intermediate
    "ae84af11cf4e5c0dc0c8ad9c4bc0781ab2f92fdcb7b64dce6a85302e2fadccd4", // ariya source
    "6a37f9bcff0fd13a12c07c984c006b418309be9eba9ee1d672256f90326258b6", // ariya before privacy crop
    "7f74e694db87dc7c8fe606e5985de61c9033a9304ace2efe3549f9cb36376c56", // wiper source
    "537f9a731cfd7864e0c14c088faee5c6a8f2fd3f799de829cc85a4fadb8cb8e1", // wiper before privacy crop
    "b3c439c9372f45169cf7b884805a4935f9f7f729462524203c0094b6da3713f0", // taillight source
    "647f6bf27e023bc214e465037ff61ea38a75897ce98464aa1b94b64feb6adc2d", // taillight before privacy crop
  ])("excludes a source even if the committed example was transformed: %s", hash => {
    const input = comparison();
    input.cases[0].photoSha256 = hash;
    expect(() => scoreComparison(input)).toThrow(/development photo/i);
  });

  it("rejects the committed development engine photo even with a different case label", async () => {
    const fixture = await readFile(join(process.cwd(), "public", "test-fixtures", "engine-scan-test.jpg"));
    const input = comparison();
    input.cases[0].photoSha256 = createHash("sha256").update(fixture).digest("hex").toUpperCase();
    expect(() => scoreComparison(input)).toThrow(/development engine photo/i);
  });

  it("rejects the same photo submitted under different case and part IDs", () => {
    const input = comparison();
    const first = input.cases[0];
    input.cases.push({ ...first, id: "case-2", physicalPartId: "part-2", photoSha256: first.photoSha256.toUpperCase() });
    expect(() => scoreComparison(input)).toThrow(/photoSha256 is repeated/i);
  });

  it("rejects missing paired runs, repeated physical parts, and absent ground truth", () => {
    const first = comparison().cases[0];
    expect(() => scoreComparison(comparison({ cases: [] }))).toThrow(/at least one reviewed case/i);
    expect(() => scoreComparison(comparison({ cases: [{ ...first, runs: { deepspec: run() } }] }))).toThrow(/chatgpt/i);
    expect(() => scoreComparison(comparison({ cases: [first, { ...first, id: "case-2" }] }))).toThrow(/physicalPartId/i);
    expect(() => scoreComparison(comparison({ cases: [{ ...first, reference: "" }] }))).toThrow(/reference/i);
    expect(() => scoreComparison(comparison({ cases: [{ ...first, selectedBox: { x: 0.9, y: 0.2, width: 0.3, height: 0.4 } }] }))).toThrow(/selectedBox/i);
    expect(() => scoreComparison(comparison({ cases: [{ ...first, acceptedNames: ["---"] }] }))).toThrow(/acceptedNames/i);
    expect(() => scoreComparison(comparison({ cases: [{ ...first, runs: { ...first.runs, deepspec: run({ topChoice: "..." }) } }] }))).toThrow(/topChoice/i);
    expect(() => scoreComparison(comparison({ cases: [{ ...first, verifiedPartNumbers: ["---"] }] }))).toThrow(/verifiedPartNumbers/i);
    expect(() => scoreComparison(comparison({ cases: [{ ...first, runs: { ...first.runs, deepspec: run({ exactPartNumber: "---" }) } }] }))).toThrow(/exactPartNumber/i);
    expect(() => scoreComparison(comparison({ cases: [{ ...first, question: "" }] }))).toThrow(/question/i);
  });

  it("runs the CLI on a reviewed-case file and fails closed on an empty file", async () => {
    const directory = await mkdtemp(join(tmpdir(), "deepspec-comparison-"));
    const path = join(directory, "cases.json");
    try {
      await writeFile(path, JSON.stringify(comparison()));
      const command = join(process.cwd(), "scripts", "eval-selected-part-comparison.mjs");
      const valid = spawnSync(process.execPath, [command, path], { encoding: "utf8" });
      expect(valid.status).toBe(0);
      expect(JSON.parse(valid.stdout)).toMatchObject({ attemptedCases: 1, deepspec: { correct: 1 }, chatgpt: { correct: 1 } });

      await writeFile(path, JSON.stringify(comparison({ cases: [] })));
      const empty = spawnSync(process.execPath, [command, path], { encoding: "utf8" });
      expect(empty.status).toBe(1);
      expect(empty.stderr).toMatch(/at least one reviewed case/i);
    } finally {
      await rm(path, { force: true });
      await rmdir(directory);
    }
  });
});
