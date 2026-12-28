// A visual match or an EPA configuration cannot establish catalog fitment.
// Keep descriptions of physical position and explicit limits on an answer.
function assertsFitment(value: string) {
  const line = value.replace(/[*_]/g, "").replace(/\s+/g, " ").trim();
  const claim = /\b(?:exact|guaranteed|perfect|direct|verified|confirmed)\s+(?:fit(?:ment)?|replacement)\b/i.exec(line)
    ?? /\b(?:fitment|compatibility)\s+(?:is\s+)?(?:confirmed|verified|guaranteed)\b/i.exec(line)
    ?? /\b(?:compatible|interchangeable)\s+(?:with|for)\b|\b(?:is|are)\s+(?:fully\s+)?(?:compatible|interchangeable)\b/i.exec(line)
    ?? /\b(?:will|should|does|would)\s+fit\b(?!\s+(?:over|inside|into|through|around|between|under|behind|onto|against)\b)/i.exec(line)
    ?? /\bfits?\s+(?:your|this|that|any|all|perfectly|exactly|directly|(?:(?:a|the)\s+)?(?:19|20)\d{2})\b|\b(?:it|this|that)\s+(?:definitely\s+)?fits(?=\s*[.!?,]|$)/i.exec(line);
  if (!claim) return false;
  const before = line.slice(0, claim.index);
  const after = line.slice(claim.index + claim[0].length);
  return !/\b(?:cannot|can't|can’t|not|never|isn't|isn’t|no|unable to|unsure|whether)(?: (?:confirm|guarantee|verify|establish|that|it|a|an|the|this|part)){0,5} $/i.test(before)
    && !/^(?:please\s+)?(?:check|verify|confirm|ensure)\b/i.test(before)
    && !/\b(?:needs? to|needed to|required to|must|should) (?:check|verify|confirm) (?:the |an )?$/i.test(before)
    && !/^\s+(?:(?:is|has)\s+)?(?:not|unverified|unknown|uncertain|cannot|can't|can’t|depends|needs|requires)\b/i.test(after);
}

export function withoutFitmentClaims(value: string) {
  const parts = value.split(/(?<=[.!?])\s+|[;\n]+|,?\s+(?:but|however|yet)\s+|,\s+(?:so\s+)?(?=do not|don't|don’t|never|avoid|have a qualified)/i);
  const kept = parts.filter(part => !assertsFitment(part));
  if (kept.length === parts.length) return value;
  // Removing the premise must not leave approval or a purchase instruction.
  return kept.filter(part => !/^\s*(?:yes|sure|absolutely|definitely|correct|go ahead|(?:you can |you should )?(?:buy|order|install))\b/i.test(part))
    .join(" ").trim();
}
