// Visual development selections only. Expected names never enter a provider request.
const engine = ["exterior/Camry_3SFE.JPG", "8908893d5a21ac420da137057f98c248fe81bbf803486a432930ed2b16e8d288"];
const exterior = ["exterior/Ford_Mustang_.jpg", "38992b6c3abb2a93d5ab83a2b1842af27dcc2a3a1585d3bb05ba7ea97059d68b"];
const suspension = ["Suspension.jpg", "90d9977ecbda7105032e160b351a63de63bcfc0f8d6042e29ca868952b4a341b"];

export const photoCases = [
  { photo: engine, box: [0.215, 0.225, 0.17, 0.205], expected: "Alternator" },
  { photo: engine, box: [0.273, 0.555, 0.065, 0.078], expected: "Oil dipstick",
    aliases: ["Dipstick", "Dipstick handle", "Oil dipstick handle", "Engine oil dipstick", "Engine oil dipstick handle"] },
  { photo: exterior, box: [0.03, 0.49, 0.16, 0.145], expected: "Grille",
    aliases: ["Front grille", "Radiator grille", "Front radiator grille"] },
  { photo: exterior, box: [0.292, 0.565, 0.147, 0.35], expected: "Wheel and tire assembly",
    aliases: ["Wheel", "Front wheel", "Front wheel assembly", "Wheel assembly", "Front wheel and tire assembly", "Wheel and tire"] },
  { photo: suspension, box: [0.76, 0.16, 0.24, 0.65], expected: "Tire",
    aliases: ["Tyre", "Front tire", "Front tyre", "Tire tread", "Tyre tread"] },
  { photo: suspension, box: [0, 0.25, 0.47, 0.30], expected: "Suspension control arm",
    aliases: ["Control arm", "Front control arm", "Upper control arm", "Front upper control arm", "Upper wishbone"] },
];

const bay = ["inspection/06LSV8.jpg", "b2b5109e9c73516e41e1a34d57debc1ada932ca9295248058658e2ad165a8521"];
const dash = ["inspection/90_dash_pod_(Small).JPG", "4bd8687d45c78f8a81bfbbaf1d43b419de009a1b2c99986bf149eacd08a2341c"];
const brake = ["inspection/Hamulec_tarczowy.jpg", "2fa66ed1602ec4789657acac70af6094fd99e58b71a4e7f88c0406fc2527e239"];

export const inspectionCases = [
  { photo: bay, box: [0.212, 0.089, 0.495, 0.534], expected: "Engine cover",
    aliases: ["Engine trim cover", "Decorative engine cover", "Plastic engine cover"] },
  { photo: bay, box: [0.597, 0.456, 0.274, 0.263], expected: "Air intake hose",
    aliases: ["Intake hose", "Intake boot", "Intake duct", "Air intake duct", "Air intake tube", "Engine air intake hose"] },
  { photo: dash, box: [0.222, 0.294, 0.324, 0.257], expected: "Instrument cluster",
    aliases: ["Gauge cluster", "Instrument panel cluster", "Dashboard instrument cluster"] },
  { photo: dash, box: [0.316, 0.177, 0.409, 0.707], expected: "Steering wheel",
    aliases: ["Steering wheel assembly"] },
  { photo: brake, box: [0.018, 0.220, 0.275, 0.650], expected: "Brake caliper",
    aliases: ["Caliper", "Brake calliper", "Disc brake caliper", "Brake caliper assembly"] },
  { photo: brake, box: [0.235, 0.189, 0.719, 0.732], expected: "Brake rotor",
    aliases: ["Brake disc", "Brake disk", "Disc brake rotor"] },
];

export const developmentPhotoHashes = new Set([
  ...photoCases.map(item => item.photo[1]),
  ...inspectionCases.map(item => item.photo[1]),
  // Offline CC BY-SA fixtures, never included in the live cases.
  "420e0674b6e0821a1b140067d747e28b1f46d54607cfb9d8d2ed7c3bddc6275c",
  "b9ef47e1a8db23b82cff8963cab7bdd912f6fb56a493622e80895eaad2c89be0",
]);

const normalize = name => name.toLowerCase().replace(/[\s-]+/g, " ").trim();
const nonempty = value => typeof value === "string" && value.trim().length > 0;

// A screening check for the first selection of each set. Review the reply manually too.
export function checkPhotoChat(message, cases) {
  if (!nonempty(message)) return false;
  return cases[0].expected === "Alternator"
    ? /\balternator\b/i.test(message) && /\b(?:vent\w*|slot\w*|cooling fins|copper|pulley|terminal|electrical connector)\b/i.test(message)
    : /\bengine (?:decorative |beauty |trim )?cover\b/i.test(message) && /\b(?:badge|emblem|v8|plastic|fasteners?|molded)\b/i.test(message);
}

// Score the primary display name only. A plausible alternative, a partial run or
// an unsupported fitment claim must not turn a development check green.
export function scorePhotoRun(rows, cases = photoCases) {
  const remaining = new Map(cases.map(item => [item.expected, item]));
  const runIds = new Set();
  const misses = [], failures = [], reviewActions = [];
  let matched = 0;
  const crop = rows[0]?.crop ?? false; // The original rectangle-only logs predate this field.
  const mode = row => row?.cropMode ?? (row?.crop ? "camera" : "rectangle");
  const cropMode = mode(rows[0]);
  for (const row of rows) {
    const target = remaining.get(row.expected);
    if (!target) {
      failures.push("Unexpected or repeated case");
      continue;
    }
    remaining.delete(row.expected);
    if (row.error || (row.status !== undefined && row.status !== 200)
      || row.provider !== "gemini" || !nonempty(row.model) || !nonempty(row.runId) || runIds.has(row.runId)
      || typeof crop !== "boolean" || (row.crop ?? false) !== crop
      || mode(row) !== cropMode || !(crop ? ["selection", "camera"] : ["rectangle"]).includes(cropMode)
      || !Array.isArray(row.evidence) || !row.evidence.some(nonempty)
      || !["needs_vehicle_context", "needs_catalog_verification", "not_applicable"].includes(row.fitment)) {
      failures.push(row.expected);
      continue;
    }
    runIds.add(row.runId);
    // Independent flags for requests seen in development. A pass still needs human review.
    if (!nonempty(row.next) || /\b(?:multimeter|load tester|pull(?:ed|ing)?|extract\w*|re[- ]?insert\w*|wip(?:e|ed|ing)|remov\w*|underside|disassembl\w*|disconnect\w*)\b/i.test(row.next)) {
      reviewActions.push(row.expected);
    }
    const names = [target.expected, ...(target.aliases ?? [])];
    if (nonempty(row.top) && names.some(name => normalize(name) === normalize(row.top))) matched++;
    else misses.push(row.expected);
  }
  return {
    crop, cropMode, total: cases.length, matched, misses, failures, reviewActions, missing: [...remaining.keys()],
    passed: matched === cases.length && !failures.length && !reviewActions.length && cases.length > 0,
  };
}
