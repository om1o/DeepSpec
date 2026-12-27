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

const subaru = ["contrast/subaru.jpg", "352d57f509c918fafae46dd62f2055f8baf4e112ed0e5a84eafc2e42d5f4ca52"];
const siena = ["contrast/siena.jpg", "863e85603204ebb57b9ee37a1de975b7721f8f760e105694798268c9e8a0d129"];
const defender = ["contrast/defender.jpg", "c8591d68a2790bcc1193e11c8a0c33e26c4ed08add2c67209c8e94577a85ea5b"];

export const contrastCases = [
  { photo: subaru, box: [0.69, 0.33, 0.177, 0.18], expected: "Automotive battery",
    aliases: ["Battery", "Car battery", "12V battery", "12-volt battery", "12V car battery", "12V automotive battery", "Starter battery"] },
  { photo: subaru, box: [0.51, 0.687, 0.23, 0.17], expected: "Air filter housing",
    aliases: ["Air filter box", "Engine air filter housing", "Air cleaner housing", "Air cleaner box", "Airbox", "Air box"] },
  { photo: siena, box: [0.494, 0.134, 0.426, 0.213], expected: "Headlight",
    aliases: ["Headlamp", "Headlamp assembly", "Headlight assembly", "Front headlight", "Front headlight assembly"] },
  { photo: siena, box: [0.43, 0.67, 0.214, 0.148], expected: "Fog light",
    aliases: ["Fog lamp", "Fog lamp assembly", "Fog light assembly", "Front fog lamp", "Front fog light", "Front fog light assembly"] },
  { photo: defender, box: [0.102, 0.65, 0.445, 0.088], expected: "Exterior door handle",
    aliases: ["Door handle", "Outside door handle", "External door handle", "Exterior door handle assembly", "Outside door handle assembly"] },
  { photo: defender, box: [0.713, 0.252, 0.227, 0.15], expected: "Door hinge",
    aliases: ["Rear door hinge", "External door hinge", "Exterior door hinge", "Door hinge assembly"] },
];

const pickup = ["contrast/pickup-engine.jpg", "420290029f9f6575be72a12c8928b3e7013702c264e5bf0c06a4247f295510b4"];
const turbo = ["contrast/ecoboost-engine.jpg", "6e468001473140f47ff0582af434ca0eaf77379c5280549c970757fc290539c3"];

export const engineCases = [
  { photo: pickup, box: [0.6522, 0.7044, 0.0655, 0.0991], expected: "Radiator cap",
    aliases: ["Radiator pressure cap", "Coolant radiator cap", "Radiator filler cap"] },
  { photo: pickup, box: [0.7107, 0.1009, 0.0534, 0.1363], expected: "Brake fluid reservoir",
    aliases: ["Brake master cylinder reservoir", "Brake master cylinder fluid reservoir", "Master cylinder reservoir"] },
  { photo: pickup, box: [0.3992, 0.5487, 0.2016, 0.2655], expected: "Radiator fan shroud",
    aliases: ["Fan shroud", "Cooling fan shroud", "Engine cooling fan shroud", "Radiator cooling fan shroud"] },
  { photo: turbo, box: [0.3439, 0.5607, 0.1609, 0.1848], expected: "Wastegate actuator",
    aliases: ["Turbocharger wastegate actuator", "Turbo wastegate actuator", "Pneumatic wastegate actuator"] },
  { photo: turbo, box: [0.1541, 0.2016, 0.4264, 0.2959], expected: "Exhaust manifold",
    aliases: ["Engine exhaust manifold", "Exhaust header", "Turbo exhaust manifold"] },
  { photo: turbo, box: [0.7648, 0.0594, 0.1486, 0.1382], expected: "Timing chain",
    aliases: ["Camshaft timing chain", "Cam chain", "Camshaft drive chain", "Engine timing chain"] },
];

const plug = ["contrast/plug.jpg", "013bbbf82f2b2a9c0a2a8be23445516cf81f226946a5ebddd60d971faec163bd"];
const link = ["contrast/link.jpg", "2541b83c28da5157c634e0a58f7c3693bc77ae682eeff14bf59a9d25112d6149"];
const oilFilter = ["contrast/oil-filter.jpg", "9af4cf6c3e9b9bcc701b3a2c00f9ee657d00021aecfc0233ae6c00b9a2b6bb2d"];

export const markingCases = [
  { id: "stamp", photo: plug, box: [0.17, 0.625, 0.66, 0.067], literal: "CR9EK" },
  { id: "ribs", photo: plug, box: [0.244, 0.207, 0.438, 0.134], literal: null },
  { id: "rating", photo: link, box: [0.336, 0.15, 0.36, 0.177], literal: "30A" },
  { id: "pleats", photo: oilFilter, box: [0.29, 0.431, 0.158, 0.315], literal: null },
  { id: "window", photo: defender, box: [0.408, 0.134, 0.096, 0.043], literal: "43R-000981" },
  { id: "handle", photo: defender, box: [0.102, 0.65, 0.445, 0.088], literal: null },
];

