import type { IdentificationResult } from "../types";
import { describesVisibleDamage } from "./damageWords";
import { isUnresolvedPartName } from "./selectedPart";

export type SimpleResultSummary = {
  body: string;
  eyebrow: "Best match" | "Identity unresolved" | "Visible issue";
  nextAction: string | null;
  title: string;
};

export function getSimpleResultSummary(result: IdentificationResult, selected = false): SimpleResultSummary {
  const name = result.partName.replace(/\s+/g, " ").trim();
  const unresolved = isUnresolvedPartName(name);
  const title = unresolved ? "Identity unresolved" : name;
  const visibleIssue = result.visibleObservations.find((item) => describesVisibleDamage(item));
  const observation = selected ? result.visibleObservations.find(item => !describesVisibleDamage(item)) : result.visibleObservations[0];
  const body = summarizeSentence((!selected && visibleIssue) || (unresolved ? observation || "The available evidence does not establish the item's identity."
    : result.whatItDoes || observation || result.evidence[0] || "Review the visible clues to check this suggested match."));
  const needsPhoto = result.needsBetterPhoto || result.safetyTriage === "needs_better_photo" || unresolved;
  const needsSafetyCheck = result.isSafetyCritical || result.safetyTriage === "needs_professional";

  return {
    body,
    eyebrow: unresolved ? "Identity unresolved" : visibleIssue ? "Visible issue" : "Best match",
    nextAction: needsSafetyCheck ? result.nextAction.trim() || "Check this safety item before driving or repairing."
      : needsPhoto ? summarizeSentence(result.nextAction || "Use a closer photo of the part.")
        : selected ? result.nextAction?.trim() || null : null,
    title,
  };
}

function summarizeSentence(value: string) {
  const clean = value.replace(/\s+/g, " ").trim();
  if (!clean) {
    return "The available evidence does not establish the item's identity.";
  }

  const firstSentence = clean.match(/^.+?[.!?](?:\s|$)/)?.[0]?.trim() ?? clean;
  return firstSentence.length > 150 ? `${firstSentence.slice(0, 147).trimEnd()}...` : firstSentence;
}
