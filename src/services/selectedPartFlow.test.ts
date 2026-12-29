import { readFileSync } from "node:fs";
import { COMPARE_QUESTION } from "../lib/markingQuestion";
import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { createIdentifyResponse } from "../../server/identify.shared";
import { createChatResponse } from "../../server/chat.shared";
import { setActiveAccount } from "../lib/accountScope";
import { identifyCapturedFrame, sendFollowUpDetails } from "./aiService";
import { appendChatMessages, createChatMessage, createLookup, getLookup, updateLookupVisualSelection } from "./storage";
import { analyzeScenePart } from "./scenePart";
import * as aiService from "./aiService";
import * as focusCrop from "../lib/focusCrop";
import type { IdentificationResult, IsolatedObject } from "../types";

const fixtureResult: IdentificationResult = {
  partName: "Alternator", confidence: "medium", scanCategory: "electrical", candidateMatches: [],
  whatItDoes: "Charges the battery.", visibleObservations: ["Vented housing is visible."], evidenceRegions: [], concerns: [],
  safetyTriage: "can_help", isSafetyCritical: false, nextAction: "Photograph the alternator label straight on.",
  needsBetterPhoto: true, evidence: ["Vented housing and pulley."], sourceLinks: [],
};

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

function sceneFixture() {
  vi.stubEnv("VITE_ENABLE_CLOUD_SYNC", "false");
  localStorage.clear();
  setActiveAccount("scene-fixture");
  const frame = { imageBase64: "data:image/jpeg;base64,YWJj", capturedAt: "2026-11-16T00:00:00.000Z" };
  const object: IsolatedObject = { name: "Updated area", primary: true, category: "unknown", focusMode: "crop",
    isolatedImageBase64: "", focusBox: { x: 0.2, y: 0.3, width: 0.2, height: 0.3, confidence: 0 } };
  const identify = vi.spyOn(aiService, "identifyCapturedFrame").mockResolvedValue(fixtureResult);
  const crop = vi.spyOn(focusCrop, "createFocusedScanCrop").mockResolvedValue("data:image/jpeg;base64,Y3JvcA==");
  const open = (current = () => true) => analyzeScenePart({ frame }, object, current, "parent");
  return { open, object, identify, crop, frame };
}

it("does not replay an edited child as the answer for the original area or silently use another scan", async () => {
  const { open, object, identify } = sceneFixture();
  const child = (await open())!;
  const stored = createLookup(child.scanState, child.reservedId);
  expect(stored.ok).toBe(true);
  expect((await open())?.lookupId).toBe(child.reservedId);
  const moved = { ...object.focusBox, x: 0.7 };
  expect(updateLookupVisualSelection(child.reservedId, moved, null, stored.value).ok).toBe(true);
  await expect(open()).rejects.toThrow(/area changed.*Saved scans/);
  expect(getLookup(child.reservedId)?.selectedPart?.rectangle.x).toBe(0.7);
  expect(identify).toHaveBeenCalledTimes(1);
});

it("shares an unfinished request after leaving and reopening the same area, without navigating the stale view", async () => {
  const { open, identify, crop } = sceneFixture();
  let finish!: (result: IdentificationResult) => void;
  identify.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  let current = true;
  const first = open(() => current);
  await vi.waitFor(() => expect(identify).toHaveBeenCalledOnce());
  current = false;
  const returned = open();
  await vi.waitFor(() => expect(crop).toHaveBeenCalledTimes(2));
  finish(fixtureResult);
  expect(await first).toBeNull();
  expect((await returned)?.result.partName).toBe("Alternator");
  expect(identify).toHaveBeenCalledTimes(1);
});

it("does not share an unfinished request across account changes", async () => {
  const { open, identify } = sceneFixture();
  let release!: (result: IdentificationResult) => void;
  identify.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
  const first = open();
  await vi.waitFor(() => expect(identify).toHaveBeenCalledOnce());
  setActiveAccount("other-scene-fixture");
  const second = open();
  await vi.waitFor(() => expect(identify).toHaveBeenCalledTimes(2));
  release({ ...fixtureResult, partName: "Private first result" });
  expect(await first).toBeNull();
  expect((await second)?.result.partName).toBe("Alternator");
});

