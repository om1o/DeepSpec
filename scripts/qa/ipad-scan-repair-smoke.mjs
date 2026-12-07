import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const appUrl = "http://127.0.0.1:5173";
const authHost = "deepspec-qa.invalid";
const fixturePath = "public/test-fixtures/engine-scan-test.jpg";
const artifactDir = "artifacts/qa/ipad-scan-repair-smoke";
const imageBase64 = `data:image/jpeg;base64,${(await readFile(fixturePath)).toString("base64")}`;
const now = new Date().toISOString();
const user = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "qa@example.invalid",
  aud: "authenticated",
  role: "authenticated",
  is_anonymous: false,
  app_metadata: { provider: "email" },
  user_metadata: {},
  created_at: now,
};
const expiresAt = Math.floor(Date.now() / 1000) + 3600;
const claims = Buffer.from(JSON.stringify({ sub: user.id, exp: expiresAt })).toString("base64url");
const session = {
  access_token: `eyJhbGciOiJIUzI1NiJ9.${claims}.fixture-signature`,
  refresh_token: "fixture-refresh",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: expiresAt,
  user,
};
const lookup = {
  id: "qa-puzzle",
  createdAt: now,
  frame: { imageBase64, capturedAt: now },
  result: {
    partName: "Alternator",
    confidence: "high",
    scanCategory: "electrical",
    candidateMatches: [],
    whatItDoes: "Charges the battery while the engine runs.",
    visibleObservations: ["Metal housing in the engine bay."],
    evidenceRegions: [],
    concerns: [],
    safetyTriage: "can_help",
    isSafetyCritical: false,
    nextAction: "Check the label before ordering a part.",
    needsBetterPhoto: false,
    evidence: [],
    sourceLinks: [],
  },
  analyzedAt: now,
  rating: null,
  correction: null,
  notes: "Synthetic UI fixture",
  scanCategory: "electrical",
  trainingLabel: "Alternator",
  trainingStatus: "raw_unreviewed",
  chatHistory: [],
  provenance: { analysisSource: "ai_detection", captureMode: "upload", savedAt: now },
  isolatedObjects: [
    { name: "Alternator", category: "electrical", primary: true, focusBox: { x: .1, y: .15, width: .35, height: .4, confidence: .8 }, focusMode: "crop", isolatedImageBase64: "" },
    { name: "Hose", category: "engine", primary: false, focusBox: { x: .55, y: .2, width: .2, height: .3, confidence: .8 }, focusMode: "crop", isolatedImageBase64: "" },
  ],
};

await mkdir(artifactDir, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.REPAIR_QA_CHROMIUM });
const checks = [];
const pageErrors = [];
try {
  for (const viewport of [{ width: 1024, height: 768 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === authHost) {
        return route.fulfill({ json: url.pathname.endsWith("/user") ? user : [] });
      }
      if (url.origin === appUrl && url.pathname === "/api/identify") {
        return route.fulfill({ status: 500, json: { error: { code: "not_configured", message: "Synthetic server setup error" } } });
      }
      if (url.origin === appUrl && !url.pathname.startsWith("/api/")) return route.continue();
      return route.abort();
    });
    await context.addInitScript(({ session, lookup }) => {
      localStorage.setItem("sb-deepspec-qa-auth-token", JSON.stringify(session));
      localStorage.setItem(`deep-spec:account:${session.user.id}:deep-spec:lookups`, JSON.stringify([lookup]));
    }, { session, lookup });
    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.goto(`${appUrl}/result/${lookup.id}`);
    await page.getByRole("button", { name: "Zoom in photo", exact: true }).click();
    const resetZoom = page.getByRole("button", { name: "Reset photo zoom", exact: true });
    assert.equal(await resetZoom.innerText(), "2×");
    const pan = await page.getByLabel("Zoomed inspection photo", { exact: true }).evaluate((element) => ({
      width: element.clientWidth,
      scrollWidth: element.scrollWidth,
      height: element.clientHeight,
      scrollHeight: element.scrollHeight,
    }));
    assert.ok(pan.scrollWidth > pan.width && pan.scrollHeight > pan.height);
    await resetZoom.click();
    await page.getByRole("region", { name: "Parts in this photo", exact: true }).getByRole("button", { name: "Hose", exact: true }).click();
    await page.getByRole("button", { name: "Open part chat", exact: true }).waitFor();
    await page.screenshot({ path: `${artifactDir}/result-${viewport.width}.png`, fullPage: true });

    await page.goto(`${appUrl}/scan`);
    await page.getByLabel("Upload photo", { exact: true }).setInputFiles(fixturePath);
    await page.getByText(/You can analyze one photo now/).waitFor();
    await page.getByRole("button", { name: "Analyze 1 photo", exact: true }).click();
    await page.getByText(/DeepSpec's server setup is incomplete/).waitFor();
    await page.screenshot({ path: `${artifactDir}/scan-error-${viewport.width}.png`, fullPage: true });
    checks.push({ viewport, pan, partCard: "Hose selects its component detail", singlePhoto: "One photo reaches analysis and shows a mocked setup error" });
    await context.close();
  }
  assert.deepEqual(pageErrors, []);
  const report = { checks, pageErrors, note: "Synthetic local browser run with scripted authentication, saved scan and provider response." };
  await writeFile(`${artifactDir}/results.json`, JSON.stringify(report, null, 2));
  console.log(report);
} finally {
  await browser.close();
}
