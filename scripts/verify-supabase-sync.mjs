import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const SCAN_BUCKET = "scan-images";
const TEST_IMAGE_BYTES = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAH/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAEFAqf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/Aaf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/Aaf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAY/Aqf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/IV//2gAMAwEAAgADAAAAEP/EABQRAQAAAAAAAAAAAAAAAAAAABD/2gAIAQMBAT8QH//EABQRAQAAAAAAAAAAAAAAAAAAABD/2gAIAQIBAT8QH//EABQQAQAAAAAAAAAAAAAAAAAAABD/2gAIAQEAAT8QH//Z",
  "base64",
);
const TEST_IMAGE_MIME_TYPE = "image/jpeg";
const TEST_IMAGE_HASH = createHash("sha256").update(TEST_IMAGE_BYTES).digest("hex");

const dailyStaging = process.argv.includes("--daily-staging");
if (!dailyStaging) {
  loadLocalEnv(".env.local");
  loadLocalEnv(".env");
}

const config = dailyStaging
  ? readDailyStagingConfig()
  : {
      key: process.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim(),
      url: process.env.VITE_SUPABASE_URL?.trim(),
    };

if (dailyStaging && !config) {
  console.error("Staging sync blocked: configure the dedicated DAILY_QA project, publishable key, and two distinct test accounts.");
  process.exit(2);
}

if (!config.url || !config.key) {
  fail(
    [
      "Phase 8 cloud sync verification blocked.",
      "Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY in .env.local.",
      "Do not use a service-role key. Use the Supabase publishable/anon key.",
    ].join("\n"),
  );
}

const testId = `phase8-${randomUUID()}`;
const secondTestId = `${testId}-second`;
let userId;
let imagePath;
let secondImagePath;
let ownerClient;
let otherClient;
let failureMessage;

