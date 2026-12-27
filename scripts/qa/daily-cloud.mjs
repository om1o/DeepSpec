import { spawn } from "node:child_process";
import { once } from "node:events";
import { appendFileSync, readFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { join, resolve } from "node:path";
import { DEEPSPEC_QA_SCENARIOS, writeJson } from "./qa-utils.mjs";

const timeZone = "America/New_York";
const easternClock = new Intl.DateTimeFormat("en-US", {
  timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const mockSupabase = "https://daily-qa.invalid";
const qaDir = resolve(process.env.QA_ARTIFACT_DIR || join("artifacts", "qa", new Date().toISOString().replace(/[:.]/g, "-")));
const statuses = ["pass", "fail", "blocked", "not run"];

function phaseWindow(phase, now, startedAt) {
  const parts = easternClock.formatToParts(now);
  const minute = Number(parts.find((part) => part.type === "hour").value) * 60 +
    Number(parts.find((part) => part.type === "minute").value);
  const limit = phase === "work" ? 18 * 60 + 30 : 20 * 60;
  const sameDay = now.toLocaleDateString("en-US", { timeZone }) === startedAt.toLocaleDateString("en-US", { timeZone });
  const open = sameDay && minute >= 6 * 60 && minute < limit;
  return { open, minutes: open ? limit - minute : 0 };
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function runNode(file, args, env, timeout) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [file, ...args], { env, stdio: "inherit" });
    const timer = setTimeout(() => child.kill(), timeout);
    child.once("error", () => { clearTimeout(timer); done(); });
    child.once("close", () => { clearTimeout(timer); done(); });
  });
}

function waitForApp(server) {
  return new Promise((ready, reject) => {
    const unavailable = () => reject(new Error("Daily QA could not start its own loopback Vite server on an available port."));
    const timer = setTimeout(unavailable, 120_000);
    server.once("error", (error) => { clearTimeout(timer); reject(error); });
    server.once("exit", () => { clearTimeout(timer); unavailable(); });
    server.once("message", (port) => { clearTimeout(timer); ready(port); });
  });
}

