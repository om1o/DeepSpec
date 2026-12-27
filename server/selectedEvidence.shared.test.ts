import { afterEach, describe, expect, it, vi } from "vitest";
import { createIdentifyResponse } from "./identify.shared";

const rectangle = { x: 0.1, y: 0.2, width: 0.3, height: 0.35 };
const photos = ["original", "detail"].map((id, i) => ({
  id, label: i ? "close_up" : "overview", imageBase64: "data:image/png;base64," + (i ? "Y3JvcA==" : "ZnVsbA=="),
}));
const selectedPart = { photoId: "original", rectangle, cropPhotoId: "detail" };
const cue = "Two metal tabs project from the round rim.";
const primary = { partName: "Radiator cap", scanCategory: "engine", confidence: "high", evidence: [cue] };
const scan = {
  ...primary, primaryPart: primary, confidenceScore: 98, confidenceRange: { low: 94, high: 99 },
  whatItDoes: "Seals the filler neck.", visibleObservations: [cue], evidenceRegions: [],
  candidateMatches: [], concerns: [], needsBetterPhoto: false, nextAction: "Another photo.",
  isSafetyCritical: false, safetyTriage: "can_help", sourceLinks: [],
};

async function identify(output: unknown, request: unknown = { photos, selectedPart }) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(output) }] } }],
  }));
  const response = await createIdentifyResponse(request, { GEMINI_API_KEY: "test-key" });
  if (response.status !== 200) throw new Error(response.body.error.code);
  return response.body.result;
}

afterEach(() => vi.restoreAllMocks());