try {
  if (!dailyStaging) {
    console.log("[0/9] Checking Supabase Auth settings...");
    await runPreflight(config);
    console.log("      Anonymous sign-ins are enabled in Supabase Auth settings.");
  }

  ownerClient = createVerifierClient(config);
  console.log(dailyStaging
    ? "[1/9] Signing in as two dedicated staging test users..."
    : "[1/9] Signing in as an anonymous Supabase user...");
  const firstUser = dailyStaging
    ? await signInDailyAccount(ownerClient, config.owner)
    : await signInAnonymously(ownerClient, config);
  if (dailyStaging) {
    otherClient = createVerifierClient(config);
    const otherUser = await signInDailyAccount(otherClient, config.other);
    if (otherUser.id === firstUser.id) {
      throw new Error("Staging sync requires two different confirmed users.");
    }
  }
  userId = firstUser.id;
  imagePath = `${userId}/${testId}.jpg`;
  secondImagePath = `${userId}/${secondTestId}.jpg`;

  console.log("[2/9] Uploading private test scan images...");
  await assertNoError(
    await ownerClient.storage.from(SCAN_BUCKET).upload(imagePath, TEST_IMAGE_BYTES, {
      contentType: TEST_IMAGE_MIME_TYPE,
      upsert: false,
    }),
    "Storage upload failed",
  );
  await assertNoError(
    await ownerClient.storage.from(SCAN_BUCKET).upload(secondImagePath, TEST_IMAGE_BYTES, {
      contentType: TEST_IMAGE_MIME_TYPE,
      upsert: false,
    }),
    "Second storage upload failed",
  );

  console.log("[3/9] Writing multiple scan_lookups rows through RLS...");
  const firstScan = await writeScanLookupRow(ownerClient, userId, testId, imagePath, "Phase 8 Test Part");
  const secondScan = await writeScanLookupRow(ownerClient, userId, secondTestId, secondImagePath, "Phase 8 Second Test Part");

  console.log("[4/9] Writing durable dataset detail rows through RLS...");
  await writeDatasetDetailRows(ownerClient, userId, testId);
  await writeDatasetDetailRows(ownerClient, userId, secondTestId);

  console.log("[5/9] Reading both scans and detail rows back as the owning user...");
  const ownRead = await ownerClient
    .from("scan_lookups")
    .select("local_id,user_id,image_path,image_hash,image_mime_type,image_byte_length,scan_category,training_status")
    .eq("local_id", testId)
    .single();
  await assertNoError(ownRead, "Owner read failed");

  if (
    ownRead.data?.user_id !== userId ||
    ownRead.data?.image_path !== imagePath ||
    ownRead.data?.image_hash !== TEST_IMAGE_HASH ||
    ownRead.data?.image_mime_type !== TEST_IMAGE_MIME_TYPE ||
    ownRead.data?.image_byte_length !== TEST_IMAGE_BYTES.length
  ) {
    throw new Error("Owner read returned the wrong scan row.");
  }

  await assertOwnerDatasetRows(ownerClient, testId);
  await assertOwnerDatasetRows(ownerClient, secondTestId);
  await assertOwnerScanCount(ownerClient, [testId, secondTestId]);
  if (dailyStaging) {
    await assertDailyReviewFields(ownerClient, firstScan);
    await assertDailyReviewFields(ownerClient, secondScan);
  }

  console.log(dailyStaging
    ? "[6/9] Proving the second staging user cannot read those scan datasets..."
    : "[6/9] Proving another anonymous user cannot read those scan datasets...");
  if (!otherClient) {
    otherClient = createVerifierClient(config);
    await signInAnonymously(otherClient, config);
  }
  await assertCrossUserCannotRead(otherClient, "scan_lookups", "local_id", testId);
  await assertCrossUserCannotRead(otherClient, "scan_candidates", "scan_local_id", testId);
  await assertCrossUserCannotRead(otherClient, "scan_evidence", "scan_local_id", testId);
  await assertCrossUserCannotRead(otherClient, "scan_corrections", "scan_local_id", testId);
  await assertCrossUserCannotRead(otherClient, "scan_model_runs", "scan_local_id", testId);
  await assertCrossUserCannotRead(otherClient, "sync_events", "scan_local_id", testId);
  await assertCrossUserCannotRead(otherClient, "scan_lookups", "local_id", secondTestId);
  await assertCrossUserCannotRead(otherClient, "scan_candidates", "scan_local_id", secondTestId);
  await assertCrossUserCannotRead(otherClient, "scan_evidence", "scan_local_id", secondTestId);
  await assertCrossUserCannotRead(otherClient, "scan_corrections", "scan_local_id", secondTestId);
  await assertCrossUserCannotRead(otherClient, "scan_model_runs", "scan_local_id", secondTestId);
  await assertCrossUserCannotRead(otherClient, "sync_events", "scan_local_id", secondTestId);

  console.log("[7/9] Downloading the private images as the owner...");
  await verifyScanImage(ownerClient, otherClient, imagePath);
  await verifyScanImage(ownerClient, otherClient, secondImagePath);

  console.log("[8/9] Confirmed one user can save multiple private scan records.");
} catch (error) {
  failureMessage = error instanceof Error ? error.message : "Unknown verification error.";
} finally {
  if (ownerClient && userId && imagePath && secondImagePath) {
    for (const [scanId, path] of [[testId, imagePath], [secondTestId, secondImagePath]]) {
      try {
        await cleanupTestData(ownerClient, userId, scanId, path);
      } catch {
        failureMessage = [failureMessage, "Could not clean up a synthetic verification record or image."]
          .filter(Boolean).join(" ");
      }
    }
  }

  if (failureMessage) {
    fail(failureMessage);
  } else {
    console.log(dailyStaging ? "Daily staging sync and isolation passed." : "Phase 8 cloud sync verification passed.");
  }
}

async function writeScanLookupRow(supabase, userId, localId, rowImagePath, trainingLabel) {
  const timestamp = new Date().toISOString();
  const row = {
    analyzed_at: timestamp,
    captured_at: timestamp,
    chat_history: [],
    correction: dailyStaging ? "Synthetic part review" : null,
    created_at: timestamp,
    error_code: null,
    error_message: null,
    image_path: rowImagePath,
    image_byte_length: TEST_IMAGE_BYTES.length,
    image_hash: TEST_IMAGE_HASH,
    image_mime_type: TEST_IMAGE_MIME_TYPE,
    local_id: localId,
    notes: "Phase 8 verification row. Safe to delete.",
    rating: dailyStaging ? "down" : null,
    result_json: {
      confidence: "high",
      partName: trainingLabel,
      safetyTriage: "can_help",
    },
    scan_category: dailyStaging ? "engine" : "unknown",
    training_label: trainingLabel,
    training_status: dailyStaging ? "user_corrected" : "raw_unreviewed",
    user_id: userId,
  };
  await assertNoError(
    await supabase.from("scan_lookups").upsert(row, { onConflict: "user_id,local_id" }),
    "scan_lookups upsert failed",
  );
  return row;
}

