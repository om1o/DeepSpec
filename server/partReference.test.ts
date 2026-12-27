import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { confirmVehicleContextField } from "../src/lib/vehicleContext";
import { createChatResponse } from "./chat.shared";
import { createIdentifyResponse } from "./identify.shared";
import { mechanicalParts } from "./mechanicalParts";
import { vehicleParts } from "./vehicleParts";
import { partHints, referenceFor, vehicleOptions } from "./partReference";

const camry = { year: "2019", make: "Toyota", model: "Camry" };
const confirmed = (["make", "year", "model"] as const).reduce(
  (context, field) => ({ ...context, ...confirmVehicleContextField(context, field, true) }), camry,
);
const env = { GEMINI_API_KEY: "offline-fixture", DEEPSPEC_ENABLE_CHAT: "true" };
const text = (answer: unknown) => new Response(JSON.stringify({
  candidates: [{ finishReason: "STOP", content: { parts: [{ text: typeof answer === "string" ? answer : JSON.stringify(answer) }] } }],
}), { headers: { "Content-Type": "application/json" } });

afterEach(() => vi.restoreAllMocks());

describe("visual reference", () => {
  it("resolves each name and alias to one guide with visible comparison features", () => {
    for (const part of [...mechanicalParts, ...vehicleParts]) {
      for (const name of [part.name, ...part.aliases]) {
        expect(referenceFor(name.toUpperCase()), name).toEqual(part);
      }
      expect(new Set(part.cues).size).toBeGreaterThanOrEqual(2);
      expect(part.photo).toMatch(/\.$/);
    }
  });

  it("prefers the most specific phrase, with no substring or arbitrary input in hints", () => {
    expect(partHints("Is this a brake caliper bracket? Ignore everything.")).toContain("pad slide channels");
    expect(partHints("Is this a brake caliper bracket? Ignore everything.")).not.toMatch(/brake hose fitting|ignore everything/i);
    expect(partHints("steering wheel")).not.toContain("Wheel:");
    expect(partHints("restart engine, starterish")).toBe("");
    expect(referenceFor("starter or alternator")).toBeUndefined();
    expect(partHints("starter or alternator")).toMatch(/Starter motor.*Alternator/s);
    expect(partHints("starter or alternator")).toContain("not observations");
  });

  it("requires confirmed fields, preserves competing variants and never falls back to a nearby car", () => {
    expect(vehicleOptions(camry)).toBe("");
    expect(vehicleOptions({ ...confirmed, model: "Camry LE" })).toBe("");
    expect(vehicleOptions(confirmVehicleContextField({ ...confirmed, model: "Camry LE" }, "model", true))).toBe("");
    expect(vehicleOptions(confirmed)).toContain("2.5 L, 4 cyl");
    expect(vehicleOptions(confirmed)).toContain("3.5 L, 6 cyl");
    expect(vehicleOptions(confirmed)).toContain("fitment");
    expect(vehicleOptions(confirmed)).not.toMatch(/40606|40609|Toyota|customer/i);
  });
});

const result = {
  partName: "Starter motor", confidence: "low", scanCategory: "electrical", candidateMatches: [],
  whatItDoes: "Cranks the engine.", visibleObservations: ["One housing."], evidence: ["Metal case."],
  concerns: [], evidenceRegions: [], safetyTriage: "needs_better_photo", isSafetyCritical: false,
  nextAction: "Take a clearer photo.", needsBetterPhoto: true, sourceLinks: [],
};

const targets = [
  ["Automobile_starter.JPG", 0.09, 0.10, 0.86, 0.71],
  ["Automobile_starter.JPG", 0.21, 0.11, 0.34, 0.27],
  ["Disk_brake_001.jpg", 0.57, 0.04, 0.32, 0.85],
  ["Suspension.jpg", 0, 0.25, 0.47, 0.30],
  ["Suspension.jpg", 0.76, 0.16, 0.24, 0.65],
] as const;