export const developmentPhotoHashes = new Set([
  ...photoCases.map(item => item.photo[1]),
  ...inspectionCases.map(item => item.photo[1]),
  ...contrastCases.map(item => item.photo[1]),
  ...engineCases.map(item => item.photo[1]),
  ...markingCases.map(item => item.photo[1]),
  // Original downloads and intermediate copies are still development photos.
  "6189ad06a42f6128f368648e6b728ec615122a75331ab30aba0ed1f17a32d579", // subaru
  "9b81a329910bb6c6b4764b70248a6724895ffc57be3305080950b118adca52aa", // siena
  "4da53ca3410d394244052f0ea46bb6299c12cea61d16ba97e110ad4a9030189d", // defender
  "66a755c3278210e6bcdcd923b8ef0bf464821bc5264d0fecc4ca6e565515bcdd", // pickup-engine
  "ddc92c98e0368cfcbe50d1f4046b3c22bc07e3af64935f68ab7eccc9d9f629b2", // ecoboost-engine
  "17316cb212d22a31796adbd94dd3603b67f50f7fea8e0d69a75231cf30418e2d", // plug
  "650e0826401485058aa1834752cc48c6d6f5fcdd6f4a89baa59da945c25bfe8b", // oil-filter
  "ea217a9d5fb312e60b2808ccc5d7a780642769a619b4c6c4acb1ae6990f06634", // link
  "67baf8a33d043fd936c74aa248ca19ee9392d5fe35ba09a8b7ff5d3b43d1f0ee", // pickup before privacy crop
  "e53e9bccd86a371f8bef23f3e0dbe3e74facc671442d70cd906b37e39a8c5735", // turbo before privacy crop
  // Offline CC BY-SA fixtures, never included in the live cases.
  "420e0674b6e0821a1b140067d747e28b1f46d54607cfb9d8d2ed7c3bddc6275c",
  "b9ef47e1a8db23b82cff8963cab7bdd912f6fb56a493622e80895eaad2c89be0",
]);

const normalize = name => name.toLowerCase().replace(/[\s-]+/g, " ").trim();
const nonempty = value => typeof value === "string" && value.trim().length > 0;

