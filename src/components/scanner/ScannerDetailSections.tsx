import type { IdentificationResult } from "../../types";
import { ORIGINAL_AI_WORDING_MESSAGE, UNLINKED_CONDITION_FLAGS_MESSAGE } from "../../lib/conditionCoverage";
import { getSimpleResultSummary } from "../../lib/simpleResultSummary";

// Internal provenance strings that should never surface as user-facing evidence.
const PROVENANCE_PREFIX = /^(ocr label text|local dataset match|dataset source)\s*:/i;
// Raw coordinate / coarse grid prefixes (e.g. "center: ", "upper left: ", "scanned area: ", "x=0.2:").
const COORDINATE_PREFIX = /^(?:(?:upper|top|middle|center|centre|lower|bottom)(?:[\s-]+(?:left|center|centre|right))?(?:\s+(?:corner|side))?|(?:left|right)(?:\s+side)?|scanned\s+area|bbox|coords?|coordinates?|region|box)(?:\s*\([^)]*\))?\s*[:\-–—]\s*/i;

/**
 * Strips raw coordinate/region prefixes (such as "center: ") and normalizes spacing
 * without cutting any word in half.
 */
function cleanScannerClue(raw: string): string {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  if (!collapsed) {
    return "";
  }
  const stripped = collapsed.replace(COORDINATE_PREFIX, "").trim();
  if (!stripped) {
    return "";
  }
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

function dedupeFacts(items: string[], maxCount: number): string[] {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const raw of items) {
    const cleaned = cleanScannerClue(raw);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(cleaned);
    if (output.length >= maxCount) break;
  }
  return output;
}

function getScannerMatchClues(result: IdentificationResult, compact: boolean): string[] {
  const evidenceItems = [
    ...result.evidence.filter((item) => !PROVENANCE_PREFIX.test(item.trim())),
    ...result.evidenceRegions.map((region) => region.observation),
  ];
  return dedupeFacts(evidenceItems, compact ? 4 : 6);
}

function getScannerVisibleFacts(result: IdentificationResult, compact: boolean): string[] {
  return dedupeFacts(result.visibleObservations, compact ? 3 : 5);
}

function getScannerConcernFacts(result: IdentificationResult, compact: boolean): string[] {
  return dedupeFacts(result.concerns, compact ? 3 : 5);
}

/**
 * Scanner-specific detail sections: renders readable, full-word bullets for
 * observations, match clues (without raw "center:" coordinate prefixes or mid-word
 * ellipsis truncation), flags, and next step.
 */
export function ScannerDetailSections({
  result,
  compact = true,
}: {
  result: IdentificationResult;
  compact?: boolean;
}) {
  const summary = getSimpleResultSummary(result);
  const sections = [
    { title: "What we see", facts: getScannerVisibleFacts(result, compact) },
    { title: "Match clues", facts: getScannerMatchClues(result, compact) },
    {
      title: "Original AI flags — unverified",
      facts: getScannerConcernFacts(result, compact),
      note: `${UNLINKED_CONDITION_FLAGS_MESSAGE} ${ORIGINAL_AI_WORDING_MESSAGE}`,
    },
    { title: "Next step", facts: summary.nextAction ? [summary.nextAction] : [] },
  ].filter((section) => section.facts.length > 0);

  if (!sections.length) {
    return null;
  }

  return (
    <div className="mt-3" data-testid="result-details">
      {sections.map((section) => (
        <div key={section.title} className="border-t border-white/10 py-3 first:border-t-0 first:pt-0">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-white/48">
            {section.title}
          </p>
          {section.note ? <p className="mt-1 text-xs leading-5 text-white/82">{section.note}</p> : null}
          <ul className="mt-1.5 space-y-1.5 text-xs leading-5 text-white/82">
            {section.facts.map((fact) => (
              <li key={fact} className="flex gap-2">
                <span aria-hidden="true" className="shrink-0 text-[var(--electric-300)]">-</span>
                <span className="break-words">{fact}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