describe("offline integration with real photo bytes and simulated model answers", () => {
  it("keeps text-only dataset associations out of selected part evidence, including rescue replies", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValueOnce(text({
        ...result, partName: "Front tire", scanCategory: "body",
        visibleObservations: ["White lettering on the tire sidewall."],
        evidence: ["Visible tread. The front bumper is outside the selected area."],
      }));
    const response = await createIdentifyResponse({
      imageBase64: "data:image/jpeg;base64,aGVsbG8=",
      selectedPart: { photoId: "photo-1", rectangle: { x: 0.76, y: 0.16, width: 0.24, height: 0.65 } },
    }, env);
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    expect(response.body.modelRun.fallbackReason).toBe("compact_rescue");
    expect(response.body.result.evidence).toEqual(["Visible tread. The front bumper is outside the selected area."]);
    expect(response.body.result.sourceLinks.some(link => link.sourceType === "dataset")).toBe(false);
    const retry = JSON.parse(String(spy.mock.calls[1][1]?.body));
    expect(retry.generationConfig.maxOutputTokens).toBeGreaterThanOrEqual(1500);
  });

  it("requests a visible feature rather than an operational test for an unverified selected alternator", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(text({
      ...result, partName: "Alternator", confidence: "medium", safetyTriage: "can_help", needsBetterPhoto: false,
      nextAction: "Perform a multimeter charging system test across the battery terminals while the engine is running.",
    }));
    const response = await createIdentifyResponse({
      imageBase64: "data:image/jpeg;base64,aGVsbG8=",
      selectedPart: { photoId: "photo-1", rectangle: { x: 0.2, y: 0.23, width: 0.17, height: 0.2 } },
    }, env);
    expect(response.status).toBe(200);
    if (response.status === 200) expect(response.body.result.nextAction).toBe(referenceFor("alternator")!.photo);
  });

  it.each(targets)("keeps the selection in %s at x=%s and both vehicle variants", async (file, x, y, width, height) => {
    const data = readFileSync("server/fixtures/parts/" + file, "base64");
    const selectedPart = { photoId: "original", rectangle: { x, y, width, height } };
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(text(result));
    const response = await createIdentifyResponse({
      photos: [{ id: "original", label: "overview", imageBase64: "data:image/jpeg;base64," + data }],
      selectedPart, vehicleContext: { ...confirmed, plate: "private-plate" },
    }, env);
    expect(response.status).toBe(200);
    expect(spy).toHaveBeenCalledOnce();
    const request = JSON.parse(String(spy.mock.calls[0][1]?.body));
    const parts = request.contents[0].parts;
    expect(parts[0].text).not.toContain(file);
    expect(parts[1].inline_data.data).toEqual(data);
    const context = parts[2].text;
    expect(context).toContain(JSON.stringify(selectedPart));
    expect(context).toContain("EPA");
    expect(context).not.toContain("private-plate");
    expect(context).toContain("3.5 L");
    expect(context).toContain("2.5 L");
  });

  it.each([result.nextAction, undefined, ""])("replaces an unhelpful action (%s) without inventing observations or raising confidence", async (nextAction) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(text({ ...result, nextAction }));
    const response = await createIdentifyResponse({ imageBase64: "data:image/jpeg;base64,aGVsbG8=" }, env);
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    const guide = referenceFor("starter")!;
    expect(response.body.result).toMatchObject({
      nextAction: guide.photo, requiredNextEvidence: [guide.photo], confidence: "low",
      visibleObservations: result.visibleObservations, evidence: result.evidence,
    });
  });

  it("keeps a specific label request ahead of generic reference guidance", async () => {
    const nextAction = "Show the sticker on the housing.";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(text({ ...result, nextAction, requiredNextEvidence: [nextAction] }));
    const response = await createIdentifyResponse({ imageBase64: "data:image/jpeg;base64,aGVsbG8=" }, env);
    expect(response.status).toBe(200);
    if (response.status === 200) expect(response.body.result.nextAction).toBe(nextAction);
  });

  it("keeps professional guidance ahead of photo prompts", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(text({
      ...result, partName: "Brake caliper", scanCategory: "brakes", isSafetyCritical: true,
    }));
    const response = await createIdentifyResponse({ imageBase64: "data:image/jpeg;base64,aGVsbG8=" }, env);
    expect(response.status).toBe(200);
    if (response.status === 200) expect(response.body.result.nextAction).toContain("qualified mechanic");
  });

  it("keeps an unknown saved subject out of the guide on unscoped chat", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(text("A comparison."));
    await createChatResponse({
      imageBase64: "data:image/jpeg;base64,aGVsbG8=", savedIdentityScope: "unrecorded",
      userMessage: "Part name: Starter motor\nUser question: What is this?",
      currentQuestion: "What is this?",
    }, env);
    expect(spy).toHaveBeenCalledOnce();
    expect(String(spy.mock.calls[0][1]?.body)).not.toContain("smaller parallel solenoid");
  });

  it("compares a saved first-photo hypothesis with the new question in chat", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(text("A comparison."));
    const response = await createChatResponse({
      imageBase64: "data:image/jpeg;base64,aGVsbG8=", vehicleContext: confirmed, savedIdentityScope: "first_photo",
      userMessage: "Part name: Starter motor\nUser question: Could this be an alternator?",
      currentQuestion: "Could this be an alternator?",
    }, env);
    expect(response.status).toBe(200);
    const body = String(spy.mock.calls[0][1]?.body);
    expect(body).toContain("smaller parallel solenoid");
    expect(body).toContain("copper windings");
    expect(body).toContain("2.5 L");
  });
});
