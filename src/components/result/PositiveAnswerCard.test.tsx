import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { IssueLine, ResultDetailSections, SceneCategoryList } from "./PositiveAnswerCard";
import { getAnswerBody } from "../../lib/resultFacts";
import { getSimpleResultSummary } from "../../lib/simpleResultSummary";
import type { IdentificationResult } from "../../types";

function makeResult(overrides: Partial<IdentificationResult> = {}): IdentificationResult {
  return {
    partName: "Alternator",
    confidence: "high",
    scanCategory: "electrical",
    candidateMatches: [],
    whatItDoes: "It charges the battery while the engine runs.",
    visibleObservations: ["Belt-driven metal housing is visible."],
    evidenceRegions: [],
    concerns: [],
    safetyTriage: "can_help",
    isSafetyCritical: false,
    nextAction: "Compare with the vehicle context.",
    needsBetterPhoto: false,
    evidence: [],
    sourceLinks: [],
    ...overrides,
  };
}

describe("PositiveAnswerCard pieces", () => {
  it("IssueLine renders the damage sentence when present", () => {
    render(<IssueLine result={makeResult({ visibleObservations: ["A dent on the door."] })} variant="result" />);
    expect(screen.getByTestId("visible-issue-line")).toHaveTextContent("dent");
  });

  it("IssueLine renders nothing when everything looks fine", () => {
    const { container } = render(<IssueLine result={makeResult()} variant="result" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("getAnswerBody names the function when there is an issue, otherwise the summary body", () => {
    const withIssue = makeResult({ visibleObservations: ["Crack in the case."], whatItDoes: "It powers the cooling fan." });
    expect(getAnswerBody(withIssue, getSimpleResultSummary(withIssue))).toBe("It powers the cooling fan.");

    const clean = makeResult();
    expect(getAnswerBody(clean, getSimpleResultSummary(clean))).toBe(getSimpleResultSummary(clean).body);
  });

  it.each([
    ["box", 4, "question", /4 source photos.*selection box.*no separate close-up/i, /variant.*no engine options/i],
    ["crop", 2, "options", /2 source photos.*linked close-up/i, /possible configurations/i],
    ["located_crop", 1, "tests", /1 source photo.*linked close-up.*outline/i, /test vehicles/i],
  ] as const)("shows the original %s inputs for a selected scan only", (view, originals, epa, photos, reference) => {
    const modelRun = { provider: "gemini" as const, model: "gemini-test", latencyMs: 50, ocrUsed: false, runId: "test",
      selectionInput: { originals, view, epa } };
    const result = makeResult({ modelRun });
    const { rerender } = render(<ResultDetailSections selected result={result} variant="scanner" />);
    expect(screen.getByText("Sent to Gemini for this answer")).toBeInTheDocument();
    expect(screen.getByText(photos)).toBeInTheDocument();
    expect(screen.getByText(reference)).toBeInTheDocument();
    rerender(<ResultDetailSections result={result} variant="result" />);
    expect(screen.queryByText("Sent to Gemini for this answer")).toBeNull();
    rerender(<ResultDetailSections selected result={makeResult()} variant="result" />);
    expect(screen.queryByText("Sent to Gemini for this answer")).toBeNull();
  });

  it("ResultDetailSections lists facts and never shows a percentage", () => {
    const { container } = render(
      <ResultDetailSections
        result={makeResult({ visibleObservations: ["Vented metal housing."], evidence: ["Pulley shape matches."] })}
        variant="result"
      />,
    );
    expect(screen.getByText("What we see")).toBeInTheDocument();
    expect(screen.getByText("Vented metal housing.")).toBeInTheDocument();
    expect(screen.getByText("Match clues")).toBeInTheDocument();
    expect(container.textContent ?? "").not.toMatch(/%/);
  });

  it("ResultDetailSections renders nothing when there is no detail to show", () => {
    const { container } = render(
      <ResultDetailSections
        result={makeResult({ visibleObservations: [], evidence: [], evidenceRegions: [], concerns: [], nextAction: "" })}
        variant="result"
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("SceneCategoryList lists relevant other objects with their categories", () => {
    render(
      <SceneCategoryList
        result={makeResult({
          sceneObjects: [
            { name: "Engine", category: "engine", regionLabel: "center", primary: true },
            { name: "Socket wrench", category: "tool", regionLabel: "left side", primary: false },
          ],
        })}
        variant="result"
      />,
    );
    const view = screen.getByTestId("also-in-view");
    expect(view).toHaveTextContent("Socket wrench");
    expect(view).toHaveTextContent("tool");
  });

  it("SceneCategoryList renders nothing when there are no other objects", () => {
    const { container } = render(<SceneCategoryList result={makeResult()} variant="result" />);
    expect(container).toBeEmptyDOMElement();
  });
});