async function browserChecks(mode, startedAt) {
  if (mode === "live" && !process.env.DAILY_QA_GEMINI_KEY) {
    writeJson(join(qaDir, "status.json"), [{ name: "scanner-ai-engine", status: "blocked", details: "Staging provider key is missing." }]);
    return;
  }

  // The synthetic server and browser must never inherit developer or Actions credentials.
  const synthetic = mode === "synthetic";
  const systemKeys = ["PATH", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR", "PLAYWRIGHT_BROWSERS_PATH", "CI"];
  const env = {
    ...(synthetic ? Object.fromEntries(Object.entries(process.env).filter(([key]) => systemKeys.includes(key.toUpperCase()))) : process.env),
    DEEP_SPEC_DAILY_BROWSER: mode,
    VITE_SUPABASE_URL: mockSupabase,
    VITE_SUPABASE_PUBLISHABLE_KEY: "daily-qa-browser-fixture",
    GEMINI_API_KEY: mode === "live" ? process.env.DAILY_QA_GEMINI_KEY : "",
    GEMINI_MODEL: "gemini-2.5-flash-lite",
    GEMINI_FALLBACK_MODELS: "",
    GROQ_API_KEY: "",
    HF_TOKEN: "",
    VITE_ENABLE_ON_DEVICE_FALLBACK: "false",
    DAILY_QA_GEMINI_KEY: "",
  };
  const server = spawn(process.execPath, [import.meta.filename, "serve"], {
    env,
    stdio: ["ignore", mode === "live" ? "ignore" : "inherit", mode === "live" ? "ignore" : "inherit", "ipc"],
  });
  const results = [];

  try {
    env.QA_BASE_URL = "http://127.0.0.1:" + await waitForApp(server);
    if (synthetic) {
      const { fixtureCredentials } = await import("./daily-synthetic.mjs");
      env.VITE_SUPABASE_URL = env.QA_BASE_URL;
      env.DEEPSPEC_AUTH_TEST_EMAIL = fixtureCredentials.email;
      env.DEEPSPEC_AUTH_TEST_PASSWORD = fixtureCredentials.password;
    }
    const doctorEnv = {
      ...env,
      DEEPSPEC_QA_BASE_URL: env.QA_BASE_URL,
      GEMINI_API_KEY: "",
      VITE_SUPABASE_URL: synthetic ? env.VITE_SUPABASE_URL : "",
      VITE_SUPABASE_PUBLISHABLE_KEY: synthetic ? env.VITE_SUPABASE_PUBLISHABLE_KEY : "",
      QA_ARTIFACT_DIR: join(qaDir, "doctor"),
    };
    await runNode("scripts/qa/qa-doctor.mjs", [], doctorEnv, 90_000);
    const report = readJson(join(qaDir, "doctor", "qa-doctor.json"));
    const doctor = report?.baseUrl === env.QA_BASE_URL ? report : null;
    const failed = doctor?.checks.filter((check) => check.status === "failed" && (synthetic || check.classification !== "missing env")) ?? [];
    const doctorStatus = !doctor || failed.length ? "blocked" : doctor.overall === "passed" ? "pass" : "blocked";
    results.push({
      name: "qa-doctor",
      status: doctorStatus,
      details: !doctor || failed.length
        ? "Preflight found a browser or environment problem. See the QA doctor report."
        : "Loopback and browser preflight ran. Live auth and database configuration are verified separately.",
    });

    const widths = mode === "live" ? [390] : [320, 390, 430];
    const scenarios = mode === "live"
      ? ["scanner-ai-engine"]
      : [...DEEPSPEC_QA_SCENARIOS, "daily-responsive"];
    for (const width of widths) {
      const window = phaseWindow("qa", new Date(), startedAt);
      const withinWindow = !process.env.GITHUB_ACTIONS || process.env.GITHUB_EVENT_NAME === "pull_request" || window.minutes >= 5;
      const preflightReady = Boolean(doctor && !failed.length);
      const mayRun = withinWindow && preflightReady;
      const evidenceDir = join(qaDir, String(width));
      if (mayRun) {
        await runNode("scripts/qa/real-website-tester.mjs", [
          "--headless", ...scenarios.flatMap((scenario) => ["--scenario", scenario]),
        ], { ...env, GEMINI_API_KEY: "", DEEP_SPEC_DAILY_WIDTH: String(width), QA_ARTIFACT_DIR: evidenceDir }, 240_000);
      }
      const report = mayRun ? readJson(join(evidenceDir, "report.json")) : null;
      for (const scenario of scenarios) {
        const result = report?.results.find((candidate) => candidate.name === scenario);
        results.push({
          name: `${width}px ${scenario}`,
          status: result?.status ?? (withinWindow ? "blocked" : "not run"),
          details: result?.details ?? (withinWindow ? "No browser result. Inspect the QA doctor report and run log." : "Eastern cutoff reached."),
        });
      }
    }
  } catch (error) {
    results.push({ name: "browser setup", status: "blocked", details: error.message });
  } finally {
    if (server.connected) server.disconnect();
    else server.kill();
    writeJson(join(qaDir, "status.json"), results);
  }
  if (results.some((result) => result.status === "fail" || (result.status === "blocked" && result.name !== "qa-doctor"))) {
    process.exitCode = 1;
  } else if (results.some((result) => result.status === "not run")) {
    process.exitCode = 2;
  }
}

function writeSummary(mode, startedAt) {
  const entries = readJson(join(qaDir, "status.json")) ?? [{ name: mode, status: "not run", details: "No browser results were recorded." }];
  const counts = statuses.map((status) => entries.filter((entry) => entry.status === status).length);
  const heading = mode === "live" ? "Hosted provider smoke" : "Synthetic phone browser QA";
  const safe = (value) => String(value).replace(/[\r\n|<>]/g, " ").slice(0, 480);
  const lines = [
    `### ${heading}`, "",
    `Commit: \`${process.env.GITHUB_SHA || "local"}\`. Actual start: ${startedAt.toLocaleString("en-US", { timeZone })} Eastern.`, "",
    statuses.map((status, index) => `${status} **${counts[index]}**`).join(" · "), "",
    "| Check | Result | Evidence |", "| --- | --- | --- |",
    ...entries.map((entry) => `| ${safe(entry.name)} | ${safe(entry.status)} | ${safe(entry.details)} |`), "",
  ];
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  else console.log(lines.join("\n"));
}

const [command, option, testTime] = process.argv.slice(2);
const startedAt = new Date(process.env.DAILY_CLOUD_STARTED_AT || Date.now());
if (command === "serve" && process.env.DEEP_SPEC_DAILY_BROWSER === "synthetic") {
  const { serveSynthetic } = await import("./daily-synthetic.mjs");
  await serveSynthetic();
} else if (command === "serve") {
  process.once("disconnect", () => process.exit());
  const { createServer } = await import("vite");
  const app = await createServer({
    configLoader: "native",
    server: { hmr: false, middlewareMode: true, watch: null },
  });
  const server = createHttpServer(app.middlewares);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  process.send?.(server.address().port);
} else if (command === "window") {
  const now = testTime ? new Date(testTime) : new Date();
  const phase = phaseWindow(option, now, process.env.DAILY_CLOUD_STARTED_AT ? startedAt : now);
  const output = `open=${phase.open}\nminutes=${phase.minutes}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
  else process.stdout.write(output);
} else if (command === "browser" && ["synthetic", "live"].includes(option)) {
  await browserChecks(option, startedAt);
} else if (command === "summary" && ["synthetic", "live"].includes(option)) {
  writeSummary(option, startedAt);
} else {
  throw new Error("Expected window, browser, or summary.");
}
