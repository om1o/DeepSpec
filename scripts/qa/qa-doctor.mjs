import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { getQaPasswordCredentials } from "./qa-utils.mjs";
import {
  QA_ARTIFACT_DIR,
  bulletList,
  getConfiguredBaseUrl,
  isMainModule,
  loadLocalEnv,
  markdownTable,
  repoRelative,
  writeJsonFile,
  writeTextFile,
} from "./qa-shared.mjs";

const OUTPUT_MD = join(QA_ARTIFACT_DIR, "qa-doctor.md");
const OUTPUT_JSON = join(QA_ARTIFACT_DIR, "qa-doctor.json");
const DOCTOR_SCREENSHOT = join(QA_ARTIFACT_DIR, "screenshots", "qa-doctor-page.png");
const FAILURE_CLASSIFICATIONS = [
  "real product bug",
  "test bug",
  "stale environment",
  "missing env",
  "auth/session issue",
  "browser/VNC/screenshot failure",
  "network/transient issue",
  "unknown",
];

if (isMainModule(import.meta.url)) {
  const result = await runDoctor();
  console.log(`Wrote ${repoRelative(OUTPUT_MD)}`);
  console.log(`Wrote ${repoRelative(OUTPUT_JSON)}`);
  console.log(`QA doctor: ${result.overall} (${result.primaryClassification})`);
  if (result.overall !== "passed") {
    process.exitCode = 1;
  }
}

export async function runDoctor(options = {}) {
  // The daily runner deliberately clears real credentials and pins its loopback server.
  if (!process.env.DEEP_SPEC_DAILY_BROWSER) loadLocalEnv(".env.local", ".env");

  const startedAt = new Date().toISOString();
  const checks = [];
  const browserState = {
    browser: null,
    page: null,
    playwright: null,
  };
  const base = getConfiguredBaseUrl();
  const supabase = getSupabaseConfig();

  checks.push(checkResult(
    "local/staging URL is configured",
    base.configured,
    base.configured ? `Using ${base.baseUrl}.` : `DEEPSPEC_QA_BASE_URL, QA_BASE_URL, PLAYWRIGHT_BASE_URL, or VITE_QA_BASE_URL is not set. Falling back to ${base.baseUrl} for reachability only.`,
    "missing env",
  ));

  checks.push(await checkAppServer(base.baseUrl));
  checks.push(checkRequiredEnv(supabase));
  checks.push(await checkPublicAuthConfiguration(supabase));
  checks.push(checkTestAccountConfigured());
  checks.push(...await checkAuthSessionAndDatabase(supabase));
  checks.push(await checkPlaywrightInstalled(browserState));
  checks.push(await checkBrowserLaunch(browserState, base.baseUrl));
  const pageLoad = await checkPageLoad(browserState, base.baseUrl);
  checks.push(pageLoad);
  checks.push(await checkScreenshot(browserState, pageLoad));
  checks.push(checkCapturedConsole(browserState));
  checks.push(checkCapturedNetwork(browserState, pageLoad));
  checks.push(await checkSelectors(browserState, pageLoad));

  if (browserState.browser) {
    await browserState.browser.close();
  }

  const result = {
    generatedAt: new Date().toISOString(),
    startedAt,
    baseUrl: base.baseUrl,
    baseUrlConfigured: base.configured,
    requiredFailureClassifications: FAILURE_CLASSIFICATIONS,
    checks,
    overall: checks.some((check) => check.status === "failed") ? "failed" : "passed",
    primaryClassification: getPrimaryClassification(checks),
  };

  if (options.writeReports !== false) {
    writeTextFile(OUTPUT_MD, renderDoctorMarkdown(result));
    writeJsonFile(OUTPUT_JSON, result);
  }

  return result;
}

function getSupabaseConfig() {
  return {
    key: process.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || "",
    url: process.env.VITE_SUPABASE_URL?.trim() || "",
  };
}

