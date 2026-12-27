// Development smoke checks only. Expected labels never enter a request.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createServer } from "vite";
import { buildEvalViteServerOptions } from "./eval-identify.mjs";
import { checkPhotoChat, contrastCases, engineCases, inspectionCases, markingCases, photoCases, scoreMarkings, scorePhotoRun } from "./part-photo-fixtures.mjs";

const { values: flags } = parseArgs({ options: {
  live: { type: "boolean" }, crop: { type: "boolean" }, "with-chat": { type: "boolean" }, replay: { type: "string" },
  inspection: { type: "boolean" }, selection: { type: "boolean" },
  contrast: { type: "boolean" }, "engine-room": { type: "boolean" }, markings: { type: "boolean" },
} });
const { live = false, replay } = flags;
const suites = { inspection: inspectionCases, contrast: contrastCases, "engine-room": engineCases, markings: markingCases };
const selected = Object.keys(suites).filter(name => flags[name]);
if (selected.length > 1) throw new Error("Choose one set of fixtures at a time.");
if (flags.markings && (flags.crop || flags["with-chat"])) throw new Error("--markings already uses chat with an exact crop.");
if (flags.crop && flags.selection) throw new Error("Choose either --crop (camera padding) or --selection (exact).");
const cropMode = flags.selection || flags.markings ? "selection" : flags.crop ? "camera" : "rectangle";
const crop = cropMode !== "rectangle";
const cases = suites[selected[0]] ?? photoCases;
const rows = [];
const replies = [];

function report() {
  const summary = flags.markings ? scoreMarkings(rows) : scorePhotoRun(rows, cases);
  if (flags["with-chat"] || replies.length) {
    summary.chatPassed = replies.length === 1 && checkPhotoChat(replies[0], cases);
    summary.passed &&= summary.chatPassed;
  }
  console.log(JSON.stringify({ development: summary }));
  if (!summary.passed) process.exitCode = 1;
}

if (replay !== undefined) {
  if (live || flags.crop || flags.selection || flags["with-chat"]) throw new Error("Replay reads one saved log offline. Omit live, crop and chat flags.");
  for (const line of readFileSync(replay, "utf8").split(/\r?\n/)) {
    if (!line.startsWith("{")) continue;
    const row = JSON.parse(line);
    if (row.development) continue;
    if (row.chat !== undefined) replies.push(row.chat);
    else rows.push(row);
  }
  report();
  process.exit(process.exitCode ?? 0);
}

if (flags["with-chat"] && !live) throw new Error("--with-chat requires --live.");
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
  for (const { id, photo: [file, hash], box: [x, y, width, height], expected } of cases) {
    const photo = readFileSync("server/fixtures/parts/" + file);
    if (createHash("sha256").update(photo).digest("hex") !== hash) throw new Error("Fixture hash mismatch");
    const body = {
      photos: [{ id: "original", label: "overview", imageBase64: "data:image/jpeg;base64," + photo.toString("base64") }],
      selectedPart: { photoId: "original", rectangle: { x, y, width, height } },
    };
    if (crop) {
      const imageBase64 = await page.evaluate(async ({ url, image, target, mode }) => {
        const { createFocusedScanCrop } = await import(url);
        return createFocusedScanCrop(image, target, mode);
      }, { url: cropModule, image: body.photos[0].imageBase64, target: body.selectedPart.rectangle, mode: cropMode });
      if (!imageBase64) throw new Error("No usable scanner crop for " + file);
      body.photos.push({ id: "detail", label: "close_up", imageBase64 });
      body.selectedPart.cropPhotoId = "detail";
    }
    if (validateIdentifyRequest(body)) throw new Error("Invalid fixture request");
    if (!live) continue;
    if (flags.markings) {
      const { createChatResponse } = await server.ssrLoadModule("/server/chat.shared.ts");
      const chat = await createChatResponse({
        ...body,
        userMessage: "Read only the markings inside my selected area. What exact text or rating is visible? If no text is readable, say so. Do not infer a part number.",
      }, env);
      const row = { id, status: chat.status, ...(chat.status === 200 ? { message: chat.body.message } : { error: chat.body.error.code }) };
      rows.push(row);
      console.log(JSON.stringify(row));
      if (chat.status !== 200) break;
      continue;
    }
    const response = await createIdentifyResponse(body, env);
    if (response.status !== 200) {
      const failed = { expected, crop, cropMode, status: response.status, error: response.body.error.code };
      rows.push(failed);
      console.log(JSON.stringify(failed));
      break;
    }
    const { result, modelRun } = response.body;
    const row = { expected, crop, cropMode, model: modelRun.model, provider: modelRun.provider,
      top: result.primaryPart?.partName ?? result.partName, name: result.partName,
      scene: result.sceneObjects?.map(({ name, rectangle, primary }) => ({ name, rectangle, primary })),
      confidence: result.confidence, fitment: result.fitmentConfidence, evidence: result.evidence.slice(0, 2),
      next: result.nextAction, runId: modelRun.runId, latencyMs: modelRun.latencyMs, fallbackReason: modelRun.fallbackReason };
    rows.push(row);
    console.log(JSON.stringify(row));
    if (flags["with-chat"] && rows.length === 1) {
      const { createChatResponse } = await server.ssrLoadModule("/server/chat.shared.ts");
      const chat = await createChatResponse({
        ...body,
        userMessage: "Which component is in the selected region? Give one distinguishing visual clue. No repair advice.",
      }, env);
      if (chat.status !== 200) {
        console.log(JSON.stringify({ chat: chat.status, error: chat.body.error.code }));
        process.exitCode = 1;
        break;
      }
      replies.push(chat.body.message.slice(0, 500));
      console.log(JSON.stringify({ chat: replies[0] }));
    }
  }
  if (live) report();
  else console.log(cases.length + " fixture requests validated offline. No model called.");
} finally {
  await browser?.close();
  await server.close();
}