it("keeps a conflicting pedal identification out of the saved title, training label and follow-up", async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "");
  vi.stubEnv("VITE_ENABLE_CLOUD_SYNC", "false");
  localStorage.clear();
  setActiveAccount("pedal-check");
  const frame = { imageBase64: "data:image/jpeg;base64,YWJj", capturedAt: "2026-11-16T00:00:00.000Z" };
  const photos = [{ ...frame, id: "original", label: "overview" as const }];
  const selectedPart = { photoId: "original", rectangle: { x: .2, y: .2, width: .3, height: .3 } };
  const output = { ...fixtureResult, partName: "Accelerator pedal", scanCategory: "unknown",
    evidence: ["Right of the brake pedal."], whatItDoes: "Accelerator pedal.",
    sceneObjects: [{ name: "Brake pedal", category: "brakes", rectangle: selectedPart.rectangle, primary: false }],
  };
  const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(output) }] } }],
  }));
  const response = await createIdentifyResponse({ photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
  if (response.status !== 200) throw new Error(response.body.error.code);
  const saved = createLookup({ frame, photos, selectedPart, result: response.body.result });
  expect(saved.ok).toBe(true);
  const reopened = getLookup(saved.value.id)!;
  expect(reopened.result?.partName).toBe("Unidentified car part");
  expect(JSON.stringify(reopened)).not.toMatch(/accelerator|brake pedal/i);
  spy.mockImplementationOnce(async (_url, options) => {
    const body = JSON.parse(String(options?.body));
    expect(body.savedSafetyCritical).toBe(true);
    expect(body.userMessage).not.toMatch(/accelerator|brake pedal/i);
    const reply = await createChatResponse(body, { DEEPSPEC_ENABLE_CHAT: "true" });
    return Response.json(reply.body, { status: reply.status });
  });
  const reply = await sendFollowUpDetails(reopened, "What does it do?");
  expect(reply.message).toMatch(/qualified mechanic/);
  expect(spy).toHaveBeenCalledTimes(2);
});

it("locally carries the fixture selection through a saved/reopened scan and both actual provider request builders", async () => {
  // This is request verification with a permitted generated fixture, not model-quality evidence.
  vi.stubEnv("VITE_SUPABASE_URL", "");
  vi.stubEnv("VITE_ENABLE_CLOUD_SYNC", "false");
  localStorage.clear();
  setActiveAccount("selected-flow-fixture");
  const bytes = readFileSync("public/test-fixtures/engine-scan-test.jpg");
  const frame = { imageBase64: `data:image/jpeg;base64,${bytes.toString("base64")}`, capturedAt: "2026-11-16T00:00:00.000Z" };
  const photos = [{ ...frame, id: "fixture-original", label: "overview" as const }];
  const selectedPart = { photoId: "fixture-original", rectangle: { x: 0.22, y: 0.65, width: 0.2, height: 0.19 } };
  const providerRequests: Array<{ contents: Array<{ parts: Array<{ text?: string; inline_data?: { data: string }; inlineData?: { data: string } }> }> }> = [];
  let identifying = false;
  const env = { GEMINI_API_KEY: "fixture-key", DEEPSPEC_ENABLE_CHAT: "true" };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
    const body = JSON.parse(String(options?.body));
    if (url === "/api/identify") {
      identifying = true;
      try {
        const response = await createIdentifyResponse(body, env);
        return new Response(JSON.stringify(response.body), { status: response.status });
      } finally { identifying = false; }
    }
    if (url === "/api/chat") {
      const response = await createChatResponse(body, env);
      return new Response(JSON.stringify(response.body), { status: response.status });
    }
    if (!String(url).startsWith("https://generativelanguage.googleapis.com/")) throw new Error("Unexpected external request in local fixture check");
    providerRequests.push(body);
    return new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: identifying ? JSON.stringify(fixtureResult) : "Fixture reply only; no live model consulted." }] } }] }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
  });
  const result = await identifyCapturedFrame(frame, undefined, undefined, { photos, selectedPart });
  const saved = createLookup({ frame, photos, selectedPart, result });
  expect(saved.ok).toBe(true);
  const crop = vi.spyOn(focusCrop, "createFocusedScanCrop").mockResolvedValue("data:image/jpeg;base64,ZGV0YWls");
  for (const question of ["What part is this?", "Can you tell its part number?"]) {
    const reopened = getLookup(saved.value.id)!;
    expect(reopened.selectedPart).toEqual(selectedPart);
    const answer = await sendFollowUpDetails(reopened, question);
    expect(appendChatMessages(reopened.id, [createChatMessage("user", question), createChatMessage("assistant", answer.message)]).ok).toBe(true);
  }
  expect(providerRequests).toHaveLength(3);
  for (const request of providerRequests.slice(0, 2)) {
    const parts = request.contents[0].parts;
    expect(parts.map((part) => part.text ?? "").join("\n")).toContain(`Selected part reference: ${JSON.stringify(selectedPart)}`);
    const image = parts.find((part) => part.inline_data || part.inlineData)!;
    const submitted = Buffer.from((image.inline_data ?? image.inlineData)!.data, "base64");
    expect(createHash("sha256").update(submitted).digest("hex")).toBe(createHash("sha256").update(bytes).digest("hex"));
  }
  expect(providerRequests[1].contents[0].parts[0].text).toContain("User question: What part is this?");
  expect(crop).toHaveBeenCalledExactlyOnceWith(frame.imageBase64, selectedPart.rectangle, "selection");
  const literal = providerRequests[2].contents[0].parts;
  expect(literal[0].text).toContain("Can you tell its part number?");
  expect(literal.filter(part => part.inline_data ?? part.inlineData).map(part => (part.inline_data ?? part.inlineData)!.data)).toEqual(["ZGV0YWls"]);
  expect(JSON.stringify(literal)).not.toMatch(/vented housing|alternator|What part is this/i);
  expect(getLookup(saved.value.id)?.chatHistory).toHaveLength(4);
  const question = COMPARE_QUESTION;
  await sendFollowUpDetails(getLookup(saved.value.id)!, question);
  const comparison = providerRequests[3].contents[0].parts;
  const clues = comparison.map(part => part.text ?? "").join("\n");
  expect(clues).toContain(question);
  expect(clues).toContain("copper windings");
  expect(clues).toContain("paired refrigerant lines");
  expect(clues).toContain("steering fluid reservoir connection");
  expect(clues).not.toMatch(/Can you tell its part number|Fixture reply only/);
  expect(comparison.map(part => (part.inlineData ?? part.inline_data)?.data).filter(Boolean))
    .toEqual([bytes.toString("base64"), "ZGV0YWls"]);
});