function checkResult(name, passed, details, classification, extra = {}) {
  return {
    name,
    status: passed ? "passed" : "failed",
    classification: passed ? "none" : classification,
    details,
    ...extra,
  };
}

function skippedResult(name, details) {
  return { name, status: "skipped", classification: "none", details };
}

async function checkAppServer(baseUrl) {
  try {
    const response = await fetchWithTimeout(baseUrl, { method: "GET" }, 30_000);
    return checkResult(
      "app server reachable",
      response.ok,
      response.ok ? `HTTP ${response.status} from ${baseUrl}.` : `HTTP ${response.status} from ${baseUrl}.`,
      response.status >= 500 ? "real product bug" : "stale environment",
    );
  } catch (error) {
    return checkResult(
      "app server reachable",
      false,
      `Could not reach ${baseUrl}: ${formatError(error)}.`,
      "stale environment",
    );
  }
}

function checkRequiredEnv(config) {
  const missing = [];
  if (!config.url) missing.push("VITE_SUPABASE_URL");
  if (!config.key) missing.push("VITE_SUPABASE_PUBLISHABLE_KEY");

  return checkResult(
    "required env vars exist",
    missing.length === 0,
    missing.length ? `Missing ${missing.join(", ")}.` : "Supabase URL and publishable key are configured.",
    "missing env",
    { missing },
  );
}

export async function checkPublicAuthConfiguration(config) {
  if (!config.url || !config.key) {
    return checkResult(
      "public Auth configuration accepted",
      false,
      "Skipped because Supabase env vars are missing.",
      "missing env",
    );
  }

  try {
    const response = await fetchWithTimeout(`${config.url.replace(/\/$/, "")}/auth/v1/settings`, {
      headers: {
        apikey: config.key,
      },
    });
    await response.body?.cancel();

    const classification = response.status === 401 || response.status === 403
      ? "auth/session issue"
      : response.status === 429
        ? "network/transient issue"
        : "stale environment";

    return checkResult(
      "public Auth configuration accepted",
      response.ok,
      `Supabase public Auth settings returned HTTP ${response.status}.${response.ok ? "" : " Public Auth settings were not accepted; check the project/key and Auth service availability."}`,
      classification,
    );
  } catch (error) {
    return checkResult(
      "public Auth configuration accepted",
      false,
      `Supabase public Auth settings could not be reached: ${formatError(error)}.`,
      "network/transient issue",
    );
  }
}

function checkTestAccountConfigured() {
  const hasPasswordAccount = Boolean(getQaPasswordCredentials());

  return checkResult(
    "test account exists or is configured",
    hasPasswordAccount,
    hasPasswordAccount
      ? "DEEPSPEC_AUTH_TEST_EMAIL and DEEPSPEC_AUTH_TEST_PASSWORD are configured."
      : "Set DEEPSPEC_AUTH_TEST_EMAIL and DEEPSPEC_AUTH_TEST_PASSWORD for the authorized QA account.",
    "missing env",
    { authMode: hasPasswordAccount ? "password" : "missing" },
  );
}

