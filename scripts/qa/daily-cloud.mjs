import { spawn } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { writeJson } from "./qa-utils.mjs";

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
  if (mode === "live" && !process.env.DAILY_QA_GEMINI_KEY?.trim()) {
    writeJson(join(qaDir, "status.json"), [{ name: "scanner-ai-engine", status: "blocked", details: "Staging provider key is missing." }]);
    process.exitCode = 1;
    return;
  }

  const env = {
    ...process.env,
    DEEP_SPEC_DAILY_BROWSER: mode,
    VITE_SUPABASE_URL: mockSupabase,
    VITE_SUPABASE_PUBLISHABLE_KEY: "daily-qa-browser-fixture",
    GEMINI_API_KEY: mode === "live" ? process.env.DAILY_QA_GEMINI_KEY : "fixture",
    GEMINI_MODEL: "gemini-2.5-flash-lite",
    GEMINI_FALLBACK_MODELS: "",
    GROQ_API_KEY: "",
    HF_TOKEN: "",
    VITE_ENABLE_ON_DEVICE_FALLBACK: "false",
    DAILY_QA_GEMINI_KEY: "",
    DEEPSPEC_AUTH_TEST_EMAIL: "", DEEPSPEC_AUTH_TEST_PASSWORD: "",
    SUPABASE_URL: mockSupabase, SUPABASE_SECRET_KEY: "sb_secret_qa",
    SUPABASE_SERVICE_ROLE_KEY: "", VITE_ENABLE_CLOUD_SYNC: "false", DEEPSPEC_ENABLE_CHAT: "true",
  };
  const server = spawn(process.execPath, [import.meta.filename, "serve-fixture"], {
    env,
    stdio: ["ignore", mode === "live" ? "ignore" : "inherit", mode === "live" ? "ignore" : "inherit", "ipc"],
  });
  const results = [];

  try {
    env.QA_BASE_URL = "http://127.0.0.1:" + await waitForApp(server);
    const doctorEnv = {
      ...env,
      DEEPSPEC_QA_BASE_URL: env.QA_BASE_URL,
      GEMINI_API_KEY: "",
      VITE_SUPABASE_URL: "",
      VITE_SUPABASE_PUBLISHABLE_KEY: "",
      QA_ARTIFACT_DIR: join(qaDir, "doctor"),
    };
    await runNode("scripts/qa/qa-doctor.mjs", [], doctorEnv, 90_000);
    const report = readJson(join(qaDir, "doctor", "qa-doctor.json"));
    const doctor = report?.baseUrl === env.QA_BASE_URL ? report : null;
    const failed = doctor?.checks.filter((check) => check.status === "failed" && check.classification !== "missing env") ?? [];
    const doctorStatus = !doctor || failed.length ? "blocked" : doctor.overall === "passed" ? "pass" : "blocked";
    results.push({
      name: "qa-doctor",
      status: doctorStatus,
      details: !doctor || failed.length
        ? "Preflight found a browser or environment problem. See the QA doctor report."
        : "Loopback and browser preflight ran. Live auth and database configuration are verified separately.",
    });

    const withinWindow = () => !process.env.GITHUB_ACTIONS || process.env.GITHUB_EVENT_NAME === "pull_request"
      || phaseWindow("qa", new Date(), startedAt).minutes >= 5;
    if (!doctor || failed.length) {
      results.push({ name: "browser", status: "blocked", details: "Inspect the failed QA preflight." });
    } else if (!withinWindow()) {
      results.push({ name: "browser", status: "not run", details: "Eastern cutoff reached." });
    } else {
      const { runWalkthroughs } = await import("./daily-cloud-walkthrough.mjs");
      const matrix = mode === "matrix";
      const browserEnv = Object.fromEntries(Object.entries(env).filter(([key]) =>
        /^(?:Path|SystemRoot|SystemDrive|ComSpec|LocalAppData|AppData|Home|UserProfile|Temp|Tmp|WinDir|ProgramFiles(?:\(x86\))?|Playwright_Browsers_Path)$/i.test(key)));
      const rows = await runWalkthroughs(env.QA_BASE_URL, qaDir, { mode, withinWindow, browserEnv });
      for (const row of rows) {
        if (!matrix) {
          for (const step of row.steps) results.push({ ...step, name: row.width + "px " + step.name });
        }
        if (matrix || row.status === "fail") {
          results.push({ name: row.id, status: row.status, details: row.failure ?? row.steps.at(-1).details });
        }
      }
      const expected = matrix ? 920 : mode === "live" ? 1 : 3;
      if (rows.length !== expected) results.push({ name: "remaining walkthroughs", status: "not run", details: "Incomplete browser matrix." });
    }
  } catch (error) {
    results.push({ name: "browser setup", status: "blocked", details: error.message });
  } finally {
    if (server.connected) server.disconnect();
    else server.kill();
    console.log("Browser QA evidence:", qaDir);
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
if (command === "serve-fixture") {
  const { serveFixtureApp } = await import("./daily-cloud-fixtures.mjs");
  await serveFixtureApp();
} else if (command === "window") {
  const now = testTime ? new Date(testTime) : new Date();
  const phase = phaseWindow(option, now, process.env.DAILY_CLOUD_STARTED_AT ? startedAt : now);
  const output = `open=${phase.open}\nminutes=${phase.minutes}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
  else process.stdout.write(output);
} else if (command === "browser" && ["synthetic", "live", "matrix"].includes(option)) {
  await browserChecks(option, startedAt);
} else if (command === "summary" && ["synthetic", "live"].includes(option)) {
  writeSummary(option, startedAt);
} else {
  throw new Error("Expected window, browser, or summary.");
}
