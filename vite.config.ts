import react from "@vitejs/plugin-react";
import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import type { PreviewServer, ViteDevServer } from "vite";
import { VitePWA } from "vite-plugin-pwa";

type TailwindViteModule = typeof import("@tailwindcss/vite");
const importTailwindcss = () => Function('return import("@tailwindcss/vite")')() as Promise<TailwindViteModule>;

export default defineConfig(async ({ mode }) => {
  const { default: tailwindcss } = await importTailwindcss();
  const env = loadEnv(mode, process.cwd(), "");
  const serverEnv = {
    ...process.env,
    ...env,
  };

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: "deep-spec-api",
        configurePreviewServer(server: PreviewServer) {
          registerPreviewMethodGuard(server, "/api/identify", "Use POST for AI identification.");
          registerPreviewMethodGuard(server, "/api/chat", "Use POST for AI follow-up chat.");
          registerPreviewMethodGuard(server, "/api/vehicle-reference", "Use POST to look up vehicle information.");
          registerPreviewMethodGuard(server, "/api/billing-checkout", "Use POST to start DeepSpec checkout.");
          registerPreviewMethodGuard(server, "/api/billing-portal", "Use POST to open DeepSpec billing.");
          registerPreviewMethodGuard(server, "/api/billing-webhook", "Use POST for billing provider webhooks.");
          registerPreviewMethodGuard(server, "/api/account-entitlement", "Use GET to verify DeepSpec account access.", "GET");
        },
        configureServer(server: ViteDevServer) {
          server.middlewares.use("/api/vehicle-reference", async (request: IncomingMessage, response: ServerResponse) => {
            response.setHeader("Cache-Control", "no-store");
            response.setHeader("Content-Type", "application/json");
            const { handleVehicleReference } = (await server.ssrLoadModule("/api/vehicle-reference.ts")) as typeof import("./api/vehicle-reference");
            const body = request.method === "POST" ? await readVehicleReferenceBody(request).catch(() => null) : undefined;
            await handleVehicleReference({ method: request.method, headers: request.headers, body }, {
              status(code: number) { response.statusCode = code; return this; },
              json(value: unknown) { response.end(JSON.stringify(value)); },
              setHeader(name: string, value: string) { response.setHeader(name, value); },
            }, serverEnv);
          });
          server.middlewares.use("/api/identify", async (request: IncomingMessage, response: ServerResponse) => {
            response.setHeader("Cache-Control", "no-store");

            if (request.method !== "POST") {
              response.statusCode = 405;
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify({ error: { code: "method_not_allowed", message: "Use POST for AI identification." } }));
              return;
            }

            const { enforceRateLimit } = (await server.ssrLoadModule("/server/rateLimit.shared.ts")) as typeof import("./server/rateLimit.shared");
            const { requireSession } = (await server.ssrLoadModule("/server/requireSession.shared.ts")) as typeof import("./server/requireSession.shared");
            const identifySession = await requireSession(request.headers, serverEnv, true);
            if (!identifySession.ok) {
              response.statusCode = identifySession.status;
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify(identifySession.body));
              return;
            }
            const identifyRateLimit = await enforceRateLimit("identify", request.headers, serverEnv);
            if (!identifyRateLimit.ok) {
              response.statusCode = identifyRateLimit.status;
              response.setHeader("Retry-After", String(identifyRateLimit.retryAfterSeconds));
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify(identifyRateLimit.body));
              return;
            }

            const body = await readJsonBody(request).catch(() => null);
            const { createIdentifyResponse, validateIdentifyRequest } = (await server.ssrLoadModule("/server/identify.shared.ts")) as typeof import("./server/identify.shared");
            const { consumeReservedScanCredit, reserveScanCredit } = (await server.ssrLoadModule("/server/billing.shared.ts")) as typeof import("./server/billing.shared");
            const invalid = validateIdentifyRequest(body, serverEnv);
            if (invalid) {
              response.statusCode = invalid.status;
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify(invalid.body));
              return;
            }
            const reservation = await reserveScanCredit(request.headers, serverEnv);
            if (!reservation.ok) {
              response.statusCode = reservation.error.status;
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify(reservation.error.body));
              return;
            }
            let result;
            try {
              result = await createIdentifyResponse(body, serverEnv);
            } catch {
              result = {
                status: 500,
                body: {
                  error: {
                    code: "unexpected_error",
                    message: "DeepSpec could not complete this identification. Try again.",
                  },
                },
              };
            }
            try {
              await consumeReservedScanCredit(reservation, serverEnv, result.status === 200);
            } catch {
              console.warn("[DeepSpec] Could not finalize a paid scan credit.");
            }
            response.statusCode = result.status;
            response.setHeader("Content-Type", "application/json");
            response.end(JSON.stringify(result.body));
          });

          server.middlewares.use("/api/chat", async (request: IncomingMessage, response: ServerResponse) => {
            response.setHeader("Cache-Control", "no-store");

            if (request.method !== "POST") {
              response.statusCode = 405;
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify({ error: { code: "method_not_allowed", message: "Use POST for AI follow-up chat." } }));
              return;
            }

            const { createChatResponse, isChatEnabled } = (await server.ssrLoadModule("/server/chat.shared.ts")) as typeof import("./server/chat.shared");
            if (!isChatEnabled(serverEnv)) {
              const result = await createChatResponse(undefined, serverEnv);
              response.statusCode = result.status;
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify(result.body));
              return;
            }

            const { enforceRateLimit } = (await server.ssrLoadModule("/server/rateLimit.shared.ts")) as typeof import("./server/rateLimit.shared");
            const { requireSession } = (await server.ssrLoadModule("/server/requireSession.shared.ts")) as typeof import("./server/requireSession.shared");
            const chatSession = await requireSession(request.headers, serverEnv, true);
            if (!chatSession.ok) {
              response.statusCode = chatSession.status;
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify(chatSession.body));
              return;
            }
            const chatRateLimit = await enforceRateLimit("chat", request.headers, serverEnv);
            if (!chatRateLimit.ok) {
              response.statusCode = chatRateLimit.status;
              response.setHeader("Retry-After", String(chatRateLimit.retryAfterSeconds));
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify(chatRateLimit.body));
              return;
            }

            const body = await readJsonBody(request).catch(() => null);
            const result = await createChatResponse(body, serverEnv);
            response.statusCode = result.status;
            response.setHeader("Content-Type", "application/json");
            response.end(JSON.stringify(result.body));
          });

          server.middlewares.use("/api/billing-checkout", async (request: IncomingMessage, response: ServerResponse) => {
            response.setHeader("Cache-Control", "no-store");

            if (request.method !== "POST") {
              response.statusCode = 405;
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify({ error: { code: "method_not_allowed", message: "Use POST to start DeepSpec checkout." } }));
              return;
            }

            const body = await readJsonBody(request).catch(() => null);
            const { createCheckoutResponse } = (await server.ssrLoadModule("/server/billing.shared.ts")) as typeof import("./server/billing.shared");
            const result = await createCheckoutResponse(body, serverEnv, request.headers);
            response.statusCode = result.status;
            response.setHeader("Content-Type", "application/json");
            response.end(JSON.stringify(result.body));
          });

          server.middlewares.use("/api/billing-portal", async (request: IncomingMessage, response: ServerResponse) => {
            response.setHeader("Cache-Control", "no-store");

            if (request.method !== "POST") {
              response.statusCode = 405;
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify({ error: { code: "method_not_allowed", message: "Use POST to open DeepSpec billing." } }));
              return;
            }

            const body = await readJsonBody(request).catch(() => null);
            const { createPortalResponse } = (await server.ssrLoadModule("/server/billing.shared.ts")) as typeof import("./server/billing.shared");
            const result = await createPortalResponse(body, serverEnv, request.headers);
            response.statusCode = result.status;
            response.setHeader("Content-Type", "application/json");
            response.end(JSON.stringify(result.body));
          });

          server.middlewares.use("/api/billing-webhook", async (request: IncomingMessage, response: ServerResponse) => {
            response.setHeader("Cache-Control", "no-store");

            if (request.method !== "POST") {
              response.statusCode = 405;
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify({ error: { code: "method_not_allowed", message: "Use POST for billing provider webhooks." } }));
              return;
            }

            const rawBody = await readRawBody(request).catch(() => "");
            const { createWebhookResponse } = (await server.ssrLoadModule("/server/billing.shared.ts")) as typeof import("./server/billing.shared");
            const result = await createWebhookResponse(rawBody, request.headers, serverEnv);
            response.statusCode = result.status;
            response.setHeader("Content-Type", "application/json");
            response.end(JSON.stringify(result.body));
          });

          server.middlewares.use("/api/account-entitlement", async (request: IncomingMessage, response: ServerResponse) => {
            response.setHeader("Cache-Control", "no-store");

            if (request.method !== "GET") {
              response.statusCode = 405;
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify({ error: { code: "method_not_allowed", message: "Use GET to verify DeepSpec account access." } }));
              return;
            }

            const { createAccountEntitlementResponse } = (await server.ssrLoadModule("/server/billing.shared.ts")) as typeof import("./server/billing.shared");
            const result = await createAccountEntitlementResponse(request.headers, serverEnv);
            response.statusCode = result.status;
            response.setHeader("Content-Type", "application/json");
            response.end(JSON.stringify(result.body));
          });
        },
      },
      VitePWA({
        registerType: "autoUpdate",
        // Safety net after the 2-week "ghost service worker" incident: ship a self-destroying
        // worker that unregisters itself and wipes its caches on load, so a leftover SW can never
        // silently shadow the app again. Trade-off: this disables PWA offline precaching in
        // production. Flip back to false (and bump the SW) once you actually want offline support.
        selfDestroying: true,
        includeAssets: [
          "icon-192.png",
          "icon-512.png",
          "brand/deepspec-symbol.webp",
          "brand/deepspec-scan-badge-glass.webp",
          "brand/deepspec-scan-badge-solid.png",
        ],
        manifest: {
          name: "DeepSpec",
          short_name: "DeepSpec",
          description: "Know what you're looking at.",
          theme_color: "#04070E",
          background_color: "#04070E",
          display: "standalone",
          orientation: "portrait",
          start_url: "/",
          scope: "/",
          icons: [
            {
              src: "/icon-192.png",
              sizes: "192x192",
              type: "image/png",
              purpose: "any maskable",
            },
            {
              src: "/icon-512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "any maskable",
            },
          ],
        },
        workbox: {
          globPatterns: ["**/*.{js,css,html,png,svg,ico,webp}"],
          // The transformers.js chunk (~540KB) backs the optional on-device
          // fallback (VITE_ENABLE_ON_DEVICE_FALLBACK). Keep it out of the
          // install-time precache; it loads on demand when the feature runs.
          // The logo PNG stays only for social-share/og:image tags; the app
          // itself uses the precached WebP.
          globIgnores: ["**/transformers.web-*.js", "**/brand/deepspec-logo.png", "**/brand/deepspec-symbol.png", "**/brand/deepspec-scan-badge-*.png"],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: "./src/test/setup.ts",
      testTimeout: 15_000,
      exclude: [
        "**/.claude/worktrees/**",
        "**/.codex-gitdir-*/**",
        "**/.ditto-site/**",
        "**/artifacts/**",
        "**/datasets/**",
        "**/dev-dist/**",
        "**/dist/**",
        "**/node_modules/**",
      ],
      // Feature flags default OFF in tests so the suite exercises baseline behavior,
      // independent of whatever a developer has enabled in .env.local (e.g. the crop box).
      env: {
        VITE_DEEPSPEC_CROP_BOX: "off",
      },
    },
    server: {
      allowedHosts: [".trycloudflare.com"],
      host: "0.0.0.0",
      port: 5174,
      strictPort: false,
      watch: {
        ignored: ["**/artifacts/**"],
      },
    },
    preview: {
      allowedHosts: [".trycloudflare.com"],
      host: "0.0.0.0",
      port: 4174,
      strictPort: false,
    },
  };
});

