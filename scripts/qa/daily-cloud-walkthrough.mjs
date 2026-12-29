import assert from "node:assert/strict";
import { once } from "node:events";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parentPort, Worker, workerData } from "node:worker_threads";
import { chromium, firefox, webkit } from "playwright";
import { authOrigin, enginePhoto, isolateBrowser, simulateCamera } from "./daily-cloud-fixtures.mjs";
import { signInWithQaPassword, writeJson } from "./qa-utils.mjs";

const engines = { chromium, firefox, webkit };
const screens = [
  [320, 568], [360, 740], [375, 667], [390, 844], [412, 915],
  [430, 932], [844, 390], [768, 1024], [1024, 768], [1440, 900],
];
const journeys = [
  "guest", "account-chat", "sign-out", "shop", "search", "export", "draft", "zoom",
  "feedback", "missing", "early-access", "pricing", "throttled", "exhausted", "chat-rate",
];
const photoBytes = readFileSync(enginePhoto).toString("base64");
const byRole = (page, role, name) => page.getByRole(role, { name, exact: true });
const button = (page, name) => byRole(page, "button", name);
const link = (page, name) => byRole(page, "link", name);
const heading = (page, name) => byRole(page, "heading", name).first();

async function checkLayout(page) {
  const overflow = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
  assert.ok(overflow <= 1, "Horizontal overflow by " + overflow + "px on " + new URL(page.url()).pathname);
}

async function checkControl(locator) {
  await locator.scrollIntoViewIfNeeded();
  const metrics = await locator.evaluate(el => {
    const { width, height, x, y } = el.getBoundingClientRect();
    const hit = el.ownerDocument.elementFromPoint(x + width / 2, y + height / 2);
    el.focus();
    return { width, height, reachable: el.contains(hit), focused: el.ownerDocument.activeElement === el };
  });
  assert.ok(metrics.reachable && metrics.focused && metrics.height >= 44 && metrics.width >= 44,
    "Control is obstructed, unfocusable or too small: " + locator + " " + JSON.stringify(metrics));
}

async function checkContrast(locator, minimum) {
  const contrast = await locator.evaluate(el => {
    const ctx = el.ownerDocument.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const luminance = color => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const v = Array.from(ctx.getImageData(0, 0, 1, 1).data, channel => channel / 255)
        .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return v[0] * 0.2126 + v[1] * 0.7152 + v[2] * 0.0722;
    };
    let parent = el;
    while (parent.parentElement && globalThis.getComputedStyle(parent).backgroundColor === "rgba(0, 0, 0, 0)") parent = parent.parentElement;
    const fg = luminance(globalThis.getComputedStyle(el).color);
    const bg = luminance(globalThis.getComputedStyle(parent).backgroundColor);
    return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
  });
  assert.ok(contrast >= minimum, locator + " contrast: " + contrast.toFixed(2));
}

async function checkHeading(page, name) {
  const title = heading(page, name);
  await title.waitFor();
  await checkContrast(title, 3);
  await checkLayout(page);
}

