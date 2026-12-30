import { isUnresolvedPartName, MAX_SCENE_COMPONENTS, normalizePartRectangle, shareTargetCenter } from "../src/lib/selectedPart.js";
import { partHints, referenceFor, referencePhoto, vehicleOptions, vehicleReference } from "./partReference.js";
import { withoutFitmentClaims } from "./fitmentClaims.js";
import { geminiRetryAt, retryWaitMs } from "./geminiBusy.js";
import { asksForMarking, claimsReading, markingCodes, mentionsExactIdentifier, selectedTranscriptions, withoutMarkingCodes } from "./selectedMarking.js";
import { SCENE_COMPONENT_PROMPT, CONDITION_ASSESSMENT_PROMPT, PHOTO_REVIEW_PROMPT, IDENTIFY_PROMPT, IDENTIFY_PROMPT_VERSION, IDENTIFY_PIPELINE_VERSION } from "../src/services/systemPrompts.js";
import { normalizeConditionAssessment } from "../src/lib/conditionAssessment.js";
import { normalizePhotoReview } from "../src/lib/photoReview.js";
import { formatVehicleContext, providerVehicleContext } from "../src/lib/vehicleContext.js";
import { getFitmentStatus } from "../src/lib/shopFitmentContext.js";
import { PROFESSIONAL_SAFETY_ACTION, withSafeGuidance } from "../src/lib/safetyGuidance.js";
import { randomUUID } from "node:crypto";
import { observeIdentification } from "./identifyDiagnostics.shared.js";
import {
  SCAN_CATEGORIES,
  type CandidatePart,
  type CandidateMatch,
  type ConfirmationNeed,
  type Confidence,
  type EvidenceRegion,
  type SceneObject,
  type IdentificationResult,
  type IdentifyModelRun,
  type IdentifyProvider,
  type MeasurementContext,
  type PartMeasurement,
  type PhotoRelationship,
  type SelectedPartReference,
  type PossibleVehicleContext,
  type ScanCategory,
  type SourceLink,
  type VehicleContext,
} from "../src/types/index.js";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseInspectionPhotos, photoCaption, geminiPhotoParts, buildPhotoEvidencePrompt, type InspectionPhoto } from "./inspectionPhotos.shared.js";
import { selectionLocator } from "./selectionLocator.js";

type JsonObject = Record<string, unknown>;
type LabelRescueTrigger = "too_blurry";
type ParsedIdentifyRequest = {
  base64: string;
  mimeType: string;
  photos: InspectionPhoto[];
  photoRelationship: PhotoRelationship;
  selectedPart?: SelectedPartReference;
  locator?: Promise<string | undefined>;
  userMessage: string;
  labelRescueTrigger: LabelRescueTrigger | null;
  measurementContext: MeasurementContext | null;
  vehicleContext: VehicleContext | null;
};

export type IdentifyResponse =
  | {
      status: 200;
      body: {
        result: IdentificationResult;
        modelRun: IdentifyModelRun;
      };
    }
  | {
      status: number;
      body: {
        error: {
          code: string;
          message: string;
        };
      };
    };

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const LEGACY_FALLBACK_MODELS = ["gemini-2.5-flash-lite"];
const DEFAULT_HF_IDENTIFY_MODEL = "Qwen/Qwen2.5-VL-7B-Instruct";
const DEFAULT_HF_ROUTER_CHAT_COMPLETIONS_URL = "https://router.huggingface.co/v1/chat/completions";
const DEFAULT_GROQ_IDENTIFY_MODEL = "qwen/qwen3.8-27b";
const DEFAULT_GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_OLLAMA_IDENTIFY_MODEL = "llava:latest";
const DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434";
const DEFAULT_OCR_MODEL = "microsoft/trocr-large-printed";
const IDENTIFY_MAX_OUTPUT_TOKENS = 2048;
const HF_IDENTIFY_MAX_OUTPUT_TOKENS = 2048;
const OLLAMA_IDENTIFY_MAX_OUTPUT_TOKENS = 900;
const DEFAULT_GEMINI_IDENTIFY_THINKING_BUDGET = 0;
const DEFAULT_IDENTIFY_PROVIDER_TIMEOUT_MS = 25_000;
const DEFAULT_IDENTIFY_TOTAL_TIMEOUT_MS = 50_000;
const DEFAULT_GEMINI_IDENTIFY_HEDGE_DELAY_MS = 4_000;
const DEFAULT_HF_IDENTIFY_TIMEOUT_MS = 45_000;
const DEFAULT_GROQ_IDENTIFY_TIMEOUT_MS = 45_000;
const DEFAULT_OLLAMA_IDENTIFY_TIMEOUT_MS = 180_000;
const IDENTIFY_NOT_CONFIGURED_MESSAGE = "Deep Spec AI is not configured. Configure a supported server-side identify provider.";
const DEFAULT_DATASET_ROOT = "datasets/raw/drbimmer-car-parts-and-damage-dataset";
const DEFAULT_DATASET_INDEX_PATH = "datasets/derived/drbimmer-car-parts-and-damage-dataset/records.jsonl";
const DEFAULT_HF_AUTOMOTIVE_SOURCE_INDEX_PATH = "datasets/verified/hf-automotive-sources-v1/records.jsonl";
const RETRYABLE_PROVIDER_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const BLOCKED_GEMINI_FINISH_REASONS = new Set(["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "IMAGE_SAFETY", "IMAGE_PROHIBITED_CONTENT", "IMAGE_RECITATION"]);
const DEFAULT_BACKUP_RATE_LIMIT_RETRIES = 1;
const DEFAULT_BACKUP_RETRY_BACKOFF_MS = 800;
// Credentialed image requests are restricted to exact, supported provider hosts.
// Subdomains, lookalike suffixes, custom ports, embedded credentials, and HTTP are rejected.
const CREDENTIALED_PROVIDER_HOSTS: Record<"gemini" | "groq" | "huggingface" | "huggingface_ocr", ReadonlySet<string>> = {
  gemini: new Set(["generativelanguage.googleapis.com"]),
  groq: new Set(["api.groq.com"]),
  huggingface: new Set(["openrouter.ai", "router.huggingface.co"]),
  huggingface_ocr: new Set(["api-inference.huggingface.co"]),
};

const CATALOG_FALLBACK = "Use the visible identification as a starting point; check the exact replacement in an authorized parts catalog.";
const GEMINI_IDENTIFY_PROMPT = [
  "Identify the main visible vehicle part or damage from the photo.",
  `Return only JSON with: partName, confidence, confidenceScore, confidenceRange, confirmationNeed, scanCategory, whatItDoes, visibleObservations, evidence, evidenceRegions, sceneObjects, concerns, conditionAssessment, photoReview, candidateMatches, primaryPart, candidateParts, possibleVehicleContexts, measurements, requiredNextEvidence, fitmentConfidence, safetyTriage, isSafetyCritical, nextAction, needsBetterPhoto, sourceLinks.`,
  SCENE_COMPONENT_PROMPT,
  `scanCategory must be one of: ${SCAN_CATEGORIES.join(", ")}.`,
  "When visible exterior damage exists, name the damage type explicitly in visibleObservations, concerns, or evidence: dent, scratch, cracked, broken/damaged, missing/detached, paint chip, corrosion/rust. Do not say no visible damage when any of those are visible.",
  "Use only visible evidence. Do not invent OEM fitment, part numbers, prices, or exact engine codes.",
  "For complete engines, prefer category engine unless visible active leaking fuel/fluid or a specific safety system is the main subject.",
  "Use leak only for visible active fluid, wet staining, dripping, pooling, oil, coolant, fuel, or other fluid evidence.",
  "Keep text short for a phone UI.",
  CONDITION_ASSESSMENT_PROMPT,
  PHOTO_REVIEW_PROMPT,
].join(" ");

const OLLAMA_IDENTIFY_PROMPT = [
  "Identify the main visible car part or car damage.",
  "Return only JSON with partName, confidence, scanCategory, visibleObservations, evidence, concerns, conditionAssessment, photoReview, and nextAction.",
  "confidence: high, medium, or low.",
  `scanCategory: ${SCAN_CATEGORIES.join(", ")}.`,
  CONDITION_ASSESSMENT_PROMPT,
  PHOTO_REVIEW_PROMPT,
].join(" ");

export function validateIdentifyRequest(body: unknown, env?: Record<string, string | undefined>): IdentifyResponse | null {
  const parsed = parseIdentifyRequest(body);
  if ("error" in parsed) return parsed.error;
  if (!env) return null;
  if (isHfIdentifyForced(env)) {
    if (getHfToken(env)) return null;
  } else if (env.GEMINI_API_KEY?.trim() || isHfIdentifyFallbackConfigured(env) || isOllamaIdentifyFallbackEnabled(env)) {
    return null;
  } else if (isGroqIdentifyFallbackConfigured(env)) {
    // Free scans are charged at reservation. Reject groups no provider can handle first.
    return groqPhotoCountError(getGroqIdentifyModel(env), parsed.photos.length);
  }
  return errorResponse(500, "not_configured", IDENTIFY_NOT_CONFIGURED_MESSAGE);
}

export async function createIdentifyResponse(body: unknown, env: Record<string, string | undefined>): Promise<IdentifyResponse> {
  return observeIdentification(() => identifyResponse(body, env), env);
}

async function identifyResponse(body: unknown, env: Record<string, string | undefined>): Promise<IdentifyResponse> {
  const parsed = parseIdentifyRequest(body);
  if ("error" in parsed) {
    return parsed.error;
  }

  const timeoutMs = getIdentifyTotalTimeoutMs(env);
  const deadline = Date.now() + timeoutMs;
  const chainSignal = AbortSignal.timeout(timeoutMs);
  // Whole-photo OCR has no object location. Do not attach a neighboring label to a selected part.
  const ocr = !parsed.selectedPart && shouldRunOcr(parsed) ? await runOcrFallback(parsed, env, chainSignal) : null;
  if (chainSignal.aborted) return identifyTimeoutResponse();
  const sourceContext = buildDatasetSourceContext(env);
  const forceHfIdentify = isHfIdentifyForced(env);
  if (forceHfIdentify) {
    const response = await createHfIdentifyResponse(parsed, ocr, sourceContext, env, "forced_hf_health", chainSignal);
    return chainSignal.aborted ? identifyTimeoutResponse() : response;
  }

  const hasHfFallback = isHfIdentifyFallbackConfigured(env);
  const hasGroqFallback = isGroqIdentifyFallbackConfigured(env);
  const hasOllamaFallback = isOllamaIdentifyFallbackEnabled(env);
  const apiKey = env.GEMINI_API_KEY?.trim();

  let lastRetryableError: IdentifyResponse | null = null;
  let lastInvalidResponse: IdentifyResponse | null = null;
  let lastRouteError: IdentifyResponse | null = null;
  const recordRouteFailure = (response: IdentifyResponse) => {
    lastRouteError = response;
    if (isIdentifyOutputFailure(response)) {
      lastInvalidResponse = response;
    }
    if (isRetryableIdentifyResponse(response)) {
      lastRetryableError = response;
    }
  };
  let triedGroq = false;
  if (hasGroqFallback) {
    triedGroq = true;
    const response = await withBackupRateLimitRetry(env, chainSignal, () =>
      createGroqIdentifyResponse(parsed, ocr, sourceContext, env, "primary", chainSignal),
    );
    if (chainSignal.aborted) return identifyTimeoutResponse();
    if (response.status === 200 || getIdentifyErrorCode(response) === "response_blocked") {
      return response;
    }
    recordRouteFailure(response);
  }

  if (!apiKey) {
    if (hasHfFallback) {
      const reason = lastRouteError ? getIdentifyErrorCode(lastRouteError) ?? "provider_unavailable" : "gemini_not_configured";
      const response = await withBackupRateLimitRetry(env, chainSignal, () =>
        createHfIdentifyResponse(parsed, ocr, sourceContext, env, reason, chainSignal),
      );
      if (chainSignal.aborted) return identifyTimeoutResponse();
      if (response.status === 200 || getIdentifyErrorCode(response) === "response_blocked") {
        return response;
      }
      recordRouteFailure(response);
    }

    if (hasOllamaFallback) {
      const response = await createOllamaIdentifyResponse(parsed, ocr, env, chainSignal);
      if (chainSignal.aborted) return identifyTimeoutResponse();
      if (response.status === 200) return response;
      recordRouteFailure(response);
    }

    return lastInvalidResponse
      ?? lastRetryableError
      ?? lastRouteError
      ?? errorResponse(500, "not_configured", IDENTIFY_NOT_CONFIGURED_MESSAGE);
  }

  const models = getIdentifyModels(env);
  const geminiResult = await createGeminiIdentifyResponse({
    apiKey,
    env,
    fallbackReason: lastRouteError ? getIdentifyErrorCode(lastRouteError) ?? "provider_unavailable" : undefined,
    fallbackAvailable: hasHfFallback || hasGroqFallback || hasOllamaFallback,
    models,
    ocr,
    parsed,
    signal: chainSignal,
    sourceContext,
  });
  if (chainSignal.aborted) return identifyTimeoutResponse();
  if (geminiResult.response.status === 200 || getIdentifyErrorCode(geminiResult.response) === "response_blocked") {
    return geminiResult.response;
  }

  const rateLimited = geminiResult.rateLimited;
  recordRouteFailure(geminiResult.lastFailure);

  if (!rateLimited && !isTerminalGeminiFailure(geminiResult.response) && !hasGroqFallback && !hasHfFallback && !hasOllamaFallback) {
    if (geminiResult.retryAt !== undefined) {
      const wait = retryWaitMs(geminiResult.retryAt, deadline);
      if (wait === null) return geminiResult.response;
      await delay(wait, chainSignal);
      if (chainSignal.aborted) return identifyTimeoutResponse();
      if (deadline - Date.now() < 5000) return geminiResult.response;
    }
    const rescueResponse = await createGeminiRescueIdentifyResponse(
      models[0] ?? DEFAULT_MODEL,
      parsed,
      ocr,
      apiKey,
      env,
      chainSignal,
    );
    if (chainSignal.aborted) return identifyTimeoutResponse();
    if (rescueResponse.status === 200 || getIdentifyErrorCode(rescueResponse) === "response_blocked") {
      return rescueResponse;
    }
    recordRouteFailure(rescueResponse);
  }

  if (hasGroqFallback && !triedGroq && lastRouteError) {
    const reason = getIdentifyErrorCode(lastRouteError) ?? "provider_unavailable";
    const response = await withBackupRateLimitRetry(env, chainSignal, () =>
      createGroqIdentifyResponse(parsed, ocr, sourceContext, env, reason, chainSignal),
    );
    if (chainSignal.aborted) return identifyTimeoutResponse();
    if (response.status === 200 || getIdentifyErrorCode(response) === "response_blocked") {
      return response;
    }
    recordRouteFailure(response);
  }

  if (hasHfFallback && lastRouteError) {
    const reason = getIdentifyErrorCode(lastRouteError) ?? "provider_unavailable";
    const response = await withBackupRateLimitRetry(env, chainSignal, () =>
      createHfIdentifyResponse(parsed, ocr, sourceContext, env, reason, chainSignal),
    );
    if (chainSignal.aborted) return identifyTimeoutResponse();
    if (response.status === 200 || getIdentifyErrorCode(response) === "response_blocked") {
      return response;
    }
    recordRouteFailure(response);
  }

  if (hasOllamaFallback && lastRouteError) {
    const response = await createOllamaIdentifyResponse(parsed, ocr, env, chainSignal);
    if (chainSignal.aborted) return identifyTimeoutResponse();
    if (response.status === 200) {
      return response;
    }
    recordRouteFailure(response);
  }

  return lastInvalidResponse
    ?? (rateLimited
    ? errorResponse(429, "rate_limited", "Too many AI lookups right now. Try again in a few minutes.")
    : lastRetryableError
      ?? lastRouteError
      ?? errorResponse(502, "provider_error", "The AI provider rejected this request."));
}

function getIdentifyErrorCode(response: IdentifyResponse) {
  return "error" in response.body ? response.body.error.code : null;
}

type GeminiIdentifyOptions = {
  apiKey: string;
  env: Record<string, string | undefined>;
  fallbackReason?: string;
  fallbackAvailable: boolean;
  models: string[];
  ocr: { text: string; model: string } | null;
  parsed: ParsedIdentifyRequest;
  signal: AbortSignal;
  sourceContext: string | null;
};

type GeminiIdentifyAttempt = {
  model: string;
  response: IdentifyResponse;
  rateLimited: boolean;
  retryAt?: number;
};

async function createGeminiIdentifyResponse({
  apiKey,
  env,
  fallbackReason,
  fallbackAvailable,
  models,
  ocr,
  parsed,
  signal,
  sourceContext,
}: GeminiIdentifyOptions): Promise<{
  lastFailure: IdentifyResponse;
  rateLimited: boolean;
  response: IdentifyResponse;
  retryAt?: number;
}> {
  const controllers = new Map<string, AbortController>();
  const attempts: GeminiIdentifyAttempt[] = [];
  const pending = new Set<Promise<GeminiIdentifyAttempt>>();
  let nextModelIndex = 0;
  let nextHedgeAt = Date.now();

  const startNextAttempt = () => {
    const model = models[nextModelIndex];
    if (!model) {
      return;
    }

    nextModelIndex += 1;
    const controller = new AbortController();
    controllers.set(model, controller);
    const attemptSignal = AbortSignal.any([controller.signal, signal]);
    const attempt = createGeminiIdentifyAttempt(model, parsed, ocr, sourceContext, apiKey, env, fallbackAvailable, fallbackReason, attemptSignal)
      .finally(() => controllers.delete(model));
    pending.add(attempt);
    attempt.finally(() => pending.delete(attempt));
    nextHedgeAt = Date.now() + getGeminiIdentifyHedgeDelayMs(env);
  };

  startNextAttempt();

  while (pending.size > 0 || nextModelIndex < models.length) {
    if (signal.aborted) {
      for (const controller of controllers.values()) controller.abort();
      const timeout = identifyTimeoutResponse();
      return { lastFailure: timeout, rateLimited: false, response: timeout };
    }
    if (pending.size === 0) {
      startNextAttempt();
      continue;
    }

    const waitForHedge = nextModelIndex < models.length
      ? delay(Math.max(0, nextHedgeAt - Date.now())).then(() => null)
      : null;
    const attempt = await Promise.race(waitForHedge ? [...pending, waitForHedge] : [...pending]);
    if (!attempt) {
      startNextAttempt();
      continue;
    }

    attempts.push(attempt);
    if (attempt.response.status === 200 || isTerminalGeminiFailure(attempt.response)) {
      for (const controller of controllers.values()) {
        controller.abort();
      }

      return {
        lastFailure: attempt.response,
        rateLimited: false,
        response: attempt.response,
      };
    }
  }

  const lastFailure = selectBestIdentifyFailure(attempts.map((attempt) => attempt.response));

  return {
    lastFailure,
    rateLimited: attempts.some((attempt) => attempt.rateLimited),
    response: lastFailure,
    retryAt: attempts.find(attempt => attempt.model === models[0])?.retryAt,
  };
}

function selectBestIdentifyFailure(responses: IdentifyResponse[]) {
  return [...responses].reverse().find(isIdentifyOutputFailure)
    ?? [...responses].reverse().find(isRetryableIdentifyResponse)
    ?? responses[responses.length - 1]
    ?? errorResponse(502, "provider_error", "The AI provider rejected this request.");
}

async function createGeminiIdentifyAttempt(
  model: string,
  parsed: ParsedIdentifyRequest,
  ocr: { text: string; model: string } | null,
  sourceContext: string | null,
  apiKey: string,
  env: Record<string, string | undefined>,
  backupFallbackAvailable: boolean,
  fallbackReason?: string,
  signal?: AbortSignal,
): Promise<GeminiIdentifyAttempt> {
  const startedAt = Date.now();
  const { response, selectionInput } = await fetchGeminiIdentify(model, parsed, ocr, sourceContext, apiKey, env, signal);
  const fallbackAvailable = backupFallbackAvailable;

  if (!response) {
    const networkError = errorResponse(502, "network", "Deep Spec could not reach Gemini.");
    logIdentifyAttempt("gemini", model, startedAt, networkError, fallbackAvailable);
    return { model, response: networkError, rateLimited: false };
  }

  if (response.status === 429) {
    const retryError = errorResponse(429, "rate_limited", "Too many AI lookups right now. Try again in a few minutes.");
    logIdentifyAttempt("gemini", model, startedAt, retryError, fallbackAvailable);
    return { model, response: retryError, rateLimited: true };
  }

  const isJson = (response.headers.get("content-type") ?? "").includes("application/json");
  const responseBody = isJson ? ((await response.json().catch(() => null)) as JsonObject | null) : null;

  if (!response.ok) {
    const providerError = errorResponse(response.status, "provider_error", getProviderErrorMessage());
    logIdentifyAttempt("gemini", model, startedAt, providerError, fallbackAvailable);
    return { model, response: providerError, rateLimited: false,
      retryAt: parsed.selectedPart && response.status === 503 ? geminiRetryAt(response) : undefined };
  }

  const completionError = getGeminiCompletionError(responseBody);
  if (completionError) {
    logIdentifyAttempt("gemini", model, startedAt, completionError, getIdentifyErrorCode(completionError) !== "response_blocked" && fallbackAvailable);
    return { model, response: completionError, rateLimited: false };
  }

  const text = extractGeminiText(responseBody);
  if (!text) {
    const invalidResponse = errorResponse(502, "invalid_response", "Gemini did not return a usable answer.");
    logIdentifyAttempt("gemini", model, startedAt, invalidResponse, fallbackAvailable);
    return { model, response: invalidResponse, rateLimited: false };
  }

  const result = parseIdentificationResult(text, parsed.photos.map((photo) => photo.id));
  if (!result) {
    const invalidResponse = errorResponse(502, "invalid_response", "Gemini returned JSON that Deep Spec could not read.");
    logIdentifyAttempt("gemini", model, startedAt, invalidResponse, fallbackAvailable);
    return { model, response: invalidResponse, rateLimited: false };
  }

  const normalizedResult = normalizeIdentificationResult(result, ocr?.text ?? null, env, parsed);
  const latencyMs = Date.now() - startedAt;

  console.info("[DeepSpec AI]", {
    provider: "gemini",
    model,
    latencyMs,
    success: true,
    confidence: normalizedResult.confidence,
    scanCategory: normalizedResult.scanCategory,
    safetyTriage: normalizedResult.safetyTriage,
    fallbackReason,
    ocrUsed: Boolean(ocr?.text),
  });

  return {
    model,
    response: {
      status: 200,
      body: {
        ...withModelRun(normalizedResult, {
          provider: "gemini",
          model,
          latencyMs,
          fallbackReason,
          ...(selectionInput && { selectionInput }),
          ocrUsed: Boolean(ocr?.text),
        }),
      },
    },
    rateLimited: false,
  };
}

function isRetryableIdentifyResponse(response: IdentifyResponse) {
  // Model-quality failures use 502 too, but must remain visible to evaluation.
  if (isIdentifyOutputFailure(response) || getIdentifyErrorCode(response) === "response_blocked") {
    return false;
  }
  return response.status === 429 || RETRYABLE_PROVIDER_STATUSES.has(response.status);
}

function isIdentifyOutputFailure(response: IdentifyResponse) {
  const code = getIdentifyErrorCode(response);
  return code === "invalid_response" || code === "incomplete_response";
}

function isTerminalGeminiFailure(response: IdentifyResponse) {
  const code = getIdentifyErrorCode(response);
  return code === "response_blocked" || (code === "provider_error" && response.status >= 400 && response.status < 500 && !RETRYABLE_PROVIDER_STATUSES.has(response.status));
}

async function createGeminiRescueIdentifyResponse(
  model: string,
  parsed: ParsedIdentifyRequest,
  ocr: { text: string; model: string } | null,
  apiKey: string,
  env: Record<string, string | undefined>,
  signal: AbortSignal,
): Promise<IdentifyResponse> {
  const startedAt = Date.now();
  const { response, selectionInput } = await fetchGeminiRescueIdentify(model, parsed, ocr, apiKey, env, signal);

  if (!response) {
    const networkError = errorResponse(502, "network", "Deep Spec could not reach Gemini.");
    logIdentifyAttempt("gemini", model, startedAt, networkError, false);
    return networkError;
  }

  const isJson = (response.headers.get("content-type") ?? "").includes("application/json");
  const responseBody = isJson ? ((await response.json().catch(() => null)) as JsonObject | null) : null;
  if (!response.ok) {
    const providerError = response.status === 429
      ? errorResponse(429, "rate_limited", "Too many AI lookups right now. Try again in a few minutes.")
      : errorResponse(response.status, "provider_error", getProviderErrorMessage());
    logIdentifyAttempt("gemini", model, startedAt, providerError, false);
    return providerError;
  }

  const completionError = getGeminiCompletionError(responseBody);
  if (completionError) {
    logIdentifyAttempt("gemini", model, startedAt, completionError, false);
    return completionError;
  }

  const text = extractGeminiText(responseBody);
  const result = text ? parseIdentificationResult(text, parsed.photos.map((photo) => photo.id)) : null;
  if (!result) {
    const invalidResponse = errorResponse(502, "invalid_response", "Gemini returned JSON that Deep Spec could not read.");
    logIdentifyAttempt("gemini", model, startedAt, invalidResponse, false);
    return invalidResponse;
  }

  const normalizedResult = normalizeIdentificationResult(result, ocr?.text ?? null, env, parsed);
  const latencyMs = Date.now() - startedAt;

  console.info("[DeepSpec AI]", {
    provider: "gemini",
    model,
    latencyMs,
    success: true,
    confidence: normalizedResult.confidence,
    scanCategory: normalizedResult.scanCategory,
    safetyTriage: normalizedResult.safetyTriage,
    fallbackReason: "compact_rescue",
    ocrUsed: Boolean(ocr?.text),
  });

  return {
    status: 200,
    body: {
      ...withModelRun(normalizedResult, {
        provider: "gemini",
        model,
        latencyMs,
        fallbackReason: "compact_rescue",
        ...(selectionInput && { selectionInput }),
        ocrUsed: Boolean(ocr?.text),
      }),
    },
  };
}

function getIdentifyModels(env: Record<string, string | undefined>) {
  const primaryModel = env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  return uniqueStrings([
    primaryModel,
    ...splitModelList(env.GEMINI_FALLBACK_MODELS),
    ...(/^gemini-2\.5-flash(?:-lite)?(?:-|$)/.test(primaryModel) ? LEGACY_FALLBACK_MODELS : []),
  ]);
}

function getGeminiIdentifyHedgeDelayMs(env: Record<string, string | undefined>) {
  const value = Number(env.DEEPSPEC_GEMINI_IDENTIFY_HEDGE_DELAY_MS);
  return Number.isInteger(value) && value >= 0 && value <= 20_000 ? value : DEFAULT_GEMINI_IDENTIFY_HEDGE_DELAY_MS;
}

function withModelRun(result: IdentificationResult, modelRun: IdentifyModelRun) {
  modelRun = { ...modelRun, runId: randomUUID(), promptVersion: IDENTIFY_PROMPT_VERSION, pipelineVersion: IDENTIFY_PIPELINE_VERSION };
  const resultWithModelRun: IdentificationResult = {
    ...result,
    modelRun,
  };

  return {
    result: resultWithModelRun,
    modelRun,
  };
}

function splitModelList(value: string | undefined) {
  if (!value) {
    return [];
  }

  return value.split(",").map((item) => item.trim());
}

function uniqueStrings(values: string[]) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed)) {
      return false;
    }

    seen.add(trimmed);
    return true;
  });
}

