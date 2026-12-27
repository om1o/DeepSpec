import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { once } from "node:events";
import { resolve } from "node:path";
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { handleApiRequest, handleStaticRequest } from "./serve-production.mjs";
import { handleFixtureRequest } from "./daily-synthetic.mjs";

// Only the dedicated loopback QA server imports these upstream substitutes.
export const authOrigin = "https://daily-qa.invalid";
export const enginePhoto = "public/test-fixtures/engine-scan-test.jpg";
const context = new AsyncLocalStorage();
const alternator = {
  partName: "Alternator",
  confidence: "high",
  scanCategory: "electrical",
  whatItDoes: "It charges the battery while the engine runs.",
  visibleObservations: ["The pulley and vented housing are visible."],
  evidenceRegions: [{ label: "Pulley", regionLabel: "Center", observation: "A belt pulley is visible." }],
  concerns: [],
  safetyTriage: "can_help",
  isSafetyCritical: false,
  nextAction: "Photograph the label to verify the exact model.",
  needsBetterPhoto: false,
  evidence: ["The pulley and vented housing suggest an alternator."],
};

function user(guest) {
  return {
    id: guest ? "78981f43-29ff-4290-be26-04f886e978d0" : "81d4f4d3-46cb-4d38-844c-c181c6abc101",
    aud: "authenticated", role: "authenticated", is_anonymous: guest,
    app_metadata: { provider: guest ? "anonymous" : "email" }, user_metadata: {},
    created_at: "2026-01-01T00:00:00Z",
    ...(!guest && { email: "qa@example.invalid", email_confirmed_at: "2026-01-01T00:00:00Z" }),
  };
}