async function walk(page, origin, journey, record) {
  const goto = path => page.goto(origin + path, { waitUntil: "domcontentloaded" });
  const request = async (path, control) => {
    const [response] = await Promise.all([page.waitForResponse(r => r.url() === origin + path), control.click()]);
    return response;
  };
  const download = async control => {
    const [file] = await Promise.all([page.waitForEvent("download"), control.click()]);
    return readFileSync(await file.path(), "utf8");
  };
  const upload = button(page, "Upload photo");
  const saved = link(page, "Open saved scan history");
  const workspace = page.getByTestId("scan-analysis-workspace");
  const signedIn = ["account-chat", "pricing", "shop", "sign-out"].includes(journey);
  if (signedIn) {
    await signInWithQaPassword(page, origin, { email: "qa@example.invalid", password: "Synthetic-test-only!" });
  } else {
    await goto("/auth");
    await checkHeading(page, "Sign in to DeepSpec");
    await button(page, "Continue as guest").click();
    await page.waitForURL(origin + "/scan");
  }
  await upload.waitFor();
  await record("auth-login", signedIn ? "Fixture account signed in" : "Guest session verified");
  await checkControl(saved);
  await checkControl(upload);
  await checkLayout(page);
  assert.ok(!/getUserMedia is not implemented/i.test(await page.locator("main").innerText()));
  await record("daily-responsive", "Camera fallback, history, focus, touch targets and width checked");

  if (journey === "sign-out") {
    await saved.click();
    const [logout] = await Promise.all([
      page.waitForResponse(r => r.url().startsWith(authOrigin + "/auth/v1/logout")),
      button(page, "Sign out").click(),
    ]);
    assert.equal(logout.status(), 204);
    await page.waitForFunction(() => !localStorage.getItem("deep-spec:sign-out-pending"));
    await page.waitForURL(origin + "/auth");
    await goto("/history");
    await button(page, "Continue as guest").waitFor();
    assert.equal(new URL(page.url()).pathname, "/auth");
    return record("sign-out", "Protected history requires a new session");
  }
  if (journey === "missing") {
    await goto("/result/not-on-device");
    await heading(page, "Saved scan unavailable").waitFor();
    await link(page, "Open saved scans").click();
    await heading(page, "Saved scans").waitFor();
    await goto("/result/not-on-device/chat");
    await heading(page, "Could not load scan").waitFor();
    await link(page, "Saved scans").click();
    await heading(page, "Scan your first part").waitFor();
    return record("missing", "Both invalid deep links recover to the empty library");
  }
  if (journey === "pricing" || journey === "early-access") {
    await saved.click();
    await link(page, "Join").click();
    await checkHeading(page, "Early access");
    if (journey === "early-access") {
      const email = page.getByLabel("Email", { exact: true });
      await checkControl(email);
      await email.fill("qa@example.invalid");
      await page.getByLabel("What should Deep Spec solve?", { exact: true }).fill("Which connector is in the photo?");
      await button(page, "Save waitlist entry").click();
      await page.getByRole("status").filter({ hasText: "Saved on this device. Cloud sync is off for this build." }).waitFor();
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByText("Device data and cloud connection", { exact: true }).click();
      const count = page.locator("dl > div").filter({ hasText: "Local waitlist entries" }).locator("dd");
      assert.equal(await count.innerText(), "1");
      return record("early-access", "Synthetic signup stored only in the isolated browser");
    }
    await link(page, "Pricing").click();
    await heading(page, "DeepSpec Plus").waitFor();
    await checkLayout(page);
    const response = await request("/api/account-entitlement", link(page, "Account"));
    assert.equal(response.status(), 200);
    assert.equal((await response.json()).entitlement.status, "free");
    await checkHeading(page, "Your DeepSpec access");
    await page.getByText("Free preview", { exact: true }).waitFor();
    await checkContrast(page.getByText("Remaining", { exact: true }), 4.5);
    assert.equal(await page.getByText("Remaining", { exact: true }).locator("..").locator("p").last().innerText(), "5");
    return record("pricing", "Free account entitlement verified without checkout");
  }
  if (journey === "shop") {
    await saved.click();
    await link(page, "Shop").click();
    await link(page, "New job").click();
    await checkHeading(page, "New job");
    for (const [label, value] of [["Job title", "Charging check"], ["Technician", "QA technician"],
      ["Symptom / complaint", "Check the connector"], ["Year", "2019"], ["Make", "Honda"], ["Model", "Civic"],
      ["Customer name", "Fixture Customer"], ["Plate", "QA76543"]]) {
      const field = page.getByRole("textbox", { name: new RegExp("^" + label) });
      assert.ok(await field.evaluate(el => parseFloat(globalThis.getComputedStyle(el).fontSize) >= 16), "Small text in " + label);
      await field.fill(value);
    }
    await button(page, "Start scan").click();
    await page.waitForURL(/\/scan\?jobId=/);
    await page.locator('a[href^="/shop/jobs/"]').click();
    await checkHeading(page, "Charging check");
    await link(page.locator("header"), "Scan part").click();
    await upload.waitFor();
    // Numeric UUIDs can keep the hyphens unbroken in Firefox. Exercise that case on every shop run.
    await page.evaluate(() => {
      let sequence = 0;
      globalThis.crypto.randomUUID = () => "88888888-8888-4888-8888-" + String(++sequence).padStart(12, "0");
    });
    await record("shop", "Job intake, vehicle, scanner link and return to the correct job");
  }

  let analyze;
  if (journey === "camera") {
    await simulateCamera(page, photoBytes);
    await button(page, "Try camera again").click();
    await page.waitForFunction(() => {
      const video = globalThis.document.querySelector("video");
      return video?.videoWidth === 1280 && video.readyState >= 2 && !video.paused;
    });
    const ready = page.getByText("READY", { exact: true });
    assert.ok(await ready.evaluate(el => el.getBoundingClientRect().top >= el.ownerDocument.querySelector("header").getBoundingClientRect().bottom - 1),
      "Camera status overlaps navigation");
    analyze = button(page, "Scan now");
    await checkControl(analyze);
    await record("scanner", "Recovered from camera denial with a 1280 by 960 fixture stream");
  } else {
    const [picker] = await Promise.all([page.waitForEvent("filechooser"), upload.click()]);
    await picker.setFiles(enginePhoto);
    const review = byRole(page, "dialog", "Review inspection photos");
    await review.waitFor();
    if (journey === "draft") {
      await button(review, "Keep draft and close").click();
      await page.reload({ waitUntil: "domcontentloaded" });
      await button(page, "Resume 1-photo draft").click();
      await review.waitFor();
    }
    assert.equal(await review.getByRole("img").count(), 1);
    assert.ok((await review.getByRole("img").getAttribute("src")).endsWith("," + photoBytes), "Review photo changed");
    analyze = button(review, "Analyze 1 photo");
    await record("scanner", "Uploaded and reviewed the engine fixture");
  }
  if (["throttled", "exhausted", "provider"].includes(journey)) await page.setExtraHTTPHeaders({ "x-qa-scenario": journey });
  const response = await request("/api/identify", analyze);
  const expected = journey === "throttled" ? 429 : journey === "exhausted" ? 402 : 200;
  assert.equal(response.status(), expected, "Unexpected identification response");
  await workspace.waitFor();
  await workspace.getByText(/Saved on this device/i).first().waitFor();
  if (response.ok()) {
    assert.equal(await page.getByRole("button", { name: /^Resume .*draft/ }).count(), 0, "A completed scan still offers the same draft");
  } else {
    const resume = button(workspace, "Resume 1-photo draft");
    await checkControl(resume);
    await resume.click();
    const draft = byRole(page, "dialog", "Review inspection photos");
    await draft.waitFor();
    assert.ok((await draft.getByRole("img").getAttribute("src")).endsWith("," + photoBytes), "Failed scan lost its draft photo");
    await button(draft, "Keep draft and close").click();
    await draft.waitFor({ state: "hidden" });
  }
  if (journey === "provider") {
    const { result, modelRun } = await response.json();
    assert.ok(result?.partName?.trim() && modelRun?.provider === "gemini", "Expected an identification from the staging provider");
    await heading(workspace, result.partName).waitFor();
    return record("scanner-ai-engine", "One provider identification displayed and saved locally with a fixture session");
  }
  if (journey === "exhausted") {
    await workspace.getByText(/No scan credits are available/).waitFor();
    assert.equal(await button(workspace, "Retry analysis").count(), 0);
    await link(workspace, "Open AI view").click();
    await heading(page, "No scan credits remaining").waitFor();
    const access = await request("/api/account-entitlement", link(page, "View account"));
    assert.equal(access.status(), 200);
    assert.equal((await access.json()).entitlement.status, "verification_required");
    await checkHeading(page, "Your DeepSpec access");
    await page.getByText(/export.*before signing out/i).waitFor();
    await link(page, "Open saved scans").click();
    await heading(page, "Saved scans").waitFor();
    await button(page, "Export JSON").waitFor();
    return record("exhausted", "HTTP 402 kept the guest photo and led back to the saved library for export");
  }
  if (journey === "throttled") {
    assert.equal(response.headers()["retry-after"], "60");
    await workspace.getByText(/Try again in a few minutes/i).waitFor();
    await page.setExtraHTTPHeaders({});
    await link(workspace, "Review and retry").click();
    const resultPath = new URL(page.url()).pathname;
    const retry = await request("/api/identify", button(page, "Try again later"));
    assert.equal(retry.status(), 200);
    await heading(page, "Alternator").waitFor();
    await page.reload({ waitUntil: "domcontentloaded" });
    await heading(page, "Alternator").waitFor();
    assert.equal(new URL(page.url()).pathname, resultPath);
    await goto("/history");
    await page.locator('a[href^="/result/"]').filter({ hasText: "Alternator" }).waitFor();
    assert.equal(await page.locator('a[href^="/result/"]').count(), 1, "Retry created a duplicate scan");
    return record("throttled", "HTTP 429 followed by a successful retry of the same saved photo");
  }
  await heading(workspace, "Alternator").waitFor();
  await checkLayout(page);
  await record("scanner-ai-engine", "Identification handler rendered a simulated Alternator result");
  if (journey === "shop") {
    const jobId = new URL(page.url()).searchParams.get("jobId");
    assert.ok(jobId, "Scanner lost the active job");
    await goto("/shop/jobs/" + encodeURIComponent(jobId));
    await checkHeading(page, "Charging check");
    await page.locator('a[href^="/result/"]').filter({ hasText: "Alternator" }).waitFor();
    const notes = byRole(page, "textbox", "Notes");
    const status = byRole(page, "combobox", "Status");
    await notes.fill("Check the pulley before ordering.");
    await status.selectOption("ready_for_review");
    assert.equal(await button(page, "Quick text summary").isDisabled(), true, "Unsaved job could be exported");
    await button(page, "Save job").click();
    await page.getByText(/Job updated on this device/).waitFor();
    await page.reload({ waitUntil: "domcontentloaded" });
    assert.equal(await notes.inputValue(), "Check the pulley before ordering.");
    assert.equal(await status.inputValue(), "ready_for_review");
    await page.getByText("Fixture Customer", { exact: true }).waitFor();
    const summary = await download(button(page, "Quick text summary"));
    for (const expected of ["Charging check", "QA technician", "Civic", "Scans: 1", "Alternator", "Fitment:"]) {
      assert.ok(summary.includes(expected), "Missing from job summary: " + expected);
    }
    await record("job-summary", "Job scan, technician notes, review status and downloaded text summary verified");
    const overview = byRole(page, "combobox", "Overview inspection");
    assert.equal(await overview.inputValue(), "", "Report cannot pick a customer's inspection automatically");
    const [scanId] = await overview.selectOption({ index: 1 });
    assert.match(scanId, /^88888888-8888-4888-8888-\d{12}$/);
    await button(page, "Inspection report with photos").click();
    for (const label of ["Include saved VIN", "Include private scan and vehicle notes", "Include original diagnostic files, unredacted"]) {
      assert.equal(await byRole(page, "checkbox", label).isChecked(), false);
    }
    await button(page, "Prepare report").click();
    await heading(page, "Review this snapshot").waitFor();
    await checkContrast(page.getByText("Optional details", { exact: true }), 4.5);
    await checkLayout(page);
    await page.getByText("Review included photos", { exact: true }).click();
    const included = byRole(page, "img", "Alternator, photo 1: overview");
    await included.waitFor();
    assert.equal(await included.getAttribute("src"), "data:image/jpeg;base64," + photoBytes);
    await checkLayout(page);
    const offlineNote = "Cloud history is off for this build.";
    await heading(page, "Missing evidence (1)").waitFor();
    await page.getByRole("alert").filter({ hasText: offlineNote }).waitFor();
    await record("report-review", "Verified private options are off and the missing cloud map is disclosed");
    const html = await download(button(page, "Download with missing evidence"));
    assert.ok(html.includes(offlineNote), "Offline inspection omitted the cloud-history warning");
    assert.ok(html.includes('id="job-report-scope"') && html.includes(scanId) && html.includes("Alternator"));
    assert.ok(html.includes("data:image/jpeg;base64," + photoBytes), "Inspection report did not preserve the original");
    assert.ok(!/Fixture Customer|QA76543|Check the pulley before ordering/i.test(html), "Report exposed private job data");
    return record("handoff", "Downloaded the selected inspection with its original photo and checked private fields were excluded");
  }
  if (journey === "zoom") {
    await button(workspace, "Original").click();
    await button(workspace, "Zoom in photo").click();
    await button(workspace, "Zoom out photo").click();
    await button(workspace, "Close result card").click();
    await button(page, "Resume 1-photo draft").waitFor();
    return record("zoom", "Photo view switched, zoomed and closed without losing the draft");
  }
  await link(workspace, "Saved scans").click();
  const resultLink = page.locator('a[href^="/result/"]').filter({ hasText: "Alternator" });
  await resultLink.waitFor();
  await checkLayout(page);
  if (journey === "search") {
    const search = byRole(page, "textbox", "Search saved scans");
    await page.getByText("1 saved scan", { exact: true }).waitFor();
    await checkControl(search);
    await checkControl(byRole(page, "combobox", "Filter category"));
    await search.fill("unlikely-search-fixture");
    await resultLink.waitFor({ state: "hidden" });
    await checkControl(button(page, "Clear filters"));
    await button(page, "Clear filters").click();
    await resultLink.waitFor();
    await byRole(page, "combobox", "Filter category").selectOption("electrical");
    await resultLink.waitFor();
  }
  if (journey === "export") {
    const data = JSON.parse(await download(button(page, "Export JSON")));
    assert.match(JSON.stringify(data), /Alternator/);
    return record("export", "Downloaded and parsed the saved scan JSON");
  }
  await record("saved-history", "Inspection found in the saved library");
  await resultLink.click();
  await byRole(page, "heading", "Alternator").first().waitFor();
  await button(page, "Original").click();
  const photo = byRole(page, "img", "Captured car part");
  await photo.evaluate(el => el.decode());
  assert.ok((await photo.getAttribute("src")).startsWith("data:image/"), "Reopened photo missing");
  await checkLayout(page);
  await record("result-detail", "Reopened the saved result and decoded its original photo");
  if (journey === "camera") {
    assert.deepEqual(await photo.evaluate(el => [el.naturalWidth, el.naturalHeight]), [1280, 960], "Saved photo lost resolution");
    const strip = byRole(page, "navigation", "Inspection photos");
    assert.equal(await strip.getByRole("button").first().getAttribute("aria-pressed"), "true");
    if (await strip.getByRole("button").count() === 2) await strip.getByText(/Photo 2 is a crop of Photo 1/).waitFor();
    return record("camera", "Saved camera original retained full resolution and opened before any derived crop");
  }
  if (journey === "feedback") {
    await button(page, "Why or why not").click();
    const note = page.getByLabel("Why or why not", { exact: true });
    await note.fill("Please verify the connector.");
    await page.reload({ waitUntil: "domcontentloaded" });
    assert.equal(await note.inputValue(), "Please verify the connector.");
    return record("feedback", "Correction text survived reload");
  }
  if (!["guest", "account-chat", "chat-rate"].includes(journey)) return;

  await link(page, "Ask DeepSpec").click();
  const question = page.getByLabel("Ask a follow-up question");
  await question.fill("What detail should I photograph for you?");
  await checkControl(button(page, "Send"));
  if (journey === "chat-rate") await page.setExtraHTTPHeaders({ "x-qa-scenario": journey });
  const reply = await request("/api/chat", button(page, "Send"));
  if (journey === "chat-rate") {
    assert.equal(reply.status(), 429);
    const guidance = page.getByText(/AI provider is rate-limited/i).first();
    await guidance.waitFor();
    assert.ok(await guidance.evaluate(el => el.parentElement.clientHeight >= 44), "Chat error guidance collapsed");
    assert.equal(await button(page, "Retry last question").count(), 0);
    return record("chat-rate", "Chat presented quota guidance without repeating the request");
  }
  assert.equal(reply.status(), 200);
  const log = byRole(page, "log", "Conversation");
  await log.getByText(/Compare the connector and pulley/).waitFor();
  await checkLayout(page);
  assert.ok(await log.evaluate(el => el.clientHeight >= 100), "Conversation is too short to read");
  await record("result-chat", "Chat handler and visible reply verified");
  if (journey === "account-chat") {
    await page.getByRole("checkbox", { name: /Research web/ }).check();
    await question.fill("Which reference should I use?");
    await checkControl(button(page, "Send"));
    await checkLayout(page);
    await page.reload({ waitUntil: "domcontentloaded" });
    await log.getByText(/Compare the connector and pulley/).waitFor();
    return record("account-chat", "Conversation survived refresh");
  }
  await goto("/early-access");
  await checkHeading(page, "Early access");
  await heading(page, "Join the waitlist").waitFor();
  await record("early-access", "Waitlist form available");
  for (const path of ["identify", "chat", "billing-checkout", "billing-portal", "vehicle-reference"]) {
    const guard = await page.request.get(origin + "/api/" + path, { maxRedirects: 0 });
    assert.equal(guard.status(), 405, path + " method guard");
    await guard.dispose();
  }
  await record("api-method-guards", "Five API handlers rejected GET");
}

