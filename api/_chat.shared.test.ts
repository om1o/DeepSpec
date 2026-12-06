import { createChatResponse } from "./_chat.shared";

describe("createChatResponse", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("requires a server-side AI provider key", async () => {
    await expect(createChatResponse({ userMessage: "What does it do?" }, {})).resolves.toMatchObject({
      status: 500,
      body: {
        error: {
          code: "not_configured",
        },
      },
    });
  });

  it("returns a Groq chat answer when Gemini is absent", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ choices: [{ message: { content: "  The alternator charges the battery.  " } }] }),
    );

    await expect(createChatResponse({ userMessage: "What does it do?" }, { GROQ_API_KEY: "test-key" }))
      .resolves.toEqual({ status: 200, body: { message: "The alternator charges the battery." } });
    expect(fetchSpy).toHaveBeenCalledWith("https://api.groq.com/openai/v1/chat/completions", expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer test-key" }),
    }));
    const request = JSON.parse(fetchSpy.mock.calls[0][1]?.body as string);
    expect(request).toMatchObject({
      model: "openai/gpt-oss-20b",
      messages: [
        { role: "system", content: expect.any(String) },
        { role: "user", content: "What does it do?" },
      ],
    });
  });

  it("keeps Groq rate limits retryable and rejects missing choices", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ error: { message: "Rate limited" } }, { status: 429 }))
      .mockResolvedValueOnce(Response.json({ choices: [] }));
    const question = { userMessage: "What does it do?" };
    const env = { GROQ_API_KEY: "test-key" };

    await expect(createChatResponse(question, env)).resolves.toMatchObject({
      status: 429, body: { error: { code: "rate_limited" } },
    });
    await expect(createChatResponse(question, env)).resolves.toMatchObject({
      status: 502, body: { error: { code: "invalid_response" } },
    });
  });

  it("rejects empty chat messages", async () => {
    await expect(createChatResponse({ userMessage: "   " }, { GEMINI_API_KEY: "test-key" })).resolves.toMatchObject({
      status: 400,
      body: {
        error: {
          code: "invalid_input",
        },
      },
    });
  });

  it("returns a cleaned Gemini chat answer", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: " The alternator charges the battery while the engine runs.  ",
                  },
                ],
              },
            },
          ],
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );

    await expect(createChatResponse({ userMessage: "Part name: Alternator\nUser question: What does it do?" }, { GEMINI_API_KEY: "test-key" })).resolves.toEqual({
      status: 200,
      body: {
        message: "The alternator charges the battery while the engine runs.",
      },
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/models/gemini-2.5-flash:generateContent"),
      expect.objectContaining({
        method: "POST",
      }),
    );
  });

  it("falls back when the default chat model is transiently unavailable", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("<html>Service Unavailable</html>", {
          status: 503,
          headers: { "Content-Type": "text/html" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: " The alternator charges the battery while the engine runs.  ",
                    },
                  ],
                },
              },
            ],
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      );

    await expect(createChatResponse({ userMessage: "What does it do?" }, { GEMINI_API_KEY: "test-key" })).resolves.toEqual({
      status: 200,
      body: {
        message: "The alternator charges the battery while the engine runs.",
      },
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[0][0]).toEqual(expect.stringContaining("/models/gemini-2.5-flash:generateContent"));
    expect(fetchSpy.mock.calls[1][0]).toEqual(expect.stringContaining("/models/gemini-2.5-flash-lite:generateContent"));
  });
});
