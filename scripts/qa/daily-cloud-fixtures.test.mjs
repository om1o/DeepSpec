// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { isolateBrowser, providerProbe } from "./daily-cloud-fixtures.mjs";

const url = new URL("https://generativelanguage.googleapis.com/v1beta/models/example:generateContent");
function request(photos = ["engine"], mime = "application/json") {
  return {
    method: "POST",
    body: JSON.stringify({
      contents: [{ parts: photos.map(data => ({ inline_data: { data } })) }],
      generationConfig: { responseMimeType: mime },
    }),
  };
}

describe("daily QA isolation", () => {
  it("refuses a hosted app as the walkthrough target", async () => {
    await expect(isolateBrowser({}, "https://example.invalid")).rejects.toThrow("loopback");
  });

  it.each([
    ["different host", new URL("https://example.invalid"), request()],
    ["different model", new URL("/v1beta/models/other:generateContent", url), request()],
    ["unrelated photo", url, request(["another"])],
    ["multiple photos", url, request(["engine", "other"])],
    ["missing photo", url, request([])],
    ["chat request", url, request(["engine"], "text/plain")],
    ["wrong method", url, { ...request(), method: "GET" }],
  ])("blocks a %s before any provider call", (_, target, init) => {
    const send = vi.fn();
    const submit = providerProbe(send, "example", "engine");
    expect(() => submit(target, init)).toThrow("Rejected unexpected");
    expect(send).not.toHaveBeenCalled();
  });

  it("allows only one request and refuses redirects and retries after a 429", async () => {
    const send = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
    const submit = providerProbe(send, "example", "engine");
    expect((await submit(url, request())).status).toBe(429);
    expect(() => submit(url, request())).toThrow("Rejected unexpected");
    expect(send).toHaveBeenCalledExactlyOnceWith(url, { ...request(), redirect: "error" });
  });
});