async function readJsonBody(request: IncomingMessage) {
  const rawBody = await readRawBody(request);
  return rawBody ? JSON.parse(rawBody) : null;
}

async function readVehicleReferenceBody(request: IncomingMessage) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = async () => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of request) {
      const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8");
      bytes += data.byteLength;
      if (bytes > 1024) throw new Error("Vehicle lookup request is too large.");
      chunks.push(data);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  };
  try {
    return await Promise.race([read(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => { request.destroy(); reject(new Error("Vehicle lookup request timed out.")); }, 5_000);
    })]);
  } finally { clearTimeout(timer); }
}

async function readRawBody(request: IncomingMessage) {
  const chunks: Buffer[] = [];

  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8"));
  }

  return Buffer.concat(chunks).toString("utf8");
}

function registerPreviewMethodGuard(server: PreviewServer, path: string, message: string, allowedMethod = "POST") {
  server.middlewares.use(path, (request: IncomingMessage, response: ServerResponse) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Type", "application/json");

    if (request.method !== allowedMethod) {
      response.statusCode = 405;
      response.end(JSON.stringify({ error: { code: "method_not_allowed", message } }));
      return;
    }

    response.statusCode = 501;
    response.end(JSON.stringify({
      error: {
        code: "preview_api_unavailable",
        message: "Run `npm run dev` or deploy the serverless API to analyze scans.",
      },
    }));
  });
}
