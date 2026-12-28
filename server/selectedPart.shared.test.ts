import { afterEach, describe, expect, it, vi } from "vitest";
import { createIdentifyResponse } from "./identify.shared";
import { createChatResponse } from "./chat.shared";
import { confirmVehicleContextField } from "../src/lib/vehicleContext";

const imageBase64 = "data:image/png;base64,aGVsbG8=";
const photos = ["original", "another-original", "selected-crop"].map((id) => ({ id, label: "other", imageBase64 }));
const selectedPart = { photoId: "original", rectangle: { x: 0.15, y: 0.2, width: 0.4, height: 0.5 }, cropPhotoId: "selected-crop" };
const identification = {
  partName: "Alternator", confidence: "medium", scanCategory: "electrical", candidateMatches: [],
  whatItDoes: "Charges the battery.", visibleObservations: ["A vented housing and pulley are visible."],
  evidenceRegions: [], concerns: [], safetyTriage: "can_help", isSafetyCritical: false,
  nextAction: "Photograph the alternator label straight on.", needsBetterPhoto: true,
  evidence: ["Vented housing and pulley."], sourceLinks: [],
};
const providerAnswer = () => new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(identification) }] } }] }), { status: 200, headers: { "Content-Type": "application/json" } });

afterEach(() => vi.restoreAllMocks());