export async function checkAuthSessionAndDatabase(config, {
  credentials = getQaPasswordCredentials(),
  createClientImpl = createClient,
} = {}) {
  if (!config.url || !config.key) {
    return [
      checkResult("auth/session is valid", false, "Skipped because Supabase env vars are missing.", "missing env"),
      checkResult("authenticated database access", false, "Not verified because Supabase env vars are missing.", "missing env"),
    ];
  }
  if (!credentials) {
    return [
      checkResult("auth/session is valid", false, "No QA password credentials configured.", "missing env"),
      checkResult("authenticated database access", false, "Not verified: dedicated QA password credentials are required for an authenticated zero-row check.", "missing env"),
    ];
  }

  let client;
  let hasSession = false;
  let checks;
  try {
    client = createClientImpl(config.url, config.key, {
      auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
    });
    const result = await client.auth.signInWithPassword(credentials);
    hasSession = Boolean(result.data?.session);
    if (result.error || !result.data?.user || !result.data?.session) {
      checks = [
        checkResult("auth/session is valid", false, "QA password sign-in did not return a valid user session.", "auth/session issue"),
        checkResult("authenticated database access", false, "Not verified because QA sign-in failed.", "auth/session issue"),
      ];
    } else {
      checks = [checkResult("auth/session is valid", true, "Verified password-authenticated Supabase session.", "auth/session issue")];
      try {
        const probe = await client.from("scan_lookups")
          .select("local_id", { head: true })
          .eq("user_id", result.data.user.id)
          .limit(0);
        checks.push(checkResult(
          "authenticated database access",
          !probe.error,
          probe.error ? "Authenticated zero-row database probe was rejected." : "Authenticated HEAD of scan_lookups was accepted; no rows or count requested. This does not verify writes or cross-account isolation.",
          probe.status >= 500 ? "stale environment" : "auth/session issue",
        ));
      } catch {
        checks.push(checkResult("authenticated database access", false, "Authenticated zero-row database probe could not complete.", "network/transient issue"));
      }
    }
  } catch {
    checks = [
      checkResult("auth/session is valid", false, "QA password sign-in could not complete.", "network/transient issue"),
      checkResult("authenticated database access", false, "Not verified because QA sign-in could not complete.", "auth/session issue"),
    ];
  } finally {
    if (client && hasSession) {
      let cleanupFailed;
      try {
        const { error } = await client.auth.signOut({ scope: "local" });
        cleanupFailed = Boolean(error);
      } catch {
        cleanupFailed = true;
      }
      if (cleanupFailed) {
        checks[0] = checkResult("auth/session is valid", false, "QA session was created but local sign-out failed.", "auth/session issue");
      }
    }
  }
  return checks;
}

function importOptionalModule(specifier) {
  return import(/* @vite-ignore */ specifier);
}

export async function checkPlaywrightInstalled(state, importModule = importOptionalModule) {
  try {
    state.playwright = await importModule("@playwright/test");
    return checkResult("Playwright installed", true, "@playwright/test is importable.", "test bug");
  } catch {
    try {
      state.playwright = await importModule("playwright");
      return checkResult("Playwright installed", true, "playwright is importable.", "test bug");
    } catch (error) {
      return checkResult(
        "Playwright installed",
        false,
        `Could not import Playwright: ${formatError(error)}.`,
        "test bug",
      );
    }
  }
}

export async function checkBrowserLaunch(state, baseUrl) {
  if (!state.playwright) {
    return checkResult(
      "browser can launch",
      false,
      "Skipped because Playwright is not installed.",
      "browser/VNC/screenshot failure",
    );
  }

  try {
    state.browser = await state.playwright.chromium.launch({ headless: true });
    const daily = Boolean(process.env.DEEP_SPEC_DAILY_BROWSER);
    state.page = await state.browser.newPage({ viewport: { width: 390, height: 844 }, ...(daily ? { serviceWorkers: "block" } : {}) });
    if (daily) {
      const { isolateBrowser } = await import("./daily-cloud-fixtures.mjs");
      await isolateBrowser(state.page.context(), baseUrl);
    }
    state.consoleErrors = [];
    state.networkErrors = [];
    state.page.on("console", (message) => {
      if (message.type() === "error") {
        state.consoleErrors.push(message.text());
      }
    });
    state.page.on("requestfailed", (request) => {
      state.networkErrors.push({
        url: request.url(),
        method: request.method(),
        failure: request.failure()?.errorText || "request failed",
      });
    });
    state.page.on("response", (response) => {
      if (response.status() >= 400) {
        state.networkErrors.push({
          url: response.url(),
          status: response.status(),
          statusText: response.statusText(),
        });
      }
    });
    return checkResult("browser can launch", true, "Chromium launched headlessly.", "browser/VNC/screenshot failure");
  } catch (error) {
    return checkResult(
      "browser can launch",
      false,
      `Chromium launch failed: ${formatError(error)}.`,
      "browser/VNC/screenshot failure",
    );
  }
}