describe("selected image evidence", () => {
  it("uses the actual primary observation when the outer fields are missing", async () => {
    const result = await identify({ partName: "Radiator cap", primaryPart: primary });
    expect(result.evidence).toContain(cue);
    expect(result.primaryPart?.evidence).toContain(cue);
    expect(result.visibleObservations).toEqual([]);
    expect(JSON.stringify(result)).not.toMatch(/the model identified/i);
  });

  it("keeps a bare suggestion tentative and asks for a view without manufacturing a clue", async () => {
    const result = await identify({ partName: "Radiator cap", confidence: "high", confidenceScore: 99 });
    expect(result).toMatchObject({ partName: "Radiator cap", confidence: "low", evidence: [], visibleObservations: [],
      primaryPart: { confidence: "low", evidence: [] }, needsBetterPhoto: true, evidenceRegions: [] });
    expect(result.confidenceScore).toBeUndefined();
    expect(result.nextAction).toMatch(/cap|neck/i);
  });

  it.each([null, 1, { text: "corrupt" }, [1, 2]])("normalizes malformed nested evidence %j", async evidence => {
    const result = await identify({ ...scan, primaryPart: { ...primary, evidence } });
    expect(result.primaryPart?.evidence).toEqual([cue]);
  });

  it("does not attribute a sidewall string to a selected patch of tread", async () => {
    const evidence = ["Rubber tread blocks and grooves.", "The selected part label clearly reads '5 00 M-15'."];
    const result = await identify({ ...scan, partName: "Tire", evidence, visibleObservations: [evidence[0]],
      primaryPart: { ...primary, partName: "Tire", evidence } });
    expect(result.evidence).toEqual([evidence[0]]);
    expect(result.partName).toBe("Tire");
    expect(result.needsBetterPhoto).toBe(false);
    expect(JSON.stringify(result)).not.toContain("M-15");
  });

  it.each([
    "In the selected crop, the selected part label clearly reads 'USE ONLY D.D. DOT 3 OR DOT 4 BRAKE FLUID' on the black cap.",
    "In the selected crop, the selected part label clearly reads '5 00 M-15'.",
    "In the selected crop, the selected part label clearly reads 81190-7.",
    "The label on the cap says PREMIUM ONLY.",
    "The fluid specification is DOT 4.",
    "Marked SAE 5W-30.",
    "Inflate to 36 PSI.",
  ])("does not volunteer unverified service specifications or text on a plain scan: %s", async reading => {
    const result = await identify({ ...scan, evidence: [cue, reading], visibleObservations: [cue, reading],
      primaryPart: { ...primary, evidence: [cue, reading] }, whatItDoes: reading });
    expect(result.evidence).toEqual([cue]);
    expect(result.visibleObservations).toEqual([cue]);
    expect(result.primaryPart?.evidence).toEqual([cue]);
    expect(result.needsBetterPhoto).toBe(false);
    expect(JSON.stringify(result)).not.toMatch(/PREMIUM|USE ONLY|DOT [34]|M-15|81190-7|5W-30|36 PSI/);
    expect(String(vi.mocked(fetch).mock.calls[0][1]?.body)).toContain("Do not transcribe");
  });

  it("removes an unverified fluid grade from the title and all alternatives", async () => {
    const name = "Brake fluid reservoir (DOT 4)";
    const main = { ...primary, partName: name, scanCategory: "brakes" };
    const result = await identify({ ...scan, partName: name, scanCategory: "brakes", primaryPart: main, candidateParts: [main] });
    expect(result.partName).toBe("Brake fluid reservoir");
    expect(result.primaryPart?.partName).toBe(result.partName);
    expect(result.isSafetyCritical).toBe(true);
    expect(JSON.stringify(result)).not.toContain("DOT 4");
  });

  it("keeps photo references distinct from identifiers printed on a component", async () => {
    const text = "Photo detail-123 shows two metal ears on the cap.";
    const result = await identify({ ...scan, evidence: [text], visibleObservations: [text], primaryPart: { ...primary, evidence: [text] } },
      { photos: [photos[0], { ...photos[1], id: "detail-123" }], selectedPart: { ...selectedPart, cropPhotoId: "detail-123" } });
    expect(result.evidence).toEqual([text]);
    expect(result.needsBetterPhoto).toBe(false);
  });

  it("still allows a visible label on a single original with no crop to conflict with", async () => {
    const evidence = ["The selected part label clearly reads AB-123."];
    const result = await identify({ ...scan, evidence }, {
      photos: photos.slice(0, 1), selectedPart: { photoId: "original", rectangle }, userMessage: "Read the selected marking.",
    });
    expect(result.evidence).toEqual(evidence);
  });

  it("preserves a professional warning if its only clue is in a sentence with an unsupported code", async () => {
    const result = await identify({ ...scan, isSafetyCritical: true, safetyTriage: "needs_professional",
      concerns: ["Electrical burning near the CAP-195 marking."] });
    expect(JSON.stringify(result)).not.toContain("CAP-195");
    expect(result).toMatchObject({ isSafetyCritical: true, safetyTriage: "needs_professional" });
    expect(result.nextAction).toMatch(/qualified mechanic/);
  });

  it("never treats a printed code outside the crop as proof even if quoted as a primary identifier", async () => {
    const result = await identify({ ...scan, partName: "Radiator cap FP-245",
      evidence: [cue, "The selected part label clearly reads FP-245."] });
    expect(result).toMatchObject({ partName: "Radiator cap", needsBetterPhoto: true, evidence: [cue] });
    expect(result.nextAction).toContain("straight-on close-up");
    expect(JSON.stringify(result)).not.toContain("FP-245");
  });

  it("centers the actual scanner's default request on the selection and preserves an explicit question", async () => {
    await identify(scan, { photos, selectedPart, userMessage: "Identify this car part from the captured photo." });
    const sent = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(sent.contents[0].parts.at(-1).text).toContain("centered in the selected area");
    await identify(scan, { photos, selectedPart, userMessage: "Is this a reservoir?" });
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls.at(-1)?.[1]?.body)).contents[0].parts.at(-1).text).toBe("Is this a reservoir?");
  });

  it("keeps ratings, units, model years and useful evidence when a neighbor's code leaks into secondary fields", async () => {
    const bad = "A nearby stamp reads CAP-195.";
    const observation = "A 12-volt terminal cover and 30A rating are visible.";
    const result = await identify({
      ...scan, visibleObservations: [observation, "A 100 mm reference was supplied for a 2023 vehicle."],
      evidence: [cue + " " + bad], concerns: [bad], evidenceRegions: [{ label: "Stamp", observation: bad, regionLabel: "Corner" }],
      candidateParts: [{ ...primary, partName: "Oil filler cap", evidence: [bad], whyNotPrimary: bad }],
      candidateMatches: [{ ...primary, partName: "Oil filler cap", reason: bad }],
      measurements: [{ label: bad, valueMm: 32, method: "estimated", confidence: "low", caveat: "Estimate." }],
      possibleVehicleContexts: [{ label: "Example", evidence: [bad], confidence: "low" }],
      sceneObjects: [{ name: "Oil filler cap CAP-195", category: "engine", primary: false, regionLabel: "Right" }],
      photoReview: { version: 1, photos: [
        { photoId: "original", status: "observations_returned", summary: bad },
        { photoId: "detail", status: "observations_returned", summary: cue },
      ], disagreements: [{ id: "a", photoIds: ["original", "detail"], description: bad, nextEvidence: { request: bad, purpose: bad } }] },
      conditionAssessment: { version: 1, observations: [{ id: "case", text: cue + " " + bad, photoIds: ["original"] }],
        possibleCauses: [{ text: bad, observationIds: ["case"] }], unknowns: [bad],
        nextEvidence: { kind: "photo", request: bad, purpose: bad, photoIds: ["original"] } },
    });
    expect(JSON.stringify(result)).not.toContain("CAP-195");
    expect(result.visibleObservations).toEqual([observation, "A 100 mm reference was supplied for a 2023 vehicle."]);
    expect(result.evidence).toEqual([cue]);
    expect(result.conditionAssessment?.observations[0].text).toBe(cue);
    expect(result.photoReview?.photos[1].summary).toBe(cue);
    expect(result.sceneObjects?.[0].name).toBe("Oil filler cap");
  });
});
