import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const DEFAULT_SUMMARY = ".deepspec-eval/identify-summary.json";

export function classifyIdentifyEvalSummary(summary, options = {}) {
  const minSampleSize = Number(options.minSampleSize ?? 1);

  if (!summary || typeof summary !== "object" || Array.isArray(summary)) {
    return {
      ok: false,
      exitCode: 1,
      kind: "invalid_summary",
      message: "Identify eval summary is missing or unreadable.",
    };
  }

  if (!Number.isSafeInteger(minSampleSize) || minSampleSize < 1) {
    return { ok: false, exitCode: 1, kind: "invalid_summary", message: "Minimum sample size must be a positive whole number." };
  }

  const {
    attemptedCount, passCount, failureCount = 0, providerFailureCount = 0,
    sampleSize = attemptedCount, skippedCount = sampleSize - attemptedCount,
  } = summary;
  const counts = [attemptedCount, passCount, failureCount, providerFailureCount, sampleSize, skippedCount];
  if (!counts.every((count) => Number.isSafeInteger(count) && count >= 0)
      || passCount + failureCount + providerFailureCount > attemptedCount
      || attemptedCount > sampleSize || skippedCount !== sampleSize - attemptedCount) {
    return {
      ok: false,
      exitCode: 1,
      kind: "invalid_summary",
      message: "Identify eval counts must be nonnegative whole numbers consistent with the requested and attempted samples.",
    };
  }

  if (
    summary.providerStatus === "blocked" ||
    summary.stoppedEarlyReason === "provider_availability" ||
    providerFailureCount > 0
  ) {
    return {
      ok: false,
      exitCode: 2,
      kind: "provider_unavailable",
      message: `Provider unavailable: ${providerFailureCount} provider failure(s). Fix quota/provider health before judging model quality.`,
    };
  }

  if (summary.sampleSize === undefined || summary.providerStatus !== "available") {
    return {
      ok: false,
      exitCode: 1,
      kind: "invalid_summary",
      message: "Identify eval needs the requested sample size and a confirmed provider status.",
    };
  }

  if (attemptedCount < 1) {
    return {
      ok: false,
      exitCode: 1,
      kind: "incomplete_eval",
      message: "Identify eval did not attempt any samples.",
    };
  }

  if (sampleSize < minSampleSize) {
    return {
      ok: false,
      exitCode: 1,
      kind: "incomplete_eval",
      message: `Identify eval only requested ${sampleSize} sample(s); release gate requires at least ${minSampleSize}.`,
    };
  }

  if (attemptedCount !== sampleSize || skippedCount > 0) {
    return {
      ok: false,
      exitCode: 1,
      kind: "incomplete_eval",
      message: `Identify eval was incomplete: ${attemptedCount}/${sampleSize} attempted and ${skippedCount} skipped.`,
    };
  }

  if (failureCount > 0 || passCount < attemptedCount) {
    return {
      ok: false,
      exitCode: 1,
      kind: "model_quality",
      message: `Model quality gate failed: ${passCount}/${attemptedCount} passed and ${failureCount} review row(s) were written.`,
    };
  }

  return {
    ok: true,
    exitCode: 0,
    kind: "passed",
    message: `Identify eval passed: ${passCount}/${attemptedCount} samples passed with provider available.`,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const summaryPath = options.summaryPath;
  const text = await readFile(summaryPath, "utf8").catch(() => null);
  const summary = text ? JSON.parse(text) : null;
  const result = classifyIdentifyEvalSummary(summary, { minSampleSize: options.minSampleSize });
  const write = result.ok ? console.log : console.error;
  write(result.message);
  process.exit(result.exitCode);
}

function parseArgs(args) {
  const options = {
    minSampleSize: parseMinSampleSize(process.env.DEEPSPEC_EVAL_MIN_SAMPLE_SIZE, 1),
    summaryPath: DEFAULT_SUMMARY,
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const [name, inlineValue] = arg.split("=");
    const value = inlineValue ?? args[index + 1];

    if (name === "--min-sample-size") {
      options.minSampleSize = parseMinSampleSize(value, options.minSampleSize);
      if (!inlineValue) index += 1;
    } else if (name === "--summary") {
      options.summaryPath = value;
      if (!inlineValue) index += 1;
    } else if (name === "--help") {
      printHelp();
      process.exit(0);
    } else if (!arg.startsWith("--")) {
      options.summaryPath = arg;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return options;
}

function parseMinSampleSize(value, fallback) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }

  const sampleSize = Number(value);
  if (!Number.isSafeInteger(sampleSize) || sampleSize < 1) {
    throw new Error("--min-sample-size must be a positive integer.");
  }

  return sampleSize;
}

function printHelp() {
  console.log(`Verify a Deep Spec identify eval summary.

Options:
  --summary <path>          Summary JSON path. Default: ${DEFAULT_SUMMARY}
  --min-sample-size <n>     Minimum requested sample size. Default: 1
`);
}

function isDirectRun(url) {
  return process.argv[1] && fileURLToPath(url) === process.argv[1];
}

if (isDirectRun(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