async function checkPageLoad(state, baseUrl) {
  if (!state.page) {
    return checkResult(
      "page loads successfully",
      false,
      "Skipped because no browser page is available.",
      "browser/VNC/screenshot failure",
    );
  }

  try {
    const response = await state.page.goto(`${baseUrl}/auth`, {
      waitUntil: "commit",
      timeout: 30_000,
    });
    await waitForAuthSurface(state.page);

    const status = response?.status() || 0;
    return checkResult(
      "page loads successfully",
      Boolean(response) && status < 500,
      response ? `/auth returned HTTP ${status}.` : "No navigation response was returned.",
      status >= 500 ? "real product bug" : "stale environment",
    );
  } catch (error) {
    return checkResult(
      "page loads successfully",
      false,
      `Could not load /auth: ${formatError(error)}.`,
      "stale environment",
    );
  }
}

export async function checkScreenshot(state, pageLoad) {
  if (pageLoad.status !== "passed") {
    return skippedResult("screenshot is not blank", "Skipped because /auth did not load successfully.");
  }

  if (!state.page) {
    return checkResult(
      "screenshot is not blank",
      false,
      "Skipped because no browser page is available.",
      "browser/VNC/screenshot failure",
    );
  }

  try {
    await state.page.screenshot({ path: DOCTOR_SCREENSHOT, fullPage: true });
    const visibleState = await state.page.evaluate(() => ({
      textLength: globalThis.document.body?.innerText?.trim().length || 0,
      visibleElements: [...globalThis.document.body.querySelectorAll("*")].filter((element) => {
        const style = globalThis.window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.visibility !== "hidden" && style.display !== "none" && rect.width > 0 && rect.height > 0;
      }).length,
    }));

    const notBlank = visibleState.textLength > 0 && visibleState.visibleElements > 0;
    return checkResult(
      "screenshot is not blank",
      notBlank,
      notBlank
        ? `Captured ${repoRelative(DOCTOR_SCREENSHOT)} with visible page content.`
        : `Captured ${repoRelative(DOCTOR_SCREENSHOT)}, but the page appears blank.`,
      "browser/VNC/screenshot failure",
      { screenshot: repoRelative(DOCTOR_SCREENSHOT), visibleState },
    );
  } catch (error) {
    return checkResult(
      "screenshot is not blank",
      false,
      `Screenshot check failed: ${formatError(error)}.`,
      "browser/VNC/screenshot failure",
    );
  }
}

export function checkCapturedConsole(state) {
  if (!state.page) {
    return checkResult(
      "console errors are captured",
      false,
      "Skipped because no browser page is available.",
      "browser/VNC/screenshot failure",
    );
  }

  const errors = state.consoleErrors || [];
  return checkResult(
    "console errors are captured",
    errors.length === 0,
    errors.length ? `Captured ${errors.length} console error(s): ${errors.slice(0, 3).join(" | ")}` : "Console instrumentation is active and no console errors were captured.",
    errors.every((message) => /^Failed to load resource: net::ERR_(?:EMPTY_RESPONSE|CONNECTION_[A-Z_]+|NAME_NOT_RESOLVED|TIMED_OUT)\b/.test(message))
      ? "network/transient issue" : "real product bug",
    { errors },
  );
}

function checkCapturedNetwork(state, pageLoad) {
  if (!state.page) {
    return checkResult(
      "network errors are captured",
      false,
      "Skipped because no browser page is available.",
      "browser/VNC/screenshot failure",
    );
  }

  const errors = state.networkErrors || [];
  const actionableErrors = errors.filter((error) => !isBenignNetworkNoise(error));
  const ignoredErrors = errors.filter((error) => isBenignNetworkNoise(error));
  return checkResult(
    "network errors are captured",
    actionableErrors.length === 0,
    actionableErrors.length
      ? `Captured ${actionableErrors.length} failed or HTTP 4xx/5xx request(s).`
      : ignoredErrors.length
        ? `Only ignored Vite dev-server aborted requests were captured (${ignoredErrors.length}).`
        : "Network instrumentation is active and no network errors were captured.",
    pageLoad.status === "failed" ? pageLoad.classification : "network/transient issue",
    { errors: actionableErrors, ignoredErrors },
  );
}

