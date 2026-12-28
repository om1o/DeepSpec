// Development smoke checks only. Expected labels never enter a request.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createServer } from "vite";
import { buildEvalViteServerOptions } from "./eval-identify.mjs";
import { checkPhotoChat, contrastCases, engineCases, fieldCases, inspectionCases, labelCases, vehicleCases, markingCases, photoCases, scoreMarkings, scorePhotoRun } from "./part-photo-fixtures.mjs";

const suites = { inspection: inspectionCases, contrast: contrastCases, "engine-room": engineCases,
  ...fieldCases, vehicles: vehicleCases, markings: markingCases, labels: labelCases };

const { values: flags } = parseArgs({ options: {
  live: { type: "boolean" }, crop: { type: "boolean" }, "with-chat": { type: "boolean" }, replay: { type: "string" },
  selection: { type: "boolean" },
  ...Object.fromEntries(Object.keys(suites).map(name => [name, { type: "boolean" }])),
} });
const { live = false, replay } = flags;
const selected = Object.keys(suites).filter(name => flags[name]);
if (selected.length > 1) throw new Error("Choose one set of fixtures at a time.");
const readLabels = flags.markings || flags.labels;
if (readLabels && (flags.crop || flags["with-chat"])) throw new Error("Marking checks already use chat with an exact crop.");
if (flags.crop && flags.selection) throw new Error("Choose either --crop (camera padding) or --selection (exact).");
const cropMode = flags.selection || readLabels ? "selection" : flags.crop ? "camera" : "rectangle";
const crop = cropMode !== "rectangle";
const cases = suites[selected[0]] ?? photoCases;
const rows = [];
const replies = [];

function report() {
  const summary = readLabels ? scoreMarkings(rows, cases) : scorePhotoRun(rows, cases);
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
    const browserEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(?:path|systemroot|temp|tmp|tmpdir|windir|home|userprofile|localappdata|appdata|lang|ld_library_path)$/i.test(key)));
    browser = await chromium.launch({ headless: true, env: browserEnv });
    page = await browser.newPage();
  }
  const { createIdentifyResponse, validateIdentifyRequest } = await server.ssrLoadModule("/server/identify.shared.ts");
  for (const { id, photo: [file, hash], box: [x, y, width, height], expected, vehicle } of cases) {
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
    if (vehicle) {
      const { confirmVehicleContextField } = await server.ssrLoadModule("/src/lib/vehicleContext.ts");
      body.vehicleContext = Object.keys(vehicle).reduce((context, field) => confirmVehicleContextField(context, field, true), vehicle);
    }
    if (validateIdentifyRequest(body)) throw new Error("Invalid fixture request");
    if (!live) continue;
    if (readLabels) {
      const { createChatResponse } = await server.ssrLoadModule("/server/chat.shared.ts");
      const { MARKING_QUESTION } = await server.ssrLoadModule("/src/lib/markingQuestion.ts");
      const chat = await createChatResponse({
        ...body,
        userMessage: MARKING_QUESTION,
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
      ...(vehicle ? { vehicle } : {}),
      top: result.primaryPart?.partName ?? result.partName, name: result.partName,
      scene: result.sceneObjects?.map(({ name, rectangle, primary }) => ({ name, rectangle, primary })),
      confidence: result.confidence, fitment: result.fitmentConfidence, evidence: result.evidence,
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
      replies.push(chat.body.message);
      console.log(JSON.stringify({ chat: replies[0] }));
    }
  }
  if (live) report();
  else console.log(cases.length + " fixture requests validated offline. No model called.");
} finally {
  await browser?.close();
  await server.close();
}