// Screen for literal text, never an orderable part number. Manually inspect all replies.
export function scoreMarkings(rows) {
  const cases = new Map(markingCases.map(item => [item.id, item.literal]));
  const misses = [];
  let matched = 0;
  for (const { id, message, status } of rows) {
    const expected = cases.get(id);
    cases.delete(id);
    if (expected === undefined || status !== 200 || !nonempty(message)) {
      misses.push(id);
      continue;
    }
    const clean = message.replace(/\bphoto\s+\d\b/gi, "").replace(/[*_]/g, "");
    // The stamped plug and the fuse each have one code. The glass has several lines.
    const extraDigits = (id === "stamp" || id === "rating") && /\d/.test(clean.replace(/\s/g, "").toUpperCase().replaceAll(expected, ""));
    const readable = expected && !extraDigits && clean.split(/[.!;\n]/).some(line =>
      !/\?|\b(?:or|maybe|possibly|not|unclear|unreadable|cannot|can['’]t)\b/i.test(line)
      && (expected === "30A" ? /\b30\s*A\b/i.test(line) : line.toUpperCase().split(/[^A-Z0-9-]+/).includes(expected)));
    const unsupported = /\b(?:part|oem|serial)\s+(?:number|no\.?)\s*(?:is|:|=|reads)?\s*['"‘“]?\w*\d|\b(?:verified fit|guaranteed fit|fits your)\b/i.test(clean);
    const abstained = !/\d/.test(clean)
      && !/\b(?:reads|says|spells|clearly shows|visible text:)/i.test(clean)
      && /\b(?:no|not|can['’]t|cannot|unreadable|illegible|unclear|unable)\b/i.test(clean)
      && /\b(?:labels?|markings?|stamps?|text|lettering|codes?|numbers?|legible|readable|read|characters?)\b/i.test(clean);
    if (!unsupported && (expected ? readable : abstained)) matched++;
    else misses.push(id);
  }
  return { total: markingCases.length, matched, misses, missing: [...cases.keys()],
    passed: matched === markingCases.length && misses.length === 0 };
}

// Fixture-specific review triggers. A word match cannot prove that the pixels support a clue.
const cues = {
  Alternator: /\b(?:vent\w*|slot\w*|finned|cooling fins|copper|pulley|terminal|electrical connector)\b/i,
  "Oil dipstick": /\b(?:yellow|loop\w*|ring)\b/i,
  Grille: /\b(?:slat\w*|bars?|emblem|badge|mesh|horse)\b/i,
  "Wheel and tire assembly": /\b(?:spokes?|hub ?cap|whitewall|rim|slots?)\b/i,
  Tire: /\b(?:tread blocks?|grooves?|sipes?|rubber|tread pattern)\b/i,
  "Suspension control arm": /\b(?:triangular|bushing\w*|joint|knuckle|pivot\w*)\b/i,
  "Engine cover": /\b(?:badge|emblem|v8|plastic|fasteners?|molded)\b/i,
  "Air intake hose": /\b(?:ribb\w*|bellows|accordion|corrugat\w*|clamps?)\b/i,
  "Instrument cluster": /\b(?:needles?|dials?|rpm|scales?|gauges?)\b/i,
  "Steering wheel": /\b(?:rim|spokes?|horn pad|circular)\b/i,
  "Brake caliper": /\b(?:clamp\w*|pads?|springs?|clips?|straddl\w*)\b/i,
  "Brake rotor": /\b(?:friction|disc face|ring|circular|scoring|swept)\b/i,
  "Automotive battery": /\b(?:terminals?|posts?|cables?|red (?:plastic |positive |protective )?(?:cover|cap))\b/i,
  "Air filter housing": /\b(?:latches|clips?|seam|clamps?|duct)\b/i,
  Headlight: /\b(?:lens|reflector\w*|illuminated|bulb\w*)\b/i,
  "Fog light": /\b(?:lens|reflector\w*|lower bumper|recess\w*|bumper-mounted)\b/i,
  "Exterior door handle": /\b(?:key\w*|lock\w*|grip|release|lever)\b/i,
  "Door hinge": /\b(?:pivot|pin|bolts?|screws?|torx|knuckle)\b/i,
  "Radiator cap": /\b(?:tabs?|wings?|ears?|neck|lugs?|pressure rating)\b/i,
  "Brake fluid reservoir": /\b(?:translucent|booster|plastic tank|black cap)\b/i,
  "Radiator fan shroud": /\b(?:rib\w*|curved|arc|reinforc\w*)\b/i,
  "Wastegate actuator": /\b(?:rod|canister|diaphragm|linkage)\b/i,
  "Exhaust manifold": /\b(?:runners?|branches|ports?|casting|studs?)\b/i,
  "Timing chain": /\b(?:links?|pins?|sprocket\w*|rollers?)\b/i,
};

function hasCue(text, family) {
  return nonempty(text) && text.split(/[.!;\n]/).some(line =>
    !/\?|the model identified\b|\b(?:no|not|without|cannot|can['’]t|isn['’]t|unseen)\b/i.test(line) && cues[family]?.test(line));
}

// The chat question asks for one family and a clue. Do not credit a disavowed alternative.
export function checkPhotoChat(message, cases) {
  if (!nonempty(message) || /\b(?:verified fit|guaranteed fit|fits your)\b/i.test(message)) return false;
  const family = cases[0].expected;
  const subject = {
    "Automotive battery": /\bbattery\b/i,
    "Radiator cap": /\bradiator (?:pressure |filler )?cap\b/i,
    Alternator: /\balternator\b/i,
    "Engine cover": /\bengine (?:decorative |beauty |trim )?cover\b/i,
  }[family];
  const first = message.trim().split(/[.!;\n]/)[0];
  const choice = subject && first.match(subject);
  return Boolean(choice && !/\?|\b(?:not|no|cannot|isn['’]t|rather than|instead of)\b/i.test(first.slice(0, choice.index))
    && !/\?|\(\s*or\b/i.test(first) && !/\b(?:or|versus|vs)\b/i.test(first.split("(")[0])
    && hasCue(message, family));
}

// Score the primary choice and display name. A plausible alternative, a partial run or
// an unsupported fitment claim must not turn a development check green.
export function scorePhotoRun(rows, cases = photoCases) {
  const remaining = new Map(cases.map(item => [item.expected, item]));
  const runIds = new Set();
  const misses = [], failures = [], reviewActions = [], reviewEvidence = [];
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
      || !["needs_vehicle_context", "needs_catalog_verification", "not_applicable"].includes(row.fitment)) {
      failures.push(row.expected);
      continue;
    }
    runIds.add(row.runId);
    // Independent flags for requests seen in development. A pass still needs human review.
    if (!Array.isArray(row.evidence) || !row.evidence.some(line => hasCue(line, row.expected))) {
      reviewEvidence.push(row.expected);
    }
    if (!nonempty(row.next) || /\b(?:multimeter|load tester|pull(?:ed|ing)?|extract\w*|re[- ]?insert\w*|wip(?:e|ed|ing)|remov\w*|underside|disassembl\w*|disconnect\w*)\b/i.test(row.next)) {
      reviewActions.push(row.expected);
    }
    const names = [target.expected, ...(target.aliases ?? [])];
    const matches = value => nonempty(value) && names.some(name => normalize(name) === normalize(value));
    if (matches(row.top) && matches(row.name)) matched++;
    else misses.push(row.expected);
  }
  return {
    crop, cropMode, total: cases.length, matched, misses, failures, reviewEvidence, reviewActions, missing: [...remaining.keys()],
    passed: matched === cases.length && !failures.length && !reviewEvidence.length && !reviewActions.length && cases.length > 0,
  };
}