function logIdentifyAttempt(
  provider: IdentifyProvider,
  model: string,
  startedAt: number,
  response: IdentifyResponse,
  fallbackAvailable: boolean,
) {
  if (response.status === 200) {
    return;
  }

  const code = "error" in response.body ? response.body.error.code : "unknown";
  console.warn("[DeepSpec AI]", {
    provider,
    model,
    latencyMs: Date.now() - startedAt,
    success: false,
    status: response.status,
    code,
    fallbackAvailable,
  });
}

type IdentifyBackend = {
  provider: "groq" | "huggingface";
  label: string;
  token: string;
  model: string;
  endpoint: string;
  timeoutMs: number;
};

async function createHfIdentifyResponse(
  parsed: ParsedIdentifyRequest,
  ocr: { text: string; model: string } | null,
  sourceContext: string | null,
  env: Record<string, string | undefined>,
  fallbackReason: string,
  signal: AbortSignal,
): Promise<IdentifyResponse> {
  const token = getHfToken(env);
  if (!token) {
    return errorResponse(500, "not_configured", "Hugging Face identify fallback is enabled, but no HF_TOKEN is configured.");
  }

  const endpoint = getHfIdentifyEndpoint(env);

  return createBackendIdentifyResponse(
    {
      provider: "huggingface",
      label: "Hugging Face",
      token,
      model: getHfIdentifyModel(env, endpoint),
      endpoint,
      timeoutMs: getHfIdentifyTimeoutMs(env),
    },
    parsed,
    ocr,
    sourceContext,
    env,
    fallbackReason,
    signal,
  );
}

async function createGroqIdentifyResponse(
  parsed: ParsedIdentifyRequest,
  ocr: { text: string; model: string } | null,
  sourceContext: string | null,
  env: Record<string, string | undefined>,
  fallbackReason: string,
  signal: AbortSignal,
): Promise<IdentifyResponse> {
  const token = getGroqToken(env);
  if (!token) {
    return errorResponse(500, "not_configured", "Groq identify fallback is enabled, but no GROQ_API_KEY is configured.");
  }

  return createBackendIdentifyResponse(
    {
      provider: "groq",
      label: "Groq",
      token,
      model: getGroqIdentifyModel(env),
      endpoint: getGroqIdentifyEndpoint(env),
      timeoutMs: getGroqIdentifyTimeoutMs(env),
    },
    parsed,
    ocr,
    sourceContext,
    env,
    fallbackReason,
    signal,
  );
}

async function createBackendIdentifyResponse(
  backend: IdentifyBackend,
  parsed: ParsedIdentifyRequest,
  ocr: { text: string; model: string } | null,
  sourceContext: string | null,
  env: Record<string, string | undefined>,
  fallbackReason: string,
  signal: AbortSignal,
): Promise<IdentifyResponse> {
  const { provider, label, model } = backend;
  if (!isAllowedCredentialedProviderEndpoint(provider, backend.endpoint)) {
    return errorResponse(
      500,
      "not_configured",
      `${label} endpoint must use HTTPS on a supported provider host.`,
    );
  }
  // Keep the entire group available to the next configured provider.
  if (provider === "groq") {
    const unsupported = groqPhotoCountError(model, parsed.photos.length);
    if (unsupported) return unsupported;
  }

  const startedAt = Date.now();
  const response = await fetchBackendIdentify(backend, parsed, ocr, sourceContext, signal);

  if (!response) {
    const networkError = errorResponse(502, "network", `Deep Spec could not reach ${label}.`);
    logIdentifyAttempt(provider, model, startedAt, networkError, false);
    return networkError;
  }

  if (response.status === 429) {
    const retryError = errorResponse(429, "rate_limited", `${label} is rate-limited right now. Try again in a few minutes.`);
    logIdentifyAttempt(provider, model, startedAt, retryError, false);
    return retryError;
  }

  if (!response.ok) {
    const providerError = errorResponse(response.status, "provider_error", getProviderErrorMessage());
    logIdentifyAttempt(provider, model, startedAt, providerError, false);
    return providerError;
  }

  const isJson = (response.headers.get("content-type") ?? "").includes("application/json");
  const responseBody = isJson ? ((await response.json().catch(() => null)) as JsonObject | null) : null;
  const choice = Array.isArray(responseBody?.choices) ? responseBody.choices[0] : null;
  if (isRecord(choice) && choice.finish_reason !== undefined && choice.finish_reason !== "stop") {
    const failure = choice.finish_reason === "content_filter" ? blockedIdentifyResponse() : incompleteIdentifyResponse();
    logIdentifyAttempt(provider, model, startedAt, failure, false);
    return failure;
  }
  const text = extractOpenAiChatText(responseBody);
  const result = text ? parseIdentificationResult(text, parsed.photos.map((photo) => photo.id)) : null;
  if (!result) {
    const invalidResponse = errorResponse(502, "invalid_response", `${label} returned JSON that Deep Spec could not read.`);
    logIdentifyAttempt(provider, model, startedAt, invalidResponse, false);
    return invalidResponse;
  }

  const normalizedResult = normalizeIdentificationResult(result, ocr?.text ?? null, env, parsed);
  const latencyMs = Date.now() - startedAt;

  console.info("[DeepSpec AI]", {
    provider,
    model,
    latencyMs,
    success: true,
    confidence: normalizedResult.confidence,
    scanCategory: normalizedResult.scanCategory,
    safetyTriage: normalizedResult.safetyTriage,
    fallbackReason,
    ocrUsed: Boolean(ocr?.text),
  });

  return {
    status: 200,
    body: {
      ...withModelRun(normalizedResult, {
        provider,
        model,
        latencyMs,
        fallbackReason,
        ocrUsed: Boolean(ocr?.text),
      }),
    },
  };
}

