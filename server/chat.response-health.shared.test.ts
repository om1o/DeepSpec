import { createChatResponse } from "./chat.shared";

const env = { GEMINI_API_KEY: "test-only-key" };
const groq = { GROQ_API_KEY: "test-only-key", NODE_ENV: "production" };
const question = { userMessage: "What can these photos establish?" };
const markingQuestion = {
  userMessage: "Read the selected marking.",
  photos: [
    { id: "original", label: "overview", imageBase64: "data:image/png;base64,aGVsbG8=" },
    { id: "crop", label: "close_up", imageBase64: "data:image/png;base64,Y3JvcA==" },
  ],
  selectedPart: { photoId: "original", cropPhotoId: "crop", rectangle: { x: .1, y: .1, width: .4, height: .3 } },
};
const completeAnswer = "The photo shows surface corrosion; its depth is unknown.";
const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" },
});
const candidate = (finishReason: string | undefined, text = completeAnswer) => ({
  finishReason, content: { parts: [{ text }] },
});

describe("chat provider response health", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => vi.useRealTimers());

  it("waits after a busy response and repeats only the same selected detail", async () => {
    vi.useFakeTimers();
    const first = new Response(null, { status: 503, headers: { "Retry-After": "3" } });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(first)
      .mockResolvedValueOnce(jsonResponse({ candidates: [candidate("STOP", '["30A"]')] }));
    const reply = createChatResponse(markingQuestion, env);
    await vi.advanceTimersByTimeAsync(2999);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(reply).resolves.toMatchObject({ status: 200, body: { message: expect.stringContaining("30A") } });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const [firstBody, retryBody] = fetchSpy.mock.calls.map(([, init]) => String(init?.body));
    expect(retryBody).toBe(firstBody);
    expect(retryBody).toContain("Y3JvcA==");
    expect(retryBody).not.toContain("aGVsbG8=");
  });

  it("makes at most one delayed attempt on a selected 503 without configured fallbacks", async () => {
    vi.useFakeTimers();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => jsonResponse({}, 503));
    const pending = createChatResponse(markingQuestion, env);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    await expect(pending).resolves.toMatchObject({ status: 502, body: { error: { code: "provider_error" } } });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it.each([400, 401, 403, 429, 500, 502])("never repeats a selected request on HTTP %s without a fallback", async status => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({}, status));
    await createChatResponse(markingQuestion, env);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it.each(["research", "late", "backoff", "alternate"])("adds no 503 request for %s", async mode => {
    vi.useFakeTimers();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      if (mode === "late") vi.setSystemTime(Date.now() + 19_500);
      const headers = new Headers();
      if (mode === "backoff") headers.set("Retry-After", new Date(Date.now() + 60_000).toUTCString());
      return new Response(null, { status: 503, headers });
    });
    const reply = createChatResponse({ ...markingQuestion, research: mode === "research" },
      mode === "alternate" ? { ...env, GEMINI_CHAT_FALLBACK_MODELS: "second" } : env);
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(reply).resolves.toMatchObject({ status: 502 });
    expect(fetchSpy).toHaveBeenCalledTimes(mode === "alternate" ? 2 : 1);
  });

  it.each(["MAX_TOKENS", "CONTINUATION", "OTHER", "MALFORMED_RESPONSE", undefined])("rejects unfinished output (%s), including its sources", async (finishReason) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ candidates: [{
      ...candidate(finishReason), groundingMetadata: { groundingChunks: [{ web: { uri: "https://example.com/source" } }] },
    }] }));
    const result = await createChatResponse({ ...question, research: true }, env);
    expect(result).toMatchObject({ status: 502, body: { error: { code: "incomplete_response" } } });
    expect(result.body).not.toHaveProperty("message");
    expect(result.body).not.toHaveProperty("sources");
    expect(console.info).not.toHaveBeenCalled();
  });

  it("isolates a legacy marking follow-up from the earlier reading and overview", async () => {
    const provider = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({
      candidates: [candidate("STOP", '["VISIBLE"]')],
    }));
    const response = await createChatResponse({
      ...markingQuestion,
      userMessage: "Recent chat:\nuser: Read the selected marking.\nassistant: OLD-123\nUser question: What was it again?",
    }, env);
    expect(response).toMatchObject({ status: 200, body: { message: expect.stringContaining("VISIBLE") } });
    const sent = JSON.parse(String(provider.mock.calls[0][1]?.body));
    expect(sent.generationConfig.responseJsonSchema).toMatchObject({ type: "array" });
    expect(JSON.stringify(sent)).toContain("Y3JvcA==");
    expect(JSON.stringify(sent)).not.toMatch(/aGVsbG8=|OLD-123/);
  });

  it("keeps a recent function question ahead of a much earlier label request", async () => {
    const message = "It charges the battery.";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ candidates: [candidate("STOP", message)] }));
    const response = await createChatResponse({
      ...markingQuestion,
      userMessage: "Recent chat:\nuser: Read the selected marking.\nassistant: OLD-123\nuser: What does this do?\nassistant: It charges the battery.\nUser question: Repeat that please.",
    }, env);
    expect(response).toMatchObject({ status: 200, body: { message } });
  });

  it("never silently clips a complete answer to the saved-message limit", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ candidates: [candidate("STOP", "x".repeat(6001))] }));
    await expect(createChatResponse(question, env)).resolves.toMatchObject({
      status: 502, body: { error: { code: "incomplete_response" } },
    });
  });

  it("accepts the full saved-message limit without clipping", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ candidates: [candidate("STOP", "x".repeat(6000))] }));
    await expect(createChatResponse(question, env)).resolves.toEqual({ status: 200, body: { message: "x".repeat(6000) } });
  });

  it("counts the saved-evidence disclosure toward the 6000-character storage limit", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({}, 429))
      .mockResolvedValueOnce(jsonResponse({ choices: [{ finish_reason: "stop", message: { content: "x".repeat(6000) } }] }));
    await expect(createChatResponse(question, groq)).resolves.toMatchObject({
      status: 502, body: { error: { code: "incomplete_response" } },
    });
  });

  it.each([
    [new DOMException("Timed out", "TimeoutError"), 504, "timeout"],
    [new TypeError("Stream disconnected"), 502, "network"],
    [new SyntaxError("Malformed JSON"), 502, "invalid_response"],
  ] as const)("classifies failed Groq chat response reads (%s)", async (error, status, code) => {
    const response = jsonResponse({});
    vi.spyOn(response, "json").mockRejectedValue(error);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(response);
    await expect(createChatResponse(question, groq)).resolves.toMatchObject({ status, body: { error: { code } } });
  });

  it.each(["What does the alternator do?", "What does part # 2 do?", "What does part #12 do?"])("keeps ordinary follow-up answers after an earlier selected-part number question (%s)", async (currentQuestion) => {
    const message = "It charges the battery.";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ candidates: [candidate("STOP", message)] }));
    await expect(createChatResponse({
      userMessage: `Recent chat:\nuser: What is its part number?\nUser question: ${currentQuestion}`,
      currentQuestion,
      imageBase64: "data:image/png;base64,aGVsbG8=",
      selectedPart: { photoId: "photo-1", rectangle: { x: 0.1, y: 0.2, width: 0.4, height: 0.5 } },
    }, env)).resolves.toEqual({ status: 200, body: { message } });
  });

  it.each([
    ["vision", "Can you give it to me again?", "Use AB-12345."],
    ["text fallback", "Can you give it to me again?", "The selected part label clearly reads AB-12345."],
    ["vision", "What was it again?", "ZXCV"],
    ["vision", "Repeat that please.", "I think it is zxcv."],
    ["vision", "Can you tell me again?", "I cannot confirm the marking but it is probably ZXCV."],
    ["text fallback", "And the code?", "ZXCV"],
    ["text fallback", "Can you repeat it?", "The selected part label clearly reads ZXCV."],
  ])("requires marking evidence for a reference to an earlier number request (%s, %s)", async (mode, currentQuestion, answer) => {
    const provider = vi.spyOn(globalThis, "fetch");
    if (mode === "vision") {
      provider.mockResolvedValue(jsonResponse({ candidates: [candidate("STOP", answer)] }));
    } else {
      provider.mockResolvedValueOnce(jsonResponse({}, 429)).mockResolvedValueOnce(jsonResponse({ choices: [
        { finish_reason: "stop", message: { content: answer } },
      ] }));
    }
    const response = await createChatResponse({
      userMessage: `Recent chat:\nuser: What is the part number?\nassistant: Please show the label.\nUser question: ${currentQuestion}`,
      currentQuestion,
      imageBase64: "data:image/png;base64,aGVsbG8=",
      selectedPart: { photoId: "photo-1", rectangle: { x: 0.1, y: 0.2, width: 0.4, height: 0.5 } },
    }, mode === "vision" ? env : groq);
    expect(response).toMatchObject({ status: 200, body: { message: expect.stringContaining("straight-on close-up") } });
    expect(JSON.stringify(response.body)).not.toMatch(/AB-12345|ZXCV/i);
  });

  it.each([
    ["What was it again?", "The selected part label clearly reads ZXCV."],
    ["How does it work?", "The alternator charges the battery."],
    ["Where is the sticker?", "Check the housing beside the plug."],
    ["Can you explain the test again?", "Watch the dashboard light."],
    ["Does it charge the battery?", "Yes."],
    ["What does ABS do?", "ABS helps prevent wheel lock."],
  ])("allows supported markings and unrelated questions in the same conversation (%s)", async (currentQuestion, message) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ candidates: [candidate("STOP", message)] }));
    await expect(createChatResponse({
      userMessage: `Recent chat:\nuser: Read its model code.\nUser question: ${currentQuestion}`,
      currentQuestion,
      imageBase64: "data:image/png;base64,aGVsbG8=",
      selectedPart: { photoId: "photo-1", rectangle: { x: 0.1, y: 0.2, width: 0.4, height: 0.5 } },
    }, env)).resolves.toEqual({ status: 200, body: { message } });
  });

  it("retains an earlier identifier request across a clarification without mistaking saved facts for a request", async () => {
    const currentQuestion = "Can you give it to me anyway?";
    const ordinary = "Check the housing beside the plug.";
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ candidates: [candidate("STOP", "I think it is zxcv.")] }))
      .mockResolvedValueOnce(jsonResponse({ candidates: [candidate("STOP", ordinary)] }));
    const ask = (context: string) => createChatResponse({
      userMessage: `${context}\nuser: I have no other photo.\nassistant: Understood.\nUser question: ${currentQuestion}`,
      currentQuestion,
      imageBase64: "data:image/png;base64,aGVsbG8=",
      selectedPart: { photoId: "photo-1", rectangle: { x: 0.1, y: 0.2, width: 0.4, height: 0.5 } },
    }, env);
    await expect(ask("Recent chat:\nuser: What is its model code?\nassistant: I need a label."))
      .resolves.toMatchObject({ body: { message: expect.stringContaining("straight-on close-up") } });
    await expect(ask("Next action: Photograph the model code.\nRecent chat:\nuser: Where is the sticker?"))
      .resolves.toMatchObject({ body: { message: ordinary } });
  });

  it.each(["What is the exact part number?", "What is its part #?", "Read the serial #."])("cannot read a selected marking from the text-only fallback (%s)", async (userMessage) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({}, 429));
    const response = await createChatResponse({
      userMessage,
      imageBase64: "data:image/png;base64,aGVsbG8=",
      selectedPart: { photoId: "photo-1", rectangle: { x: 0.1, y: 0.2, width: 0.4, height: 0.5 } },
    }, groq);
    expect(response).toMatchObject({ status: 200, body: { message: expect.stringContaining("straight-on close-up") } });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("returns only final answer parts", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ candidates: [{ finishReason: "STOP", content: { parts: [
      { thought: true, text: "Intermediate model notes." }, { text: completeAnswer },
    ] } }] }));
    await expect(createChatResponse(question, env)).resolves.toEqual({ status: 200, body: { message: completeAnswer } });
  });

  it("does not mistake thought-only output for an answer", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ candidates: [{ finishReason: "STOP", content: { parts: [
      { thought: true, text: "Intermediate model notes." },
    ] } }] }));
    await expect(createChatResponse(question, env)).resolves.toMatchObject({ status: 502, body: { error: { code: "invalid_response" } } });
  });

  it.each(["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII"])("does not return or retry provider-blocked text (%s)", async (finishReason) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ candidates: [candidate(finishReason)] }));
    await expect(createChatResponse(question, { ...env, GEMINI_CHAT_FALLBACK_MODELS: "gemini-2.5-flash-lite" }))
      .resolves.toMatchObject({ status: 422, body: { error: { code: "response_blocked" } } });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(console.info).not.toHaveBeenCalled();
  });

  it("honors a prompt block without trying a different model", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => jsonResponse({ promptFeedback: { blockReason: "SAFETY" } }));
    await expect(createChatResponse(question, { ...env, GEMINI_CHAT_FALLBACK_MODELS: "gemini-2.5-flash-lite" }))
      .resolves.toMatchObject({ status: 422, body: { error: { code: "response_blocked" } } });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it.each(["fetch", "body"])("identifies a provider timeout during %s", async (phase) => {
    const timeout = new DOMException("Sensitive diagnostic detail", "TimeoutError");
    const response = jsonResponse({});
    vi.spyOn(response, "json").mockRejectedValue(timeout);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    if (phase === "fetch") fetchSpy.mockRejectedValue(timeout);
    else fetchSpy.mockResolvedValue(response);
    await expect(createChatResponse(question, env)).resolves.toMatchObject({ status: 504, body: { error: { code: "timeout" } } });
    expect(console.warn).toHaveBeenCalledWith("[DeepSpec Chat]", expect.objectContaining({ code: "timeout", success: false }));
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("Sensitive");
  });

  it("distinguishes a disconnected response body from malformed JSON", async () => {
    const response = jsonResponse({});
    vi.spyOn(response, "json").mockRejectedValue(new TypeError("Body stream disconnected"));
    vi.spyOn(globalThis, "fetch").mockResolvedValue(response);
    await expect(createChatResponse(question, env)).resolves.toMatchObject({ status: 502, body: { error: { code: "network" } } });
  });

  it.each([false, true])("bounds all configured attempts within the client timeout (research=%s)", async (research) => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const timeouts = vi.spyOn(AbortSignal, "timeout");
    const firstBudget = research ? 25_000 : 20_000;
    const remainingBudget = research ? 25_000 : 5_000;
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockImplementationOnce(async () => { now += firstBudget; return jsonResponse({}, 503); })
      .mockImplementationOnce(async () => { now += remainingBudget; throw new DOMException("Timed out", "TimeoutError"); });
    await expect(createChatResponse({ ...question, research }, { ...env, GEMINI_CHAT_FALLBACK_MODELS: "fallback-one,fallback-two" }))
      .resolves.toMatchObject({ status: 504, body: { error: { code: "timeout" } } });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(timeouts.mock.calls).toEqual([[firstBudget], [remainingBudget]]);
  });

  it("reports malformed provider JSON as an invalid response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{", { headers: { "Content-Type": "application/json" } }));
    await expect(createChatResponse(question, env)).resolves.toMatchObject({ status: 502, body: { error: { code: "invalid_response" } } });
  });

  it.each([400, 401, 403, 404, 503])("sanitizes and logs provider HTTP %s without exposing account details", async (status) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ error: { message: "private project id / test-only-key" } }, status));
    const result = await createChatResponse(question, env);
    expect(result).toMatchObject({ status: 502, body: { error: { code: "provider_error" } } });
    expect(console.warn).toHaveBeenCalledWith("[DeepSpec Chat]", expect.objectContaining({ providerStatus: status, code: "provider_error", success: false }));
    expect(JSON.stringify([result, vi.mocked(console.warn).mock.calls])).not.toMatch(/private project|test-only-key/);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("retries an incomplete answer only on an already configured fallback", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ candidates: [candidate("MAX_TOKENS", "Partial advice")] }))
      .mockResolvedValueOnce(jsonResponse({ candidates: [candidate("STOP")] }));
    await expect(createChatResponse(question, { ...env, GEMINI_CHAT_FALLBACK_MODELS: "gemini-2.5-flash-lite" }))
      .resolves.toEqual({ status: 200, body: { message: completeAnswer } });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});
