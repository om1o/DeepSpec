import { describe, expect, it } from "vitest";
import { classifyIdentifyEvalSummary } from "./verify-identify-eval-summary.mjs";

describe("identify eval summary gate", () => {
  it("passes when all attempted samples pass and provider is available", () => {
    expect(
      classifyIdentifyEvalSummary({
        attemptedCount: 6,
        failureCount: 0,
        passCount: 6,
        providerFailureCount: 0,
        providerStatus: "available",
        sampleSize: 6,
        skippedCount: 0,
      }),
    ).toMatchObject({
      ok: true,
      kind: "passed",
      exitCode: 0,
    });
  });

  it.each([
    { passCount: 2 },
    { passCount: "unknown" },
    { passCount: null },
    { failureCount: -1 },
    { attemptedCount: 0.5, passCount: 0.5, sampleSize: 0.5 },
    { skippedCount: -1 },
    { providerFailureCount: "invalid" },
    { passCount: 1, failureCount: 1 },
  ])("rejects invalid or contradictory counts %j", (overrides) => {
    const summary = { attemptedCount: 1, passCount: 1, failureCount: 0, sampleSize: 1, ...overrides };
    expect(classifyIdentifyEvalSummary(summary)).toMatchObject({ ok: false, kind: "invalid_summary" });
  });

  it.each([
    { attemptedCount: 50, passCount: 50, providerStatus: "available" },
    { attemptedCount: 50, passCount: 50, sampleSize: 50 },
    { attemptedCount: 50, passCount: 50, sampleSize: 50, providerStatus: "unverified" },
  ])("requires evidence of requested size and provider availability to pass", (summary) => {
    expect(classifyIdentifyEvalSummary(summary)).toMatchObject({ ok: false, kind: "invalid_summary" });
  });

  it("requires a valid minimum when invoked by another release check", () => {
    const summary = { attemptedCount: 1, passCount: 1 };
    expect(classifyIdentifyEvalSummary(summary, { minSampleSize: "unknown" })).toMatchObject({ ok: false });
  });

  it("fails as provider unavailable before judging model quality", () => {
    expect(
      classifyIdentifyEvalSummary({
        attemptedCount: 1,
        failureCount: 0,
        passCount: 0,
        providerFailureCount: 1,
        providerStatus: "blocked",
        stoppedEarlyReason: "provider_availability",
      }),
    ).toMatchObject({
      ok: false,
      kind: "provider_unavailable",
      exitCode: 2,
    });
  });

  it("fails model quality separately from provider health", () => {
    expect(
      classifyIdentifyEvalSummary({
        attemptedCount: 6,
        failureCount: 2,
        passCount: 4,
        providerFailureCount: 0,
        providerStatus: "available",
        sampleSize: 6,
        skippedCount: 0,
      }),
    ).toMatchObject({
      ok: false,
      kind: "model_quality",
      exitCode: 1,
    });
  });

  it("fails incomplete summaries even when all attempted samples passed", () => {
    expect(
      classifyIdentifyEvalSummary({
        attemptedCount: 1,
        failureCount: 0,
        passCount: 1,
        providerFailureCount: 0,
        providerStatus: "available",
        sampleSize: 6,
        skippedCount: 5,
      }),
    ).toMatchObject({
      ok: false,
      kind: "incomplete_eval",
      exitCode: 1,
    });
  });

  it("requires the release minimum sample size when configured", () => {
    expect(
      classifyIdentifyEvalSummary(
        {
          attemptedCount: 6,
          failureCount: 0,
          passCount: 6,
          providerFailureCount: 0,
          providerStatus: "available",
          sampleSize: 6,
          skippedCount: 0,
        },
        { minSampleSize: 50 },
      ),
    ).toMatchObject({
      ok: false,
      kind: "incomplete_eval",
      exitCode: 1,
    });
  });
});
