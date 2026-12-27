import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";

// The test server owns these identities. Never load developer or CI account values.
export const fixtureCredentials = { email: "qa@example.invalid", password: "local-fixture-only" };
const accountId = randomUUID();
const sessions = new Map();

export function fixtureResponse(path, method, headers, data) {
  const token = headers.authorization?.replace(/^Bearer /, "");
  if (method === "GET" && path === "/auth/v1/settings") {
    return { status: 200, body: { disable_signup: false, external: { email: true, anonymous_users: true } } };
  }
  if (method === "POST" && (path === "/auth/v1/token" || path === "/auth/v1/signup")) {
    const guest = path === "/auth/v1/signup";
    if (guest ? data.email || data.phone : data.email !== fixtureCredentials.email || data.password !== fixtureCredentials.password) {
      return { status: 400, body: { message: "Expected a fixture identity" } };
    }
    const user = {
      id: guest ? randomUUID() : accountId, aud: "authenticated", role: "authenticated",
      is_anonymous: guest, user_metadata: {}, created_at: new Date().toISOString(),
      app_metadata: guest ? { provider: "anonymous" } : { provider: "email", deepspec_scan_qa: true },
      ...(!guest && { email: fixtureCredentials.email, email_confirmed_at: new Date().toISOString() }),
    };
    const access_token = randomUUID();
    sessions.set(access_token, user);
    return { status: 200, body: { access_token, refresh_token: randomUUID(), token_type: "bearer", expires_in: 3600, user } };
  }
  if (method === "GET" && path === "/auth/v1/user") {
    const user = sessions.get(token);
    return user ? { status: 200, body: user } : { status: 401, body: { message: "Missing fixture session" } };
  }
  if (method === "POST" && path === "/auth/v1/logout") {
    sessions.delete(token);
    return { status: 204 };
  }
  if (method === "POST" && path === "/rest/v1/rpc/check_rate_limit") return { status: 200, body: true };
  if (method === "POST" && path === "/rest/v1/rpc/reserve_scan_credit") {
    const eligible = data?.p_free_eligible === true && [...sessions.values()].some(user => user.id === data.p_user_id);
    return { status: 200, body: eligible ? { ok: true, reservation_id: null } : { ok: false } };
  }
  if (["GET", "HEAD"].includes(method) && ["/rest/v1/scan_lookups", "/rest/v1/free_scan_usage", "/rest/v1/billing_entitlements"].includes(path)) {
    return { status: 200, body: [] };
  }
  return { status: 404, body: { message: "No such fixture operation" } };
}

export async function handleFixtureRequest(url, request, response) {
  let body = "";
  for await (const chunk of request) body += chunk;
  const reply = fixtureResponse(url.pathname, request.method, request.headers, body ? JSON.parse(body) : {});
  response.writeHead(reply.status, { "Content-Type": "application/json", "Content-Range": "*/0" });
  response.end(JSON.stringify(reply.body));
}

function isolateUpstreams(origin) {
  const send = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input.url ?? input);
    if (url.origin === origin) return send(input, { ...init, redirect: "error" });
    if (url.origin !== "https://generativelanguage.googleapis.com" || init?.method !== "POST") {
      throw new Error("Unexpected network request in synthetic browser checks.");
    }
    const identify = JSON.parse(init.body).generationConfig?.responseMimeType === "application/json";
    const text = identify ? JSON.stringify({
      partName: "Alternator", confidence: "high", scanCategory: "electrical",
      whatItDoes: "It charges the battery while the engine runs.",
      visibleObservations: ["The pulley and vented housing are visible."],
      evidenceRegions: [{ label: "Pulley", regionLabel: "Center", observation: "A belt pulley is visible." }],
      concerns: [], safetyTriage: "can_help", isSafetyCritical: false,
      nextAction: "Photograph the label to verify the exact model.", needsBetterPhoto: false,
      evidence: ["The pulley and vented housing suggest an alternator."],
    }) : "Compare the connector and pulley with a clear label photo.";
    return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] });
  };
}

export async function serveSynthetic() {
  if (!process.send || process.env.DEEP_SPEC_DAILY_BROWSER !== "synthetic") throw new Error("Expected a synthetic QA child.");
  process.once("disconnect", () => process.exit());
  const { build, createServer: createViteServer } = await import("vite");
  const { handleApiRequest, handleStaticRequest } = await import("./serve-production.mjs");
  const cache = resolve("node_modules/.cache");
  mkdirSync(cache, { recursive: true });
  const directory = mkdtempSync(resolve(cache, "daily-browser-"));
  process.once("exit", () => {
    if (directory.startsWith(resolve(cache, "daily-browser-"))) rmSync(directory, { recursive: true, force: true });
  });

  const app = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://127.0.0.1");
      if (url.pathname.startsWith("/api/")) {
        request.headers["x-forwarded-for"] = "127.0.0.1";
        await handleApiRequest(vite, request, response, url.pathname);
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
  const port = app.address().port;
  const origin = "http://127.0.0.1:" + port;
  Object.assign(process.env, {
    VITE_SUPABASE_URL: origin, SUPABASE_URL: origin, SUPABASE_SECRET_KEY: "sb_secret_qa",
    VITE_ENABLE_CLOUD_SYNC: "false", DEEPSPEC_ENABLE_CHAT: "true", GEMINI_API_KEY: "fixture",
    DEEPSPEC_ENFORCE_SCAN_CREDITS: "false", DEEPSPEC_QA_SCAN_USER_ID: accountId,
    DEEPSPEC_QA_SCAN_EXPIRES_AT: new Date(Date.now() + 3600000).toISOString(),
  });
  await build({ configLoader: "native", envDir: false, logLevel: "error", build: { outDir: directory } });
  process.env.NODE_ENV = "test";
  const vite = await createViteServer({
    configFile: false, envDir: false, appType: "custom",
    server: { hmr: false, ws: false, middlewareMode: true, watch: null },
  });
  isolateUpstreams(origin);
  process.send(port);
}
