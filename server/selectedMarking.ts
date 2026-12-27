// An identifier-like string is never proof of compatibility or of a catalog match.
const code = /\b(?:\d{1,2}[ .]\d{2}\s*[A-Za-z]{1,2}[- ]\d{2}|\d{3}\/\d{2}\s*Z?R\d{2}|(?:[A-Za-z]+[-/])?[A-Za-z]*\d[A-Za-z0-9-]{2,})\b/gi;
const unit = /^\d{1,4}-?(?:v|volts?|a|amps?|ah|w|watts?|kw|mm|cm|psi|rpm|speed)$/i;
const serviceSpec = /\b(?:DOT\s*[345](?:\.1)?|(?:SAE\s*)?\d{1,2}W[- ]?\d{2}|\d+(?:\.\d+)?\s*(?:PSI|bar|N[· ]?m|ft[- ]?lbs?))\b/gi;

function isIdentifier(value: string) {
  return !unit.test(value) && !/^(?:2WD|4WD|4x4)$/i.test(value);
}

export function markingCodes(text: string) {
  const measured = text.replace(/\b\d+(?:\.\d+)?\s+(?:mm|cm|psi|rpm|volts?|amps?|watts?|kw|km|miles?)\b/gi, "");
  const codes = (measured.match(code) ?? []).filter(isIdentifier);
  return mentionsExactIdentifier(text) || /\b(?:marking|printed|label|stamp|reads|says)\b/i.test(text)
    ? codes : codes.filter(value => !/^(?:19|20)\d{2}$/.test(value));
}

// A fluent quote from an unreadable cap is still a guess. Keep ordinary
// identification separate from requests to transcribe a specific marking.
export function claimsReading(text: string) {
  return /\b(?:label|cap|stamp|sticker|marking|tag|text|inscription)\b.{0,40}\b(?:reads|says|states|spells|clearly shows)\b/i.test(text)
    || text.search(serviceSpec) >= 0;
}

export function withoutMarkingCodes(name: string) {
  const family = name.replace(serviceSpec, "").replace(code, value => isIdentifier(value) ? "" : value);
  return family === name ? name : family.replace(/\(\s*\)/g, "").replace(/^[\s/:,-]+|[\s/:,-]+$/g, "").replace(/\s+/g, " ");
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

/** Keep a literal transcription separate from any claim of an orderable number. */
export function formatMarkingAnswer(message: string) {
  const assertion = /\b(?:(?:oem|catalog|part|serial)\s+(?:part\s+)?(?:number|code)|p\/n)\s*(?:is\b|:|=)\s*["'‘“*]*[A-Z0-9/-]*\d/i;
  const clean = assertion.test(message)
    ? message.split(/(?<=[.!?])\s+|[;\n]+/).filter(line => !assertion.test(line)).join(" ").trim()
    : message;
  const lines = clean.split(/\n+/);
  const intro = /^The selected part label clearly reads\s+/i;
  if (lines.length < 2 || !lines.every(line => intro.test(line))) return clean;
  return ["Visible text", ...lines.map(line => line.replace(intro, "").replace(/\.$/, ""))].join("\n");
}

// Do not let one readable label legitimize another number elsewhere in the answer.
export function selectedTranscriptions(lines: string[], requireCrop = false) {
  const found = new Set<string>();
  for (const line of lines) {
    for (const clause of line.split(/[.!?;\n]/)) {
      const codes = markingCodes(clause);
      if (codes.length !== 1) continue;
      if (requireCrop && !/\b(?:in|within|inside|on|from)\s+(?:the\s+)?(?:selected |detail )?crop(?:ped image)?\b/i.test(clause)) continue;
      if (/\b(?:outside|beyond|elsewhere|overview|background|beside|adjacent|nearby|neighbou?ring)\b/i.test(clause)) continue;
      if (!/\b(?:selected|this)\s+(?:part|component|item)(?:'s|\u2019s)?\s+(?:label|marking|stamp|tag)\b|\b(?:label|marking|stamp|tag)\s+(?:on|of)\s+(?:the\s+)?(?:selected|this)\s+(?:part|component|item)\b/i.test(clause)) continue;
      if (!/\b(?:clearly|visibly)\s+(?:readable|legible|reads?|shows?|says?|states?|transcribes?)\b/i.test(clause)) continue;
      if (/\b(?:no|not|cannot|can['’]t|unreadable|illegible|unclear|obscured|partially|guess|possibly|other)\b/i.test(clause)) continue;
      found.add(codes[0]);
    }
  }
  return found;
}
