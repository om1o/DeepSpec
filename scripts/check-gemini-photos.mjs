// Development smoke checks only. Expected labels never enter a request.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "vite";
import { buildEvalViteServerOptions } from "./eval-identify.mjs";

const engine = ["exterior/Camry_3SFE.JPG", "8908893d5a21ac420da137057f98c248fe81bbf803486a432930ed2b16e8d288"];
const exterior = ["exterior/Ford_Mustang_.jpg", "38992b6c3abb2a93d5ab83a2b1842af27dcc2a3a1585d3bb05ba7ea97059d68b"];
const suspension = ["Suspension.jpg", "90d9977ecbda7105032e160b351a63de63bcfc0f8d6042e29ca868952b4a341b"];
const cases = [
  [engine, [0.215, 0.225, 0.17, 0.205], "Alternator"],
  [engine, [0.273, 0.555, 0.065, 0.078], "Oil dipstick"],
  [exterior, [0.03, 0.49, 0.16, 0.145], "Grille"],
  [exterior, [0.292, 0.565, 0.147, 0.35], "Wheel and tire assembly"],
  [suspension, [0.76, 0.16, 0.24, 0.65], "Tire"],
  [suspension, [0, 0.25, 0.47, 0.30], "Suspension control arm"],
];

const live = process.argv.includes("--live");
const crop = process.argv.includes("--crop");
const env = live ? { GEMINI_API_KEY: process.env.GEMINI_API_KEY, DEEPSPEC_ENABLE_CHAT: "true" } : {};
if (live && !env.GEMINI_API_KEY) throw new Error("Set GEMINI_API_KEY for this process.");
const server = await createServer(buildEvalViteServerOptions());
let browser;
try {
  let page, cropModule;
  if (crop) {
    const { chromium } = await import("playwright");
    const ts = await import("typescript");
    const code = ts.transpileModule(readFileSync("src/lib/focusCrop.ts", "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    cropModule = "data:text/javascript;base64," + Buffer.from(code).toString("base64");
    browser = await chromium.launch({ headless: true });
    page = await browser.newPage();
  }
  const { createIdentifyResponse, validateIdentifyRequest } = await server.ssrLoadModule("/server/identify.shared.ts");
  for (const [[file, hash], [x, y, width, height], expected] of cases) {
    const photo = readFileSync("server/fixtures/parts/" + file);
    if (createHash("sha256").update(photo).digest("hex") !== hash) throw new Error("Fixture hash mismatch");
    const body = {
      photos: [{ id: "original", label: "overview", imageBase64: "data:image/jpeg;base64," + photo.toString("base64") }],
      selectedPart: { photoId: "original", rectangle: { x, y, width, height } },
    };
    if (crop) {
      const imageBase64 = await page.evaluate(async ({ url, image, target }) => {
        const { createFocusedScanCrop } = await import(url);
        return createFocusedScanCrop(image, target);
      }, { url: cropModule, image: body.photos[0].imageBase64, target: body.selectedPart.rectangle });
      if (!imageBase64) throw new Error("No usable scanner crop for " + file);
      body.photos.push({ id: "detail", label: "close_up", imageBase64 });
      body.selectedPart.cropPhotoId = "detail";
    }
    if (validateIdentifyRequest(body)) throw new Error("Invalid fixture request");
    if (!live) continue;
    const response = await createIdentifyResponse(body, env);
    if (response.status !== 200) {
      console.error(JSON.stringify({ expected, status: response.status, error: response.body.error.code }));
      process.exitCode = 1;
      break;
    }
    const { result, modelRun } = response.body;
    console.log(JSON.stringify({ expected, crop, model: modelRun.model, provider: modelRun.provider,
      top: result.primaryPart?.partName ?? result.partName, name: result.partName,
      confidence: result.confidence, fitment: result.fitmentConfidence, evidence: result.evidence.slice(0, 2),
      next: result.nextAction, runId: modelRun.runId, latencyMs: modelRun.latencyMs, fallbackReason: modelRun.fallbackReason }));
    if (process.argv.includes("--with-chat") && expected === "Alternator") {
      const { createChatResponse } = await server.ssrLoadModule("/server/chat.shared.ts");
      const chat = await createChatResponse({
        ...body,
        userMessage: "Which component is in the selected region? Give one distinguishing visual clue. No repair advice.",
      }, env);
      if (chat.status !== 200) {
        console.error(JSON.stringify({ chat: chat.status, error: chat.body.error.code }));
        process.exitCode = 1;
        break;
      }
      console.log(JSON.stringify({ chat: chat.body.message.slice(0, 500) }));
    }
  }
  if (!live) console.log(cases.length + " fixture requests validated offline. No model called.");
} finally {
  await browser?.close();
  await server.close();
}
