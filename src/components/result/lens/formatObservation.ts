import type { IdentificationResult } from "../../../types";

const RAW_KEY_PREFIX =
  /^(?:(?:upper|lower|top|bottom|middle|center|centre)(?:[\s-]+(?:left|right|center|centre|side|corner))?|(?:left|right)(?:[\s-]+side)?|scanned[\s-]+area|region|area|location|observation|visual[\s-]+clue|detail|note)\s*:\s*/i;

const PROVENANCE_PREFIX = /^(?:ocr label text|local dataset match|dataset source)\s*:/i;

/**
 * Strips raw spatial/key prefixes (e.g. "center: ", "upper left: ", "Scanned area: ")
 * and normalizes casing without ever mid-word truncating text.
 */
export function cleanObservationText(raw: string): string {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  if (!collapsed || PROVENANCE_PREFIX.test(collapsed)) {
    return "";
  }
  const stripped = collapsed.replace(RAW_KEY_PREFIX, "").trim();
  if (!stripped) {
    return "";
  }
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

/**
 * Returns up to `maxCount` (default 3) crisp, deduplicated plain-English observations
 * without raw region prefixes or mid-word truncation.
 */
export function getLensObservations(result: IdentificationResult, maxCount = 3): string[] {
  const candidates = [
    ...result.visibleObservations,
    ...result.evidence.filter((item) => !PROVENANCE_PREFIX.test(item.trim())),
    ...result.evidenceRegions.map((region) => region.observation),
  ];

  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const entry of candidates) {
    const text = cleanObservationText(entry);
    if (!text) continue;
    const key = text.toLowerCase().replace(/[.!?]+$/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(text);
    if (cleaned.length >= maxCount) break;
  }

  return cleaned;
}