export async function runCase(browser, origin, directory, spec, capture) {
  const { width, height, engine, motion, journey } = spec;
  const id = [engine, width + "x" + height, motion, journey].join("-");
  const started = Date.now();
  const context = await browser.newContext({
    viewport: { width, height }, hasTouch: width <= 1024, reducedMotion: motion,
    isMobile: engine !== "firefox" && width <= 1024, serviceWorkers: "block",
  });
  const errors = [];
  const network = [];
  const steps = [];
  await isolateBrowser(context, origin);
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => {
    if (msg.type() === "error" && !/Failed to load resource.*(?:402|429)/.test(msg.text())) errors.push(msg.text().slice(0, 160));
  });
  page.on("response", r => {
    const url = new URL(r.url());
    if (url.pathname.startsWith("/api/")) network.push([url.pathname, r.status()]);
    if (r.status() >= 400 && !(url.pathname === "/api/identify" && (
      (journey === "throttled" && r.status() === 429) || (journey === "exhausted" && r.status() === 402)
    )) && !(journey === "chat-rate" && url.pathname === "/api/chat" && r.status() === 429)) {
      errors.push(url.pathname + " HTTP " + r.status());
    }
  });
  const record = async (name, details) => {
    if (capture) await page.screenshot({ path: join(directory, id + "-" + name + ".png") });
    steps.push({ name, status: "pass", details });
  };
  let failure;
  try {
    if (capture) await context.tracing.start({ screenshots: true, snapshots: true });
    await walk(page, origin, journey, record);
    if (journey === "guest") assert.equal(steps.length, 9, "Incomplete daily walkthrough");
    if (journey === "camera") assert.deepEqual(network.filter(([path]) => path === "/api/identify"), [["/api/identify", 200]]);
    await checkLayout(page);
    assert.deepEqual(errors, []);
  } catch (error) {
    failure = error.message.slice(0, 650);
    await page.screenshot({ path: join(directory, id + "-failure.png"), timeout: 4000 }).catch(() => {});
  } finally {
    if (capture) await context.tracing.stop({ path: join(directory, id + ".zip") });
    await context.close();
  }
  return { id, ...spec, status: failure ? "fail" : "pass", steps, network, failure, errors, elapsedMs: Date.now() - started };
}