it.each(["four", "old detail", "camera", "single"])("prepares a fresh selection for a marking question with %s and excludes the saved guess", async mode => {
  vi.stubEnv("VITE_SUPABASE_URL", "");
  const { frame, crop } = sceneFixture();
  const original = { ...frame, id: "selected-detail", label: "overview" as const };
  const detail = { ...original, id: "earlier", label: "close_up" as const, imageBase64: "data:image/jpeg;base64,b2xk" };
  const photos = mode === "four" ? [original, ...[1, 2, 3].map(i => ({ ...detail, id: "view-" + i }))]
    : mode === "single" ? undefined : [original, detail];
  const rectangle = { x: .61, y: .2, width: .12, height: .17 };
  const selectedPart = { photoId: photos ? original.id : "photo-1", rectangle,
    ...(mode === "old detail" ? { previousCropPhotoId: detail.id, correctedAt: "2026-11-17T00:00:00Z" } : {}),
    ...(mode === "camera" ? { cropPhotoId: detail.id } : {}),
  };
  const saved = createLookup({ frame, photos, selectedPart, result: { ...fixtureResult, isSafetyCritical: true } });
  expect(saved.ok).toBe(true);
  const lookup = { ...saved.value, chatHistory: [createChatMessage("assistant", "Earlier reading OLD-123")] };
  const before = JSON.stringify(lookup);
  const request = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ message: "No text is readable." }));
  const question = "Read the selected marking.";
  await sendFollowUpDetails(lookup, question);
  expect(crop).toHaveBeenCalledExactlyOnceWith(frame.imageBase64, rectangle, "selection");
  expect(request).toHaveBeenCalledTimes(1);
  const body = JSON.parse(String(request.mock.calls[0][1]?.body));
  expect(body).toMatchObject({
    currentQuestion: question, savedIdentityScope: "none", savedSafetyCritical: true, photoRelationship: "unknown",
    selectedPart: { photoId: selectedPart.photoId, rectangle, cropPhotoId: body.photos[1].id },
  });
  expect(body.photos).toHaveLength(2);
  expect(body.photos[0].id).not.toBe(body.photos[1].id);
  expect(body.photos.map((photo: { imageBase64: string }) => photo.imageBase64)).toEqual([frame.imageBase64, "data:image/jpeg;base64,Y3JvcA=="]);
  expect(JSON.stringify(body)).not.toMatch(/alternator|OLD-123|previousCropPhotoId|correctedAt|earlier|vehicleContext|conditionAssessment|photoReview|research/i);
  expect(JSON.stringify(lookup)).toEqual(before);
});

