import { afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import * as locator from "./selectionLocator";
import { createIdentifyResponse } from "./identify.shared";
import { sceneSelectionInputs } from "../src/lib/sceneSelectionInputs";

const rectangle = { x: 0.1, y: 0.2, width: 0.3, height: 0.35 };
const photos = ["original", "detail"].map((id, i) => ({
  id, label: i ? "close_up" : "overview", imageBase64: "data:image/png;base64," + (i ? "Y3JvcA==" : "ZnVsbA=="),
}));
const selectedPart = { photoId: "original", rectangle, cropPhotoId: "detail" };
const cue = "Two metal tabs project from the round rim.";
const primary = { partName: "Radiator cap", scanCategory: "engine", confidence: "high", evidence: [cue] };
const assessment = {
  version: 2, observations: [{ id: "rim", text: cue, photoIds: ["original"] }], possibleCauses: [], unknowns: [],
};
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
  it("locates a small target between the unchanged detail and original with no third photo id", async () => {
    // The phone stored this image rotated. In the displayed 600x400 original the target is red.
    const image = await sharp({ create: { width: 400, height: 600, channels: 3, background: "white" } })
      .composite([{ input: { create: { width: 40, height: 60, channels: 3, background: "red" } }, left: 80, top: 120 }])
      .withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const base64 = image.toString("base64");
    const selected = { ...selectedPart, rectangle: { x: 0.7, y: 0.2, width: 0.1, height: 0.1 } };
    const input = [{ ...photos[0], imageBase64: "data:image/jpeg;base64," + base64 }, photos[1]];
    const answer = await identify(scan, { photos: input, selectedPart: selected });
    expect(answer.modelRun?.selectionInput).toEqual({ originals: 1, view: "located_crop", epa: "none" });
    expect(globalThis.fetch).toHaveBeenCalledOnce();
    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0][1]?.body));
    const parts = body.contents[0].parts;
    expect(parts[0].text).toContain("Photo 2");
    expect(parts[1].inline_data.data).toBe("Y3JvcA==");
    expect(parts[2].text).toContain("turquoise outline");
    expect(parts[3].inline_data.mime_type).toBe("image/jpeg");
    expect(parts[4].text).toContain("Photo 1");
    expect(parts[5].inline_data.data).toBe(base64);
    expect(parts[6].text).toContain(JSON.stringify(selected));
    expect(parts[6].text).not.toContain("Photo 3");
    expect(JSON.stringify(answer)).not.toContain(parts[3].inline_data.data);
    const view = sharp(Buffer.from(parts[3].inline_data.data, "base64"));
    expect((await view.metadata()).exif).toBeUndefined();
    const { data, info } = await view.raw().toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 640, height: 341, channels: 3 });
    const pixel = (x: number, y: number) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
    expect(pixel(320, 170)[0]).toBeGreaterThan(230);
    expect(pixel(320, 170)[1]).toBeLessThan(30);
    const [red, green, blue] = pixel(253, 170);
    expect(green - red).toBeGreaterThan(100);
    expect(blue - red).toBeGreaterThan(80);
  });

  it("keeps the outline visible at a corner and reuses it on a compact retry", async () => {
    const image = await sharp({ create: { width: 400, height: 400, channels: 3, background: "white" } }).png().toBuffer();
    const input = [{ ...photos[0], imageBase64: "data:image/png;base64," + image.toString("base64") }, photos[1]];
    const build = vi.spyOn(locator, "selectionLocator");
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValueOnce(Response.json({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(scan) }] } }],
      }));
    const response = await createIdentifyResponse({
      photos: input, selectedPart: { ...selectedPart, rectangle: { x: 0, y: 0, width: 0.1, height: 0.1 } },
    }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    if (response.status !== 200) throw new Error("Expected a successful rescue");
    expect(response.body.modelRun.selectionInput).toEqual({ originals: 1, view: "located_crop", epa: "none" });
    expect(response.body.result.modelRun).toEqual(response.body.modelRun);
    const views = spy.mock.calls.map(call => JSON.parse(String(call[1]?.body)).contents[0].parts[3].inline_data.data);
    expect(views).toEqual([views[0], views[0]]);
    expect(build).toHaveBeenCalledOnce();
    const { data, info } = await sharp(Buffer.from(views[0], "base64")).raw().toBuffer({ resolveWithObject: true });
    for (const offset of [60, 60 * info.width]) {
      expect(data[offset * 3 + 1] - data[offset * 3]).toBeGreaterThan(90);
    }
  });

  it.each(["marking", "large", "tiny", "malformed", "mismatched"])("omits the locator for a %s input", async variant => {
    const image = await sharp({ create: { width: 200, height: 200, channels: 3, background: "grey" } }).png().toBuffer();
    const data = variant === "malformed" ? "iVBORw0KGgoAAAANSUhEUg==" : image.toString("base64");
    const mime = variant === "mismatched" ? "image/jpeg" : "image/png";
    const input = [{ ...photos[0], imageBase64: "data:" + mime + ";base64," + data }, photos[1]];
    const size = variant === "large" ? 0.5 : variant === "tiny" ? 0.001 : 0.1;
    const answer = await identify(scan, { photos: input, selectedPart: { ...selectedPart, rectangle: { x: 0, y: 0, width: size, height: size } },
      userMessage: variant === "marking" ? "Read the selected marking." : undefined });
    expect(answer.modelRun?.selectionInput).toEqual({ originals: 1, view: "crop", epa: "none" });
    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0][1]?.body));
    expect(body.contents[0].parts[3].inline_data.data).toBe(data);
    expect(JSON.stringify(body)).not.toContain("turquoise outline");
  });

  const pedalBox = { x: 0.714, y: 0.755, width: 0.058, height: 0.076 };
  const otherPedal = { x: 0.722, y: 0.768, width: 0.035, height: 0.045 };
  const pedalSelection = { ...selectedPart, rectangle: pedalBox };
  it("does not invent a crop for a box on a full photo group or accept model-supplied inputs", async () => {
    const group = Array.from({ length: 4 }, (_, i) => ({ ...photos[0], id: "image-" + i }));
    const fabricated = { selectionInput: { originals: 1, view: "located_crop", epa: "tests" } };
    const answer = await identify({ ...scan, modelRun: fabricated }, {
      photos: group, selectedPart: { photoId: "image-0", rectangle }, ...fabricated,
    });
    const parts = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0][1]?.body)).contents[0].parts;
    expect(parts.filter((part: { inline_data?: unknown }) => part.inline_data)).toHaveLength(4);
    expect(answer.modelRun?.selectionInput).toEqual({ originals: 4, view: "box", epa: "none" });
    const unselected = await identify({ ...scan, modelRun: fabricated }, { photos: group });
    expect(unselected.modelRun?.selectionInput).toBeUndefined();
  });

  const pedal = { name: "Accelerator Pedal", rectangle: pedalBox, primary: true, regionLabel: "Selected", category: "unknown" };
  const neighbor = { ...pedal, name: "Clutch pedal", rectangle: { ...pedalBox, x: 0.632 }, primary: false };
  const pedalAnswer = {
    ...scan, partName: pedal.name, scanCategory: "unknown",
    primaryPart: { ...primary, partName: pedal.name, scanCategory: "unknown" },
    whatItDoes: "The accelerator pedal controls engine power.",
    evidence: ["A rectangular pad mounted to the right of the brake pedal."],
    visibleObservations: ["Accelerator pedal in the footwell."],
    evidenceRegions: [{ label: "Accelerator pedal", observation: "Right of the brake pedal.", regionLabel: "Footwell" }],
    concerns: ["The accelerator pedal looks worn."],
    conditionAssessment: { ...assessment, observations: [{ id: "o1", text: "Worn accelerator pedal.", photoIds: ["original"] }] },
    photoReview: { version: 1, photos: [{ photoId: "original", status: "observations_returned", summary: "Accelerator pedal" }], disagreements: [] },
  };

  it.each(["Brake Pedal", "Foot brake pedal", "Brake pedal pad"])("withholds two functions at the same spot, including %s", async name => {
    const result = await identify({
      ...pedalAnswer,
      sceneObjects: [pedal, { ...pedal, name, primary: false, rectangle: otherPedal }, neighbor],
    }, { photos, selectedPart: pedalSelection });
    expect(result).toMatchObject({
      partName: "Unidentified car part", confidence: "low", needsBetterPhoto: true,
      isSafetyCritical: true, safetyTriage: "needs_professional", scanCategory: "unknown",
    });
    expect(result.nextAction).toMatch(/qualified mechanic/);
    expect(result.confidenceScore).toBeUndefined();
    expect(JSON.stringify(result)).not.toMatch(/accelerator|brake pedal/i);
    expect(result.sceneObjects?.map(part => part.name)).toEqual(["Clutch pedal"]);
    expect(sceneSelectionInputs(result, undefined, pedalSelection).map(part => part.name))
      .toEqual(["Identity unresolved", "Clutch pedal"]);
  });

  it.each([
    ["Accelerator pedal", "Textured pad near the right side of the footwell."],
    ["Gas pedal", "A pedal with vertical ribs, possibly rightmost in the row."],
    ["Accelerator pedal", "The center pedal has round bumps."],
    ["Accelerator pedal", "The selected pedal is in the center. The rightmost pedal is narrow."],
    ["Accelerator pedal", "Is this pedal the rightmost of three pedals?"],
    ["Accelerator pedal", "The neighboring pedal is right of the brake pedal."],
    ["Accelerator pedal", "The adjacent pedal is positioned as the rightmost pedal in the row."],
    ["Accelerator pedal", "The pedal is adjacent to the pad on the rightmost side of the row."],
    ["Clutch pedal", "The pedal is the leftmost of two pedals."],
    ["Brake pedal", "The pad is rectangular with rubber grips."],
    ["Brake pedal", "The overview photo shows the central pedal outside the selection."],
    ["Brake pedal", "The detail shows the middle pedal beside the selected pad."],
    ["Brake pedal", "The selected pedal is the leftmost of three pedals, left of the accelerator."],
    ["Brake pedal", "The photo shows the central pedal."],
    ["Brake pedal", "The adjacent photo shows the central pedal in the row."],
    ["Brake pedal", "The close-up does not show the central pedal."],
    ["Brake pedal", "Show the central pedal in another photo."],
    ["Clutch pedal", "A pedal pad on the left of the photo."],
  ])("does not identify a selected %s from its tread or an unsupported position", async (partName, clue) => {
    const result = await identify({
      ...pedalAnswer, partName, primaryPart: { ...primary, partName, evidence: [clue] },
      evidence: [clue], visibleObservations: [], sceneObjects: [{ ...pedal, name: partName }],
    }, { photos, selectedPart: pedalSelection });
    expect(result).toMatchObject({ partName: "Unidentified car part", confidence: "low",
      needsBetterPhoto: true, isSafetyCritical: true, safetyTriage: "needs_professional" });
    expect(result.scanCategory).toBe("unknown");
    expect(result.visibleObservations[0]).toMatch(/pedal row/i);
    expect(result.sceneObjects).toEqual([]);
    expect(result.nextAction).toMatch(/qualified mechanic/);
  });

  it.each([
    ["Brake pedal", "The rectangular pad matches the center pedal in the row."],
    ["Brake pedal", "The close-up and overview photos show the central pedal among the floor controls."],
    ["Brake pedal", "The detail shows the middle pedal in a row of three pedals."],
    ["Accelerator pedal", "The long pad is the rightmost of three pedals."],
    ["Accelerator pedal", "It is positioned as the rightmost pedal in the footwell adjacent to the center console structure."],
    ["Clutch pedal", "The selected pedal is to the left of the brake pedal."],
  ])("keeps %s when the selected pedal's relative position is described", async (partName, clue) => {
    const result = await identify({
      ...scan, partName, primaryPart: { ...primary, partName, evidence: [clue] }, evidence: [], visibleObservations: [clue],
    }, { photos, selectedPart: pedalSelection });
    expect(result.partName).toBe(partName);
    expect(result.isSafetyCritical).toBe(true);
  });

  it.each([
    ["Accelerator pedal", "Brake pedal pad"],
    ["Throttle pedal assembly", "Clutch pedal"],
  ])("clears both %s and its contradictory primary %s even without scene boxes", async (partName, alternative) => {
    const result = await identify({
      ...pedalAnswer, partName, primaryPart: { ...primary, partName: alternative }, sceneObjects: [],
    }, { photos, selectedPart: pedalSelection });
    expect(result).toMatchObject({ partName: "Unidentified car part", confidence: "low",
      needsBetterPhoto: true, isSafetyCritical: true, safetyTriage: "needs_professional" });
    expect(JSON.stringify(result)).not.toMatch(/accelerator|brake pedal|clutch pedal|throttle/i);
  });

  it.each([
    { name: "Gas pedal", box: otherPedal },
    { name: "Brake pedal", box: { ...otherPedal, x: 0.68 } },
    { name: "Brake pedal", box: undefined },
    { name: "Pedal pad", box: otherPedal },
  ])("keeps a valid selection with a separate, unlocated, nested or synonymous $name", async ({ name, box }) => {
    const result = await identify({
      ...pedalAnswer, sceneObjects: [pedal, { ...pedal, name, primary: false, rectangle: box }],
    }, { photos, selectedPart: pedalSelection });
    expect(result.partName).toBe(pedal.name);
    expect(result.confidenceScore).toBe(98);
  });

  it.each(["Unidentified car part", "Unknown component", "Not identified"])("keeps a nested scene caption from overriding %s", async partName => {
    const result = await identify({
      ...scan, partName, primaryPart: { ...primary, partName },
      sceneObjects: [{ ...pedal, name: "Brake pedal", primary: false, rectangle: otherPedal }, neighbor],
    }, { photos, selectedPart: pedalSelection });
    expect(result.sceneObjects?.map(object => object.name)).toEqual(["Clutch pedal"]);
    expect(sceneSelectionInputs(result, undefined, pedalSelection).map(object => object.name))
      .toEqual(["Identity unresolved", "Clutch pedal"]);
    expect(result.confidence).toBe("low");
    expect(result.confidenceScore).toBeUndefined();
    expect(result.needsBetterPhoto).toBe(true);
    expect(result.evidence).toContain(cue);
  });

  it("does not retain either name as another fact after a selected identity conflict", async () => {
    const result = await identify({
      ...pedalAnswer, primaryPart: { ...primary, partName: "Brake pedal", scanCategory: "brakes" },
      sourceLinks: [{ label: "Accelerator pedal", url: "https://example.com/accelerator" }],
      sceneObjects: [pedal, { ...pedal, name: "Brake pedal", rectangle: undefined, primary: false }, neighbor],
    }, { photos, selectedPart: pedalSelection });
    expect(result.partName).toBe("Unidentified car part");
    expect(JSON.stringify(result)).not.toMatch(/accelerator|brake pedal/i);
    expect(result.isSafetyCritical).toBe(true);
  });

  it.each([
    ["Idler arm", "The arms and pivoting bracket are attached to the frame."],
    ["Steering relay rod", "The central housing has mounting ears, pivot shafts and bolted linkage arms."],
    ["Steering center link", "The adjacent rod extends from the Pitman arm to the idler arm."],
    ["Center link", "The bar normally connects the Pitman arm to the idler arm."],
    ["Center link", "The selected link connects the Pitman arm to the right steering knuckle."],
    ["Steering center link", "The selected rod connects the Pitman arm to the idler arm adjacent to the bracket?"],
    ["Center link", "Outside the selection, the highlighted bar connects the Pitman arm to the idler arm."],
    ["Center link", "The rod connects the Pitman arm to the idler arm."],
    ["Center link", "The steering box and tie rods are visible."],
    ["Idler arm", "The neighboring arm connects to the center link."],
    ["Steering idler arm", "Another frame-mounted pivot arm supports the center link."],
    ["Steering idler arm", "A pivot bracket next to another arm attached to the center link."],
    ["Brake Fluid Reservoir", "The translucent body has a stepped ribbed cap."],
    ["Clutch fluid reservoir", "A round cap and a small container near the firewall."],
    ["Brake fluid reservoir", "No connection to the brake master cylinder is visible."],
    ["Brake fluid reservoir", "The tank normally sits on a brake master cylinder."],
    ["Brake fluid reservoir", "The reservoir is mounted on the firewall beside the brake master cylinder."],
    ["Steering gearbox", "A pitman arm is visible nearby."],
    ["Steering gearbox", "The steering column is in the background."],
    ["Clutch fluid reservoir", "The clutch master cylinder and its feed hose are obscured."],
    ["Steering gearbox", "The pitman arm isn't visible. There is a square case and an input shaft."],
    ["Steering box", "A cast housing with securing bolts and dual output arms linked to rods."],
  ])("does not establish a safety-related function from generic appearance alone for %s", async (partName, clue) => {
    const result = await identify({
      ...scan, partName, primaryPart: { ...primary, partName, evidence: [clue] },
      visibleObservations: [], evidence: [clue], whatItDoes: partName,
    });
    expect(result).toMatchObject({
      partName: "Unidentified car part", scanCategory: "unknown", needsBetterPhoto: true,
      confidence: "low", isSafetyCritical: true, safetyTriage: "needs_professional",
    });
    expect(result.visibleObservations[0]).toMatch(/connection|shaft|route/i);
    expect(result.nextAction).toMatch(/qualified mechanic/);
    expect(JSON.stringify(result).toLowerCase()).not.toContain(partName.toLowerCase());
  });

  it("requires evidence even when the primary repeats only a generic description", async () => {
    const result = await identify({
      ...scan, partName: "Brake fluid reservoir", primaryPart: { ...primary, partName: "Reservoir" },
    });
    expect(result.partName).toBe("Unidentified car part");
    expect(result.isSafetyCritical).toBe(true);
  });

  it.each([
    ["Steering idler arm", "The frame-mounted pivot arm supports the center link at its free end."],
    ["Steering relay rod", "The selected rod extends from the Pitman arm to the idler arm."],
    ["Steering center link", "The outlined center link connects the Pitman arm with the idler arm."],
    ["Center link", "The selected bar spans between the idler arm and the Pitman arm."],
    ["Brake fluid reservoir", "The reservoir is seated directly on the brake master cylinder beside the booster."],
    ["Clutch fluid reservoir", "The feed hose leads to the clutch master cylinder."],
    ["Steering box", "Input shaft from the steering column and a pitman arm on the output shaft."],
    ["Steering gearbox", "The steering shaft connects directly to the housing."],
    ["Clutch fluid reservoir", "A hose runs directly to the clutch master cylinder."],
  ])("keeps the suggested %s when its connections are described", async (partName, clue) => {
    const result = await identify({
      ...scan, partName, primaryPart: { ...primary, partName, evidence: [clue] },
      visibleObservations: [], evidence: [clue],
    });
    expect(result.partName).toBe(partName);
    expect(result.isSafetyCritical).toBe(true);
  });

  it.each([
    ["Strut assembly", "A coil spring surrounds a damper. A bracket holds a wire.", "lower mount"],
    ["Suspension strut assembly", "A spring and damper body with a routing bracket are visible.", "lower mount"],
    ["Front left MacPherson strut assembly", "A wide spring seat wraps around a metal tube.", "lower mount"],
    ["Strut assembly", "The visible brake caliper bracket bolts to the steering knuckle.", "lower mount"],
    ["MacPherson strut", "The selected lower bracket is bolted to the steering knuckle.", "lower mount"],
    ["MacPherson strut", "The selected tube has a spring seat. A nearby bracket bolts to the steering knuckle.", "lower mount"],
    ["Suspension strut", "A strut normally attaches to a knuckle.", "lower mount"],
    ["Suspension strut", "Show the selected bracket bolted to the knuckle.", "lower mount"],
    ["Suspension strut", "The photo does not show the strut clamped into the wheel knuckle.", "lower mount"],
    ["Constant velocity axle assembly", "The detail shows a flexible boot on a splined shaft with a threaded end.", "both ends"],
    ["CV axle", "A shaft with a joint on each end transmits torque.", "both ends"],
    ["CV axle", "The selected boot covers the shaft between two CV joint housings.", "both ends"],
    ["Right rear CV axle assembly", "One boot and part of a shaft are visible.", "both ends"],
    ["CV axle shaft assembly", "A boot covers one joint, with a splined end and a retaining nut.", "both ends"],
    ["Left constant velocity (CV) axle shaft assembly", "A threaded end extends from the boot.", "both ends"],
    ["CV halfshaft", "The boot has two metal bands.", "both ends"],
    ["CV axle", "Only the inner end of the shaft with inner and outer joints is visible.", "both ends"],
    ["Half shaft", "The marked shaft has one visible joint. The nearby shaft has two joints.", "both ends"],
    ["CV axle assembly", "The selected shaft may have inner and outer CV joints.", "both ends"],
  ])("withholds %s if the selection only establishes part of the assembly", async (partName, clue, missing) => {
    const result = await identify({
      ...scan, partName, primaryPart: { ...primary, partName, evidence: [clue] },
      visibleObservations: [clue], evidence: [clue], whatItDoes: partName,
    });
    expect(result).toMatchObject({
      partName: "Unidentified car part", confidence: "low", needsBetterPhoto: true, safetyTriage: "needs_professional",
    });
    expect(result.visibleObservations[0]).toContain("existing photo");
    expect(result.visibleObservations[0]).toContain(missing);
    expect(result.nextAction).toMatch(/qualified mechanic/);
    expect(JSON.stringify(result).toLowerCase()).not.toContain(partName.toLowerCase());
  });

  it.each([
    ["Strut assembly", "The selected strut’s lower clevis is bolted to the steering knuckle."],
    ["Suspension strut", "The selected strut bracket bolts to the steering knuckle."],
    ["MacPherson strut", "The photo shows the strut tube clamped into the knuckle."],
    ["CV axle", "The outlined shaft has a joint at each end."],
    ["Half shaft", "The image shows the shaft between two CV joint housings."],
    ["CV axle assembly", "Both CV joints are visible at opposite ends of the selected shaft."],
    ["Constant velocity axle assembly", "The shaft with inner and outer joints is visible."],
    ["CV joint", "The close-up shows a splined stub on the metal housing."],
    ["CV axle shaft carrier bearing bracket", "A mounting flange surrounds a circular bore."],
    ["CV boot", "Flexible bellows with a band clamp."],
    ["Strut mount", "The central sleeve is surrounded by three studs."],
    ["Shock absorber", "The tube has a mounting eye at the base."],
  ])("keeps a supported assembly or narrower component (%s)", async (partName, clue) => {
    const result = await identify({
      ...scan, partName, primaryPart: { ...primary, partName, evidence: [clue] },
      visibleObservations: [clue], evidence: [clue],
    });
    expect(result.partName).toBe(partName);
  });

  it("keeps badge lettering separate from confirmation of the vehicle engine", async () => {
    const badge = "The central badge features the Lincoln star logo above V8 lettering";
    const claim = badge + ", confirming the engine configuration and brand.";
    const result = await identify({
      ...scan, partName: "Engine cover", primaryPart: { ...primary, partName: "Engine cover", evidence: [claim] },
      visibleObservations: [claim], evidence: [claim], whatItDoes: "The badge confirms it is a V8 engine.",
    });
    expect(result.evidence[0]).toContain(badge);
    expect(result.primaryPart?.evidence[0]).toContain(badge);
    expect(JSON.stringify(result)).not.toMatch(/confirming the engine|confirms it is a V8/i);
  });

  it.each([true, false])("filters unsupported fitment from the summary and evidence, selected=%s", async selected => {
    const guarantee = "This is a guaranteed exact fit for your Civic.";
    const promise = "Confirmed compatible with your Civic.";
    const role = "It fits over the filler neck.";
    const result = await identify({
      ...scan, whatItDoes: role + " " + guarantee,
      visibleObservations: [promise, cue], evidence: [cue + " " + guarantee],
      primaryPart: { ...primary, evidence: [cue, promise] },
      evidenceRegions: [{ label: "Rim", observation: promise, regionLabel: "Top" }],
      candidateMatches: [{ partName: "Oil cap", confidence: "low", scanCategory: "engine", reason: guarantee }],
      conditionAssessment: { ...assessment, observations: [{ id: "rim", photoIds: ["original"], text: cue + " " + promise }] },
    }, selected ? { photos, selectedPart } : { photos: photos.slice(0, 1) });
    expect(result.partName).toBe("Radiator cap");
    expect(result.whatItDoes).toContain(role);
    expect(result.visibleObservations).toContain(cue);
    expect(result.evidence).toContain(cue);
    expect(result.primaryPart?.evidence).toContain(cue);
    expect(JSON.stringify(result)).not.toMatch(/guaranteed exact fit|confirmed compatible/i);
  });

  it("keeps an explicit fitment limit and a safety warning even if an unsupported assertion is removed", async () => {
    const limit = "I cannot confirm that it fits your car.";
    const result = await identify({
      ...scan, concerns: [limit, "This fits your vehicle but the brake is damaged."],
      isSafetyCritical: true, safetyTriage: "needs_professional",
    });
    expect(result.isSafetyCritical).toBe(true);
    expect(result.nextAction).toMatch(/qualified mechanic/i);
    expect(result.concerns).toContain(limit);
    expect(result.concerns).toContain("the brake is damaged.");
    expect(JSON.stringify(result)).not.toContain("This fits your vehicle");
  });

  it.each([
    ["Spark plug shell ring", "Inspect threads directly if re-installation is planned."],
    ["Headlamp unit", "Verify proper headlamp alignment and beam output during nighttime operation."],
    ["Unknown connector", "Photograph the threads after reinstalling."],
    ["Unknown connector", "Show the bracket edge. Start the car."],
  ])("uses a passive view for %s instead of operating instructions: %s", async (title, request) => {
    const result = await identify({ ...scan, partName: title, primaryPart: { ...primary, partName: title },
      nextAction: request, requiredNextEvidence: [request],
    });
    expect(result.nextAction).toMatch(/show|photo/i);
    expect(result.nextAction).not.toBe(request);
    expect(result.requiredNextEvidence).toEqual([result.nextAction]);
  });

  it.each(["request", "purpose", "second"])("keeps operating instructions out of a selected follow-up %s", async field => {
    const instruction = "Turn the wheel and check the beam.";
    const request = "Photograph the mounting bracket from the side.";
    const result = await identify({
      ...scan, partName: "Unknown housing", primaryPart: undefined, nextAction: request,
      requiredNextEvidence: field === "second" ? [request, instruction] : [request],
      conditionAssessment: { ...assessment, nextEvidence: {
        kind: "photo", request: field === "request" ? instruction : request,
        purpose: field === "purpose" ? instruction : "Show the bracket edge.",
      } },
    });
    expect(JSON.stringify(result)).not.toContain(instruction);
    expect(result.conditionAssessment?.nextEvidence?.request).toBe(result.nextAction);
    expect(result.requiredNextEvidence).toEqual([result.nextAction]);
  });

  it("preserves a passive view of a specific detail when the part has no guide", async () => {
    const request = "Photograph the mounting bracket from the side.";
    const result = await identify({ ...scan, partName: "Unknown housing", primaryPart: undefined, nextAction: request });
    expect(result.nextAction).toBe(request);
  });

  it.each([
    ["Alternator", "A/C compressor"],
    ["Grille", "Front bumper"],
    ["Headlamp", "Fog light"],
    ["Deep Spec Alternator", "AC compressor"],
  ])("withholds a confident title when the primary family disagrees: %s and %s", async (title, ranked) => {
    const result = await identify({
      ...scan, partName: title, primaryPart: { ...primary, partName: ranked },
      whatItDoes: "Provides air conditioning.", candidateParts: [{ ...primary, partName: ranked }],
      visibleObservations: ["A compressor fills the selection."],
      candidateMatches: [{ partName: title, confidence: "high", scanCategory: "engine", reason: "A housing." }],
      requiredNextEvidence: ["Show the compressor line."],
      conditionAssessment: {
        ...assessment,
        nextEvidence: { kind: "photo", request: "Show the compressor line.", purpose: "Check compressor routing." },
      },
    });
    expect(result).toMatchObject({
      partName: "Unidentified car part", primaryPart: { partName: "Unidentified car part", confidence: "low" },
      confidence: "low", needsBetterPhoto: true, confirmationNeed: "one_more_angle", candidateMatches: [],
    });
    expect(result.confidenceScore).toBeUndefined();
    expect(result.confidenceRange).toBeUndefined();
    expect(result.candidateParts?.map(part => part.partName)).toEqual(["Unidentified car part"]);
    expect(result.whatItDoes).toMatch(/disagree|conflict/);
    expect(result.visibleObservations).not.toContain("A compressor fills the selection.");
    expect(result.nextAction).toMatch(/selected area/i);
    expect(result.requiredNextEvidence).toEqual([result.nextAction]);
    expect(result.conditionAssessment?.nextEvidence?.request).toBe(result.nextAction);
    expect(result.conditionAssessment?.nextEvidence?.purpose).not.toContain("compressor");
  });

  it("applies the same conflict check to a loosely formatted conflicting selected result", async () => {
    const result = await identify({ partName: "Alternator", primaryPart: { ...primary, partName: "A/C compressor" } });
    expect(result.partName).toBe("Unidentified car part");
    expect(result.primaryPart?.partName).toBe(result.partName);
    expect(result.confidence).toBe("low");
  });

  it("keeps professional guidance for conflicting identity fields with different safety categories", async () => {
    const result = await identify({
      ...scan, partName: "Wheel", scanCategory: "body",
      primaryPart: { ...primary, partName: "Brake caliper", scanCategory: "brakes" },
      conditionAssessment: { ...assessment,
        nextEvidence: { kind: "photo", request: "Show the bolt.", purpose: "Check visibility." } },
    });
    expect(result.partName).toBe("Unidentified car part");
    expect(result.isSafetyCritical).toBe(true);
    expect(result.nextAction).toMatch(/qualified mechanic/);
    expect(result.requiredNextEvidence).toEqual([result.nextAction]);
    expect(result.conditionAssessment?.nextEvidence).toMatchObject({ kind: "professional_inspection", request: result.nextAction });
  });

  it("retains a label request on a conflicting selected result with an unsupported number", async () => {
    const result = await identify({ ...scan, partName: "Alternator ALT-789", primaryPart: { ...primary, partName: "A/C compressor" } });
    expect(result.partName).toBe("Unidentified car part");
    expect(result.nextAction).toMatch(/label/i);
    expect(result.requiredNextEvidence).toEqual([result.nextAction]);
    expect(JSON.stringify(result)).not.toContain("ALT-789");
  });

  it("keeps matching aliases despite a different ranked alternative or scene object", async () => {
    const result = await identify({
      ...scan, partName: "Tire", primaryPart: { ...primary, partName: "Front tyre" },
      candidateMatches: [{ partName: "Wheel", confidence: "low", scanCategory: "body", reason: "It borders the sidewall." }],
      sceneObjects: [{ name: "Wheel", category: "body", primary: true, focusBox: { ...rectangle, confidence: .8 } }],
    });
    expect(result.partName).toBe("Tire");
    expect(result.primaryPart?.partName).toBe("Front tyre");
    expect(result.confidenceScore).toBe(98);
  });

  it("leaves different hypothesis fields alone in an ordinary scan", async () => {
    const result = await identify({ ...scan, partName: "Alternator", primaryPart: { ...primary, partName: "A/C compressor" } }, { photos });
    expect(result.partName).toBe("Alternator");
    expect(result.primaryPart?.partName).toBe("A/C compressor");
  });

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
    const main = { ...primary, partName: name, scanCategory: "brakes",
      evidence: ["The tank sits on the brake master cylinder."] };
    const result = await identify({ ...scan, partName: name, scanCategory: "brakes", primaryPart: main, candidateParts: [main] });
    expect(result.partName).toBe("Brake fluid reservoir");
    expect(result.primaryPart?.partName).toBe(result.partName);
    expect(result.isSafetyCritical).toBe(true);
    expect(JSON.stringify(result)).not.toContain("DOT 4");
  });

  it("does not use a guessed grade as evidence of a particular fluid circuit", async () => {
    const name = "Brake fluid reservoir (DOT 4)";
    const main = { ...primary, partName: name, scanCategory: "brakes" };
    const result = await identify({ ...scan, partName: name, scanCategory: "brakes", primaryPart: main, candidateParts: [main] });
    expect(result.partName).toBe("Unidentified car part");
    expect(result.isSafetyCritical).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/brake fluid|DOT 4/i);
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

  it.each([
    ["High voltage connector", "Insulation is split beside the terminal."],
    ["Traction battery pack", "The pack housing has an impact dent."],
    ["EV charge port", "There is melted plastic around the charging contacts."],
    ["Charging inlet", "Cracked contact housing on the vehicle charging inlet."],
    ["Electric vehicle charging cable", "The cable insulation is torn."],
    ["HV cable", "The orange jacket has a split."],
    ["EV battery module", "The housing appears bent."],
    ["Charging plug", "Two contacts appear distorted."],
    ["HV service disconnect", "A corner of the orange plug appears broken."],
  ])("keeps a professional warning for the selected %s", async (partName, clue) => {
    const result = await identify({
      ...scan, primaryPart: undefined, partName, scanCategory: "electrical", whatItDoes: "Carries power.",
      evidence: [clue], visibleObservations: [clue], isSafetyCritical: true, safetyTriage: "needs_professional",
      nextAction: "Show the connector.",
    });
    expect(result).toMatchObject({ isSafetyCritical: true, safetyTriage: "needs_professional" });
    expect(result.nextAction).toMatch(/qualified mechanic/);
    expect(result.requiredNextEvidence).toEqual([result.nextAction]);
  });

  it.each(["USB charging port", "Charge port door", "Charge port button", "High voltage warning decal"])("keeps an ordinary %s distinct from high-voltage hardware", async partName => {
    const result = await identify({
      ...scan, primaryPart: undefined, partName, scanCategory: "electrical", whatItDoes: "A trim detail.",
      isSafetyCritical: true, safetyTriage: "needs_professional",
    });
    expect(result).toMatchObject({ isSafetyCritical: false, safetyTriage: "can_help" });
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