function readDailyStagingConfig() {
  const projectRef = process.env.DAILY_QA_PROJECT_REF?.trim();
  const expectedUrl = `https://${projectRef}.supabase.co`;
  const url = process.env.DAILY_QA_SUPABASE_URL?.trim().replace(/\/$/, "");
  const key = process.env.DAILY_QA_SUPABASE_PUBLISHABLE_KEY?.trim();
  const owner = { email: process.env.DAILY_QA_EMAIL?.trim(), password: process.env.DAILY_QA_PASSWORD };
  const other = { email: process.env.DAILY_QA_OTHER_EMAIL?.trim(), password: process.env.DAILY_QA_OTHER_PASSWORD };
  if (!/^[a-z0-9]{20}$/.test(projectRef ?? "") || url !== expectedUrl || !isPublishableKey(key)
    || !owner.email || !owner.password || !other.email || !other.password
    || owner.email.toLowerCase() === other.email.toLowerCase()) {
    return null;
  }
  return { url, key, owner, other };
}

function isPublishableKey(key) {
  if (!key) return false;
  if (key.startsWith("sb_publishable_")) return true;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")).role === "anon";
  } catch {
    return false;
  }
}

function createVerifierClient(config) {
  return createClient(config.url, config.key, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
}

async function signInDailyAccount(supabase, credentials) {
  const { data, error } = await supabase.auth.signInWithPassword(credentials);
  if (error || !data.session || !data.user?.email_confirmed_at || data.user.is_anonymous) {
    throw new Error("Staging password sign-in failed or did not return a confirmed test user.");
  }
  return data.user;
}

async function assertDailyReviewFields(supabase, expected) {
  const fields = ["scan_category", "rating", "correction", "notes", "training_label", "training_status"];
  const result = await supabase.from("scan_lookups")
    .select([...fields, "result_json", "created_at", "captured_at", "analyzed_at"].join(","))
    .eq("local_id", expected.local_id).single();
  await assertNoError(result, "Staging review field read failed");
  const row = result.data;
  if (fields.some((field) => row?.[field] !== expected[field])
    || Object.entries(expected.result_json).some(([key, value]) => row?.result_json?.[key] !== value)
    || ["created_at", "captured_at", "analyzed_at"].some((field) => Date.parse(row?.[field]) !== Date.parse(expected[field]))) {
    throw new Error("A saved scan lost or changed its model result, review values, or timestamps.");
  }
}

async function verifyScanImage(owner, other, path) {
  const owned = await owner.storage.from(SCAN_BUCKET).download(path);
  await assertNoError(owned, "Owner storage download failed");
  if (!dailyStaging) return;

  const hash = owned.data && createHash("sha256").update(Buffer.from(await owned.data.arrayBuffer())).digest("hex");
  if (hash !== TEST_IMAGE_HASH) throw new Error("The reopened scan photo did not match the stored fixture.");

  const crossRead = await other.storage.from(SCAN_BUCKET).download(path);
  if (!crossRead.error || crossRead.data) throw new Error("Another staging account could read a private scan image.");
  const denialCodes = ["403", "404", "NoSuchKey", "AccessDenied"];
  if (!denialCodes.includes(crossRead.error.statusCode)
    && ![403, 404].includes(crossRead.error.status)) {
    throw new Error("Cross-user image check did not return a permission denial or a hidden object.");
  }
}

async function signInAnonymously(supabase, config) {
  const { data, error } = await supabase.auth.signInAnonymously();
  if (error || !data.user) {
    const code = error?.code ? ` (${error.code})` : "";
    const status = error?.status ? `HTTP ${error.status}` : "unknown status";
    const dashboardLinks = getDashboardLinks(config.url);
    throw new Error(
      [
        `Anonymous sign-in failed: ${error?.message ?? "No user returned"}${code}, ${status}.`,
        "The verifier already confirmed anonymous sign-ins are enabled, so this is a Supabase Auth/database problem instead of a browser app problem.",
        dashboardLinks
          ? `Open Auth logs for the failed /signup event: ${dashboardLinks.authLogs}`
          : "Open Supabase Dashboard -> Auth logs for the failed /signup event.",
        "Then run `npm run supabase:print-auth-diagnostics` and paste the SQL into Supabase SQL Editor.",
        dashboardLinks ? `SQL Editor: ${dashboardLinks.sqlEditor}` : "Look for triggers or functions on auth.users that write to missing or constrained profile tables.",
        "Common causes: an outdated Auth schema, or a database trigger on auth.users failing while inserting into public.profiles or another required table.",
        "The private scan table and storage checks cannot run until Auth can create an anonymous user.",
      ].join(" "),
    );
  }

  return data.user;
}

function getDashboardLinks(projectUrl) {
  let hostname;

  try {
    hostname = new URL(projectUrl).hostname;
  } catch {
    return null;
  }

  const projectRef = hostname.endsWith(".supabase.co") ? hostname.replace(".supabase.co", "") : "";
  if (!projectRef) {
    return null;
  }

  return {
    authLogs: `https://supabase.com/dashboard/project/${projectRef}/logs/auth-logs`,
    sqlEditor: `https://supabase.com/dashboard/project/${projectRef}/sql/new`,
  };
}

async function runPreflight(config) {
  const headers = {
    apikey: config.key,
    Authorization: `Bearer ${config.key}`,
  };
  const settings = await fetchJson(`${config.url}/auth/v1/settings`, headers);

  if (!settings.ok) {
    throw new Error(`Could not read Supabase Auth settings: ${settings.status} ${settings.bodyText}`);
  }

  if (settings.body?.external?.anonymous_users !== true) {
    throw new Error("Anonymous sign-ins are disabled in Supabase Auth settings.");
  }
}

async function fetchJson(url, headers) {
  const response = await fetch(url, { headers });
  const bodyText = await response.text();
  let parsedBody;

  try {
    parsedBody = bodyText ? JSON.parse(bodyText) : null;
  } catch {
    parsedBody = null;
  }

  return {
    body: parsedBody,
    bodyText,
    ok: response.ok,
    status: response.status,
  };
}

async function assertNoError(result, label) {
  if (result.error) {
    throw new Error(`${label}: ${formatSupabaseError(result.error)}`);
  }
}

async function writeDatasetDetailRows(supabase, userId, scanLocalId) {
  await assertNoError(
    await supabase.from("scan_candidates").insert({
      candidate_json: {
        source: "phase8-verifier",
      },
      candidate_rank: 0,
      confidence: "low",
      part_name: "Phase 8 Related Part",
      reason: "Synthetic row for durable dataset verification.",
      scan_category: "unknown",
      scan_local_id: scanLocalId,
      user_id: userId,
    }),
    "scan_candidates insert failed",
  );

  await assertNoError(
    await supabase.from("scan_evidence").insert([
      {
        evidence_json: {
          source: "phase8-verifier",
        },
        evidence_rank: 0,
        evidence_text: "Synthetic visual observation for durable dataset verification.",
        evidence_type: "observation",
        label: "Phase 8 observation",
        region_label: "full image",
        scan_local_id: scanLocalId,
        user_id: userId,
      },
      {
        evidence_json: {
          source: "phase8-verifier",
        },
        evidence_rank: 1,
        evidence_text: "Synthetic reference link for durable dataset verification.",
        evidence_type: "source_link",
        label: "Phase 8 reference",
        scan_local_id: scanLocalId,
        source_type: "reference",
        url: "https://example.com/deepspec-phase8-verifier",
        user_id: userId,
      },
    ]),
    "scan_evidence insert failed",
  );

  await assertNoError(
    await supabase.from("scan_corrections").upsert(
      {
        corrected_category: null,
        corrected_part_name: null,
        correction_text: null,
        damage_severity: "unknown",
        notes: "Synthetic correction row for durable dataset verification.",
        rating: null,
        region_label: null,
        scan_local_id: scanLocalId,
        training_status: "raw_unreviewed",
        user_id: userId,
      },
      { onConflict: "user_id,scan_local_id" },
    ),
    "scan_corrections upsert failed",
  );

  await assertNoError(
    await supabase.from("scan_model_runs").insert({
      error_code: null,
      error_message: null,
      latency_ms: 0,
      metadata_json: {
        scanQuality: {
          accepted: true,
          brightnessScore: 90,
          cameraId: "phase8-verifier",
          checkedAt: new Date().toISOString(),
          firstPass: true,
          sharpnessScore: 95,
        },
        source: "phase8-verifier",
      },
      model: "synthetic",
      ocr_used: false,
      prompt_version: "phase8-verifier",
      provider: "phase8-verifier",
      scan_local_id: scanLocalId,
      user_id: userId,
    }),
    "scan_model_runs insert failed",
  );

  await assertNoError(
    await supabase.from("sync_events").insert({
      event_type: "verify",
      message: "Synthetic sync event for durable dataset verification.",
      metadata_json: {
        source: "phase8-verifier",
      },
      scan_local_id: scanLocalId,
      status: "success",
      user_id: userId,
    }),
    "sync_events insert failed",
  );
}

async function assertOwnerDatasetRows(supabase, scanLocalId) {
  await assertTableRowCount(
    await supabase.from("scan_candidates").select("scan_local_id,candidate_rank,part_name").eq("scan_local_id", scanLocalId),
    "scan_candidates owner read failed",
    1,
  );
  await assertTableRowCount(
    await supabase.from("scan_evidence").select("scan_local_id,evidence_rank,evidence_type").eq("scan_local_id", scanLocalId),
    "scan_evidence owner read failed",
    2,
  );
  await assertTableRowCount(
    await supabase.from("scan_corrections").select("scan_local_id,training_status").eq("scan_local_id", scanLocalId),
    "scan_corrections owner read failed",
    1,
  );
  await assertTableRowCount(
    await supabase.from("scan_model_runs").select("scan_local_id,provider,model").eq("scan_local_id", scanLocalId),
    "scan_model_runs owner read failed",
    1,
  );
  await assertTableRowCount(
    await supabase.from("sync_events").select("scan_local_id,event_type,status").eq("scan_local_id", scanLocalId),
    "sync_events owner read failed",
    1,
  );
}

async function assertOwnerScanCount(supabase, scanLocalIds) {
  const result = await supabase
    .from("scan_lookups")
    .select("local_id")
    .in("local_id", scanLocalIds);
  await assertNoError(result, "Owner multi-scan read failed");

  const found = new Set((result.data ?? []).map((row) => row.local_id));
  if (scanLocalIds.some((localId) => !found.has(localId))) {
    throw new Error(`Owner multi-scan read did not return every saved scan. Expected ${scanLocalIds.join(", ")}.`);
  }
}

async function assertTableRowCount(result, label, expectedCount) {
  await assertNoError(result, label);

  const actualCount = result.data?.length ?? 0;
  if (actualCount !== expectedCount) {
    throw new Error(`${label}: expected ${expectedCount} row(s), got ${actualCount}.`);
  }
}

async function assertCrossUserCannotRead(supabase, table, idColumn, scanLocalId) {
  const crossRead = await supabase.from(table).select(idColumn).eq(idColumn, scanLocalId);
  await assertNoError(crossRead, `${table} cross-user RLS check failed`);

  if ((crossRead.data ?? []).length !== 0) {
    throw new Error(`RLS failed: another user could read ${table}.`);
  }
}

function formatSupabaseError(error) {
  const message = error.message ?? "Unknown Supabase error.";
  const code = error.code ? ` (${error.code})` : "";

  if (error.code === "PGRST205" || /schema cache/i.test(message)) {
    return [
      `${message}${code}.`,
      "Apply every SQL file in supabase/migrations in timestamp order,",
      "or run npm run supabase:print-migration and paste that SQL into Supabase SQL Editor.",
      "Then make sure Project Settings -> API exposes the public schema and wait for the schema cache to refresh.",
    ].join(" ");
  }

  if (/bucket not found/i.test(message)) {
    return [
      `${message}${code}.`,
      "Apply the DeepSpec Supabase migration so the private scan-images bucket and storage policies are created.",
    ].join(" ");
  }

  return `${message}${code}`;
}

async function cleanupTestData(supabase, userId, testId, imagePath) {
  const events = await supabase.from("sync_events").delete().eq("user_id", userId).eq("scan_local_id", testId);
  const scan = await supabase.from("scan_lookups").delete().eq("user_id", userId).eq("local_id", testId);
  const image = await supabase.storage.from(SCAN_BUCKET).remove([imagePath]);
  if (dailyStaging && (events.error || scan.error || image.error)) {
    throw new Error("Staging fixture cleanup failed.");
  }
}

function loadLocalEnv(filename) {
  const path = join(process.cwd(), filename);
  let contents;

  try {
    contents = readFileSync(path, "utf8");
  } catch {
    return;
  }

  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) continue;

    const key = trimmed.slice(0, separatorIndex).trim();
    const rawValue = trimmed.slice(separatorIndex + 1).trim();
    if (!key || process.env[key]) continue;

    process.env[key] = rawValue.replace(/^["']|["']$/g, "");
  }
}

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}