// On Windows, WebKit may exit while Playwright is still waiting for its pipes to close.
// Only start the shutdown deadline after every completed case is on disk.
export async function collectWebKitScreen(worker, expected) {
  let rows, timer;
  let stalled = false;
  worker.once("message", results => {
    rows = results;
    timer = setTimeout(() => {
      stalled = true;
      console.warn("WebKit shutdown timed out. Closing only this viewport worker. Results recorded:", rows.length);
      void worker.terminate();
    }, 30_000);
  });
  try {
    const [code] = await once(worker, "exit");
    if (rows?.length !== expected || (code !== 0 && !stalled)) {
      throw new Error(`WebKit worker exited with code ${code} after ${rows?.length ?? 0} of ${expected} cases.`);
    }
    return rows;
  } finally {
    clearTimeout(timer);
  }
}

async function runScreen({ origin, directory, mode, engine, width, height }) {
  const rows = [];
  const matrix = mode === "matrix";
  const selected = matrix ? (engine === "chromium" ? [...journeys, "camera"] : journeys)
    : [mode === "live" ? "provider" : "guest"];
  const browser = await engines[engine].launch();
  try {
    for (const motion of matrix ? ["reduce", "no-preference"] : ["reduce"]) {
      for (const journey of selected) {
        const spec = { width, height, engine, motion, journey };
        const sample = width === 390 && motion === "reduce" && ["guest", "shop", "camera"].includes(journey);
        const row = await runCase(browser, origin, directory, spec, mode === "synthetic" || sample);
        appendFileSync(join(directory, "walkthroughs.jsonl"), JSON.stringify(row) + "\n");
        if (row.status === "fail") console.error(row.id, row.failure);
        rows.push(row);
      }
    }
    return rows;
  } finally {
    if (workerData?.deepspecWebKit) parentPort.postMessage(rows);
    await browser.close();
  }
}

if (workerData?.deepspecWebKit) await runScreen(workerData.deepspecWebKit);

export async function runWalkthroughs(origin, directory, { mode, withinWindow, browserEnv }) {
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "walkthroughs.jsonl"), "");
  const results = [];
  const matrix = mode === "matrix";
  const widths = mode === "live" ? [390] : [320, 390, 430];
  const profiles = matrix ? screens : screens.filter(([width]) => widths.includes(width));
  for (const engine of matrix ? Object.keys(engines) : ["chromium"]) {
    for (const [width, height] of profiles) {
      if (!withinWindow()) return results;
      const screen = { origin, directory, mode, engine, width, height };
      const rows = engine === "webkit" && process.platform === "win32"
        ? await collectWebKitScreen(new Worker(new URL(import.meta.url), {
          workerData: { deepspecWebKit: screen }, env: browserEnv,
        }), journeys.length * 2)
        : await runScreen(screen);
      results.push(...rows);
      console.log(engine, width, results.length, "walkthroughs,", results.filter(x => x.status === "fail").length, "failed");
    }
  }
  writeJson(join(directory, "walkthroughs.json"), results);
  return results;
}