it("keeps other pictures, older answers and unscoped names out of a comparison", async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "");
  const { frame, crop } = sceneFixture();
  const original = { ...frame, id: "area", label: "overview" as const };
  const photos = [original, ...[1, 2, 3].map(i => ({
    ...frame, imageBase64: "data:image/jpeg;base64,b2xk", id: "extra-" + i, label: "other" as const,
  }))];
  const selectedPart = { photoId: original.id, rectangle: { x: .42, y: .12, width: .31, height: .25 } };
  const saved = createLookup({ frame, photos, selectedPart, result: fixtureResult });
  const lookup = { ...saved.value, chatHistory: [createChatMessage("assistant", "Previous guess OLD-123")] };
  const request = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ message: "The connector is hidden." }));
  const question = COMPARE_QUESTION;
  await sendFollowUpDetails(lookup, question);
  const body = JSON.parse(String(request.mock.calls[0][1]?.body));
  expect(body.savedIdentityScope).toBe("unrecorded");
  expect(body.photos.map((photo: { imageBase64: string }) => photo.imageBase64)).toEqual([frame.imageBase64, "data:image/jpeg;base64,Y3JvcA=="]);
  expect(body.selectedPart.cropPhotoId).toBe(body.photos[1].id);
  expect(JSON.stringify(body)).not.toMatch(/alternator|OLD-123|extra-|b2xk|photoReview|conditionAssessment/i);
  await expect(sendFollowUpDetails(lookup, question, { research: true })).rejects.toMatchObject({ code: "invalid_input" });
  expect(request).toHaveBeenCalledOnce();
  await sendFollowUpDetails(lookup, "Compare this to a pump.", { compareSelection: true });
  const edited = JSON.parse(String(request.mock.calls[1][1]?.body));
  expect(edited.currentQuestion).toBe("Compare this to a pump.");
  expect(edited.photos).toHaveLength(2);
  expect(edited.photos[1].imageBase64).toBe("data:image/jpeg;base64,Y3JvcA==");
  expect(JSON.stringify(edited)).not.toMatch(/alternator|OLD-123|extra-|b2xk|photoReview|conditionAssessment/i);
  crop.mockResolvedValue(null);
  await expect(sendFollowUpDetails(lookup, question)).rejects.toMatchObject({ code: "invalid_input", message: expect.stringMatching(/selected area/i) });
  expect(request).toHaveBeenCalledTimes(2);
});

it("rechecks a requested marking from fresh pixels instead of repeating a previous guess", async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "");
  const { frame, crop } = sceneFixture();
  const selectedPart = { photoId: "photo-1", rectangle: { x: .21, y: .16, width: .32, height: .18 } };
  const saved = createLookup({ frame, selectedPart, result: fixtureResult });
  const lookup = { ...saved.value, chatHistory: [
    createChatMessage("user", "What is the part number?"),
    createChatMessage("assistant", "Perhaps it is OLD-123."),
  ] };
  const fetchSpy = vi.spyOn(globalThis, "fetch")
    .mockImplementation(() => Promise.resolve(Response.json({ message: "No text is readable." })));
  await sendFollowUpDetails(lookup, "Could you repeat that?");
  const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
  expect(crop).toHaveBeenCalledExactlyOnceWith(frame.imageBase64, selectedPart.rectangle, "selection");
  expect(body.currentQuestion).toBe("Read the selected marking.");
  expect(body.photos[1].id).toBe(body.selectedPart.cropPhotoId);
  expect(JSON.stringify(body)).not.toMatch(/alternator|OLD-123|recent chat|part number/i);
  expect(lookup.chatHistory[1].content).toContain("OLD-123");

  const later = { ...lookup, chatHistory: [...lookup.chatHistory,
    createChatMessage("user", "What does this do?"), createChatMessage("assistant", "Charges a battery.")] };
  await sendFollowUpDetails(later, "Could you repeat that?");
  const ordinary = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
  expect(ordinary.currentQuestion).toBe("Could you repeat that?");
  expect(ordinary.userMessage).toContain("Charges a battery.");
  expect(crop).toHaveBeenCalledTimes(1);
});

