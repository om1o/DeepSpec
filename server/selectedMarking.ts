// An identifier-like string is never proof of compatibility or of a catalog match.
const code = /\b(?:[A-Za-z]+[-/])?[A-Za-z]*\d[A-Za-z0-9-]{2,}\b/g;

export function markingCodes(text: string) {
  return text.match(code) ?? [];
}

export function withoutMarkingCodes(name: string) {
  const family = name.replace(code, "");
  return family === name ? name : family.replace(/\(\s*\)/g, "").replace(/^[\s/:,-]+|[\s/:,-]+$/g, "").replace(/\s+/g, " ");
}

export function mentionsExactIdentifier(message: string) {
  return /\b(?:part(?!\s*#\s*\d{1,2}\b)|serial|model|oem|casting|catalog)\s*(?:#|(?:number|no|code|id|identifier)\b)|\bexact\s+(?:part|serial|model|oem|casting|catalog)\b|\b[ps]\/n\b/i.test(message);
}

// Do not let one readable label legitimize another number elsewhere in the answer.
export function selectedTranscriptions(lines: string[]) {
  const found = new Set<string>();
  for (const line of lines) {
    for (const clause of line.split(/[.!?;\n]/)) {
      const codes = markingCodes(clause);
      if (codes.length !== 1) continue;
      if (!/\b(?:selected|this)\s+(?:part|component|item)(?:'s|\u2019s)?\s+(?:label|marking|stamp|tag)\b|\b(?:label|marking|stamp|tag)\s+(?:on|of)\s+(?:the\s+)?(?:selected|this)\s+(?:part|component|item)\b/i.test(clause)) continue;
      if (!/\b(?:clearly|visibly)\s+(?:readable|legible|reads?|shows?|says?|states?|transcribes?)\b/i.test(clause)) continue;
      if (/\b(?:no|not|cannot|can['’]t|unreadable|illegible|unclear|obscured|partially|guess|possibly|other|neighbou?ring|adjacent|nearby)\b/i.test(clause)) continue;
      found.add(codes[0]);
    }
  }
  return found;
}