describe("selected-part provider transport", () => {
  it.each([["Ford", "F-150"], ["BMW", "330i"], ["Nissan", "370Z"]])(
    "recaps confirmed %s %s locally without treating the model as a marking", async (make, model) => {
      const spy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected provider"));
      let vehicleContext = confirmVehicleContextField({ year: "2018", make, model, notes: "private", vin: "1HGCM82633A004352" }, "make", true);
      vehicleContext = confirmVehicleContextField(vehicleContext, "model", true);
      const response = await createChatResponse({ userMessage: "Which vehicle did I confirm?", photos, selectedPart, vehicleContext }, {});
      expect(response).toMatchObject({ status: 200, body: { message: expect.stringContaining(make + " " + model) } });
      expect(JSON.stringify(response)).not.toMatch(/2018|1HGCM82633A004352|private|label|close.up/);
      expect(spy).not.toHaveBeenCalled();
    },
  );

  it("does not invent a vehicle recap from unconfirmed, edited or stale fields", async () => {
    const vehicleContext = confirmVehicleContextField({ make: "Ford", model: "F-150" }, "model", true);
    const response = await createChatResponse({
      userMessage: "What car did I confirm?", vehicleContext: { ...vehicleContext, model: "Fiesta" }, photos, selectedPart,
    }, {});
    expect(response).toMatchObject({ status: 200, body: { message: expect.stringMatching(/no .*confirmed/i) } });
    expect(JSON.stringify(response)).not.toMatch(/Ford|Fiesta|F-150/);
  });

  it("keeps an ordinary function or a fitment limit while removing unverified codes and fitment promises", async () => {
    const message = "The cap fits over the filler neck. Confirmed compatible with your Civic. Part number ABC-123. A photo cannot confirm fit.";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: message }] } }],
    }));
    const response = await createChatResponse({ userMessage: "How does it work?", photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    const reply = JSON.stringify(response.body);
    expect(reply).toContain("fits over the filler neck");
    expect(reply).toContain("cannot confirm fit");
    expect(reply).not.toMatch(/compatible with|ABC-123/);
  });

  it.each(["Part number ALT-492.", "This unit fits your vehicle."])("preserves readable lines around a filtered claim (%s)", async claim => {
    const message = "### Vehicle\n* 2006 Lincoln LS\n* Trim unknown\n\n" + claim + "\n\n### Visible features\n* Raised emblem\n* Plain black cover";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: message }] } }],
    }));
    const response = await createChatResponse({ userMessage: "What is visible?", photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    if (response.status !== 200) throw new Error("Missing chat answer");
    expect(response.body.message).toContain("### Vehicle\n* 2006 Lincoln LS\n* Trim unknown");
    expect(response.body.message).toContain("\n\n### Visible features\n* Raised emblem\n* Plain black cover");
    expect(response.body.message).not.toContain(claim);
  });

  it("keeps the port layout when an unsupported code appears in a parenthetical comparison", async () => {
    const message = "It is a charging port. The upper circular section (typical of a J1772 connector) sits above two large contacts.";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: message }] } }],
    }));
    const response = await createChatResponse({ userMessage: "Which component is selected?", photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
    expect(response).toMatchObject({ status: 200, body: {
      message: "It is a charging port. The upper circular section sits above two large contacts.",
    } });
  });

  it.each([
    ["V8 lettering is visible, confirming the engine configuration and brand.", "V8 lettering is visible", /confirming the engine/i],
    ["The badge confirms it is a V8 engine. Check the registration.", "Check the registration.", /confirms it/i],
    ["The badge does not confirm the engine type.", "does not confirm", /implies/i],
    ["You confirmed the engine type yourself.", "confirmed the engine type yourself", /implies/i],
    ["The port has two pins. It fits your car (part number J1772).", "two pins", /fits your car|J1772/i],
  ] as const)("keeps the observation or explicit limit in %s", async (message, kept, disallowed) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: message }] } }],
    }));
    const response = await createChatResponse({ userMessage: "Which component is selected?", photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    expect(JSON.stringify(response.body)).toContain(kept);
    expect(JSON.stringify(response.body)).not.toMatch(disallowed);
  });

  it("keeps the marking reader on one crop and displays only the literal lines", async () => {
    const lines = ["ENGINE OIL", "30A", "E2 43R-000981", "DO NOT OPEN HOT", "USE ONLY DOT 3"];
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(lines) }] } }],
    }));
    const response = await createChatResponse({
      userMessage: "Photo 1 says OLD-123.\nUser question: Read the selected marking.",
      currentQuestion: "Read the selected marking.", selectedPart,
      photos: photos.map(photo => photo.id === "selected-crop" ? { ...photo, imageBase64: "data:image/png;base64,Y3JvcA==" } : photo),
    }, { GEMINI_API_KEY: "test-key" });
    expect(spy).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(String(spy.mock.calls[0][1]?.body));
    expect(sent.generationConfig).toMatchObject({
      responseMimeType: "application/json", responseJsonSchema: { type: "array", items: { type: "string" } },
    });
    expect(sent.contents[0].parts.filter((part: { inlineData?: unknown }) => part.inlineData))
      .toEqual([{ inlineData: { mimeType: "image/png", data: "Y3JvcA==" } }]);
    expect(sent.system_instruction.parts[0].text).toContain("selected part");
    expect(sent.system_instruction.parts[0].text).toContain("ambiguous");
    expect(JSON.stringify(sent)).not.toMatch(/OLD-123|another-original/);
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    expect(response.body.message).toContain("Visible text · unverified");
    expect(response.body.message).toContain(lines.map(line => "`" + line + "`").join("\n"));
    expect(response.body.message).toContain("does not confirm fit");
    expect(response.body.message).not.toMatch(/clearly reads|orderable|regulation/);
  });

  it("does not mix other labels or instructions into the marking reader output", async () => {
    const lines = ["30A", "Adjacent part reads AB-123", "neighboring label: CR9EK", "Not legible", "I can’t read it",
      "Safe to drive", "OEM number is BAD-123", "Likely 99A", "Use a wrench", "30A"];
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(lines) }] } }],
    }));
    const response = await createChatResponse({ userMessage: "Read the selected marking.", photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    if (response.status === 200) expect(response.body.message.split("\n\n")[0]).toBe("Visible text · unverified\n`30A`");
  });

  it.each([[], ["Unreadable"], ["No visible text"], ["CR?EK"], ["Maybe AB-123"], ["Part number is ABC-123"], ["A`BC-123"]].map(lines => ({ lines })))(
    "asks for a better photo when the marking reader has no reliable line: $lines", async ({ lines }) => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(lines) }] } }],
      }));
      const response = await createChatResponse({ userMessage: "Read the selected marking.", photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
      expect(response).toMatchObject({ status: 200, body: { message: expect.stringContaining("straight-on close-up") } });
      if (response.status === 200) expect(response.body.message).not.toMatch(/123|EK|Visible text/);
    });

  it.each(["not JSON", '{"lines":["HOSE-123"]}', '[42]', '["label\\ntext"]', '["line\\u2028two"]', JSON.stringify(Array(20).fill("HOSE-123"))])(
    "rejects a malformed marking reader response before saving it: %s", async text => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }],
      }));
      const response = await createChatResponse({ userMessage: "Read the selected marking.", photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
      expect(response).toMatchObject({ status: 502, body: { error: { code: "invalid_response" } } });
    });

  it("does not use the marking reader without an actual crop", async () => {
    const message = "I cannot read the label.";
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: message }] } }],
    }));
    await expect(createChatResponse({ userMessage: "Read the selected marking.", photos, selectedPart: { ...selectedPart, cropPhotoId: undefined } },
      { GEMINI_API_KEY: "test-key" })).resolves.toMatchObject({ status: 200, body: { message } });
    expect(JSON.parse(String(spy.mock.calls[0][1]?.body)).generationConfig.responseJsonSchema).toBeUndefined();
  });

  it.each([
    ["What do the yellow markings mean?", "This cap has a yellow warning."],
    ["Which part covers the 100 mm opening?", "The air box covers a 100 mm opening."],
    ["Is this the 2023 model year?", "The 2023 model year is unconfirmed."],
    ["What is the fault code for a wiring problem?", "A diagnostic scan is needed to read trouble codes."],
    ["Which component has a label?", "The battery has a printed label."],
    ["What exact part is in the photo?", "It appears to be a starter motor."],
    ["Where can I find the part number?", "Check the existing view for a flat stamped pad."],
    ["How do I find the serial number?", "Look for a tag on a flat face in your photo."],
    ["What does that part number mean?", "A part number identifies a catalog entry."],
  ])("does not suppress an ordinary explanation or hide its context: %s", async (userMessage, message) => {
    const provider = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: message }] } }],
    }));
    await expect(createChatResponse({ userMessage, photos, selectedPart }, { GEMINI_API_KEY: "test-key" }))
      .resolves.toMatchObject({ status: 200, body: { message } });
    expect(String(provider.mock.calls[0][1]?.body)).toContain("another-original");
  });

  it.each(["30A", "12V", "CR9EK"])("never treats the visible literal %s as a verified OEM number", async value => {
    const line = "The selected part label clearly reads " + value + ".";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: line + " Its verified OEM part number is " + value + "." }] } }],
    }));
    const result = await createChatResponse({ userMessage: "Read the label.", photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
    expect(result).toMatchObject({ status: 200, body: { message: line } });
  });

  it("displays a multi-line transcription once without six repeated introductions", async () => {
    const values = ["TEMPERED GF", "DOT-36 AS2 M127", "43R-000981"];
    const message = values.map(value => "The selected part label clearly reads " + value + ".").join("\n");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: message }] } }],
    }));
    const response = await createChatResponse({ userMessage: "What does this label say?", photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    for (const value of values) expect(response.body.message).toContain(value);
    expect(response.body.message.match(/clearly reads/g)?.length ?? 0).toBeLessThan(2);
    expect(response.body.message).toContain("Visible text");
  });

  it.each(["12-volt", "12V", "12 V", "24-volt", "48V"])("keeps a battery clue with a %s rating and a fitment disclaimer", async voltage => {
    const message = "The " + voltage + " vehicle battery has a red terminal cover. Check the exact part number before ordering.";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: message }] } }],
    }));
    await expect(createChatResponse({
      userMessage: "Which component is in the selected region? Give one distinguishing visual clue.",
      photos, selectedPart,
    }, { GEMINI_API_KEY: "test-key" })).resolves.toMatchObject({ status: 200, body: { message } });
  });

  it.each(["gemini", "groq"])("limits a transcription request to the actual crop on %s", async provider => {
    const currentQuestion = "Read the selected marking. What text is visible?";
    const message = 'The selected part label clearly reads "CR9EK". This is a transcription only.';
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(provider === "gemini"
      ? { candidates: [{ finishReason: "STOP", content: { parts: [{ text: message }] } }] }
      : { choices: [{ finish_reason: "stop", message: { content: message } }] }));
    const withCrop = photos.map(photo => photo.id === "selected-crop"
      ? { ...photo, imageBase64: "data:image/png;base64,Y3JvcA==" } : photo);
    const response = await createChatResponse({
      userMessage: "Recent chat: A neighboring label says WRONG-123.\nUser question: " + currentQuestion,
      currentQuestion, photos: withCrop, selectedPart,
    }, provider === "gemini" ? { GEMINI_API_KEY: "test-key" } : { GROQ_API_KEY: "test-key" });
    expect(response).toMatchObject({ status: 200, body: { message } });
    const sent = String(spy.mock.calls[0][1]?.body);
    expect(sent).toContain(currentQuestion);
    expect(sent).toContain("Y3JvcA==");
    expect(sent).not.toMatch(/WRONG-123|aGVsbG8=|another-original/);
  });

  it.each([
    "The selected part label clearly reads '5 00 M-15' outside the crop.",
    "The marking on the adjacent part is CR9EK.",
    "The selected part label clearly reads ALT-456 in the overview only.",
    "The handle is marked 43R-000981.",
  ])("keeps the ordinary visible clue without the ungrounded marking: %s", async extra => {
    const clue = "The housing has a ribbed edge.";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: clue + " " + extra }] } }],
    }));
    const response = await createChatResponse({ userMessage: "What can you see?", photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
    expect(response).toMatchObject({ status: 200, body: { message: clue } });
  });

  it("keeps only the visible shape when ordinary chat volunteers a fluid specification", async () => {
    const clue = "The container is translucent with a dark cap.";
    const message = clue + " In the selected crop, the selected part label clearly reads DOT 4.";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: message }] } }],
    }));
    await expect(createChatResponse({ userMessage: "Why that part?", photos, selectedPart }, { GEMINI_API_KEY: "test-key" }))
      .resolves.toMatchObject({ status: 200, body: { message: clue } });
  });

  it("preserves a fuse rating without naming it as a part number", async () => {
    const message = 'The selected part label clearly reads "30A". This is a current rating.';
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: message }] } }],
    }));
    await expect(createChatResponse({
      userMessage: "What exact text or rating is visible? Do not infer a part number.",
      photos, selectedPart,
    }, { GEMINI_API_KEY: "test-key" })).resolves.toMatchObject({ status: 200, body: { message } });
  });

  it("blocks an exact identifier in a text-only answer to a marking question", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({}, { status: 429 }))
      .mockResolvedValue(Response.json({ choices: [{ finish_reason: "stop", message: { content: "The selected part label clearly reads CR9EK." } }] }));
    const result = await createChatResponse({ userMessage: "Read the stamp.", photos, selectedPart }, { GROQ_API_KEY: "test-key" });
    expect(result).toMatchObject({ status: 200, body: { message: expect.stringContaining("straight-on close-up") } });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("does not accept model-supported fitment with only a confirmed VIN and readable label", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
        ...identification,
        evidence: ["The selected part label reads ALT-456."],
        fitmentConfidence: "supported",
      }) }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    const vehicleContext = confirmVehicleContextField({ vin: "1HGCM82633A004352", year: "2003", buildDetails: "LX, 2WD" }, "vin", true);
    const response = await createIdentifyResponse({ photos, vehicleContext }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    expect(response.body.result.fitmentConfidence).toBe("needs_catalog_verification");
  });
  it.each(["backup", "compact"])("shows Gemini the selected crop first and keeps original coordinates on identify and %s fallback", async mode => {
    const group = [photos[0], photos[1], { ...photos[2], imageBase64: "data:image/png;base64,Y3JvcA==" },
      { id: "last", label: "overview", imageBase64: "data:image/png;base64,bGFzdA==" }];
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockImplementation(async () => providerAnswer());
    const response = await createIdentifyResponse({ photos: group, selectedPart, photoRelationship: "independent" }, {
      GEMINI_API_KEY: "test-key", ...(mode === "backup" ? { GEMINI_MODEL: "gemini-primary", GEMINI_FALLBACK_MODELS: "gemini-backup" } : {}),
    });
    expect(group.map(photo => photo.id)).toEqual(["original", "another-original", "selected-crop", "last"]);
    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    for (const [, options] of fetchSpy.mock.calls) {
      const sent = String(options?.body);
      expect(sent).toContain("Selected part reference:");
      expect(sent).toContain(JSON.stringify(selectedPart).replaceAll('"', '\\"'));
      expect(sent).toContain("not a new camera angle");
      expect(sent).toContain("Keep markings on the object that visibly bears them");
      expect(sent).toContain("box_2d=[200,150,700,550]");
      expect(sent).toContain("trace the marking to the selected object");
      const parts = JSON.parse(sent).contents[0].parts;
      expect(parts[0].text).toContain("Selected detail");
      expect(parts[0].text).toContain("center");
      expect(parts[0].text).toContain('Photo 3 metadata: {"id":"selected-crop"');
      expect(parts[1].inline_data.data).toBe("Y3JvcA==");
      expect(parts[2].text).toContain('Photo 1 metadata: {"id":"original"');
      expect(parts[2].text).toContain("Context for placement");
      expect(parts[3].inline_data.data).toBe("aGVsbG8=");
      expect(parts[4].text).toContain("another-original");
      expect(parts[6].text).toContain('Photo 4 metadata: {"id":"last"');
      expect(parts[7].inline_data.data).toBe("bGFzdA==");
      expect(sent).toContain("Use the detail crop to identify the part");
      expect(sent).toContain("The detail was shown before");
      expect(sent).not.toContain("The images are supplied in this order");
      expect(sent).not.toMatch(/\balternator\b/i);
      expect(sent).toContain("Consider every other original photo separately");
      expect(sent).toContain("sole exception to instructions separating independent or unknown photos");
      expect(sent).toContain("one straight-on close-up of that part's label");
      expect(sent.indexOf('\\"id\\":\\"original\\"')).toBeLessThan(sent.indexOf('\\"id\\":\\"another-original\\"'));
    }
  });

  it("keeps other close-ups after the original when no image was declared as the selected crop", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => providerAnswer());
    const response = await createIdentifyResponse({
      photos: [photos[0], { ...photos[1], label: "close_up" }],
      selectedPart: { photoId: "original", rectangle: selectedPart.rectangle },
    }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    const parts = JSON.parse(String(spy.mock.calls[0][1]?.body)).contents[0].parts;
    expect(parts[0].text).toContain('Photo 1 metadata: {"id":"original"');
    expect(parts[2].text).toContain("another-original");
    expect(JSON.stringify(parts)).not.toContain("Selected detail");
  });

  it.each([false, true])("keeps the selected reference outside bounded chat history (research=%s)", async (research) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockImplementation(async () => new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "The alternator number is unreadable." }] } }] }), { status: 200, headers: { "Content-Type": "application/json" } }));
    const response = await createChatResponse({ userMessage: "Q".repeat(3000), photos, selectedPart, research }, {
      GEMINI_API_KEY: "test-key", GEMINI_CHAT_MODEL: "gemini-primary", GEMINI_CHAT_FALLBACK_MODELS: "gemini-backup",
    });
    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    for (const [, options] of fetchSpy.mock.calls) {
      const sent = JSON.parse(String(options?.body));
      const prompt = sent.contents[0].parts[0].text;
      expect(prompt).toContain("Q".repeat(3000));
      expect(prompt).toContain(`Selected part reference: ${JSON.stringify(selectedPart)}`);
      expect(prompt).toContain("Identify and answer about the selected region");
      expect(prompt).toContain("trace the marking to the selected object");
      expect(sent.contents[0].parts[5].text).toContain("Selected detail");
      expect(prompt).not.toContain("The detail was shown before");
      expect(prompt).not.toMatch(/\balternator\b/i);
      expect(sent.system_instruction.parts[0].text).toContain("transcribe a clearly readable marking");
    }
  });

  it("abstains from an exact selected-part identifier when the answer provides no label or catalog evidence", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: "The part number is HOSE-123." }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));

    const response = await createChatResponse({
      userMessage: "Can you tell me the selected alternator's exact part number?",
      photos,
      selectedPart,
    }, { GEMINI_API_KEY: "test-key" });

    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    expect(response.body.message).not.toContain("HOSE-123");
    expect(response.body.message).toContain("can\u2019t verify an exact part or serial number");
    expect(response.body.message).toContain("straight-on close-up");
  });

  it.each(["box_2d=[200, 150, 700, 550]", "x: 0.150, y: 0.200"])("keeps an ordinary answer containing the selection coordinates (%s)", async (location) => {
    const message = "The engine cover at " + location + " has a raised badge. Its exact part number is unreadable.";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: message }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    const response = await createChatResponse({
      userMessage: "Which component is in the selected region? Give one distinguishing visual clue. No repair advice.",
      photos, selectedPart,
    }, { GEMINI_API_KEY: "test-key" });
    expect(response).toMatchObject({ status: 200, body: { message } });
  });

  it.each([
    "The selected alternator label is unreadable, but its part number is HOSE-123.",
    "The selected alternator is visible. The neighboring hose label clearly says HOSE-123, so the alternator part number is HOSE-123.",
    "The selected part label is clearly readable. The neighboring hose label says HOSE-123.",
    "The selected part label is not clearly readable, but the part number is HOSE-123.",
    "The selected part label clearly reads ALT-456. The part number is HOSE-123.",
    "The selected part label is clearly readable but the neighboring hose says HOSE-123.",
    "The selected part label clearly reads ALT-456, not HOSE-123.",
    "At box_2d=[200, 150, 700, 550] the part number is HOSE-123.",
  ])("does not return an unsupported neighboring or contradictory identifier: %s", async (message) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: message }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));

    const response = await createChatResponse({
      userMessage: "What is the selected alternator's exact part number?",
      photos,
      selectedPart,
    }, { GEMINI_API_KEY: "test-key" });

    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    expect(response.body.message).not.toContain("HOSE-123");
    expect(response.body.message).toContain("straight-on close-up");
  });

  it.each([
    "The clearly readable label on the selected part says DENSO 104210-1230; this is a literal transcription, not verified fitment.",
    "The selected part’s label clearly reads ALT-456. This is not verified fitment.",
    "I can\u2019t read the selected part\u2019s number. Please take a straight-on close-up of its label.",
  ])("keeps a selected-part identifier answer with explicit evidence or abstention: %s", async (message) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: message }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));

    const response = await createChatResponse({
      userMessage: "What is the exact part number on the selected component?",
      photos,
      selectedPart,
    }, { GEMINI_API_KEY: "test-key" });

    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    expect(response.body.message).toBe(message);
  });

  it("does not run unlocalized whole-photo OCR for a selected part", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => String(url).includes("api-inference.huggingface.co")
      ? new Response(JSON.stringify([{ generated_text: "HOSE-123" }]), { status: 200 })
      : providerAnswer());
    const response = await createIdentifyResponse({ photos, selectedPart, labelRescueTrigger: "too_blurry" }, {
      GEMINI_API_KEY: "test-key", HF_TOKEN: "test-token",
    });
    expect(response.status).toBe(200);
    expect(fetchSpy.mock.calls.some(([url]) => String(url).includes("api-inference.huggingface.co"))).toBe(false);
    expect(JSON.stringify(response.body)).not.toContain("HOSE-123");
  });

  it.each([
    {
      partName: "Alternator HOSE-123",
      evidence: ["The neighboring hose label says HOSE-123; the alternator label is unreadable."],
    },
    {
      partName: "Alternator ALT-987",
      evidence: ["A vented housing and pulley are visible."],
    },
    {
      partName: "Alternator ALT-987",
      primaryPartName: "Alternator HOSE-123",
      evidence: ["The selected part label is not clearly readable, but I think it says ALT-987."],
    },
    {
      partName: "Alternator ALT-456 / HOSE-123",
      evidence: ["In the selected crop, the selected part label clearly reads ALT-456; the neighboring hose says HOSE-123."],
    },
    {
      partName: "Alternator",
      primaryPartName: "Alternator HOSE-123",
      evidence: ["The neighboring hose label says HOSE-123; the alternator label is unreadable."],
    },
    {
      partName: "Alternator HOSE-123",
      evidence: ["In the selected crop, the selected part label clearly reads ALT-456; the neighboring hose label says HOSE-123."],
    },
  ])("does not promote an unsupported selected-part number into the primary identity: $partName", async (unsafe) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
        ...identification,
        ...unsafe,
        primaryPart: { partName: "primaryPartName" in unsafe ? unsafe.primaryPartName : unsafe.partName, confidence: "high", scanCategory: "electrical", evidence: unsafe.evidence },
        confidence: "high",
        fitmentConfidence: "supported",
        needsBetterPhoto: false,
      }) }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));

    const response = await createIdentifyResponse({ photos, selectedPart, userMessage: "Read the label." }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    expect(response.body.result.partName).toBe("Alternator");
    expect(response.body.result.primaryPart?.partName).toBe("Alternator");
    expect(response.body.result.evidence.join(" ")).not.toContain("HOSE-123");
    expect(response.body.result.needsBetterPhoto).toBe(true);
    expect(response.body.result.fitmentConfidence).toBe("needs_vehicle_context");
    expect(response.body.result.nextAction).toContain("close-up");
    expect(response.body.result.requiredNextEvidence).toEqual([response.body.result.nextAction]);
    if (unsafe.evidence[0].includes("ALT-456")) {
      expect(response.body.result.evidence.some((item) => item.includes("ALT-456"))).toBe(true);
    }
  });

  it("keeps unsupported numbers out of alternatives when the top answer is already generic", async () => {
    const candidate = { partName: "Starter motor STR-987", confidence: "low", scanCategory: "electrical" };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
        ...identification, needsBetterPhoto: false,
        candidateMatches: [{ ...candidate, reason: "Similar cylindrical shape." }],
        candidateParts: [{ ...candidate, evidence: ["A nearby label reads STR-987."] }],
      }) }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    const response = await createIdentifyResponse({ photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    expect(response.body.result.partName).toBe("Alternator");
    expect(response.body.result.needsBetterPhoto).toBe(false);
    expect(JSON.stringify(response.body.result)).not.toContain("STR-987");
  });

  it("does not accept an inferred number only in explanatory text and preserves visible measurements", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
        ...identification, needsBetterPhoto: false,
        evidence: ["The housing is vented. The likely part number is ALT-987."],
        visibleObservations: ["12V is printed on the casing."],
        whatItDoes: "The charging unit is sold under the OEM code ALT-987.",
        nextAction: "Order ALT-987.",
      }) }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    const response = await createIdentifyResponse({ photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    expect(response.body.result.evidence).toContain("The housing is vented.");
    expect(response.body.result.visibleObservations).toContain("12V is printed on the casing.");
    expect(response.body.result.nextAction).toContain("close-up");
    expect(JSON.stringify(response.body.result)).not.toContain("ALT-987");
  });

  it("replaces a conditional request to remove the engine cover with a view from above", async () => {
    const request = "A clear photo of the underside mounting points if removal is performed.";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
        ...identification, partName: "Engine cover", scanCategory: "engine", needsBetterPhoto: false,
        nextAction: request, requiredNextEvidence: [request],
      }) }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    const response = await createIdentifyResponse({ photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    expect(response.body.result.nextAction).toMatch(/panel edges/);
    expect(response.body.result.requiredNextEvidence).toEqual([response.body.result.nextAction]);
  });

  it("never displays a hands-on instruction labeled as a professional inspection", async () => {
    const request = "Perform a standard electrical charging system test with a multimeter or load tester.";
    const conditionAssessment = {
      version: 1, observations: [{ id: "housing", text: "Metal case.", photoIds: ["original"] }],
      possibleCauses: [], unknowns: ["Charging performance is unknown."],
      nextEvidence: { kind: "professional_inspection", request, purpose: "Test function." },
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
        ...identification, nextAction: request, requiredNextEvidence: [request], conditionAssessment,
      }) }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    const response = await createIdentifyResponse({ photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    const { result } = response.body;
    expect(result.nextAction).toContain("qualified mechanic");
    expect(result.conditionAssessment?.nextEvidence?.request).toBe(result.nextAction);
    expect(result.requiredNextEvidence).toEqual([result.nextAction]);
  });

  it.each([
    ["Alternator", "Electrical output test using a multimeter or load tester"],
    ["Engine Oil Dipstick Handle", "A photo of the pulled dipstick wiped and reinserted showing oil level markings"],
    ["Engine Oil Dipstick", "A straight-on photo of the extracted dipstick wiped clean and re-inserted"],
    ["Engine oil dipstick", "Lift the handle, clean the blade and check the fluid level."],
    ["Air intake hose", "A clear, well-lit photo of the underside and clamps of the air intake hose."],
    ["Unidentified component", "A shot of its underside after loosening both bolts."],
  ])("prevents a condition request from reintroducing a hands-on check for %s", async (partName, request) => {
    const conditionAssessment = {
      version: 1,
      observations: [{ id: "surface", text: "Housing is visible.", photoIds: ["original"] }],
      possibleCauses: [], unknowns: ["Function is unknown."],
      nextEvidence: { kind: "photo", request, purpose: "Check function.", photoIds: ["original"] },
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
        ...identification, partName, nextAction: request, requiredNextEvidence: [request], conditionAssessment,
      }) }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    const response = await createIdentifyResponse({ photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    const { result } = response.body;
    expect(result.nextAction).not.toBe(request);
    if (/dipstick/i.test(partName)) expect(result.nextAction).toContain("handle markings");
    expect(result.requiredNextEvidence).toEqual([result.nextAction]);
    expect(result.conditionAssessment?.nextEvidence).toMatchObject({ kind: "photo", request: result.nextAction });
  });

  it("keeps the selected-label close-up first when condition evidence asks for another photo", async () => {
    const labelRequest = "Take one straight-on close-up of the selected part's label with the text filling the frame and in focus.";
    const conditionRequest = "Photograph the mounting bracket from the side.";
    const conditionAssessment = {
      version: 2,
      observations: [{ id: "surface", text: "Discoloration is visible.", photoIds: ["original"], regionLabel: "mounting edge",
        areas: [{ photoId: "original", rectangle: { x: 0.2, y: 0.2, width: 0.2, height: 0.2 } }] }],
      possibleCauses: [{ text: "Corrosion is possible but unconfirmed.", observationIds: ["surface"] }],
      unknowns: ["The mounting point condition is unknown."],
      nextEvidence: { kind: "photo", request: conditionRequest, purpose: "Show the bracket edge.", photoIds: ["original"] },
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
        ...identification,
        partName: "Alternator ALT-987",
        evidence: ["A vented housing is visible; the selected label is unreadable."],
        conditionAssessment,
      }) }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));

    const response = await createIdentifyResponse({ photos, selectedPart }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    expect(response.body.result.partName).toBe("Alternator");
    expect(response.body.result.needsBetterPhoto).toBe(true);
    expect(response.body.result.nextAction).toBe(labelRequest);
    expect(response.body.result.requiredNextEvidence).toEqual([labelRequest, conditionRequest]);
    expect(response.body.result.conditionAssessment).toEqual(conditionAssessment);
  });

  it("retains a readable selected-label transcription as evidence without treating it as verified fitment", async () => {
    const provider = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
        ...identification,
        partName: "Alternator 104210-1230",
        evidence: ["In the selected crop, the clearly readable label on the selected part says 104210-1230."],
        needsBetterPhoto: false,
        fitmentConfidence: "needs_vehicle_context",
      }) }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));

    const response = await createIdentifyResponse({ photos, selectedPart, userMessage: "Read this label." }, { GEMINI_API_KEY: "test-key" });
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    expect(String(provider.mock.calls[0][1]?.body)).toContain("In the selected crop, the selected part label clearly reads");
    expect(response.body.result.partName).toBe("Alternator");
    expect(response.body.result.evidence).toContain("In the selected crop, the clearly readable label on the selected part says 104210-1230.");
    expect(response.body.result.fitmentConfidence).toBe("needs_vehicle_context");
    expect(response.body.result.needsBetterPhoto).toBe(false);
  });

  it.each([
    null,
    { ...selectedPart, photoId: "another-original" },
    { ...selectedPart, photoId: "missing" },
    { ...selectedPart, cropPhotoId: "original" },
    { ...selectedPart, cropPhotoId: "missing" },
    { ...selectedPart, cropPhotoId: undefined, previousCropPhotoId: selectedPart.cropPhotoId },
    { ...selectedPart, correctedAt: "2026-11-20T00:00:00.000Z" },
    { ...selectedPart, rectangle: { ...selectedPart.rectangle, width: 0 } },
    { ...selectedPart, rectangle: { ...selectedPart.rectangle, x: -0.1 } },
    { ...selectedPart, rectangle: { ...selectedPart.rectangle, x: 0.9 } },
    { ...selectedPart, rectangle: { ...selectedPart.rectangle, height: Infinity } },
    { ...selectedPart, rectangle: { ...selectedPart.rectangle, y: "0.2" } },
  ])("rejects an invalid explicit reference before either provider is called: %j", async (invalid) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => providerAnswer());
    const body = { userMessage: "What part is this?", photos, selectedPart: invalid };
    expect((await createIdentifyResponse(body, { GEMINI_API_KEY: "test-key" })).status).toBe(400);
    expect((await createChatResponse(body, { GEMINI_API_KEY: "test-key" })).status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