it("stops before sending a marking question when the selected area cannot be prepared", async () => {
  const { frame, crop } = sceneFixture();
  crop.mockResolvedValue(null);
  const selectedPart = { photoId: "photo-1", rectangle: { x: .12, y: .26, width: .32, height: .09 } };
  const saved = createLookup({ frame, selectedPart, result: fixtureResult });
  const request = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ message: "Unexpected" }));
  await expect(sendFollowUpDetails(saved.value, "What text is visible?")).rejects.toMatchObject({ code: "invalid_input", message: expect.stringMatching(/close-up/i) });
  expect(request).not.toHaveBeenCalled();
});

it("keeps the earlier crop and answer locally but excludes them from corrected scans and follow-ups", async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "");
  vi.stubEnv("VITE_ENABLE_CLOUD_SYNC", "false");
  localStorage.clear();
  setActiveAccount("corrected-selection-fixture");
  const data = readFileSync("public/test-fixtures/engine-scan-test.jpg").toString("base64");
  const frame = { imageBase64: "data:image/jpeg;base64," + data, capturedAt: "2026-11-16T00:00:00.000Z" };
  const photos = [{ ...frame, id: "original", label: "overview" as const },
    { ...frame, imageBase64: "data:image/jpeg;base64,Y3JvcA==", id: "earlier", label: "close_up" as const }];
  const current = { photoId: "original", rectangle: { x: 0.62, y: 0.2, width: 0.15, height: 0.18 } };
  const correctedAt = "2026-11-17T00:00:00.000Z";
  const selectedPart = { ...current, previousCropPhotoId: "earlier", correctedAt };
  const requests: { userMessage: string; photos: {id: string}[]; selectedPart: unknown; savedIdentityScope?: string }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
    requests.push(JSON.parse(String(options?.body)));
    return Response.json(url === "/api/identify" ? { result: fixtureResult } : { message: "Checking the updated selection." });
  });
  const result = await identifyCapturedFrame(frame, undefined, undefined, { photos, selectedPart });
  const saved = createLookup({ frame, photos, selectedPart, result, analyzedAt: frame.capturedAt });
  expect(saved.ok).toBe(true);
  const reopened = getLookup(saved.value.id)!;
  expect(reopened.photos).toEqual(photos);
  expect(reopened.selectedPart).toEqual(selectedPart);
  expect(reopened.result?.partName).toBe("Alternator");
  await sendFollowUpDetails(reopened, "What is in the new area?");
  expect(requests).toHaveLength(2);
  for (const request of requests) {
    expect(request.photos.map(p => p.id)).toEqual(["original"]);
    expect(request.selectedPart).toEqual(current);
  }
  expect(requests[1].savedIdentityScope).toBe("none");
  expect(requests[1].userMessage).toContain("What is in the new area?");
  expect(requests[1].userMessage).not.toMatch(/alternator|vented housing/i);
  const history = [
    { ...createChatMessage("assistant", "Old part and old label"), timestamp: frame.capturedAt },
    { ...createChatMessage("assistant", "New area discussion"), timestamp: "2026-11-18T00:00:00.000Z" },
  ];
  await sendFollowUpDetails({ ...reopened, chatHistory: history, analyzedAt: "2026-11-19T00:00:00.000Z" }, "How does it work?");
  expect(requests[2].userMessage).toMatch(/vented housing/i);
  expect(requests[2].userMessage).toContain("New area discussion");
  expect(requests[2].userMessage).not.toContain("Old part and old label");
  expect(requests[2].photos.map(p => p.id)).toEqual(["original"]);

  const four = [photos[0], ...[1, 2, 3].map(i => ({ ...photos[0], id: "view-" + i }))];
  for (const group of [four, undefined]) {
    const photoId = group ? "original" : "photo-1";
    await sendFollowUpDetails({ ...reopened, photos: group, chatHistory: history, selectedPart: { ...current, photoId, correctedAt } }, "Is this the same?");
    const request = requests.at(-1)!;
    expect(request.selectedPart).toEqual({ ...current, photoId });
    expect(request.userMessage).toContain("New area discussion");
    expect(request.userMessage).not.toMatch(/alternator|vented housing|old part and old label/i);
    expect(request.savedIdentityScope).toBe("none");
    expect(request.photos?.length).toBe(group?.length);
  }
});
