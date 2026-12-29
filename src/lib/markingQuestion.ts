import type { IdentificationResult, ScanAnalysisState } from "../types/index.js";
import { withSafeGuidance } from "./safetyGuidance.js";
import { answerPredatesSelection, isUnresolvedPartName } from "./selectedPart.js";

export const MARKING_QUESTION = "Read the selected marking.";
export const COMPARE_QUESTION = "What looks similar? How can I tell them apart?";

export function canCompareSelection(scan: ScanAnalysisState) {
  return Boolean(scan.selectedPart && scan.result && canReadMarking(scan.result)
    && !answerPredatesSelection(scan) && !isUnresolvedPartName(scan.result.partName));
}

export function selectionQuestions(scan: ScanAnalysisState) {
  const questions = [{ label: "Read marking", question: MARKING_QUESTION }];
  if (canCompareSelection(scan)) questions.push({ label: "Compare lookalikes", question: COMPARE_QUESTION });
  return questions;
}

// Repeat the latest request, never a label from a different topic or an assistant guess.
export function repeatsMarking(question: string, priorQuestions: string[]) {
  const repeat = /^(?:(?:please|and|can you|could you|would you) )?(?:(?:repeat|restate|say|give|tell|read|show|send|write) (?:me )?(?:it|that|again|the same)(?: to me)?|(?:the|that|which|what) (?:code|number|identifier)|what (?:is|was) (?:it|that)|one more time)(?: again| please| anyway| now)?[?.!]*$/i;
  if (!repeat.test(question.trim())) return false;
  for (const earlier of priorQuestions.slice(-6).reverse()) {
    if (asksForMarking(earlier)) return true;
    if (!repeat.test(earlier.trim()) && !/\b(?:no|another|other|better) (?:photo|picture|close-up)\b[^?]*$/i.test(earlier)) break;
  }
  return false;
}

// Safety-critical conversations return fixed guidance without running vision.
export function canReadMarking(result?: IdentificationResult | null) {
  return Boolean(result && !withSafeGuidance(result).isSafetyCritical);
}

// Bind the draft to the same original and edit without putting a photo or signed URL in history.
export function markingTarget(scan: ScanAnalysisState) {
  const target = scan.selectedPart;
  if (!target) return null;
  const { x, y, width, height } = target.rectangle;
  return JSON.stringify([scan.photos?.[0]?.capturedAt ?? scan.frame.capturedAt, target.photoId, x, y, width, height,
    target.correctedAt, scan.analysisAttemptId ?? scan.analyzedAt, scan.result?.modelRun?.runId]);
}

const identifierName = /\b(?:part(?!\s*#\s*\d{1,2}\b)|serial|model|oem|casting|catalog)\s*(?:#|(?:number|no|code|id|identifier)\b)|\b[ps]\/n\b/i;

export function mentionsExactIdentifier(message: string) {
  return identifierName.test(message) || /\bexact\s+(?:part|serial|model|oem|casting|catalog)\b/i.test(message);
}

export function asksForMarking(question: string) {
  if (/\b(?:fault code|trouble code|mean|means|meaning)\b|\b(?:where|how)\b.{0,30}\b(?:find|locate|look)\b/i.test(question)) return false;
  return identifierName.test(question)
    || /\b(?:read|transcribe|decipher|make out|what|which)\b.{0,75}\b(?:markings?|stamps?|printed text|text|lettering|digits?|characters?|ratings?|numbers?|codes?)\b/i.test(question)
    || /\b(?:read|transcribe|decipher|make out)\b.{0,40}\b(?:label|sticker|tag)\b|\b(?:label|tag|sticker)\s+(?:say|read|show)/i.test(question);
}