function session(guest) {
  const account = user(guest);
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const payload = Buffer.from(JSON.stringify({ sub: account.id, exp })).toString("base64url");
  return {
    access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.fixture`,
    token_type: "bearer", refresh_token: "fixture", expires_at: exp, expires_in: 3600, user: account,
  };
}

function identity(header) {
  const payload = header?.split(".")[1];
  if (!payload || !header.endsWith(".fixture")) return null;
  const { sub } = JSON.parse(Buffer.from(payload, "base64url").toString());
  return [user(true), user(false)].find(account => account.id === sub);
}

export async function isolateBrowser(browserContext, origin) {
  if (new URL(origin).hostname !== "127.0.0.1") throw new Error("Walkthroughs require a loopback app.");
  await browserContext.addInitScript(() => {
    if (navigator.mediaDevices) Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => { throw new DOMException("Camera denied by QA fixture", "NotAllowedError"); },
    });
  });
  await browserContext.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    if (url.origin === "https://fonts.googleapis.com") return route.fulfill({ contentType: "text/css", body: "" });
    if (url.origin !== authOrigin) return route.abort("blockedbyclient");
    const headers = {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, HEAD, POST, PUT, DELETE, OPTIONS, PATCH",
      "access-control-allow-headers": request.headers()["access-control-request-headers"] || "*",
      "access-control-expose-headers": "content-range",
      "content-range": "*/0",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const reply = (json, status = 200) => route.fulfill({ headers, json, status });
    switch (url.pathname) {
      case "/auth/v1/signup": return reply(session(true));
      case "/auth/v1/token": return reply(session(false));
      case "/auth/v1/user": {
        const account = identity(request.headers().authorization);
        return account ? reply(account) : reply({ message: "Missing QA session" }, 401);
      }
      case "/auth/v1/logout": return route.fulfill({ status: 204, headers });
      default:
        if (request.method() === "GET" || request.method() === "HEAD") return reply([]);
        // Do not acknowledge a cloud write that never happened.
        return reply({ message: "Cloud writes unavailable in offline QA" }, 503);
    }
  });
}

// Re-enable the camera after a deliberate denial without opening a real device.
export async function simulateCamera(page, jpeg) {
  await page.evaluate(async source => {
    const image = new globalThis.Image();
    image.src = source;
    await image.decode();
    const canvas = globalThis.document.createElement("canvas");
    canvas.width = 1280;
    canvas.height = 960;
    const ctx = canvas.getContext("2d");
    const draw = () => ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    draw();
    const stream = canvas.captureStream(9);
    const timer = setInterval(draw, 150);
    Object.defineProperty(navigator, "mediaDevices", { value: {
      getUserMedia: async () => stream,
      enumerateDevices: async () => [{ kind: "videoinput", label: "Engine fixture", deviceId: "qa-camera" }],
    } });
    globalThis.addEventListener("pagehide", () => {
      clearInterval(timer);
      for (const track of stream.getTracks()) track.stop();
    });
  }, "data:image/jpeg;base64," + jpeg);
}

// Only the separately enabled staging probe can cross the loopback boundary.
// Restrict it to one request, even if the production handler retries or hedges.
export function providerProbe(send, model, fixture) {
  let sent = false;
  const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent";
  return (url, init) => {
    const body = JSON.parse(init.body);
    const parts = body.contents?.flatMap(content => content.parts) ?? [];
    const photos = parts.filter(part => part.inline_data);
    if (sent || url.href !== endpoint || init.method !== "POST" || photos.length !== 1
      || photos[0].inline_data.data !== fixture || body.generationConfig?.responseMimeType !== "application/json") {
      throw new Error("Rejected unexpected daily provider request.");
    }
    sent = true;
    return send(url, { ...init, redirect: "error" });
  };
}

// Exercise the unmodified API handlers, including their Supabase SDK calls.
function installFixtures() {
  if (process.env.VITE_SUPABASE_URL !== authOrigin || !process.send) throw new Error("Expected an isolated QA child process.");
  const probe = process.env.DEEP_SPEC_DAILY_BROWSER === "live"
    ? providerProbe(globalThis.fetch, process.env.GEMINI_MODEL, readFileSync(enginePhoto).toString("base64")) : null;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input.url ?? input);
    const scenario = context.getStore();
    if (url.origin === authOrigin) {
      const account = identity(new Headers(init?.headers).get("authorization"));
      switch (url.pathname) {
        case "/auth/v1/user":
          return account ? Response.json(account) : Response.json({ message: "Missing QA session" }, { status: 401 });
        case "/rest/v1/rpc/check_rate_limit": return Response.json(scenario !== "throttled");
        case "/rest/v1/rpc/reserve_scan_credit":
          return Response.json({ ok: scenario !== "exhausted", reservation_id: randomUUID() });
        case "/rest/v1/rpc/finalize_scan_credit": return new Response(null, { status: 204 });
        case "/rest/v1/free_scan_usage":
        case "/rest/v1/billing_entitlements": return Response.json([]);
      }
    }
    if (url.origin === "https://generativelanguage.googleapis.com") {
      if (probe) {
        if (scenario !== "provider") throw new Error("Only the staging identification is allowed.");
        return probe(url, init);
      }
      if (scenario === "provider") throw new Error("The staging probe cannot use a simulated answer.");
      const request = JSON.parse(init.body);
      const identify = request.generationConfig?.responseMimeType === "application/json";
      if (scenario === "chat-rate" && !identify) return Response.json({}, { status: 429 });
      const text = identify ? JSON.stringify(alternator) : "Compare the connector and pulley with a clear label photo.";
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] });
    }
    throw new Error("Unexpected upstream request in isolated walkthrough.");
  };
}

export async function serveFixtureApp() {
  process.once("disconnect", () => process.exit());
  const { build, createServer } = await import("vite");
  const cache = resolve("node_modules/.cache");
  mkdirSync(cache, { recursive: true });
  const directory = mkdtempSync(resolve(cache, "daily-browser-"));
  process.once("exit", () => {
    if (directory.startsWith(resolve(cache, "daily-browser-"))) rmSync(directory, { recursive: true, force: true });
  });
  const config = { configLoader: "native", envDir: false, logLevel: "error" };
  await build({ ...config, build: { outDir: directory } });
  const vite = await createServer({
    configFile: false, envDir: false, appType: "custom",
    server: { hmr: false, ws: false, middlewareMode: true, watch: null },
  });
  installFixtures();
  const app = createHttpServer(async (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    try {
      if (url.pathname.startsWith("/api/")) {
        request.headers["x-forwarded-for"] = "127.0.0.1";
        await context.run(request.headers["x-qa-scenario"], () => handleApiRequest(vite, request, response, url.pathname));
      } else if (/^\/(auth|rest|storage)\/v1\//.test(url.pathname)) {
        await handleFixtureRequest(url, request, response);
      } else {
        await handleStaticRequest(url, response, directory);
      }
    } catch (error) {
      console.error(error.message);
      response.writeHead(500).end();
    }
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  process.send(app.address().port);
}