function isBenignNetworkNoise(error) {
  if (error.failure !== "net::ERR_ABORTED") {
    return false;
  }

  const url = error.url ?? "";
  return /\/node_modules\/\.vite\/deps\//.test(error.url ?? "")
    || /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/(?:src\/|brand\/|test-fixtures\/)/.test(url)
    || /https:\/\/fonts\.gstatic\.com\//.test(error.url ?? "");
}

export async function checkSelectors(state, pageLoad) {
  if (pageLoad.status !== "passed") {
    return skippedResult("selectors are not stale", "Skipped because /auth did not load successfully.");
  }

  if (!state.page) {
    return checkResult(
      "selectors are not stale",
      false,
      "Skipped because no browser page is available.",
      "browser/VNC/screenshot failure",
    );
  }

  try {
    await waitForAuthSurface(state.page);
    await state.page.getByRole("tab", { name: /^Account$/i }).click();
    const selectorState = await state.page.evaluate(() => {
      return {
        hasEmailInput: Boolean(globalThis.document.querySelector("input[name='email']")),
        hasPasswordInput: Boolean(globalThis.document.querySelector("input[name='password']")),
        hasPrimarySubmit: Boolean(globalThis.document.querySelector("form button[type='submit']")),
      };
    });
    const passed = selectorState.hasEmailInput && selectorState.hasPasswordInput && selectorState.hasPrimarySubmit;

    return checkResult(
      "selectors are not stale",
      passed,
      passed ? "Auth selectors used by browser QA are present." : `Auth selector check failed: ${JSON.stringify(selectorState)}.`,
      "test bug",
      { selectorState },
    );
  } catch (error) {
    return checkResult(
      "selectors are not stale",
      false,
      `Selector check failed: ${formatError(error)}.`,
      "test bug",
    );
  }
}

async function waitForAuthSurface(page) {
  await page.waitForFunction(() => {
    const text = globalThis.document.body?.innerText ?? "";
    return Boolean(globalThis.document.querySelector("input[name='email']"))
      && text.includes("Sign in");
  }, { timeout: 30_000 });
}

function getPrimaryClassification(checks) {
  const failed = checks.filter((check) => check.status === "failed");
  if (!failed.length) {
    return "passed";
  }

  const priority = [
    "missing env",
    "stale environment",
    "auth/session issue",
    "browser/VNC/screenshot failure",
    "network/transient issue",
    "test bug",
    "real product bug",
    "unknown",
  ];

  return priority.find((classification) => failed.some((check) => check.classification === classification)) || "unknown";
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 8_000) {
  return fetch(url, {
    ...options,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

function formatError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .replace(/[^\t\n\r -~]/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function renderDoctorMarkdown(result) {
  const rows = result.checks.map((check) => [
    check.name,
    check.status,
    check.classification,
    check.details,
  ]);
  const failures = result.checks.filter((check) => check.status === "failed");

  return `# QA Doctor

## Summary

- Overall: ${result.overall}
- Primary classification: ${result.primaryClassification}
- Base URL: ${result.baseUrl}${result.baseUrlConfigured ? "" : " (default fallback; not explicitly configured)"}
- Generated: ${result.generatedAt}

## Failure Classifications

${bulletList(FAILURE_CLASSIFICATIONS)}

## Checks

${markdownTable(["Check", "Status", "Classification", "Details"], rows)}

## Blocking Failures

${failures.length ? failures.map((check) => `- ${check.name}: ${check.classification} - ${check.details}`).join("\n") : "- None"}

## Rule

Before any user-impact QA runner claims "bug found," it must include this doctor result and use the doctor classification to separate product bugs from test, auth, browser, network, and stale-environment failures.
`;
}