function fetchBackendIdentify(
  backend: IdentifyBackend,
  parsed: ParsedIdentifyRequest,
  ocr: { text: string; model: string } | null,
  sourceContext: string | null,
  signal: AbortSignal,
) {
  const content = [
    {
      type: "text",
      text: [
        parsed.userMessage,
        buildIdentifyContextPrompt(parsed),
        ocr?.text ? buildOcrContext(ocr.text) : "",
        sourceContext ?? "",
      ].filter(Boolean).join("\n\n"),
    },
    ...parsed.photos.flatMap((photo, index) => [
      { type: "text", text: photoCaption(photo, index, parsed.selectedPart?.cropPhotoId) },
      { type: "image_url", image_url: { url: `data:${photo.mimeType};base64,${photo.base64}` } },
    ]),
  ];

  return fetch(backend.endpoint, {
    method: "POST",
    signal: providerFetchSignal(backend.timeoutMs, signal),
    headers: {
      Authorization: `Bearer ${backend.token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      model: backend.model,
      messages: [
        {
          role: "system",
          content: `${IDENTIFY_PROMPT}\nReturn only JSON that matches the Deep Spec identify schema.`,
        },
        {
          role: "user",
          content,
        },
      ],
      max_tokens: HF_IDENTIFY_MAX_OUTPUT_TOKENS,
      temperature: 0.1,
      response_format: { type: "json_object" },
    }),
  }).catch(() => null);
}

function isAllowedCredentialedProviderEndpoint(
  provider: "gemini" | "groq" | "huggingface" | "huggingface_ocr",
  endpoint: string,
) {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:"
      && url.port === ""
      && url.username === ""
      && url.password === ""
      && CREDENTIALED_PROVIDER_HOSTS[provider].has(url.hostname);
  } catch {
    return false;
  }
}

function isHfIdentifyForced(env: Record<string, string | undefined>) {
  return env.DEEPSPEC_FORCE_HF_IDENTIFY === "true";
}

function isHfIdentifyFallbackConfigured(env: Record<string, string | undefined>) {
  return env.DEEPSPEC_ENABLE_HF_IDENTIFY_FALLBACK === "true" && Boolean(getHfToken(env));
}

function getHfToken(env: Record<string, string | undefined>) {
  return env.HF_TOKEN?.trim() || env.HF_API_TOKEN?.trim() || env.HUGGINGFACE_API_KEY?.trim() || "";
}

function getHfIdentifyModel(env: Record<string, string | undefined>, endpoint: string) {
  const model = env.HF_IDENTIFY_MODEL?.trim() || DEFAULT_HF_IDENTIFY_MODEL;
  const routingProvider = env.HF_IDENTIFY_PROVIDER?.trim();
  if (!routingProvider || !isHfRouterEndpoint(endpoint) || model.lastIndexOf(":") > model.lastIndexOf("/")) {
    return model;
  }
  return `${model}:${routingProvider}`;
}

function isHfRouterEndpoint(endpoint: string) {
  try {
    return new URL(endpoint).origin === "https://router.huggingface.co";
  } catch {
    return false;
  }
}

function getHfIdentifyEndpoint(env: Record<string, string | undefined>) {
  const raw = env.HF_IDENTIFY_ENDPOINT_URL?.trim();
  if (!raw) {
    return DEFAULT_HF_ROUTER_CHAT_COMPLETIONS_URL;
  }

  return raw.endsWith("/chat/completions") ? raw : `${raw.replace(/\/$/, "")}/v1/chat/completions`;
}

function getHfIdentifyTimeoutMs(env: Record<string, string | undefined>) {
  const value = env.DEEPSPEC_HF_IDENTIFY_TIMEOUT_MS;
  if (!value) {
    return DEFAULT_HF_IDENTIFY_TIMEOUT_MS;
  }

  const timeoutMs = Number(value);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 5_000 || timeoutMs > 120_000) {
    return DEFAULT_HF_IDENTIFY_TIMEOUT_MS;
  }

  return timeoutMs;
}

function isGroqIdentifyFallbackConfigured(env: Record<string, string | undefined>) {
  return env.DEEPSPEC_ENABLE_GROQ_IDENTIFY_FALLBACK === "true" && Boolean(getGroqToken(env));
}

function getGroqToken(env: Record<string, string | undefined>) {
  return env.GROQ_API_KEY?.trim() || "";
}

function getGroqIdentifyModel(env: Record<string, string | undefined>) {
  return env.GROQ_IDENTIFY_MODEL?.trim() || DEFAULT_GROQ_IDENTIFY_MODEL;
}

// https://console.groq.com/docs/vision limits this model to three images.
function groqPhotoCountError(model: string, count: number) {
  return model === DEFAULT_GROQ_IDENTIFY_MODEL && count > 3
    ? errorResponse(422, "unsupported_photo_count", "The configured Groq model supports at most 3 photos. Use another configured provider or submit up to 3 photos.")
    : null;
}

function getGroqIdentifyEndpoint(env: Record<string, string | undefined>) {
  const raw = env.GROQ_IDENTIFY_ENDPOINT_URL?.trim();
  if (!raw) {
    return DEFAULT_GROQ_CHAT_COMPLETIONS_URL;
  }

  return raw.endsWith("/chat/completions") ? raw : `${raw.replace(/\/$/, "")}/v1/chat/completions`;
}

function getGroqIdentifyTimeoutMs(env: Record<string, string | undefined>) {
  const value = env.DEEPSPEC_GROQ_IDENTIFY_TIMEOUT_MS;
  if (!value) {
    return DEFAULT_GROQ_IDENTIFY_TIMEOUT_MS;
  }

  const timeoutMs = Number(value);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 5_000 || timeoutMs > 120_000) {
    return DEFAULT_GROQ_IDENTIFY_TIMEOUT_MS;
  }

  return timeoutMs;
}

async function withBackupRateLimitRetry(
  env: Record<string, string | undefined>,
  signal: AbortSignal,
  run: () => Promise<IdentifyResponse>,
): Promise<IdentifyResponse> {
  if (signal.aborted) return identifyTimeoutResponse();
  const maxRetries = getBackupRateLimitRetries(env);
  let response = await run();
  for (let attempt = 0; attempt < maxRetries && response.status === 429; attempt += 1) {
    await delay(getBackupRetryBackoffMs(env) * (attempt + 1), signal);
    if (signal.aborted) return identifyTimeoutResponse();
    response = await run();
  }

  return response;
}

function getBackupRateLimitRetries(env: Record<string, string | undefined>) {
  const value = Number(env.DEEPSPEC_BACKUP_RATE_LIMIT_RETRIES);
  return Number.isInteger(value) && value >= 0 && value <= 5 ? value : DEFAULT_BACKUP_RATE_LIMIT_RETRIES;
}

function getBackupRetryBackoffMs(env: Record<string, string | undefined>) {
  const value = Number(env.DEEPSPEC_BACKUP_RETRY_BACKOFF_MS);
  return Number.isInteger(value) && value >= 0 && value <= 10_000 ? value : DEFAULT_BACKUP_RETRY_BACKOFF_MS;
}

function delay(ms: number, signal?: AbortSignal) {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timeoutId);
      resolve();
    };
    const timeoutId = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function extractOpenAiChatText(responseBody: JsonObject | null) {
  const choices = Array.isArray(responseBody?.choices) ? responseBody.choices : [];
  const firstChoice = choices[0];
  if (!isRecord(firstChoice) || !isRecord(firstChoice.message)) {
    return null;
  }

  const content = firstChoice.message.content;
  if (typeof content === "string") {
    return content.trim();
  }

  if (Array.isArray(content)) {
    return content
      .map((item) => isRecord(item) && typeof item.text === "string" ? item.text : "")
      .join("")
      .trim();
  }

  return null;
}

async function createOllamaIdentifyResponse(
  parsed: ParsedIdentifyRequest,
  ocr: { text: string; model: string } | null,
  env: Record<string, string | undefined>,
  signal: AbortSignal,
): Promise<IdentifyResponse> {
  const model = env.OLLAMA_IDENTIFY_MODEL?.trim() || DEFAULT_OLLAMA_IDENTIFY_MODEL;
  const startedAt = Date.now();
  const response = await fetchOllamaIdentify(model, parsed, ocr, env, signal);

  if (!response) {
    const networkError = errorResponse(502, "network", "Deep Spec could not reach the local Ollama fallback.");
    logIdentifyAttempt("ollama", model, startedAt, networkError, false);
    return networkError;
  }

  const isJson = (response.headers.get("content-type") ?? "").includes("application/json");
  const responseBody = isJson ? ((await response.json().catch(() => null)) as JsonObject | null) : null;

  if (!response.ok) {
    const providerError = errorResponse(response.status, "provider_error", getProviderErrorMessage());
    logIdentifyAttempt("ollama", model, startedAt, providerError, false);
    return providerError;
  }

  const text = extractOllamaText(responseBody);
  const result = text ? parseOllamaIdentificationResult(text, parsed.photos.map((photo) => photo.id)) : null;
  if (!result) {
    const invalidResponse = errorResponse(502, "invalid_response", "Ollama returned JSON that Deep Spec could not read.");
    logIdentifyAttempt("ollama", model, startedAt, invalidResponse, false);
    return invalidResponse;
  }

  const normalizedResult = normalizeIdentificationResult(result, ocr?.text ?? null, env, parsed);
  const latencyMs = Date.now() - startedAt;

  console.info("[DeepSpec AI]", {
    provider: "ollama",
    model,
    latencyMs,
    success: true,
    confidence: normalizedResult.confidence,
    scanCategory: normalizedResult.scanCategory,
    safetyTriage: normalizedResult.safetyTriage,
    ocrUsed: Boolean(ocr?.text),
  });

  return {
    status: 200,
    body: {
      ...withModelRun(normalizedResult, {
        provider: "ollama",
        model,
        latencyMs,
        ocrUsed: Boolean(ocr?.text),
      }),
    },
  };
}

function fetchOllamaIdentify(
  model: string,
  parsed: ParsedIdentifyRequest,
  ocr: { text: string; model: string } | null,
  env: Record<string, string | undefined>,
  signal: AbortSignal,
) {
  const baseUrl = getOllamaBaseUrl(env);
  if (!baseUrl) {
    return null;
  }

  const messages = [
    {
      role: "user",
      content: [
        OLLAMA_IDENTIFY_PROMPT,
        parsed.userMessage,
        buildIdentifyContextPrompt(parsed),
        ocr?.text ? buildOcrContext(ocr.text) : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      images: parsed.photos.map((photo) => photo.base64),
    },
  ];

  return fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    signal: providerFetchSignal(getOllamaIdentifyTimeoutMs(env), signal),
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages,
      stream: false,
      format: "json",
      options: {
        num_ctx: 2048,
        temperature: 0.1,
        num_predict: OLLAMA_IDENTIFY_MAX_OUTPUT_TOKENS,
      },
    }),
  }).catch(() => null);
}

function isOllamaIdentifyFallbackEnabled(env: Record<string, string | undefined>) {
  return env.DEEPSPEC_ENABLE_OLLAMA_IDENTIFY_FALLBACK === "true";
}

function getOllamaBaseUrl(env: Record<string, string | undefined>) {
  const raw = env.OLLAMA_BASE_URL?.trim() || DEFAULT_OLLAMA_BASE_URL;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }

    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

function getOllamaIdentifyTimeoutMs(env: Record<string, string | undefined>) {
  const value = env.DEEPSPEC_OLLAMA_IDENTIFY_TIMEOUT_MS;
  if (!value) {
    return DEFAULT_OLLAMA_IDENTIFY_TIMEOUT_MS;
  }

  const timeoutMs = Number(value);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 5_000 || timeoutMs > 300_000) {
    return DEFAULT_OLLAMA_IDENTIFY_TIMEOUT_MS;
  }

  return timeoutMs;
}

function extractOllamaText(responseBody: JsonObject | null) {
  const message = responseBody?.message;
  if (isRecord(message) && typeof message.content === "string") {
    return message.content.trim();
  }

  return null;
}

async function geminiInputs(parsed: ParsedIdentifyRequest) {
  const parts = geminiPhotoParts(parsed.photos, parsed.selectedPart);
  if (parsed.selectedPart?.cropPhotoId && !asksForMarking(parsed.userMessage)) {
    // Retries use the same pixels, never another decode or an image from a different request.
    parsed.locator ??= selectionLocator(parsed.photos[0], parsed.selectedPart);
    const view = await parsed.locator;
    if (view) parts.splice(2, 0,
      { text: "Orientation aid derived from the same original. The turquoise outline marks the target within a wider view. Distinguish it from neighbors on both sides. Count any row in image order. The border is artificial. Do not cite the border or report coordinates on this view. Use the original for geometry. If the target is a pedal, first locate all visible pedals from left to right. In evidence state which position is outlined and what lies next to it. If the order is unclear, leave its function unresolved. Tread alone cannot establish function." },
      { inline_data: { mime_type: "image/jpeg", data: view } });
  }
  // Describe the successful request, including an outline only if it was actually attached.
  const reference = vehicleReference(parsed.vehicleContext ?? undefined);
  const crop = Boolean(parsed.selectedPart?.cropPhotoId);
  const outlined = parts.filter(part => part.inline_data).length > parsed.photos.length;
  const selectionInput: IdentifyModelRun["selectionInput"] = parsed.selectedPart && {
    originals: parsed.photos.length - Number(crop),
    view: outlined ? "located_crop" : crop ? "crop" : "box",
    epa: reference.kind,
  };
  return { images: parts, context: buildIdentifyContextPrompt(parsed, true, reference.text), selectionInput };
}

async function fetchGeminiIdentify(
  model: string,
  parsed: ParsedIdentifyRequest,
  ocr: { text: string; model: string } | null,
  sourceContext: string | null,
  apiKey: string,
  env: Record<string, string | undefined>,
  signal?: AbortSignal,
) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  if (!isAllowedCredentialedProviderEndpoint("gemini", endpoint)) {
    return { response: null };
  }

  const { images, context, selectionInput } = await geminiInputs(parsed);
  const response = await fetch(endpoint, {
    method: "POST",
    signal: getGeminiFetchSignal(env, signal),
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      system_instruction: {
        parts: [{ text: GEMINI_IDENTIFY_PROMPT }],
      },
      contents: [
        {
          role: "user",
          parts: [
            ...images,
            ...(ocr?.text ? [{ text: buildOcrContext(ocr.text) }] : []),
            ...(sourceContext ? [{ text: sourceContext }] : []),
            { text: context },
            { text: parsed.userMessage },
          ],
        },
      ],
      generationConfig: {
        maxOutputTokens: IDENTIFY_MAX_OUTPUT_TOKENS,
        responseMimeType: "application/json",
        ...(/^gemini-3\.5-flash-lite(?:-|$)/.test(model)
          ? { thinkingConfig: { thinkingLevel: "MINIMAL" } }
          : { temperature: 0.1, thinkingConfig: { thinkingBudget: getGeminiIdentifyThinkingBudget(env) } }),
      },
    }),
  }).catch(() => null);
  return { response, selectionInput };
}

async function fetchGeminiRescueIdentify(
  model: string,
  parsed: ParsedIdentifyRequest,
  ocr: { text: string; model: string } | null,
  apiKey: string,
  env: Record<string, string | undefined>,
  signal: AbortSignal,
) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  if (!isAllowedCredentialedProviderEndpoint("gemini", endpoint)) {
    return { response: null };
  }

  const { images, context, selectionInput } = await geminiInputs(parsed);
  const response = await fetch(endpoint, {
    method: "POST",
    signal: providerFetchSignal(Math.min(getIdentifyProviderTimeoutMs(env), 15_000), signal),
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      system_instruction: {
        parts: [{
          text: [
            "Identify the main visible vehicle part from the image.",
            `Return only compact JSON with partName, confidence, confidenceScore, scanCategory, whatItDoes, visibleObservations, evidence, concerns, conditionAssessment, photoReview, isSafetyCritical, safetyTriage, nextAction, needsBetterPhoto.`,
            `scanCategory must be one of: ${SCAN_CATEGORIES.join(", ")}.`,
            "Use category engine for a complete engine assembly unless active fluid leakage is visible.",
            CONDITION_ASSESSMENT_PROMPT,
            PHOTO_REVIEW_PROMPT,
          ].join(" "),
        }],
      },
      contents: [
        {
          role: "user",
          parts: [
            ...images,
            ...(ocr?.text ? [{ text: buildOcrContext(ocr.text) }] : []),
            { text: context },
            { text: parsed.userMessage },
          ],
        },
      ],
      generationConfig: {
        // A selected target still needs a complete evidence and condition record on retry.
        maxOutputTokens: parsed.selectedPart ? IDENTIFY_MAX_OUTPUT_TOKENS : 700,
        ...(parsed.selectedPart ? { responseMimeType: "application/json" } : {}),
        ...(/^gemini-3\.5-flash-lite(?:-|$)/.test(model)
          ? { thinkingConfig: { thinkingLevel: "MINIMAL" } }
          : { temperature: 0, thinkingConfig: { thinkingBudget: 0 } }),
      },
    }),
  }).catch(() => null);
  return { response, selectionInput };
}

function getGeminiFetchSignal(env: Record<string, string | undefined>, signal?: AbortSignal) {
  return providerFetchSignal(getIdentifyProviderTimeoutMs(env), signal);
}

function providerFetchSignal(timeoutMs: number, signal?: AbortSignal) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
}

function getGeminiIdentifyThinkingBudget(env: Record<string, string | undefined>) {
  const value = env.DEEPSPEC_GEMINI_IDENTIFY_THINKING_BUDGET;
  if (!value) {
    return DEFAULT_GEMINI_IDENTIFY_THINKING_BUDGET;
  }

  const budget = Number(value);
  if (!Number.isInteger(budget) || budget < -1 || budget > 24_576) {
    return DEFAULT_GEMINI_IDENTIFY_THINKING_BUDGET;
  }

  return budget;
}

function getIdentifyProviderTimeoutMs(env: Record<string, string | undefined>) {
  const value = env.DEEPSPEC_IDENTIFY_PROVIDER_TIMEOUT_MS;
  if (!value) {
    return DEFAULT_IDENTIFY_PROVIDER_TIMEOUT_MS;
  }

  const timeoutMs = Number(value);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 5_000 || timeoutMs > 120_000) {
    return DEFAULT_IDENTIFY_PROVIDER_TIMEOUT_MS;
  }

  return timeoutMs;
}

function getIdentifyTotalTimeoutMs(env: Record<string, string | undefined>) {
  const timeoutMs = Number(env.DEEPSPEC_IDENTIFY_TOTAL_TIMEOUT_MS);
  return Number.isInteger(timeoutMs) && timeoutMs >= 1_000 && timeoutMs <= 55_000
    ? timeoutMs
    : DEFAULT_IDENTIFY_TOTAL_TIMEOUT_MS;
}

function identifyTimeoutResponse(): IdentifyResponse {
  return errorResponse(504, "timeout", "Identification took too long. Try again with a clear photo.");
}

function parseIdentifyRequest(body: unknown): ParsedIdentifyRequest | { error: IdentifyResponse } {
  if (!isRecord(body)) {
    return { error: errorResponse(400, "invalid_input", "A captured image is required.") };
  }

  const parsedPhotos = parseInspectionPhotos(body);
  if ("error" in parsedPhotos) return parsedPhotos;
  const { photos, photoRelationship, selectedPart } = parsedPhotos;

  const question = typeof body.userMessage === "string" ? body.userMessage.trim().slice(0, 500) : "";
  const cameraDefault = "Identify this car part from the captured photo.";
  const userMessage = selectedPart && (!question || question === cameraDefault)
    ? "Identify the part centered in the selected area. Give one clue visible on that object in evidence. If two objects overlap, explain which feature distinguishes them."
    : question || (photos.length > 1
      ? "Identify the car part in the first photo and assess the supplied photos according to their stated relationship."
      : cameraDefault);

  return {
    base64: photos[0].base64,
    mimeType: photos[0].mimeType,
    photos,
    photoRelationship,
    ...(selectedPart ? { selectedPart } : {}),
    userMessage,
    labelRescueTrigger: body.labelRescueTrigger === "too_blurry" ? "too_blurry" : null,
    measurementContext: parseMeasurementContext(body.measurementContext),
    vehicleContext: providerVehicleContext(body.vehicleContext) ?? null,
  };
}

function buildIdentifyContextPrompt(parsed: ParsedIdentifyRequest, detailFirst = false, reference = vehicleOptions(parsed.vehicleContext ?? undefined)) {
  const sections = [
    buildPhotoEvidencePrompt(parsed.photos, parsed.photoRelationship, parsed.selectedPart, asksForMarking(parsed.userMessage), detailFirst),
    "For a component, first describe visible shape, connections and mounting points. Compare the closest lookalike and name a distinguishing feature. If the distinguishing area is hidden, keep the identification tentative and ask for one specific view. Keep primaryPart and partName consistent.",
    parsed.selectedPart ? "For this visual identification, suggest only a passive view of already visible features or a professional inspection. Do not request operating, probing, moving or removing parts. Keep each evidence list short." : "",
    formatVehicleContext(parsed.vehicleContext ?? undefined),
    reference,
    partHints(parsed.userMessage),
  ].filter(Boolean);

  if (parsed.measurementContext) {
    const context = parsed.measurementContext;
    sections.push([
      "Measurement context supplied by the scanner:",
      `- Reference: ${context.referenceLabel} (${context.referenceType}), ${context.referenceMm} mm.`,
      context.referencePx ? `- Reference pixels: ${context.referencePx}.` : "",
      context.selectedRegion ? `- Selected image region: x=${context.selectedRegion.x}, y=${context.selectedRegion.y}, width=${context.selectedRegion.width}, height=${context.selectedRegion.height}.` : "",
      "Return measurements only as approximate estimates. If no reliable same-plane reference exists, explain what evidence is still required.",
    ].filter(Boolean).join("\n"));
  }

  return sections.join("\n\n");
}

function parseMeasurementContext(value: unknown): MeasurementContext | null {
  if (!isRecord(value) || !isMeasurementReferenceType(value.referenceType) || typeof value.referenceMm !== "number") {
    return null;
  }

  const referenceMm = clampPositive(value.referenceMm, 0.1, 500);
  if (!referenceMm) {
    return null;
  }

  const referenceLabel = cleanOptionalContextText(value.referenceLabel, 64) || value.referenceType;
  const referencePx = typeof value.referencePx === "number" ? clampPositive(value.referencePx, 1, 8000) : undefined;
  const selectedRegion = parseMeasurementRegion(value.selectedRegion);

  return {
    referenceType: value.referenceType,
    referenceLabel,
    referenceMm,
    ...(referencePx ? { referencePx } : {}),
    ...(selectedRegion ? { selectedRegion } : {}),
  };
}

function parseMeasurementRegion(value: unknown): MeasurementContext["selectedRegion"] | undefined {
  if (
    !isRecord(value) ||
    typeof value.x !== "number" ||
    typeof value.y !== "number" ||
    typeof value.width !== "number" ||
    typeof value.height !== "number"
  ) {
    return undefined;
  }

  return {
    x: clampRatio(value.x),
    y: clampRatio(value.y),
    width: clampRatio(value.width),
    height: clampRatio(value.height),
  };
}

function isMeasurementReferenceType(value: unknown): value is MeasurementContext["referenceType"] {
  return value === "card_short_edge" ||
    value === "card_long_edge" ||
    value === "us_quarter" ||
    value === "us_nickel" ||
    value === "known_fastener" ||
    value === "custom";
}

function cleanOptionalContextText(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function clampPositive(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) {
    return null;
  }

  return Math.max(min, Math.min(max, value));
}

function clampRatio(value: number) {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.max(0, Math.min(1, value));
}

function blockedIdentifyResponse() {
  return errorResponse(422, "response_blocked", "The AI provider declined this analysis. Your photos remain available, but no inspection result was produced.");
}

function incompleteIdentifyResponse() {
  return errorResponse(502, "incomplete_response", "The AI analysis was incomplete. Your photos remain available. Try a clearer view or analyze again.");
}

function getGeminiCompletionError(responseBody: JsonObject | null): IdentifyResponse | null {
  const candidate = Array.isArray(responseBody?.candidates) ? responseBody.candidates[0] : null;
  const feedback = responseBody?.promptFeedback;
  if ((isRecord(feedback) && typeof feedback.blockReason === "string" && feedback.blockReason !== "BLOCK_REASON_UNSPECIFIED")
    || (isRecord(candidate) && typeof candidate.finishReason === "string" && BLOCKED_GEMINI_FINISH_REASONS.has(candidate.finishReason))) {
    return blockedIdentifyResponse();
  }
  if (isRecord(candidate) && candidate.finishReason !== "STOP") {
    return incompleteIdentifyResponse();
  }
  return null;
}

function extractGeminiText(responseBody: JsonObject | null) {
  const candidates = Array.isArray(responseBody?.candidates) ? responseBody.candidates : [];
  const firstCandidate = candidates[0];
  if (!isRecord(firstCandidate) || !isRecord(firstCandidate.content) || !Array.isArray(firstCandidate.content.parts)) {
    return null;
  }

  return firstCandidate.content.parts
    .map((part) => (isRecord(part) && part.thought !== true && typeof part.text === "string" ? part.text : ""))
    .join("")
    .trim();
}

function parseIdentificationResult(text: string, allowedPhotoIds: readonly string[]): IdentificationResult | null {
  try {
    const jsonText = extractJsonObjectText(text);
    const parsed = JSON.parse(jsonText) as unknown;
    // Malformed optional evidence must not invalidate an otherwise usable result.
    const diagnosticValue = isRecord(parsed) ? { ...parsed } : parsed;
    if (isRecord(diagnosticValue)) {
      delete diagnosticValue.conditionAssessment;
      delete diagnosticValue.photoReview;
    }
    if (containsProviderDiagnostic(diagnosticValue) || containsProviderDiagnostic(text.replace(jsonText, ""))) {
      return null;
    }
    return toIdentificationResult(parsed, allowedPhotoIds);
  } catch {
    return null;
  }
}

function containsProviderDiagnostic(value: unknown): boolean {
  if (typeof value === "string") {
    return /unsupported pipeline|must be one of|model is currently loading|not supported for task|validation error/i.test(value);
  }

  if (Array.isArray(value)) {
    return value.some((item) => containsProviderDiagnostic(item));
  }

  if (isRecord(value)) {
    return Object.values(value).some((item) => containsProviderDiagnostic(item));
  }

  return false;
}

function extractJsonObjectText(text: string) {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    return trimmed;
  }

  const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(trimmed);
  if (fenced?.[1]) {
    return extractJsonObjectText(fenced[1]);
  }

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  return start >= 0 && end > start ? trimmed.slice(start, end + 1) : trimmed;
}

function toIdentificationResult(value: unknown, allowedPhotoIds: readonly string[]): IdentificationResult | null {
  const photoReview = isRecord(value) ? normalizePhotoReview(value.photoReview, allowedPhotoIds) : undefined;
  const conditionAssessment = isRecord(value)
    ? normalizeConditionAssessment(value.conditionAssessment, allowedPhotoIds)
    : undefined;
  if (isIdentificationResult(value)) {
    const result = { ...value, sceneObjects: coerceSceneObjects(value.sceneObjects) };
    delete result.conditionAssessment;
    delete result.photoReview;
    return { ...result, ...(conditionAssessment ? { conditionAssessment } : {}), ...(photoReview ? { photoReview } : {}) };
  }

  if (!isRecord(value)) {
    return null;
  }

  const primary = isRecord(value.primaryPart) ? value.primaryPart : null;
  const base = typeof value.partName === "string" ? value : primary;
  if (!base || typeof base.partName !== "string") {
    return null;
  }

  const partName = cleanText(base.partName, "Unidentified car part");
  const scanCategory = resolveScanCategory(base.scanCategory ?? value.scanCategory);
  const confidence = resolveLooseConfidence(base.confidence ?? value.confidence, base.confidenceScore ?? value.confidenceScore);
  const visibleObservations = coerceStringList(base.visibleObservations ?? value.visibleObservations, []);
  const evidence = coerceStringList(base.evidence ?? value.evidence, coerceStringList(primary?.evidence, visibleObservations));
  const concerns = coerceStringList(base.concerns ?? value.concerns, []);
  const confirmationNeed = normalizeConfirmationNeed(base.confirmationNeed ?? value.confirmationNeed);
  const safetyTriage = isSafetyTriage(value.safetyTriage) ? value.safetyTriage : "can_help";
  const isSafetyCritical = typeof value.isSafetyCritical === "boolean" ? value.isSafetyCritical : false;
  const nextAction = typeof value.nextAction === "string" && value.nextAction.trim()
    ? value.nextAction
    : typeof base.nextAction === "string" && base.nextAction.trim()
      ? base.nextAction
      : CATALOG_FALLBACK;

  return {
    partName,
    confidence,
    ...(normalizeConfidenceScore(base.confidenceScore ?? value.confidenceScore) === undefined
      ? {}
      : { confidenceScore: normalizeConfidenceScore(base.confidenceScore ?? value.confidenceScore) }),
    ...(normalizeConfidenceRange(base.confidenceRange ?? value.confidenceRange) === undefined
      ? {}
      : { confidenceRange: normalizeConfidenceRange(base.confidenceRange ?? value.confidenceRange) }),
    ...(confirmationNeed
      ? { confirmationNeed }
      : {}),
    scanCategory,
    candidateMatches: coerceCandidateMatches(value.candidateMatches, scanCategory),
    primaryPart: coercePrimaryPart(primary ?? base, partName, confidence, scanCategory, evidence),
    candidateParts: coerceCandidateParts(value.candidateParts, scanCategory),
    possibleVehicleContexts: coercePossibleVehicleContexts(value.possibleVehicleContexts),
    measurements: coerceMeasurements(value.measurements),
    requiredNextEvidence: coerceStringList(value.requiredNextEvidence, []),
    ...(isOptionalFitmentConfidence(value.fitmentConfidence) ? { fitmentConfidence: value.fitmentConfidence } : {}),
    whatItDoes: typeof (base.whatItDoes ?? value.whatItDoes) === "string" && String(base.whatItDoes ?? value.whatItDoes).trim()
      ? String(base.whatItDoes ?? value.whatItDoes)
      : "This is a visible vehicle component that should be verified with vehicle-specific context before ordering or repair.",
    visibleObservations,
    ...(conditionAssessment ? { conditionAssessment } : {}),
    ...(photoReview ? { photoReview } : {}),
    evidenceRegions: coerceEvidenceRegions(base.evidenceRegions ?? value.evidenceRegions, partName, visibleObservations),
    sceneObjects: coerceSceneObjects(value.sceneObjects),
    concerns,
    safetyTriage,
    isSafetyCritical,
    nextAction,
    needsBetterPhoto: typeof value.needsBetterPhoto === "boolean" ? value.needsBetterPhoto : false,
    evidence,
    sourceLinks: coerceSourceLinks(value.sourceLinks, partName),
  };
}

function resolveLooseConfidence(confidence: unknown, confidenceScore: unknown): Confidence {
  if (isConfidence(confidence)) {
    return confidence;
  }

  if (typeof confidence === "string") {
    const normalized = confidence.trim().toLowerCase();
    if (isConfidence(normalized)) {
      return normalized;
    }
  }

  const numericConfidence = typeof confidence === "number" && Number.isFinite(confidence) ? confidence : confidenceScore;
  if (typeof numericConfidence === "number" && Number.isFinite(numericConfidence)) {
    const normalizedScore = numericConfidence <= 1 ? numericConfidence * 100 : numericConfidence;
    if (normalizedScore >= 80) return "high";
    if (normalizedScore >= 50) return "medium";
  }

  return "medium";
}

function coerceStringList(value: unknown, fallback: string[]): string[] {
  if (isStringArray(value)) {
    const cleaned = cleanList(value);
    return cleaned.length ? cleaned : fallback;
  }

  if (typeof value === "string") {
    const cleaned = cleanText(value, "");
    return cleaned ? [cleaned] : fallback;
  }

  return fallback;
}

function coerceCandidateMatches(value: unknown, fallbackCategory: ScanCategory): CandidateMatch[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((candidate) => {
      if (typeof candidate === "string") {
        const partName = cleanText(candidate, "");
        return partName
          ? {
              partName,
              confidence: "medium" as const,
              scanCategory: fallbackCategory,
              reason: "Returned as an alternate visible candidate.",
            }
          : null;
      }

      if (!isRecord(candidate) || typeof candidate.partName !== "string") {
        return null;
      }

      const partName = cleanText(candidate.partName, "");
      if (!partName) {
        return null;
      }

      const evidence = coerceStringList(candidate.evidence, []);
      const reason = typeof candidate.reason === "string" && candidate.reason.trim()
        ? candidate.reason
        : evidence[0] ?? "Returned as an alternate visible candidate.";

      return {
        partName,
        confidence: resolveLooseConfidence(candidate.confidence, candidate.confidenceScore),
        scanCategory: resolveScanCategory(candidate.scanCategory) === "unknown"
          ? fallbackCategory
          : resolveScanCategory(candidate.scanCategory),
        reason,
      };
    })
    .filter((candidate): candidate is CandidateMatch => Boolean(candidate))
    .slice(0, 5);
}

function coercePrimaryPart(
  value: unknown,
  partName: string,
  confidence: Confidence,
  scanCategory: ScanCategory,
  evidence: string[],
): CandidatePart {
  if (isRecord(value) && typeof value.partName === "string") {
    return {
      partName: cleanText(value.partName, partName),
      confidence: resolveLooseConfidence(value.confidence, value.confidenceScore),
      scanCategory: resolveScanCategory(value.scanCategory) === "unknown" ? scanCategory : resolveScanCategory(value.scanCategory),
      evidence: coerceStringList(value.evidence, evidence).slice(0, 4),
      ...(typeof value.whyNotPrimary === "string" ? { whyNotPrimary: cleanText(value.whyNotPrimary, "") } : {}),
    };
  }

  return {
    partName,
    confidence,
    scanCategory,
    evidence: evidence.slice(0, 4),
  };
}

function coerceCandidateParts(value: unknown, fallbackCategory: ScanCategory): CandidatePart[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((candidate) => {
      if (!isRecord(candidate) || typeof candidate.partName !== "string") {
        return null;
      }

      const partName = cleanText(candidate.partName, "");
      if (!partName) {
        return null;
      }

      return {
        partName,
        confidence: resolveLooseConfidence(candidate.confidence, candidate.confidenceScore),
        scanCategory: resolveScanCategory(candidate.scanCategory) === "unknown"
          ? fallbackCategory
          : resolveScanCategory(candidate.scanCategory),
        evidence: coerceStringList(candidate.evidence, []).slice(0, 4),
        ...(typeof candidate.whyNotPrimary === "string" ? { whyNotPrimary: cleanText(candidate.whyNotPrimary, "") } : {}),
      };
    })
    .filter((candidate): candidate is CandidatePart => Boolean(candidate))
    .slice(0, 5);
}

function coercePossibleVehicleContexts(value: unknown): PossibleVehicleContext[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((context) => {
      if (typeof context === "string") {
        const label = cleanText(context, "");
        return label
          ? {
              label,
              confidence: "low" as const,
              evidence: ["Model-provided context; verify with VIN or visible labels."],
            }
          : null;
      }

      if (!isRecord(context) || typeof context.label !== "string") {
        return null;
      }

      const label = cleanText(context.label, "");
      const evidence = coerceStringList(context.evidence, []);
      return label && evidence.length
        ? { label, confidence: resolveLooseConfidence(context.confidence, context.confidenceScore), evidence }
        : null;
    })
    .filter((context): context is PossibleVehicleContext => Boolean(context))
    .slice(0, 3);
}

function coerceMeasurements(value: unknown): PartMeasurement[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((measurement) => {
      if (!isRecord(measurement) || typeof measurement.label !== "string") {
        return null;
      }

      const valueMm = normalizeMeasurementValue(measurement.valueMm);
      if (!valueMm) {
        return null;
      }

      return {
        label: cleanText(measurement.label, ""),
        valueMm,
        confidence: resolveLooseConfidence(measurement.confidence, measurement.confidenceScore),
        method: measurement.method === "reference_object" || measurement.method === "visible_marking" || measurement.method === "estimated"
          ? measurement.method
          : "estimated",
        caveat: typeof measurement.caveat === "string" && measurement.caveat.trim()
          ? measurement.caveat
          : "Approximate measurement; verify with a physical tool before ordering parts.",
      };
    })
    .filter((measurement): measurement is PartMeasurement => Boolean(measurement))
    .slice(0, 4);
}

function coerceEvidenceRegions(value: unknown, partName: string, observations: string[]): EvidenceRegion[] {
  const fallback = observations.length ? [{ label: partName, observation: observations[0], regionLabel: "Scanned area" }] : [];
  if (!Array.isArray(value)) return fallback;

  const regions = value
    .map((region) => {
      if (typeof region === "string") {
        const observation = cleanText(region, "");
        return observation
          ? {
              label: partName,
              observation,
              regionLabel: "Scanned area",
            }
          : null;
      }

      if (!isRecord(region)) {
        return null;
      }

      const label = typeof region.label === "string" ? cleanText(region.label, "") : partName;
      const observation = typeof region.observation === "string"
        ? cleanText(region.observation, "")
        : typeof region.visualEvidence === "string"
          ? cleanText(region.visualEvidence, "")
          : typeof region.visualClue === "string"
            ? cleanText(region.visualClue, "")
            : observations[0] ?? "";
      const regionLabel = typeof region.regionLabel === "string" ? cleanText(region.regionLabel, "Scanned area") : "Scanned area";

      return label && observation ? { label, observation, regionLabel } : null;
    })
    .filter((region): region is EvidenceRegion => Boolean(region))
    .slice(0, 4);

  return regions.length ? regions : fallback;
}

function coerceSceneObjects(value: unknown): SceneObject[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((entry) => {
      if (!isRecord(entry) || typeof entry.name !== "string") {
        return null;
      }

      const name = cleanText(entry.name, "");
      if (!name) {
        return null;
      }

      const normalizedCategory = resolveScanCategory(entry.category);
      const category = normalizedCategory === "unknown" && typeof entry.category === "string" && entry.category.trim()
        ? cleanText(entry.category, "unknown")
        : normalizedCategory;
      const regionLabel = typeof entry.regionLabel === "string" ? cleanText(entry.regionLabel, "Scanned area") : "Scanned area";

      const rectangle = normalizePartRectangle(entry.rectangle);
      return { name, category, regionLabel, primary: entry.primary === true, ...(rectangle ? { rectangle } : {}) };
    })
    .filter((entry): entry is SceneObject => Boolean(entry))
    .slice(0, MAX_SCENE_COMPONENTS);
}

function coerceSourceLinks(value: unknown, partName: string): SourceLink[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((link) => {
      if (typeof link === "string") {
        return {
          label: "Model reference",
          url: link,
          sourceType: "search" as const,
        };
      }

      if (!isRecord(link) || typeof link.url !== "string") {
        return null;
      }

      return {
        label: typeof link.label === "string" && link.label.trim() ? link.label : `Search ${partName}`,
        url: link.url,
        sourceType: isSourceType(link.sourceType) ? link.sourceType : "search",
      };
    })
    .filter((link): link is SourceLink => Boolean(link));
}

function isOptionalFitmentConfidence(value: unknown) {
  return value === "not_applicable" || value === "needs_vehicle_context" || value === "needs_catalog_verification" || value === "possible" || value === "supported";
}

function parseOllamaIdentificationResult(text: string, allowedPhotoIds: readonly string[]): IdentificationResult | null {
  const fullResult = parseIdentificationResult(text, allowedPhotoIds);
  if (fullResult) {
    return fullResult;
  }

  try {
    const parsed = JSON.parse(text) as unknown;
    if (!isRecord(parsed) || typeof parsed.partName !== "string") {
      return null;
    }

    const partName = cleanText(parsed.partName, "Unidentified car part");
    const scanCategory = getTrustedCandidateCategory(resolveScanCategory(parsed.scanCategory), partName);
    const visibleObservations = isStringArray(parsed.visibleObservations) && parsed.visibleObservations.length > 0
      ? parsed.visibleObservations
      : [`The local vision model identified ${partName} as the main visible item.`];
    const conditionAssessment = normalizeConditionAssessment(parsed.conditionAssessment, allowedPhotoIds);
    const photoReview = normalizePhotoReview(parsed.photoReview, allowedPhotoIds);

    return {
      partName,
      confidence: resolveOllamaConfidence(parsed.confidence),
      scanCategory,
      candidateMatches: [],
      whatItDoes: `${partName} is the main item the local vision model could identify in this scan.`,
      visibleObservations,
      ...(conditionAssessment ? { conditionAssessment } : {}),
      ...(photoReview ? { photoReview } : {}),
      evidenceRegions: [
        {
          label: partName,
          observation: visibleObservations[0] ?? `The scan appears to show ${partName}.`,
          regionLabel: "Scanned area",
        },
      ],
      concerns: [],
      safetyTriage: isSafetyCriticalCategory(scanCategory) ? "needs_professional" : "can_help",
      isSafetyCritical: isSafetyCriticalCategory(scanCategory),
      nextAction: "Verify this result with a clearer angle before ordering parts or repairing the vehicle.",
      needsBetterPhoto: false,
      evidence: visibleObservations,
      sourceLinks: [],
    };
  } catch {
    return null;
  }
}

function resolveOllamaConfidence(value: unknown): Confidence {
  if (isConfidence(value)) {
    return value;
  }

  if (typeof value === "number") {
    if (value >= 0.8) return "high";
    if (value >= 0.45) return "medium";
  }

  return "low";
}

function resolveScanCategory(value: unknown): ScanCategory {
  if (isScanCategory(value)) {
    return value;
  }

  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return isScanCategory(normalized) ? normalized : "unknown";
  }

  return "unknown";
}

function isSafetyCriticalCategory(category: ScanCategory) {
  return category === "airbag" || category === "brakes" || category === "fuel" || category === "leak" || category === "steering" || category === "suspension";
}

function normalizeSafetyFlags(result: IdentificationResult, scanCategory: ScanCategory) {
  const modelMarkedProfessional = result.isSafetyCritical || result.safetyTriage === "needs_professional";
  const isSafetyCritical = isSafetyCriticalCategory(scanCategory) || (modelMarkedProfessional && hasSafetyCriticalEvidence(result));

  if (isSafetyCritical) {
    return {
      isSafetyCritical,
      safetyTriage: "needs_professional" as const,
    };
  }

  return {
    isSafetyCritical,
    safetyTriage: result.safetyTriage === "needs_better_photo" ? "needs_better_photo" as const : "can_help" as const,
  };
}

function normalizeNeedsBetterPhoto(
  result: IdentificationResult,
  safetyTriage: IdentificationResult["safetyTriage"],
  partName: string,
  confidence: Confidence,
) {
  if (safetyTriage === "needs_better_photo") {
    return true;
  }

  if (!result.needsBetterPhoto) {
    return false;
  }

  return confidence === "low" || isGenericPartName(partName);
}

function normalizeNextAction(
  nextAction: string,
  safetyTriage: IdentificationResult["safetyTriage"],
  needsBetterPhoto: boolean,
  partName: string,
) {
  if (safetyTriage === "needs_professional") {
    return PROFESSIONAL_SAFETY_ACTION;
  }

  if (partName.toLowerCase() === "engine assembly") {
    const cleaned = cleanText(nextAction, "");
    if (!cleaned || /owner.?s manual|visible identification|specific engine details|vehicle component|another photo of (?:the )?(?:label|engine)/i.test(cleaned)) {
      return "Use the vehicle year, make, model, or VIN before ordering engine-bay parts; inspect the exact cover, intake, belt, hose, or wiring area you need.";
    }
  }

  if (/\bfender\b/i.test(partName)) {
    const cleaned = cleanText(nextAction, "");
    if (/quarter[- ]panel/i.test(cleaned)) {
      return "Inspect the fender damage from a closer angle and check nearby bumper, hood, wheel-opening, and door gaps.";
    }
  }

  if (needsBetterPhoto) {
    return cleanText(nextAction, "Take a clearer photo from another angle before acting on this result.");
  }

  const cleaned = cleanText(nextAction, "Use this as a visual identification and inspect the area more closely before making repair decisions.");
  return /mechanic|professional|shop|before driving|unsafe/i.test(cleaned)
    ? "Use this as a visual identification and inspect the area more closely before making repair decisions."
    : cleaned;
}

function normalizeWhatItDoes(whatItDoes: string, partName: string, scanCategory: ScanCategory) {
  const cleaned = cleanText(whatItDoes, "");
  const normalizedPartName = partName.toLowerCase();
  const generic = !cleaned
    || /visible vehicle component|vehicle-specific context|could not verify|damaged body panel|body panel sits/i.test(cleaned)
    || (/\bfender\b/.test(normalizedPartName) && /quarter[- ]panel|rear-side|tail-?light edge|trunk\/side|\b(dent|scratch|broken part) is the specific exterior body area/i.test(cleaned));

  if (partName.toLowerCase() === "engine assembly") {
    if (generic) {
      return "The engine assembly is the main power unit in the engine bay; visible cover, intake, belt, hose, and wiring clues identify the broader assembly area.";
    }
  }

  if (generic) {
    const partDescription = describeRecognizedPart(partName, scanCategory);
    if (partDescription) {
      return partDescription;
    }
  }

  return cleanText(
    cleaned,
    scanCategory === "engine"
      ? "Deep Spec identified an engine-bay part, but could not verify its exact function from this photo."
      : "Deep Spec could not verify what this part does from this photo.",
  );
}

function describeRecognizedPart(partName: string, scanCategory: ScanCategory) {
  const normalized = partName.toLowerCase().replace(/[-_]/g, " ");
  const descriptions: Array<[RegExp, string]> = [
    [/\b(front |rear |back )?bumper\b/, `${partName} is an exterior impact cover at the end of the vehicle; it protects underlying brackets, lamps, sensors, and body structure from minor contact.`],
    [/\b(car )?(front |rear |back )?door\b/, `${partName} is a side body closure panel that protects the cabin opening and carries the handle, glass, trim, and lower side-impact structure.`],
    [/\bquarter panel\b/, `${partName} is a fixed rear-side body panel around the wheel opening, tail-light edge, and trunk/side structure.`],
    [/\bfender\b/, `${partName} is the outer body panel around the wheel opening; it shields the tire area and aligns with the bumper, hood, and door gaps.`],
    [/\bhood\b/, `${partName} is the front body panel over the engine bay; it protects engine-bay components and aligns with the fenders, grille, and headlamps.`],
    [/\bhead\s*light|headlamp\b/, `${partName} is the front lighting assembly used for road illumination and signaling; lens, housing, tabs, and wiring determine replacement fit.`],
    [/\btail\s*light|taillight\b/, `${partName} is the rear lighting assembly for brake, turn, and running-light visibility; lens, mounting tabs, and wiring should be checked.`],
    [/\bgrille\b/, `${partName} is the front opening/trim panel that directs airflow and aligns with the bumper, hood, lamps, and radiator-support area.`],
    [/\bmirror\b/, `${partName} is the side mirror assembly used for rearward visibility; housing, glass, mounting base, and wiring options affect fitment.`],
    [/\b(front |rear |back )?wheel\b/, `${partName} is the wheel/tire area; visible rim, tire sidewall, and wheel-opening alignment help separate wheel damage from surrounding body-panel damage.`],
    [/\bwindshield|window\b/, `${partName} is vehicle glass; cracks, seals, trim, and nearby body edges determine whether glass, molding, or surrounding panel work is needed.`],
    [/\brocker panel\b/, `${partName} is the lower side body panel below the doors; it supports side sealing and is commonly checked for dents, corrosion, and structural damage.`],
    [/\btrunk\b/, `${partName} is the rear cargo closure panel; alignment with quarter panels, bumper, tail lights, and latch hardware matters for repair.`],
    [/\broof\b/, `${partName} is the upper body panel; dents, glass edges, rails, and weather sealing determine repair scope.`],
    [/\bvalve cover\b/, `${partName} seals the top of the cylinder head and keeps engine oil contained around the valvetrain; gasket leaks, fasteners, hoses, and wiring nearby should be inspected.`],
    [/\bengine cover\b/, `${partName} is the visible cover over the engine assembly; remove or inspect surrounding intake, hose, wiring, and fastener areas before identifying the exact service part.`],
    [/\bintake (manifold|duct|hose|tube|boot)\b/, `${partName} routes intake air into the engine; cracks, loose clamps, sensor wiring, and adjacent hoses affect diagnosis and fitment.`],
    [/\bradiator hose\b/, `${partName} carries coolant between the engine and radiator; swelling, cracks, clamp position, and coolant residue should be checked before replacement.`],
    [/\bserpentine belt|drive belt\b/, `${partName} drives engine accessories; inspect ribs, cracks, routing, tensioner alignment, and nearby pulleys before replacing it.`],
  ];

  const match = descriptions.find(([pattern]) => pattern.test(normalized));
  if (match) {
    return match[1];
  }

  if (scanCategory === "body" && !isGenericPartName(partName)) {
    return `${partName} is the specific exterior body area identified in this scan; inspect adjacent panel gaps, mounting points, finish damage, and nearby lamps or trim before repair decisions.`;
  }

  return null;
}

// Compare controls only at the selection, never with a different pedal in the same footwell.
function pedalName(name: string) {
  const guide = referenceFor(stripDeepSpecPartPrefix(name).replace(/ (?:pad|assembly)$/i, ""));
  return guide && ["Accelerator pedal", "Brake pedal", "Clutch pedal"].includes(guide.name) ? guide.name : undefined;
}

const safetyConnections = new Set(["Brake fluid reservoir", "Clutch fluid reservoir", "Steering gearbox", "Idler arm", "Steering center link"]);

function selectedFunctionGap(result: IdentificationResult, selectedPart: SelectedPartReference, guide?: string) {
  const titlePedal = pedalName(result.partName);
  const primaryPedal = result.primaryPart && pedalName(result.primaryPart.partName);
  const pedal = titlePedal ?? primaryPedal;
  if ((titlePedal && primaryPedal && titlePedal !== primaryPedal) || (pedal && result.sceneObjects?.some(item => {
    const other = pedalName(item.name);
    return other && other !== pedal && item.rectangle && shareTargetCenter(selectedPart.rectangle, item.rectangle);
  }))) return "The scan assigned two different functions to the same pedal. Its position in the row is unresolved.";

  const assembly = guide === "Suspension strut" || guide === "CV axle";
  if (!pedal && !assembly && (!guide || !safetyConnections.has(guide))) return;
  // A description of how the part normally works or a request for another photo is not a sighting.
  const uncertain = /\b(?:no|not|without|cannot|\w+n['’]t|unclear|hidden|obscured|assum\w*|possibly|likely|usually|normally|typically|often|may|might|if|could|would|should|check|show me)\b/i;
  const elsewhere = /\?|\b(?:neighbou?r\w*|another|nearby|outside|background|other (?:arm|pedal|link|rod|bar)|different (?:area|part)|(?:next to|beside|adjacent to|near) (?:the )?(?:selected|marked|outlined|highlighted|target))\b/i;
  const clues = [...result.evidence, ...result.visibleObservations, ...(result.primaryPart?.evidence ?? [])]
    .flatMap(line => line.split(/[.!;\n]/))
    .filter(line => !uncertain.test(line) && !elsewhere.test(line))
    .map(line => line.split(/\badjacent to\b/i)[0])
    .filter(line => !/\badjacent\b/i.test(line));
  if (pedal) {
    // A right-hand footwell in the original is not the rightmost control in the row.
    const relative = pedal === "Brake pedal"
      ? /\b(?:(?:is|matches|on|(?:detail|selection|close-up(?: and (?:the )?overview photos?)?) shows?) (?:the )?(?:middle|cent(?:er|re|ral)) pedal|between (?:the )?clutch and (?:the )?(?:gas|accelerator)|left of (?:the )?(?:gas|accelerator|throttle)|right of (?:the )?clutch)\b/i
      : pedal === "Accelerator pedal"
        ? /\b(?:(?:is|matches|on|at|positioned as) (?:the )?(?:right[- ]?most|far right)|right of (?:the )?(?:brake|other|two|remaining) pedals?)\b/i
        : /\b(?:left[- ]?most of (?:the )?(?:three|3) pedals|left of (?:the )?brake pedal)\b/i;
    const conflicting = pedal === "Brake pedal" && clues.some(line => /\bleft[- ]?most of (?:the )?(?:three|3) pedals\b/i.test(line));
    if (conflicting || !clues.some(line => relative.test(line)))
      return "The pedal row is unclear. The tread and the shape of a pad alone do not establish which pedal it is.";
    return;
  }
  if (assembly) {
    // Require the assembly itself to be the subject. A boot can cover a shaft
    // and even a brake caliper bracket can bolt to the knuckle.
    const views = clues.map(line => line.trim()).filter(line => !/\b(?:only|partially|obstructed|cropped out)\b/i.test(line));
    const subjects = views.map(line => {
      const focus = /^(?:the |a )?(?:(?:photo|image|detail|view|crop) shows (?:the |a )?|(?:selected|marked|outlined|highlighted|visible|pictured) )(.+)/i;
      return focus.exec(line)?.[1] ?? /^(?:the |a )?(.+) is visible$/i.exec(line)?.[1] ?? "";
    });
    if (guide === "Suspension strut") {
      const mount = /^(?:suspension )?strut(?:['’]s)?(?: (?:lower )?(?:tube|body|housing|bracket|clevis|mount))? (?:is )?(?:bolted|bolts|clamped|attaches|attached|mounted) (?:directly )?(?:to|in|into) (?:the |a )?(?:steering |wheel )?knuckle\b/i;
      if (!subjects.some(text => mount.test(text)))
        return "An existing photo showing the lower mount where it meets the wheel assembly could clarify the part.";
    } else {
      const ends = /^(?:CV |axle )?(?:shaft|axle) (?:with|has|between|links|joins|connects|runs between) (?:the )?(?:(?:both|two|inner and outer) (?:CV )?joint(?:s| housings)|a (?:CV )?joint(?: housing)? at each end)\b/i;
      const joints = /^both (?:CV )?joints are visible at (?:opposite|both) ends of the selected (?:shaft|axle)\b/i;
      if (!subjects.some(text => ends.test(text)) && !views.some(line => joints.test(line)))
        return "An existing photo showing both ends of the shaft could distinguish the full assembly from one joint.";
    }
    return;
  }
  if (guide === "Steering center link") {
    // Other layouts use several names for a rod to a knuckle. Require both supporting arms here.
    const target = /\b(?:selected|outlined|highlighted|marked) (?:steering )?(?:cent(?:er|re) |relay )?(?:link|rod|bar) (?:connects|joins|links|extends from|runs from|spans between) (?:the )?(.+)/i;
    const ends = /^(?:pitman arm (?:and|to|with) (?:the )?idler arm|idler arm (?:and|to|with) (?:the )?pitman arm)\b/i;
    if (!clues.some(line => ends.test(target.exec(line)?.[1] ?? "")))
      return "The housing and pivot arms alone do not establish the function. The steering linkage connections are unclear.";
    return;
  }
  if (guide === "Idler arm") {
    const linkage = /\b(?:pivot|arm|joint) (?:supports|attaches to|connects to|is linked to) (?:the )?cent(?:er|re) link\b/i;
    if (!clues.some(line => /\b(?:frame|chassis)\b/i.test(line) && linkage.test(line)))
      return "The bracket and pivot alone do not establish the function. The center link connection is unclear.";
    return;
  }
  if (guide === "Steering gearbox") {
    const input = /\b(?:input shaft|coupling) (?:from|to|connected to) (?:the )?steering (?:column|shaft)\b/i;
    const shaft = /\bsteering (?:column|shaft) (?:connects|attaches|leads|runs)(?: directly)? (?:to|into) (?:the )?(?:case|housing|gearbox|box|input shaft)\b/i;
    const output = /\bpitman arm (?:mounted |attached |bolted )?(?:on|to) (?:the )?(?:output|sector) shaft\b/i;
    if (!clues.some(line => input.test(line) || shaft.test(line) || output.test(line)))
      return "The housing and arms alone do not establish the function. The input shaft connection is unclear.";
    return;
  }
  const circuit = guide === "Brake fluid reservoir" ? "brake" : "clutch";
  const connection = /\b(?:(?:sits?|mounted|seated|attached|connected|leads?|feeds?|runs?|linked|bolted)(?: directly)? (?:on|to|into|atop)|feeds) (?:the |a )?(brake|clutch) master cylinder\b/i;
  if (!clues.some(line => connection.exec(line)?.[1].toLowerCase() === circuit))
    return "The reservoir shape and cap alone do not identify the circuit. The fluid line connection is unclear.";
}

function normalizeIdentificationResult(
  result: IdentificationResult,
  ocrText: string | null,
  env: Record<string, string | undefined>,
  parsed: ParsedIdentifyRequest,
): IdentificationResult {
  const { measurementContext, selectedPart, vehicleContext } = parsed;
  // Filtering an unsupported assertion must not erase the only safety warning.
  let preserveSafety = normalizeSafetyFlags(result, getTrustedCategory(result)).isSafetyCritical
    || Boolean(selectedPart && result.conditionAssessment?.nextEvidence?.kind === "professional_inspection");
  const evidence = guardPartEvidence(selectedPart ? guardSelectedActions(result) : result, parsed);
  result = evidence.result;
  let rejectedIdentity = false;
  if (selectedPart) {
    const primary = result.primaryPart;
    const titleGuide = referenceFor(stripDeepSpecPartPrefix(result.partName));
    const primaryGuide = primary && referenceFor(stripDeepSpecPartPrefix(primary.partName));
    // The title and primary both claim to name the selection. Alternatives and
    // nearby objects can legitimately differ. Never guess based on a substring.
    const guide = primaryGuide?.name ?? titleGuide?.name;
    preserveSafety ||= Boolean((guide && safetyConnections.has(guide)) || pedalName(result.partName)
      || (primary && pedalName(primary.partName)));
    const gap = selectedFunctionGap(result, selectedPart, guide);
    if (gap || (primary && titleGuide && primaryGuide && titleGuide !== primaryGuide)) {
      rejectedIdentity = true;
      preserveSafety ||= Boolean(gap || (primary && isSafetyCriticalCategory(getTrustedCandidateCategory(primary.scanCategory, primary.partName))));
      const reason = gap ?? "The scan returned conflicting names for the selected area.";
      const request = evidence.needsCloseUp ? result.nextAction
        : "Show the selected area in one wider photo with its visible edges and connections.";
      // Do not copy a rejected name into the saved evidence or follow-up context.
      result = withSelectedRequest({
        partName: "Unidentified car part", candidateMatches: [], scanCategory: "unknown", confidence: "low",
        visibleObservations: [reason], whatItDoes: reason, evidence: [], evidenceRegions: [], sceneObjects: result.sceneObjects,
        concerns: [], sourceLinks: [], isSafetyCritical: preserveSafety, safetyTriage: "needs_better_photo", nextAction: request,
        conditionAssessment: result.conditionAssessment && {
          version: 2, observations: [{ id: "selection", text: reason, photoIds: [selectedPart.photoId] }],
          possibleCauses: [], unknowns: ["The identity and condition of the selected part are unverified."],
          nextEvidence: result.conditionAssessment.nextEvidence,
        },
        needsBetterPhoto: true, confirmationNeed: evidence.needsCloseUp ? "reference_needed" : "one_more_angle",
      }, request, evidence.needsCloseUp);
    }
    if (isUnresolvedPartName(stripDeepSpecPartPrefix(result.partName))) {
      // A second name for the same box must not turn an abstention into an identification.
      const sceneObjects = result.sceneObjects?.filter(item => {
        if (!item.rectangle) return false;
        if (!shareTargetCenter(selectedPart.rectangle, item.rectangle)) return true;
        preserveSafety ||= isSafetyCriticalCategory(getTrustedCandidateCategory(resolveScanCategory(item.category), item.name));
        return false;
      }).map(item => ({ ...item, primary: false }));
      result = { ...result, sceneObjects, primaryPart: undefined, confidence: "low", confidenceScore: undefined,
        confidenceRange: undefined, needsBetterPhoto: true };
    }
  }
  // Whole-scene keywords have no coordinates and cannot corroborate a selected component.
  const datasetMatches = selectedPart ? [] : findDatasetMatches(result, env);
  const cleanEvidence = appendDatasetEvidence(appendOcrEvidence(cleanList(result.evidence), ocrText), datasetMatches);
  const originalPartName = cleanText(result.partName, "Unidentified car part");
  // The explanation of a rejected guess is not a fresh observation (e.g. "pad" would imply brakes).
  const scanCategory = rejectedIdentity ? "unknown" : getTrustedCategory(result);
  const partName = resolvePrimaryPartName(originalPartName, datasetMatches, result);
  const resolvedScanCategory = resolvePartScanCategory(scanCategory, partName);
  const safety = preserveSafety
    ? { isSafetyCritical: true, safetyTriage: "needs_professional" as const }
    : normalizeSafetyFlags(result, scanCategory);
  const visibleObservations = cleanList(result.visibleObservations);
  const confidence = resolvePrimaryConfidence(result.confidence, originalPartName, partName, datasetMatches);
  const confidenceScore = normalizeConfidenceScore(result.confidenceScore);
  const confidenceRange = normalizeConfidenceRange(result.confidenceRange);
  const confirmationNeed = normalizeConfirmationNeed(result.confirmationNeed);
  const needsBetterPhoto = evidence.needsCloseUp || normalizeNeedsBetterPhoto(result, safety.safetyTriage, partName, confidence);
  const candidateMatches = normalizeCandidateMatches(result, datasetMatches, partName, resolvedScanCategory);
  const evidenceRegions = normalizeEvidenceRegions(result.evidenceRegions, visibleObservations, cleanEvidence, partName);
  const sourceLinks = normalizeSourceLinks(result.sourceLinks, datasetMatches, partName);
  const conditionEvidenceRequest = result.conditionAssessment?.nextEvidence?.request;
  const genericAction = result.nextAction === CATALOG_FALLBACK
    || /^(?:(?:please )?(?:take |send |upload )?(?:a |one )?(?:clearer |better |another |new )?(?:photo|picture|image)(?: from another angle)?[.!]?)?$/i.test(result.nextAction.trim());
  const guidePhoto = genericAction && needsBetterPhoto && !safety.isSafetyCritical && !evidence.needsCloseUp
    && !conditionEvidenceRequest && !result.requiredNextEvidence?.length && confirmationNeed !== "reference_needed"
    ? referencePhoto(partName) : undefined;
  const requiredNextEvidence = guidePhoto ? [guidePhoto] : normalizeRequiredNextEvidence(result.requiredNextEvidence, confirmationNeed, needsBetterPhoto);
  const nextAction = guidePhoto ?? normalizeNextAction(result.nextAction, safety.safetyTriage, needsBetterPhoto, partName);
  const orderedNextEvidence = conditionEvidenceRequest
    ? evidence.needsCloseUp
      ? [...requiredNextEvidence.filter((item) => item !== conditionEvidenceRequest), conditionEvidenceRequest]
      : [conditionEvidenceRequest, ...requiredNextEvidence.filter((item) => item !== conditionEvidenceRequest)]
    : requiredNextEvidence;

  return withSafeGuidance({
    ...result,
    partName,
    primaryPart: normalizePrimaryPart(result.primaryPart, partName, confidence, resolvedScanCategory, cleanEvidence),
    confidence,
    ...(confidenceScore === undefined ? {} : { confidenceScore }),
    ...(confidenceRange === undefined ? {} : { confidenceRange }),
    ...(confirmationNeed === undefined ? {} : { confirmationNeed }),
    candidateParts: normalizeCandidateParts(result.candidateParts, candidateMatches, partName, confidence, resolvedScanCategory),
    possibleVehicleContexts: normalizePossibleVehicleContexts(result.possibleVehicleContexts),
    measurements: normalizeMeasurements(result.measurements, measurementContext),
    requiredNextEvidence: orderedNextEvidence,
    fitmentConfidence: getFitmentStatus(result, vehicleContext ?? undefined),
    scanCategory: resolvedScanCategory,
    candidateMatches,
    whatItDoes: normalizeWhatItDoes(result.whatItDoes, partName, resolvedScanCategory),
    visibleObservations,
    evidenceRegions,
    concerns: cleanList(result.concerns),
    evidence: cleanEvidence,
    sourceLinks,
    nextAction: conditionEvidenceRequest && !evidence.needsCloseUp && !safety.isSafetyCritical
      ? conditionEvidenceRequest
      : nextAction,
    safetyTriage: safety.safetyTriage,
    isSafetyCritical: safety.isSafetyCritical,
    needsBetterPhoto,
  });
}

// Known subjects use a passive guide even when a model hides a procedure in
// a request for a photo. A condition request can override nextAction downstream.
function guardSelectedActions(result: IdentificationResult): IdentificationResult {
  const next = result.conditionAssessment?.nextEvidence;
  if (next?.kind === "professional_inspection") return result;
  const photo = referencePhoto(result.primaryPart?.partName ?? result.partName);
  const actions = [result.nextAction, ...(result.requiredNextEvidence ?? []), next?.request, next?.purpose];
  const handsOn = /\b(?:multimeter|load tester|engine (?:is )?running|start the engine|pull\w*|extract\w*|re[- ]?insert\w*|wip(?:e|ed|ing)|loosen\w*|disconnect\w*|remov(?:e|ed|ing|al)|disassembl\w*|unplug\w*|probe|underside)\b/i;
  const unsafe = actions.some(value => value && handsOn.test(value));
  // A new or unusually specific name can lack a guide. Keep only a simple
  // request for a visible feature, never a procedure appended to that request.
  const passiveView = /^(?:show|photograph|take a (?:photo|close-up) of) (?:the |a )?(?:[a-z-]+ )?(?:part|area|bracket|edge|edges|connections?|connectors?|label|marking|stamp|housing|mounts?|mounting points?)(?: from the side| straight on| in focus)?[.!]?$/i;
  if (!photo && !unsafe && (!next || next.kind === "photo" || next.kind === "marking")
    && actions.every(value => !value || passiveView.test(value.trim()))) return result;
  const marking = !unsafe && (next?.kind === "marking" || /\b(?:label|sticker|stamp|part number)\b/i.test(next?.request ?? result.nextAction));
  const request = marking ? "Show the selected part’s visible label straight on, with the text in focus."
    : photo ?? "Show the selected part and its surroundings without moving any components.";
  return withSelectedRequest(result, request, marking);
}

function withSelectedRequest(result: IdentificationResult, request: string, marking: boolean): IdentificationResult {
  const assessment = result.conditionAssessment;
  return {
    ...result,
    nextAction: request,
    requiredNextEvidence: [request],
    ...(assessment?.nextEvidence ? { conditionAssessment: {
      ...assessment, nextEvidence: { kind: marking ? "marking" as const : "photo" as const, request, purpose: "Check the visible features of the selected part." },
    } } : {}),
  };
}

function guardPartEvidence(result: IdentificationResult, parsed: ParsedIdentifyRequest): { result: IdentificationResult; needsCloseUp: boolean } {
  const selected = Boolean(parsed.selectedPart);
  const requireCrop = Boolean(parsed.selectedPart?.cropPhotoId);
  const readMarkings = selected && asksForMarking(parsed.userMessage);
  const evidence = [...result.evidence, ...result.visibleObservations, ...(result.primaryPart?.evidence ?? [])];
  const clauses = (line: string) => line.split(/[;\n]|(?<=[.!?])\s+/).map(item => item.trim()).filter(Boolean);
  const claims = selected ? [...evidence, result.whatItDoes, result.nextAction, ...(result.requiredNextEvidence ?? []), ...result.concerns]
    .flatMap(clauses).filter(mentionsExactIdentifier) : [];
  const primaryCodes = selected ? [result.partName, result.primaryPart?.partName ?? "", ...claims].flatMap(markingCodes) : [];
  const readable = readMarkings ? selectedTranscriptions(evidence, requireCrop) : new Set<string>();
  const needsCloseUp = primaryCodes.some(code => !readable.has(code));
  // A literal belongs in its evidence sentence only. It cannot authenticate a
  // candidate, an order number, an unrelated photo or a recommended action.
  const keepEvidence = (item: string) => {
    if (withoutFitmentClaims(item) !== item) return false;
    if (!selected) return true;
    const text = item.replace(/\bphoto\s+['"‘“]?([\w-]+)/gi, (match, id) => parsed.photos.some(photo => photo.id === id) ? "" : match);
    return !markingCodes(text).length && !claimsReading(text);
  };
  const filterEvidence = (items: string[], allowReading = false) => items.map(withoutFitmentClaims).filter(Boolean).flatMap(item => keepEvidence(item) ? [item]
    : clauses(item).filter(clause => keepEvidence(clause) || (readMarkings && allowReading && selectedTranscriptions([clause], requireCrop).size > 0)));
  const cleanSummary = (text: string) => filterEvidence([text]).join(" ");
  const clues = filterEvidence(result.evidence, true);
  const observations = filterEvidence(result.visibleObservations, true);
  const primaryEvidence = filterEvidence(result.primaryPart?.evidence ?? [], true);
  const regions = result.evidenceRegions.filter(region => keepEvidence(`${region.label} ${region.observation} ${region.regionLabel}`));
  const cleanName = (name: string) => withoutFitmentClaims(selected ? withoutMarkingCodes(name) : name);
  const bareName = !cleanName(result.partName) || selected && ![...clues, ...observations, ...primaryEvidence, ...regions.map(region => region.observation)].some(item => item.trim());
  const partName = cleanName(result.partName) || "Unidentified car part";
  const request = "Take one straight-on close-up of the selected part's label with the text filling the frame and in focus.";
  const condition = result.conditionAssessment;
  const next = condition?.nextEvidence;
  const review = result.photoReview;

  return { needsCloseUp, result: {
    ...result,
    partName,
    primaryPart: result.primaryPart ? {
      ...result.primaryPart,
      partName: cleanName(result.primaryPart.partName) || partName,
      evidence: primaryEvidence,
      ...(bareName ? { confidence: "low" as const } : {}),
      whyNotPrimary: keepEvidence(result.primaryPart.whyNotPrimary ?? "") ? result.primaryPart.whyNotPrimary : undefined,
    } : undefined,
    candidateParts: result.candidateParts?.map(part => ({
      ...part, partName: cleanName(part.partName), evidence: filterEvidence(part.evidence),
      whyNotPrimary: keepEvidence(part.whyNotPrimary ?? "") ? part.whyNotPrimary : undefined,
    })),
    candidateMatches: result.candidateMatches.filter(match => keepEvidence(match.partName) && keepEvidence(match.reason)),
    evidence: !selected || clues.length ? clues : primaryEvidence.length ? primaryEvidence : observations,
    visibleObservations: observations,
    concerns: filterEvidence(result.concerns),
    evidenceRegions: regions,
    measurements: result.measurements?.filter(item => keepEvidence(item.label) && keepEvidence(item.caveat)),
    possibleVehicleContexts: result.possibleVehicleContexts?.filter(item => keepEvidence(item.label))
      .map(item => ({ ...item, evidence: filterEvidence(item.evidence) })),
    sceneObjects: result.sceneObjects?.map(item => ({
      ...item, name: cleanName(item.name), category: keepEvidence(item.category) ? item.category : "unknown",
      regionLabel: keepEvidence(item.regionLabel) ? item.regionLabel : "Scanned area",
    })).filter(item => item.name),
    ...(condition && { conditionAssessment: {
      ...condition,
      observations: condition.observations.map(item => ({
        ...item, text: cleanSummary(item.text) || "This observation could not be verified.",
        regionLabel: item.regionLabel && keepEvidence(item.regionLabel) ? item.regionLabel : undefined,
      })),
      possibleCauses: condition.possibleCauses.filter(item => keepEvidence(item.text)),
      unknowns: filterEvidence(condition.unknowns),
      nextEvidence: next && (keepEvidence(next.request) && keepEvidence(next.purpose)
        ? next : { ...next, request: selected ? request : CATALOG_FALLBACK, purpose: "Verify the part independently." }),
    } }),
    ...(review && { photoReview: {
      ...review,
      photos: review.photos.map(item => {
        const summary = cleanSummary(item.summary);
        return summary ? { ...item, summary } : { ...item, status: "limited_view" as const, summary: "This view could not be verified." };
      }),
      disagreements: review.disagreements.filter(item => keepEvidence(item.description)
        && keepEvidence(item.nextEvidence.request) && keepEvidence(item.nextEvidence.purpose)),
    } }),
    sourceLinks: result.sourceLinks.filter((link) => keepEvidence(`${link.label} ${link.url}`)),
    whatItDoes: cleanSummary(result.whatItDoes) || "The visible part family needs confirmation before ordering or repair.",
    nextAction: keepEvidence(result.nextAction) ? result.nextAction : selected ? request : CATALOG_FALLBACK,
    requiredNextEvidence: result.requiredNextEvidence?.filter(keepEvidence),
    ...(bareName ? {
      confidence: "low" as const, confidenceScore: undefined, confidenceRange: undefined,
      needsBetterPhoto: true, confirmationNeed: "one_more_angle" as const,
    } : {}),
    ...(needsCloseUp ? {
      nextAction: request,
      requiredNextEvidence: [request],
      needsBetterPhoto: true,
      fitmentConfidence: "needs_vehicle_context" as const,
      confirmationNeed: "reference_needed" as const,
    } : {}),
  } };
}

function resolvePrimaryPartName(
  partName: string,
  datasetMatches: DatasetMatch[],
  result?: IdentificationResult,
) {
  if (
    isGenericEnginePartName(partName) &&
    result &&
    (hasEngineBayAssemblyEvidence(result) || isBrandedGenericEnginePartName(partName) || isGenericEngineRetryOutput(partName, result))
  ) {
    return "Engine assembly";
  }

  const cleanedPartName = stripDeepSpecPartPrefix(partName);

  if (result && isFrontFenderDamageOnlyLabel(cleanedPartName, result)) {
    return `Front fender ${cleanedPartName.trim().toLowerCase()}`;
  }

  if (result && isFrontFenderMisreadAsQuarterPanel(cleanedPartName, result)) {
    return "Front fender";
  }

  if (result && isUnsupportedQuarterPanelLabel(cleanedPartName, result)) {
    return "Fender";
  }

  if (!isGenericPartName(cleanedPartName)) {
    return cleanedPartName;
  }

  const supportedPartMatch = datasetMatches.find((match) => isDatasetPartMatch(match) && match.score >= 5);
  return supportedPartMatch?.label ?? cleanedPartName;
}

function resolvePartScanCategory(scanCategory: ScanCategory, partName: string): ScanCategory {
  if (partName === "Engine assembly" || isKnownEnginePartName(partName)) {
    return "engine";
  }

  return scanCategory;
}

function resolvePrimaryConfidence(
  confidence: Confidence,
  originalPartName: string,
  partName: string,
  datasetMatches: DatasetMatch[],
): Confidence {
  if (confidence !== "low" || originalPartName === partName) {
    return confidence;
  }

  const promotedMatch = datasetMatches.find((match) => isDatasetPartMatch(match) && match.label.toLowerCase() === partName.toLowerCase());
  return promotedMatch && promotedMatch.score >= 5 ? "medium" : confidence;
}

function normalizeConfidenceScore(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return clampPercent(value <= 1 ? value * 100 : value);
  }

  return undefined;
}

function normalizeConfidenceRange(value: unknown) {
  if (isRecord(value) && typeof value.low === "number" && typeof value.high === "number") {
    const low = clampPercent(value.low <= 1 ? value.low * 100 : value.low);
    const high = clampPercent(value.high <= 1 ? value.high * 100 : value.high);
    return low <= high ? { low, high } : { low: high, high: low };
  }

  if (typeof value === "string") {
    const match = /^\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*$/.exec(value);
    if (match) {
      const rawLow = Number(match[1]);
      const rawHigh = Number(match[2]);
      if (Number.isFinite(rawLow) && Number.isFinite(rawHigh)) {
        const low = clampPercent(rawLow <= 1 ? rawLow * 100 : rawLow);
        const high = clampPercent(rawHigh <= 1 ? rawHigh * 100 : rawHigh);
        return low <= high ? { low, high } : { low: high, high: low };
      }
    }
  }

  return undefined;
}

function normalizeConfirmationNeed(value: unknown): ConfirmationNeed | undefined {
  if (value === "none" || value === "one_more_angle" || value === "reference_needed") {
    return value;
  }

  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "none" || normalized === "one_more_angle" || normalized === "reference_needed") {
      return normalized;
    }
  }

  return undefined;
}

function clampPercent(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function isGenericPartName(partName: string) {
  return /^(unknown|unknown component|unidentified|unidentified car part|car part|vehicle component|vehicle part|damaged area|car body|vehicle body|body panel)$/i.test(
    partName.trim(),
  );
}

function isGenericEnginePartName(partName: string) {
  return /^(engine|deep spec engine|engine bay|engine compartment|powertrain)$/i.test(partName.trim());
}

function isBrandedGenericEnginePartName(partName: string) {
  return /^deep spec engine$/i.test(partName.trim());
}

function isGenericEngineRetryOutput(partName: string, result: IdentificationResult) {
  if (!/^engine$/i.test(partName.trim())) {
    return false;
  }

  return /visible vehicle component|vehicle-specific context|another photo of (?:the )?engine/i.test(
    [result.whatItDoes, result.nextAction].join(" "),
  );
}

function stripDeepSpecPartPrefix(partName: string) {
  const stripped = partName.trim().replace(/^deep spec\s+/i, "").trim();
  return stripped || partName;
}

function isKnownEnginePartName(partName: string) {
  return /\b(valve cover|engine cover|timing cover|intake manifold|intake duct|radiator hose|serpentine belt|drive belt|oil pan|air filter box|throttle body)\b/i.test(partName);
}

function isFrontFenderMisreadAsQuarterPanel(partName: string, result: IdentificationResult) {
  if (!/\bquarter[- ]panel\b/i.test(partName)) {
    return false;
  }

  const evidenceText = getVisualBodyEvidenceText(partName, result);
  return hasFrontFenderEvidence(evidenceText) && !hasRearQuarterEvidence(evidenceText);
}

function isUnsupportedQuarterPanelLabel(partName: string, result: IdentificationResult) {
  if (!/\bquarter[- ]panel\b/i.test(partName)) {
    return false;
  }

  return !hasRearQuarterEvidence(getVisualBodyEvidenceText(partName, result));
}

function isFrontFenderDamageOnlyLabel(partName: string, result: IdentificationResult) {
  if (!/^(dent|scratch|broken part|corrosion)$/i.test(partName.trim())) {
    return false;
  }

  const evidenceText = getBodyEvidenceText(partName, result);
  return hasFrontFenderEvidence(evidenceText) && !hasRearQuarterEvidence(evidenceText);
}

function getVisualBodyEvidenceText(partName: string, result: IdentificationResult) {
  return normalizeMatchText(
    [
      partName,
      ...result.visibleObservations,
      ...result.concerns,
      ...result.evidence,
      ...result.evidenceRegions.flatMap((region) => [region.label, region.observation, region.regionLabel]),
    ].join(" "),
  );
}

function getBodyEvidenceText(partName: string, result: IdentificationResult) {
  return normalizeMatchText(
    [
      partName,
      result.whatItDoes,
      result.nextAction,
      ...result.visibleObservations,
      ...result.concerns,
      ...result.evidence,
      ...result.evidenceRegions.flatMap((region) => [region.label, region.observation, region.regionLabel]),
    ].join(" "),
  );
}

function hasFrontFenderEvidence(evidenceText: string) {
  return /\bfront\b|head\s*light|headlamp|\bhood\b|front bumper|front wheel|front tire|front fender|wheel arch|grille/.test(evidenceText);
}

function hasRearQuarterEvidence(evidenceText: string) {
  const rearEvidenceText = evidenceText.replace(/\bnot (?:the )?rear quarter\b/g, "");
  return /\brear\b|\bback\b|tail\s*light|taillight|\btrunk\b|rear bumper|rear wheel|rear tire/.test(rearEvidenceText);
}

function isDatasetPartMatch(match: DatasetMatch) {
  return match.kind === "part" || categorizeText(match.label) !== "unknown";
}

function appendDatasetEvidence(evidence: string[], matches: DatasetMatch[]) {
  if (!matches.length) {
    return evidence;
  }

  const existingEvidence = new Set(evidence.map((item) => item.toLowerCase()));
  const datasetEvidence = matches.flatMap((match) => formatDatasetEvidence(match))
    .filter((item) => !existingEvidence.has(item.toLowerCase()));

  return [...evidence, ...datasetEvidence].slice(0, 8);
}

function normalizeCandidateMatches(
  result: IdentificationResult,
  datasetMatches: DatasetMatch[],
  primaryPartName: string,
  primaryCategory: ScanCategory,
): CandidateMatch[] {
  const cleanCandidates = result.candidateMatches
    .map((candidate) => ({
      partName: cleanText(candidate.partName, ""),
      confidence: candidate.confidence,
      scanCategory: getTrustedCandidateCategory(candidate.scanCategory, candidate.partName),
      reason: cleanText(candidate.reason, ""),
    }))
    .filter((candidate) => candidate.partName && candidate.reason)
    .filter((candidate) => candidate.partName.toLowerCase() !== primaryPartName.toLowerCase());

  const datasetCandidates = datasetMatches
    .filter(isDatasetPartMatch)
    .map((match) => ({
      partName: match.label,
      confidence: match.score >= 5 ? "medium" as const : "low" as const,
      scanCategory: getTrustedCandidateCategory(primaryCategory, match.label),
      reason: `Similar local dataset label with ${match.sampleCount ?? 1} sample${match.sampleCount === 1 ? "" : "s"}.`,
    }));

  return uniqueCandidates([...cleanCandidates, ...datasetCandidates]).slice(0, 4);
}

function uniqueCandidates(candidates: CandidateMatch[]) {
  const seen = new Set<string>();
  const unique: CandidateMatch[] = [];

  for (const candidate of candidates) {
    const key = candidate.partName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(candidate);
  }

  return unique;
}

function normalizePrimaryPart(
  primaryPart: IdentificationResult["primaryPart"],
  partName: string,
  confidence: Confidence,
  scanCategory: ScanCategory,
  evidence: string[],
): CandidatePart {
  if (primaryPart?.partName) {
    const rawPrimaryPartName = cleanText(primaryPart.partName, partName);
    const primaryPartName = isGenericEnginePartName(rawPrimaryPartName) && partName === "Engine assembly"
      ? partName
      : /^deep spec\s+/i.test(rawPrimaryPartName)
      ? partName
      : /\bquarter[- ]panel\b/i.test(rawPrimaryPartName) && /\bfender\b/i.test(partName)
      ? partName
      : /^(dent|scratch|broken part|corrosion)$/i.test(rawPrimaryPartName) && /\bfender\b/i.test(partName)
      ? partName
      : rawPrimaryPartName;
    return {
      partName: primaryPartName,
      confidence: primaryPart.confidence,
      scanCategory: primaryPartName === partName && (partName === "Engine assembly" || /^deep spec\s+/i.test(rawPrimaryPartName))
        ? scanCategory
        : getTrustedCandidateCategory(primaryPart.scanCategory, primaryPart.partName),
      evidence: cleanList(primaryPart.evidence).slice(0, 4),
      ...(primaryPart.whyNotPrimary ? { whyNotPrimary: cleanText(primaryPart.whyNotPrimary, "") } : {}),
    };
  }

  return {
    partName,
    confidence,
    scanCategory,
    evidence: evidence.slice(0, 4),
  };
}

function normalizeCandidateParts(
  candidateParts: IdentificationResult["candidateParts"],
  candidateMatches: CandidateMatch[],
  primaryPartName: string,
  primaryConfidence: Confidence,
  primaryCategory: ScanCategory,
): CandidatePart[] {
  const cleanParts = (candidateParts ?? [])
    .map((candidate) => ({
      partName: cleanText(candidate.partName, ""),
      confidence: candidate.confidence,
      scanCategory: getTrustedCandidateCategory(candidate.scanCategory, candidate.partName),
      evidence: cleanList(candidate.evidence).slice(0, 4),
      ...(candidate.whyNotPrimary ? { whyNotPrimary: cleanText(candidate.whyNotPrimary, "") } : {}),
    }))
    .filter((candidate) => candidate.partName);

  const fromMatches = candidateMatches.map((candidate) => ({
    partName: candidate.partName,
    confidence: candidate.confidence,
    scanCategory: candidate.scanCategory,
    evidence: [candidate.reason],
    whyNotPrimary: candidate.confidence === primaryConfidence
      ? "Similar visible candidate; compare against the primary evidence."
      : candidate.reason,
  }));

  return uniqueCandidateParts([
    {
      partName: primaryPartName,
      confidence: primaryConfidence,
      scanCategory: primaryCategory,
      evidence: [],
    },
    ...cleanParts,
    ...fromMatches,
  ]).slice(0, 5);
}

function uniqueCandidateParts(candidates: CandidatePart[]) {
  const seen = new Set<string>();
  const unique: CandidatePart[] = [];

  for (const candidate of candidates) {
    const key = candidate.partName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(candidate);
  }

  return unique;
}

function normalizePossibleVehicleContexts(value: IdentificationResult["possibleVehicleContexts"]): PossibleVehicleContext[] {
  return (value ?? [])
    .map((context) => ({
      label: cleanText(context.label, ""),
      confidence: context.confidence,
      evidence: cleanList(context.evidence).slice(0, 4),
    }))
    .filter((context) => context.label && context.evidence.length)
    .slice(0, 3);
}

function normalizeMeasurements(
  value: IdentificationResult["measurements"],
  measurementContext: MeasurementContext | null,
): PartMeasurement[] {
  return (value ?? [])
    .filter((measurement) =>
      measurement.method === "visible_marking"
      || (measurement.method === "reference_object" && measurementContext !== null))
    .map((measurement) => ({
      label: cleanText(measurement.label, ""),
      valueMm: normalizeMeasurementValue(measurement.valueMm),
      confidence: measurement.confidence,
      method: measurement.method,
      caveat: cleanText(measurement.caveat, "Approximate measurement; verify with a physical tool before ordering parts."),
    }))
    .filter((measurement): measurement is PartMeasurement => Boolean(measurement.label && measurement.valueMm))
    .slice(0, 4);
}

function normalizeMeasurementValue(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }

  return Math.round(value * 10) / 10;
}

function normalizeRequiredNextEvidence(
  value: IdentificationResult["requiredNextEvidence"],
  confirmationNeed: ConfirmationNeed | undefined,
  needsBetterPhoto: boolean,
) {
  const supplied = cleanList(value ?? []).slice(0, 4);
  if (supplied.length) {
    return supplied;
  }

  if (needsBetterPhoto) {
    return ["Clearer photo from another angle"];
  }

  if (confirmationNeed === "reference_needed") {
    return ["Same-plane reference object or readable size marking"];
  }

  if (confirmationNeed === "one_more_angle") {
    return ["Second angle showing connectors, label, or mounting point"];
  }

  return [];
}

function normalizeEvidenceRegions(
  evidenceRegions: EvidenceRegion[],
  observations: string[],
  evidence: string[],
  partName: string,
) {
  const cleanRegions = evidenceRegions
    .map((region) => ({
      label: cleanText(region.label, ""),
      observation: cleanText(region.observation, ""),
      regionLabel: cleanText(region.regionLabel, "Scanned area"),
    }))
    .filter((region) => region.label && region.observation);

  if (partName.toLowerCase() === "engine assembly") {
    return normalizeEngineAssemblyRegions(cleanRegions, observations, evidence);
  }

  if (/\bfender\b/i.test(partName)) {
    const normalizedFenderRegions = cleanRegions.map((region) => (
      /\bquarter[- ]panel\b/i.test(region.label)
        ? {
            ...region,
            label: partName,
            observation: region.observation.replace(/\bquarter[- ]panel\b/gi, partName),
          }
        : region
    ));
    if (normalizedFenderRegions.length) {
      return normalizedFenderRegions.slice(0, 4);
    }
  }

  if (cleanRegions.length) {
    return cleanRegions.slice(0, 4);
  }

  return [...observations, ...evidence]
    .slice(0, 3)
    .map((observation, index) => ({
      label: index === 0 ? "Primary clue" : `Clue ${index + 1}`,
      observation,
      regionLabel: "Scanned area",
    }));
}

function normalizeEngineAssemblyRegions(
  regions: EvidenceRegion[],
  observations: string[],
  evidence: string[],
) {
  const weakRegionPattern = /^(engine|primary clue|clue \d+)$/i;
  const weakObservationPattern = /black and silver color|visible vehicle component|main visible item/i;
  const strongRegions = regions
    .filter((region) => !weakRegionPattern.test(region.label) || !weakObservationPattern.test(region.observation))
    .map((region) => ({
      ...region,
      label: weakRegionPattern.test(region.label) ? "Engine assembly" : region.label,
      regionLabel: region.regionLabel || "Engine bay",
    }));

  if (regions.length && strongRegions.length === regions.length) {
    return uniqueEvidenceRegions(strongRegions).slice(0, 4);
  }

  if (strongRegions.length >= 2) {
    return uniqueEvidenceRegions(strongRegions).slice(0, 4);
  }

  const clues = [...observations, ...evidence].join(" ").toLowerCase();
  const fallbackRegions: EvidenceRegion[] = [
    {
      label: "Engine cover",
      observation: "Large cover area anchors the main engine assembly.",
      regionLabel: "Center engine bay",
    },
    {
      label: "Intake duct",
      observation: "Air intake ducting is visible around the engine body.",
      regionLabel: "Front engine bay",
    },
    {
      label: "Accessory drive",
      observation: "Belt or alternator-area hardware supports the engine assembly call.",
      regionLabel: "Side engine bay",
    },
    {
      label: "Hoses and wiring",
      observation: "Hoses, harnesses, or connectors are visible around the assembly.",
      regionLabel: "Engine bay perimeter",
    },
  ];

  if (/cover|intake|duct|alternator|belt|hose|wiring|connector|harness|engine bay/.test(clues)) {
    return fallbackRegions;
  }

  return [
    {
      label: "Engine assembly",
      observation: "The scan shows the broader engine-bay assembly rather than a single isolated small part.",
      regionLabel: "Engine bay",
    },
  ];
}

function uniqueEvidenceRegions(regions: EvidenceRegion[]) {
  const seen = new Set<string>();
  const unique: EvidenceRegion[] = [];

  for (const region of regions) {
    const key = `${region.label.toLowerCase()}|${region.observation.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(region);
  }

  return unique;
}

function normalizeSourceLinks(sourceLinks: SourceLink[], datasetMatches: DatasetMatch[], partName: string) {
  const cleanLinks = sourceLinks
    .map((link) => ({
      label: cleanText(link.label, ""),
      url: cleanUrl(link.url),
      sourceType: link.sourceType,
    }))
    .filter((link): link is SourceLink => Boolean(link.label && link.url && isSourceType(link.sourceType)));

  const datasetLinks = datasetMatches
    .filter((match) => match.sourceUrl)
    .map((match) => ({
      label: `Dataset sample: ${match.label}`,
      url: match.sourceUrl as string,
      sourceType: "dataset" as const,
    }));

  const defaultLinks: SourceLink[] = [
    {
      label: "Search this part",
      url: `https://www.google.com/search?q=${encodeURIComponent(`${partName} car part`)}`,
      sourceType: "search",
    },
    {
      label: "NHTSA recalls",
      url: "https://www.nhtsa.gov/recalls",
      sourceType: "safety",
    },
  ];

  return uniqueSourceLinks([...datasetLinks, ...cleanLinks, ...defaultLinks]).slice(0, 6);
}

function uniqueSourceLinks(links: SourceLink[]) {
  const seen = new Set<string>();
  const unique: SourceLink[] = [];

  for (const link of links) {
    const key = link.url.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(link);
  }

  return unique;
}

function buildDatasetSourceContext(env: Record<string, string | undefined>) {
  if (env.DEEPSPEC_ENABLE_DATASET_SOURCE_CONTEXT !== "true") {
    return null;
  }

  const datasetRecords = readDatasetRecordIndexes(env);
  const sourceSummaries = datasetRecords.length
    ? summarizeDatasetRecords(datasetRecords)
    : summarizeRawDatasetLabels(resolve(process.cwd(), env.DEEPSPEC_DATASET_ROOT || DEFAULT_DATASET_ROOT));

  if (!sourceSummaries.length) {
    return null;
  }

  return [
    "Deep Spec local source context:",
    "Use these project dataset labels and source URLs as supporting context only when the photo evidence agrees. Do not treat source labels as visual evidence by themselves.",
    ...sourceSummaries.slice(0, 24).map((source) => {
      const sampleText = source.sampleCount ? `, ${source.sampleCount} labeled sample${source.sampleCount === 1 ? "" : "s"}` : "";
      const sourceText = source.sourceUrl ? ` Source: ${source.sourceUrl}` : "";
      return `- ${source.label} (${source.kind}${sampleText}).${sourceText}`;
    }),
  ].join("\n");
}

function summarizeDatasetRecords(records: DatasetRecord[]): DatasetMatch[] {
  const labelGroups = new Map<string, DatasetMatch>();

  for (const record of records) {
    const kind = record.canonicalKind === "damage" ? "damage" : record.canonicalKind === "part" ? "part" : null;
    if (!kind) {
      continue;
    }

    for (const label of getRecordLabels(record)) {
      const key = `${kind}:${label.toLowerCase()}`;
      const existing = labelGroups.get(key);
      labelGroups.set(key, {
        kind,
        label,
        score: 0,
        sampleCount: (existing?.sampleCount ?? 0) + getRecordSampleCount(record),
        sourceUrl: existing?.sourceUrl ?? getRecordSourceUrl(record),
      });
    }
  }

  return [...labelGroups.values()].sort((a, b) => (b.sampleCount ?? 0) - (a.sampleCount ?? 0) || a.label.localeCompare(b.label));
}

function summarizeRawDatasetLabels(datasetRoot: string): DatasetMatch[] {
  return [
    ...readDatasetClassTitles(resolve(datasetRoot, "Car parts dataset", "meta.json")).map((label) => ({
      kind: "part" as const,
      label,
      score: 0,
    })),
    ...readDatasetClassTitles(resolve(datasetRoot, "Car damages dataset", "meta.json")).map((label) => ({
      kind: "damage" as const,
      label,
      score: 0,
    })),
  ].sort((a, b) => a.label.localeCompare(b.label));
}

type DatasetMatch = {
  kind: "part" | "damage";
  label: string;
  score: number;
  sampleCount?: number;
  sourceUrl?: string | null;
};

function findDatasetMatches(result: IdentificationResult, env: Record<string, string | undefined>): DatasetMatch[] {
  const datasetRecords = readDatasetRecordIndexes(env);
  const datasetRoot = resolve(process.cwd(), env.DEEPSPEC_DATASET_ROOT || DEFAULT_DATASET_ROOT);
  const text = normalizeMatchText(
    [
      result.partName,
      result.whatItDoes,
      ...result.visibleObservations,
      ...result.concerns,
      ...result.evidence,
    ].join(" "),
  );

  if (datasetRecords.length) {
    return findDatasetRecordMatches(datasetRecords, text);
  }

  return findRawMetadataMatches(datasetRoot, text);
}

function findRawMetadataMatches(datasetRoot: string, text: string): DatasetMatch[] {
  const labelSets = [
    {
      kind: "part" as const,
      labels: readDatasetClassTitles(resolve(datasetRoot, "Car parts dataset", "meta.json")),
    },
    {
      kind: "damage" as const,
      labels: readDatasetClassTitles(resolve(datasetRoot, "Car damages dataset", "meta.json")),
    },
  ];

  return labelSets
    .map(({ kind, labels }) => findBestLabelMatch(kind, labels, text))
    .filter((match): match is DatasetMatch => Boolean(match))
    .sort((a, b) => b.score - a.score);
}

type DatasetRecord = {
  canonicalKind?: unknown;
  labels?: unknown;
  links?: unknown;
  primaryLabel?: unknown;
  sampleCount?: unknown;
};

function readDatasetRecordIndexes(env: Record<string, string | undefined>): DatasetRecord[] {
  return getDatasetIndexPaths(env).flatMap((indexPath) => readDatasetRecords(indexPath));
}

function getDatasetIndexPaths(env: Record<string, string | undefined>) {
  const explicitPaths = splitDatasetIndexPaths(env.DEEPSPEC_DATASET_INDEX_PATHS);
  if (explicitPaths.length) {
    return explicitPaths.map((indexPath) => resolve(process.cwd(), indexPath));
  }

  if (env.DEEPSPEC_DATASET_INDEX_PATH) {
    return [resolve(process.cwd(), env.DEEPSPEC_DATASET_INDEX_PATH)];
  }

  return uniqueStrings([
    DEFAULT_DATASET_INDEX_PATH,
    DEFAULT_HF_AUTOMOTIVE_SOURCE_INDEX_PATH,
  ]).map((indexPath) => resolve(process.cwd(), indexPath));
}

function splitDatasetIndexPaths(value: string | undefined) {
  return value ? value.split(/[;,]/).map((item) => item.trim()).filter(Boolean) : [];
}

function readDatasetRecords(indexPath: string): DatasetRecord[] {
  if (!existsSync(indexPath)) {
    return [];
  }

  try {
    return readFileSync(indexPath, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as unknown)
      .filter(isRecord);
  } catch {
    return [];
  }
}

function findDatasetRecordMatches(records: DatasetRecord[], text: string): DatasetMatch[] {
  const labelGroups = new Map<string, DatasetMatch>();

  for (const record of records) {
    const kind = record.canonicalKind === "damage" ? "damage" : record.canonicalKind === "part" ? "part" : null;
    if (!kind) {
      continue;
    }

    const labels = getRecordLabels(record);
    for (const label of labels) {
      const key = `${kind}:${label.toLowerCase()}`;
      const existing = labelGroups.get(key);
      const sourceUrl = existing?.sourceUrl ?? getRecordSourceUrl(record);

      labelGroups.set(key, {
        kind,
        label,
        sampleCount: (existing?.sampleCount ?? 0) + getRecordSampleCount(record),
        score: existing?.score ?? 0,
        sourceUrl,
      });
    }
  }

  return [...labelGroups.values()]
    .map((match) => {
      const normalizedLabel = normalizeMatchText(match.label);
      const labelWords = normalizedLabel.split(" ").filter((word) => word.length > 2);
      return {
        ...match,
        score: scoreDatasetLabel(match.kind, normalizedLabel, labelWords, text),
      };
    })
    .filter((match) => match.score >= 2)
    .sort((a, b) => b.score - a.score || (b.sampleCount ?? 0) - (a.sampleCount ?? 0))
    .slice(0, 3);
}

function getRecordLabels(record: DatasetRecord) {
  const labels = Array.isArray(record.labels) ? record.labels.filter((label): label is string => typeof label === "string" && Boolean(label.trim())) : [];
  if (labels.length) {
    return labels;
  }

  return typeof record.primaryLabel === "string" && record.primaryLabel.trim() ? [record.primaryLabel.trim()] : [];
}

function getRecordSourceUrl(record: DatasetRecord) {
  if (!isRecord(record.links)) {
    return null;
  }

  return typeof record.links.image === "string" ? record.links.image : typeof record.links.dataset === "string" ? record.links.dataset : null;
}

function getRecordSampleCount(record: DatasetRecord) {
  return typeof record.sampleCount === "number" && Number.isFinite(record.sampleCount) && record.sampleCount > 0
    ? Math.round(record.sampleCount)
    : 1;
}

function formatDatasetEvidence(match: DatasetMatch) {
  const sampleText =
    typeof match.sampleCount === "number"
      ? `, ${match.sampleCount} labeled sample${match.sampleCount === 1 ? "" : "s"}`
      : "";
  const evidence = [`Local dataset match: ${match.label} (${match.kind}${sampleText})`];

  if (match.sourceUrl) {
    evidence.push(`Dataset source: ${match.sourceUrl}`);
  }

  return evidence;
}

function readDatasetClassTitles(metaPath: string) {
  if (!existsSync(metaPath)) {
    return [];
  }

  try {
    const parsed = JSON.parse(readFileSync(metaPath, "utf8")) as unknown;
    if (!isRecord(parsed) || !Array.isArray(parsed.classes)) {
      return [];
    }

    return parsed.classes
      .map((item) => (isRecord(item) && typeof item.title === "string" ? item.title : ""))
      .filter(Boolean);
  } catch {
    return [];
  }
}

function findBestLabelMatch(kind: DatasetMatch["kind"], labels: string[], text: string): DatasetMatch | null {
  let best: DatasetMatch | null = null;

  for (const label of labels) {
    const normalizedLabel = normalizeMatchText(label);
    const labelWords = normalizedLabel.split(" ").filter((word) => word.length > 2);
    const score = scoreDatasetLabel(kind, normalizedLabel, labelWords, text);
    if (score > 0 && (!best || score > best.score)) {
      best = { kind, label, score };
    }
  }

  return best && best.score >= 2 ? best : null;
}

function scoreDatasetLabel(kind: DatasetMatch["kind"], label: string, labelWords: string[], text: string) {
  if (!label || !text) {
    return 0;
  }

  if (kind === "damage" && isNegatedDamageLabel(label, text)) {
    return 0;
  }

  if (text.includes(label)) {
    return 4 + labelWords.length;
  }

  const matchedWords = labelWords.filter((word) => text.includes(word));
  if (matchedWords.length === labelWords.length && labelWords.length > 0) {
    return 3 + matchedWords.length;
  }

  return matchedWords.length;
}

function isNegatedDamageLabel(label: string, text: string) {
  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const beforeLabel = new RegExp(`\\b(no|not|without|free\\s+of|free\\s+from|none|absence\\s+of)\\b[^.]{0,80}\\b${escapedLabel}\\b`);
  const afterLabel = new RegExp(`\\b${escapedLabel}\\b[^.]{0,60}\\b(absent|not\\s+visible|not\\s+present|was\\s+not\\s+visible)\\b`);

  return beforeLabel.test(text) || afterLabel.test(text);
}

function normalizeMatchText(value: string) {
  return value
    .toLowerCase()
    .replace(/[-_/]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function appendOcrEvidence(evidence: string[], ocrText: string | null) {
  if (!ocrText) {
    return evidence;
  }

  const ocrEvidence = `OCR label text: ${ocrText}`;
  if (evidence.some((item) => item.toLowerCase() === ocrEvidence.toLowerCase())) {
    return evidence;
  }

  return [ocrEvidence, ...evidence].slice(0, 6);
}

function shouldRunOcr(parsed: { userMessage: string; labelRescueTrigger: LabelRescueTrigger | null }) {
  return (
    parsed.labelRescueTrigger === "too_blurry" ||
    /\b(label|part\s*(number|#)|serial|barcode|sticker|oem|printed|etched|stamp|stamped|text|low confidence)\b/i.test(parsed.userMessage)
  );
}

async function runOcrFallback(
  parsed: { base64: string; mimeType: string },
  env: Record<string, string | undefined>,
  signal: AbortSignal,
): Promise<{ text: string; model: string } | null> {
  const token = env.HUGGINGFACE_API_KEY || env.HF_API_TOKEN || env.HF_TOKEN;
  if (!token) {
    return null;
  }

  const model = env.HUGGINGFACE_OCR_MODEL || DEFAULT_OCR_MODEL;
  const endpoint = `https://api-inference.huggingface.co/models/${encodeURIComponent(model)}`;
  if (!isAllowedCredentialedProviderEndpoint("huggingface_ocr", endpoint)) {
    return null;
  }

  const response = await fetch(endpoint, {
    method: "POST",
    signal: providerFetchSignal(12_000, signal),
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": parsed.mimeType,
      Accept: "application/json",
    },
    body: Buffer.from(parsed.base64, "base64"),
  }).catch(() => null);

  if (!response) {
    console.warn("[DeepSpec AI]", { stage: "ocr", model, success: false, reason: "network" });
    return null;
  }

  if (!response.ok) {
    console.warn("[DeepSpec AI]", { stage: "ocr", model, success: false, status: response.status });
    return null;
  }

  const body = (await response.json().catch(() => null)) as unknown;
  const text = cleanOcrText(extractOcrText(body));
  return text ? { text, model } : null;
}

function extractOcrText(body: unknown): string | null {
  if (Array.isArray(body)) {
    return body.map(extractOcrText).filter(Boolean).join(" ");
  }

  if (!isRecord(body)) {
    return null;
  }

  const generated = body.generated_text;
  if (typeof generated === "string") {
    return generated;
  }

  const text = body.text;
  if (typeof text === "string") {
    return text;
  }

  return null;
}

function cleanOcrText(value: string | null) {
  if (!value) {
    return null;
  }

  const cleaned = value
    .replace(/[^\w\s./#:-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length < 3 || !/[A-Za-z0-9]/.test(cleaned)) {
    return null;
  }

  return cleaned.slice(0, 160);
}

function buildOcrContext(text: string) {
  return [
    "OCR label rescue text extracted before visual identification:",
    text,
    "Use this only as visible label evidence. Do not invent OEM fitment, pricing, or compatibility from it.",
  ].join("\n");
}

function cleanText(value: string, fallback: string) {
  const cleaned = value.trim().replace(/\s+/g, " ");
  return cleaned || fallback;
}

function cleanList(value: string[]) {
  return value.map((item) => item.trim().replace(/\s+/g, " ")).filter(Boolean).slice(0, 6);
}

function cleanUrl(value: string) {
  const cleaned = value.trim();
  try {
    const url = new URL(cleaned);
    return url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function isIdentificationResult(value: unknown): value is IdentificationResult {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.partName === "string" &&
    isConfidence(value.confidence) &&
    isOptionalConfidenceScore(value.confidenceScore) &&
    isOptionalConfidenceRange(value.confidenceRange) &&
    isOptionalConfirmationNeed(value.confirmationNeed) &&
    isScanCategory(value.scanCategory) &&
    isCandidateMatchArray(value.candidateMatches) &&
    typeof value.whatItDoes === "string" &&
    isStringArray(value.visibleObservations) &&
    isEvidenceRegionArray(value.evidenceRegions) &&
    isSceneObjectArray(value.sceneObjects ?? []) &&
    isStringArray(value.concerns) &&
    isSafetyTriage(value.safetyTriage) &&
    typeof value.isSafetyCritical === "boolean" &&
    typeof value.nextAction === "string" &&
    typeof value.needsBetterPhoto === "boolean" &&
    isStringArray(value.evidence) &&
    isSourceLinkArray(value.sourceLinks) &&
    // Optional in the prompt, so models fill them loosely. They must be checked here: a result that
    // passes this guard skips the coercion path and the normalizers below assume real arrays.
    (value.primaryPart === undefined || isOptionalCandidatePartArray([value.primaryPart])) &&
    isOptionalCandidatePartArray(value.candidateParts) &&
    isOptionalPossibleVehicleContextArray(value.possibleVehicleContexts) &&
    isOptionalPartMeasurementArray(value.measurements) &&
    (value.requiredNextEvidence === undefined || isStringArray(value.requiredNextEvidence))
  );
}

function isOptionalCandidatePartArray(value: unknown) {
  return value === undefined || (Array.isArray(value) && value.every((item) => (
    isRecord(item) &&
    typeof item.partName === "string" &&
    isConfidence(item.confidence) &&
    isScanCategory(item.scanCategory) &&
    isStringArray(item.evidence) &&
    (item.whyNotPrimary === undefined || typeof item.whyNotPrimary === "string")
  )));
}

function isOptionalPossibleVehicleContextArray(value: unknown) {
  return value === undefined || (Array.isArray(value) && value.every((item) => (
    isRecord(item) &&
    typeof item.label === "string" &&
    isConfidence(item.confidence) &&
    isStringArray(item.evidence)
  )));
}

function isOptionalPartMeasurementArray(value: unknown) {
  return value === undefined || (Array.isArray(value) && value.every((item) => (
    isRecord(item) &&
    typeof item.label === "string" &&
    typeof item.valueMm === "number" &&
    isConfidence(item.confidence) &&
    (item.method === "reference_object" || item.method === "visible_marking" || item.method === "estimated") &&
    typeof item.caveat === "string"
  )));
}

function getProviderErrorMessage() {
  return "The AI provider rejected this request.";
}

function errorResponse(status: number, code: string, message: string): IdentifyResponse {
  return {
    status,
    body: {
      error: {
        code,
        message,
      },
    },
  };
}

function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isCandidateMatchArray(value: unknown): value is CandidateMatch[] {
  return Array.isArray(value) && value.every((item) => (
    isRecord(item) &&
    typeof item.partName === "string" &&
    isConfidence(item.confidence) &&
    isScanCategory(item.scanCategory) &&
    typeof item.reason === "string"
  ));
}

function isEvidenceRegionArray(value: unknown): value is EvidenceRegion[] {
  return Array.isArray(value) && value.every((item) => (
    isRecord(item) &&
    typeof item.label === "string" &&
    typeof item.observation === "string" &&
    typeof item.regionLabel === "string"
  ));
}

function isSceneObjectArray(value: unknown): value is SceneObject[] {
  return Array.isArray(value) && value.every((item) => (
    isRecord(item) &&
    typeof item.name === "string" &&
    typeof item.category === "string" &&
    typeof item.regionLabel === "string" &&
    (item.rectangle === undefined || normalizePartRectangle(item.rectangle) !== undefined) &&
    typeof item.primary === "boolean"
  ));
}

function isSourceLinkArray(value: unknown): value is SourceLink[] {
  return Array.isArray(value) && value.every((item) => (
    isRecord(item) &&
    typeof item.label === "string" &&
    typeof item.url === "string" &&
    isSourceType(item.sourceType)
  ));
}

function isConfidence(value: unknown): value is Confidence {
  return value === "high" || value === "medium" || value === "low";
}

function isOptionalConfidenceScore(value: unknown) {
  return value === undefined || (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100);
}

function isOptionalConfidenceRange(value: unknown) {
  if (value === undefined) {
    return true;
  }

  return (
    isRecord(value) &&
    typeof value.low === "number" &&
    typeof value.high === "number" &&
    Number.isFinite(value.low) &&
    Number.isFinite(value.high) &&
    value.low >= 0 &&
    value.high <= 100 &&
    value.low <= value.high
  );
}

function isOptionalConfirmationNeed(value: unknown) {
  return value === undefined || value === "none" || value === "one_more_angle" || value === "reference_needed";
}

function isSafetyTriage(value: unknown) {
  return value === "can_help" || value === "needs_better_photo" || value === "needs_professional";
}

function isScanCategory(value: unknown): value is ScanCategory {
  return typeof value === "string" && SCAN_CATEGORIES.includes(value as ScanCategory);
}

function isSourceType(value: unknown): value is SourceLink["sourceType"] {
  return value === "dataset" || value === "reference" || value === "search" || value === "safety";
}

function getTrustedCategory(result: IdentificationResult): ScanCategory {
  if (hasCompleteEngineEvidence(result)) {
    return "engine";
  }

  if (result.scanCategory === "leak" && !hasLeakEvidence(result)) {
    const inferredCategory = categorizeIdentificationText(result);
    return inferredCategory === "unknown" || inferredCategory === "leak" ? "body" : inferredCategory;
  }

  if (result.scanCategory !== "unknown") {
    return result.scanCategory;
  }

  return categorizeIdentificationText(result);
}

function getTrustedCandidateCategory(category: ScanCategory, text: string): ScanCategory {
  return category === "unknown" ? categorizeText(text) : category;
}

function categorizeIdentificationText(result: IdentificationResult): ScanCategory {
  const text = [
    result.partName,
    result.whatItDoes,
    ...result.visibleObservations,
    ...result.concerns,
    ...result.evidence,
  ]
    .join(" ")
    .toLowerCase();

  return categorizeText(text);
}

function categorizeText(text: string): ScanCategory {
  const normalized = text.toLowerCase();

  if (/airbag|srs/.test(normalized)) return "airbag";
  if (/brake|caliper|rotor|pad/.test(normalized)) return "brakes";
  if (/steering|tie rod|rack and pinion/.test(normalized)) return "steering";
  if (/suspension|control arm|strut|shock|ball joint/.test(normalized)) return "suspension";
  if (/fuel|gas|injector|fuel line|tank/.test(normalized)) return "fuel";
  if (/\b(active leak|fluid leak|oil leak|coolant leak|fuel leak|gas leak|leaking|wet stain|dripping|pooling|seeping)\b/.test(normalized)) return "leak";
  if (/battery|alternator|starter|wire|wiring|connector|fuse|sensor|electrical/.test(normalized)) return "electrical";
  if (/bumper|fender|door|panel|body|hood|windshield|window|wheel|headlight|tail\s*light|taillight|roof|grille|license|mirror|rocker|quarter|trunk/.test(normalized)) return "body";
  if (/engine|belt|hose|radiator|thermostat|filter|intake|manifold/.test(normalized)) return "engine";

  return "unknown";
}

function hasLeakEvidence(result: IdentificationResult) {
  const text = normalizeWhitespace([
    result.partName,
    result.whatItDoes,
    ...result.visibleObservations,
    ...result.concerns,
    ...result.evidence,
    result.nextAction,
  ].join(" "));

  if (/\b(no|not|without|free of)\b.{0,24}\b(leak|leaking|fluid|oil|coolant|fuel|gas|wet|drip|pool|stain|seep)/i.test(text)) {
    return false;
  }

  return /\b(active leak|fluid leak|oil leak|coolant leak|fuel leak|gas leak|leaking|fluid|oil|coolant|fuel|wet stain|dripping|pooling|seeping)\b/i.test(text);
}

function hasCompleteEngineEvidence(result: IdentificationResult) {
  return hasEngineBayAssemblyEvidence(result);
}

function hasEngineBayAssemblyEvidence(result: IdentificationResult) {
  const text = normalizeWhitespace([
    result.partName,
    result.primaryPart?.partName ?? "",
    result.whatItDoes,
    ...result.visibleObservations,
    ...result.evidence,
  ].join(" "));

  const namesCompleteEngine = /\b(engine|internal combustion engine|engine assembly|complete engine|engine block|powertrain)\b/i.test(text);
  const engineBayFeatures = [
    /\bengine cover\b/i,
    /\bintake (manifold|duct|hose|tube|boot)\b/i,
    /\bcylinder head\b/i,
    /\boil pan\b/i,
    /\bengine block\b/i,
    /\balternator\b/i,
    /\bserpentine belt\b/i,
    /\bradiator hose\b/i,
    /\bwire harness\b/i,
    /\belectrical connectors?\b/i,
  ].filter((pattern) => pattern.test(text)).length;

  return namesCompleteEngine && engineBayFeatures >= 2;
}

function hasSafetyCriticalEvidence(result: IdentificationResult) {
  // Keep explicit warnings for high-voltage hardware without conflating nearby trim and USB outlets.
  for (const name of [result.partName, result.primaryPart?.partName]) {
    if (!name) continue;
    const family = referenceFor(name)?.name;
    if (family?.startsWith("High voltage ") || family?.startsWith("Traction battery ")
      || family === "Manual service disconnect" || family === "Onboard charger"
      || family === "EV charge port" || family === "EV charging connector" || family === "EV charge adapter"
      || /^(?:EV|electric vehicle) charg(?:e|ing) (?:inlet|connector|cable)$/i.test(name)) return true;
  }

  const text = normalizeWhitespace([
    result.partName,
    result.whatItDoes,
    ...result.visibleObservations,
    ...result.concerns,
    ...result.evidence,
    result.nextAction,
  ].join(" "));

  return /\b(airbag|srs|airbag deployment|brake|caliper|rotor|steering|tie rod|rack and pinion|suspension|control arm|strut|shock|ball joint|fuel line|fuel leak|gas leak|active leak|fluid leak|oil leak|coolant leak|electrical burning|burn mark|melted wire|smoke|fire|loose wheel|cracked wheel|flat tire|tire sidewall|frame rail|crumple zone)\b/i.test(text);
}

function normalizeWhitespace(value: string) {
  return value.trim().replace(/\s+/g, " ");
}
