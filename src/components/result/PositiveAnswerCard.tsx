import type { IdentificationResult } from "../../types";
import { getSimpleResultSummary } from "../../lib/simpleResultSummary";
import { selectionInputFields } from "../../lib/photoRelationship";
import { ORIGINAL_AI_WORDING_MESSAGE, UNLINKED_CONDITION_FLAGS_MESSAGE } from "../../lib/conditionCoverage";
import { findVisibleIssue, getConcernFacts, getEvidenceFacts, getSecondarySceneObjects, getVisibleFacts, summarize } from "../../lib/resultFacts";

type Variant = "scanner" | "result";

type Theme = {
  issue: string;
  sectionTitle: string;
  fact: string;
  divider: string;
  marker: string;
  chip: string;
  chipMuted: string;
};

const THEME: Record<Variant, Theme> = {
  scanner: {
    issue: "text-white",
    sectionTitle: "text-white/48",
    fact: "text-white/82",
    divider: "border-white/10",
    marker: "text-[var(--electric-300)]",
    chip: "border-white/15 bg-white/10 text-white/90",
    chipMuted: "text-white/55",
  },
  result: {
    issue: "text-[var(--ds-fg-1)]",
    sectionTitle: "text-[var(--ds-fg-3)]",
    fact: "text-[var(--ds-fg-2)]",
    divider: "border-[var(--ds-border)]",
    marker: "text-[#a7cbd4]",
    chip: "border-[var(--ds-border)] bg-[var(--ds-surface)] text-[var(--ds-fg-2)]",
    chipMuted: "text-[var(--ds-fg-3)]",
  },
};

/** The single visible-issue sentence ("...a dent on the housing"), or nothing when all looks fine. */
export function IssueLine({ result, variant, selected = false }: { result: IdentificationResult; variant: Variant; selected?: boolean }) {
  const issue = findVisibleIssue(result);
  if (!issue) {
    return null;
  }
  return (
    <p className={`mt-2 text-sm font-bold leading-6 ${THEME[variant].issue}`} data-testid="visible-issue-line">
      {selected ? <span className="block text-xs font-medium">This may concern another part.</span> : null}
      {selected ? issue : summarize(issue, 96)}
    </p>
  );
}

/** "Also in view" — categories of the other objects in the photo (the posters on the side). */
export function SceneCategoryList({ result, variant }: { result: IdentificationResult; variant: Variant }) {
  const others = getSecondarySceneObjects(result).slice(0, 8);
  if (!others.length) {
    return null;
  }
  const theme = THEME[variant];
  return (
    <div className="mt-3" data-testid="also-in-view">
      <p className={`text-[11px] font-extrabold uppercase tracking-[0.12em] ${theme.sectionTitle}`}>Also in view</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {others.map((object, index) => {
          const category = String(object.category).replace(/_/g, " ");
          return (
            <span key={`${object.name}-${index}`} className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${theme.chip}`}>
              {object.name}
              {category && category !== "unknown" ? <span className={theme.chipMuted}> · {category}</span> : null}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function scanInputs(result: IdentificationResult) {
  const { selectionInput } = selectionInputFields(result.modelRun);
  if (!selectionInput) return [];
  const { originals, view, epa } = selectionInput;
  const photos = originals === 1 ? "1 source photo" : `${originals} source photos`;
  const selection = view === "box" ? " and a selection box on Photo 1. No separate close-up."
    : view === "crop" ? " and a linked close-up."
    : ", a linked close-up and an outlined view from Photo 1.";
  const reference = {
    none: "No EPA vehicle data included.",
    options: "Possible configurations from the EPA. Fit is unverified.",
    tests: "Examples from EPA test vehicles can differ from your car.",
    question: "A question about your vehicle variant. No engine options included.",
  };
  return [photos + selection, reference[epa]];
}

/**
 * The "scroll for more" engineer detail: what we see, match clues, flags, and the (neutral)
 * next step. Empty groups are omitted, so nothing reads as missing or negative.
 */
export function ResultDetailSections({
  result,
  variant,
  compact,
  showNextStep = true,
  selected = false,
}: {
  result: IdentificationResult;
  variant: Variant;
  compact?: boolean;
  showNextStep?: boolean;
  selected?: boolean;
}) {
  const isCompact = compact ?? variant === "scanner";
  const summary = getSimpleResultSummary(result, selected);
  const theme = THEME[variant];
  const sections = [
    { title: "What we see", facts: getVisibleFacts(result, isCompact, selected) },
    { title: "Match clues", facts: getEvidenceFacts(result, isCompact) },
    { title: "Original AI flags — unverified", facts: getConcernFacts(result, isCompact), note: `${UNLINKED_CONDITION_FLAGS_MESSAGE} ${ORIGINAL_AI_WORDING_MESSAGE}` },
    { title: "Next step", facts: showNextStep && summary.nextAction ? [summary.nextAction] : [] },
    { title: "Sent to Gemini for this answer", facts: selected ? scanInputs(result) : [] },
  ].filter((section) => section.facts.length > 0);

  if (!sections.length) {
    return null;
  }

  return (
    <div className="mt-3" data-testid="result-details">
      {sections.map((section) => (
        <div key={section.title} className={`border-t py-3 first:border-t-0 first:pt-0 ${theme.divider}`}>
          <p className={`text-[11px] font-extrabold uppercase tracking-[0.12em] ${theme.sectionTitle}`}>
            {section.title}
          </p>
          {section.note ? <p className={`mt-1 text-xs leading-5 ${theme.fact}`}>{section.note}</p> : null}
          <ul className={`mt-1 space-y-1.5 text-xs leading-6 ${theme.fact}`}>
            {section.facts.map((fact) => (
              <li key={fact} className="flex gap-2">
                <span aria-hidden className={theme.marker}>-</span>
                <span>{fact}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
