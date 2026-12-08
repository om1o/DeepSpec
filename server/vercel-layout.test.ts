import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import accountEntitlement from "../api/account-entitlement";
import billingCheckout from "../api/billing-checkout";
import billingPortal from "../api/billing-portal";
import billingWebhook from "../api/billing-webhook";
import chat from "../api/chat";
import identify from "../api/identify";
import vehicleReference from "../api/vehicle-reference";
import { modelRecallSourceUrl } from "../src/services/modelRecalls";

const endpoints = [
  { name: "account-entitlement", handler: accountEntitlement },
  { name: "billing-checkout", handler: billingCheckout },
  { name: "billing-portal", handler: billingPortal },
  { name: "billing-webhook", handler: billingWebhook },
  { name: "chat", handler: chat },
  { name: "identify", handler: identify },
  { name: "vehicle-reference", handler: vehicleReference },
];

describe("Vercel Hobby deployment layout", () => {
  it("routes client-side paths to the SPA without intercepting API functions", () => {
    const config = JSON.parse(readFileSync(resolve(process.cwd(), "vercel.json"), "utf8"));

    expect(config.rewrites).toEqual([
      { source: "/", destination: "/index.html" },
      { source: "/((?!api/).*)", destination: "/index.html" },
    ]);
  });

  it("does not configure an account-free guest build or server runtime", () => {
    const config = JSON.parse(readFileSync(resolve(process.cwd(), "vercel.json"), "utf8"));
    expect(config.env?.DEEPSPEC_GUEST_PREVIEW).toBeUndefined();
    expect(config.build?.env?.DEEPSPEC_GUEST_PREVIEW).toBeUndefined();
    expect(config.env?.DEEPSPEC_GUEST_QUOTA_URL).toBeUndefined();
  });

  it("sets baseline browser security headers without blocking Supabase or camera images", () => {
    const config = JSON.parse(readFileSync(resolve(process.cwd(), "vercel.json"), "utf8"));
    const headers = Object.fromEntries(config.headers[0].headers.map(({ key, value }) => [key, value]));

    const csp = headers["Content-Security-Policy"] as string;
    const directives = Object.fromEntries(
      csp.split(";").map((part) => {
        const [name, ...values] = part.trim().split(/\s+/);
        return [name, values];
      }),
    );

    expect(config.headers[0].source).toBe("/(.*)");
    expect(csp).toContain("connect-src 'self' https://*.supabase.co wss://*.supabase.co");
    expect(csp).toContain("https://huggingface.co https://*.aws.cdn.hf.co");
    expect(directives["connect-src"]).toEqual(expect.arrayContaining([
      "'self'",
      "https://*.supabase.co",
      "wss://*.supabase.co",
      "https://huggingface.co",
      "https://*.aws.cdn.hf.co",
      "https://*.hf.co",
      "https://api.nhtsa.gov",
      "data:",
      "blob:",
    ]));
    expect(csp).toContain("img-src 'self' data: blob: https:");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("font-src 'self' data: https://fonts.gstatic.com");
    expect(csp).toContain("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com");
    expect(directives["script-src"]).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).not.toContain("cdn.jsdelivr.net");
    expect(csp).not.toContain("script-src 'self' blob:");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(headers["Permissions-Policy"]).toContain("camera=(self)");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["X-Frame-Options"]).toBe("DENY");
  });

  it("allows the model recall request through the hosted connect-src policy", () => {
    const config = JSON.parse(readFileSync(resolve(process.cwd(), "vercel.json"), "utf8"));
    const csp = config.headers[0].headers.find(({ key }) => key === "Content-Security-Policy").value as string;
    const connectSources = csp.split(";").find((directive) => directive.trim().startsWith("connect-src "))?.trim().split(/\s+/).slice(1);
    const recallOrigin = new URL(modelRecallSourceUrl({ year: 2012, make: "Acura", model: "RDX" })).origin;

    expect(connectSources).toContain(recallOrigin);
  });

  it("keeps only HTTP entry points in api, within the 12-function limit", () => {
    // Vercel discovers files in api as functions, including helpers and tests.
    const files = readdirSync(resolve(process.cwd(), "api"), { recursive: true });
    expect(files.sort()).toEqual(endpoints.map(({ name }) => `${name}.ts`).sort());
    expect(files.length).toBeLessThanOrEqual(12);
  });

  it("ships the existing verified source index with identification", () => {
    const config = JSON.parse(readFileSync(resolve(process.cwd(), "vercel.json"), "utf8"));
    const indexPath = config.functions["api/identify.ts"].includeFiles;
    expect(indexPath).toBe("datasets/verified/hf-automotive-sources-v1/records.jsonl");
    const records = readFileSync(resolve(process.cwd(), indexPath), "utf8")
      .trim().split(/\r?\n/).map((line) => JSON.parse(line));
    expect(records.length).toBeGreaterThan(0);
  });

  it("gives AI functions a bounded duration longer than the identify chain", () => {
    const config = JSON.parse(readFileSync(resolve(process.cwd(), "vercel.json"), "utf8"));
    expect(config.functions["api/identify.ts"].maxDuration).toBe(90);
    expect(config.functions["api/chat.ts"].maxDuration).toBe(60);
    expect(config.functions["api/vehicle-reference.ts"].maxDuration).toBe(30);
    expect(config.functions["api/account-entitlement.ts"].maxDuration).toBe(30);
    expect(config.functions["api/billing-checkout.ts"].maxDuration).toBe(30);
    expect(config.functions["api/billing-portal.ts"].maxDuration).toBe(30);
    expect(config.functions["api/billing-webhook.ts"].maxDuration).toBe(30);
  });

  it("pins Vercel to the same supported Node major used by CI", () => {
    const packageJson = JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8"));
    expect(packageJson.engines?.node).toBe("22.x");
  });

  it("uses Node ESM-resolvable extensions in every runtime-relative import", () => {
    const runtimeFiles = ["api", "server"].flatMap((directory) =>
      readdirSync(resolve(process.cwd(), directory), { recursive: true })
        .filter((file) => typeof file === "string" && file.endsWith(".ts") && !file.endsWith(".test.ts"))
        .map((file) => resolve(process.cwd(), directory, file)),
    );

    for (const file of runtimeFiles) {
      const source = readFileSync(file, "utf8");
      const relativeImports = source.matchAll(/from\s+["'](\.{1,2}\/[^"']+)["']/g);
      for (const [, specifier] of relativeImports) {
        expect(specifier, `${file} must emit a resolvable Node ESM import`).toMatch(/\.js$/);
      }
    }
  });

  it.each(endpoints)("loads /api/$name and preserves its method guard", async ({ handler }) => {
    const response = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
      setHeader: vi.fn(),
    };

    await handler({ method: "OPTIONS" }, response);

    expect(response.status).toHaveBeenCalledWith(405);
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      error: expect.objectContaining({ code: "method_not_allowed" }),
    }));
    expect(response.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
  });
});
