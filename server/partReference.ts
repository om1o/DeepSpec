import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isVehicleFieldConfirmed } from "../src/lib/vehicleContext.js";
import { COMPARE_QUESTION } from "../src/lib/markingQuestion.js";
import type { SelectionInput, VehicleContext } from "../src/types/index.js";
import { mechanicalParts } from "./mechanicalParts.js";
import { vehicleParts } from "./vehicleParts.js";
import { bodyParts } from "./bodyParts.js";
import { cabinParts } from "./cabinParts.js";
import { electricalParts } from "./electricalParts.js";
import { powertrainDetails } from "./powertrainDetails.js";
import { undercarriageDetails } from "./undercarriageDetails.js";
import { vehicleDetails } from "./vehicleDetails.js";

const words = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const guides = new Map<string, typeof mechanicalParts[number]>();
const catalogs = [mechanicalParts, vehicleParts, bodyParts, cabinParts, electricalParts,
  powertrainDetails, undercarriageDetails, vehicleDetails];
for (const part of catalogs.flat()) {
  for (const name of [part.name, ...part.aliases]) guides.set(words(name), part);
}

export function referenceFor(name: string) {
  const key = words(name);
  const exact = guides.get(key);
  if (exact) return exact;
  const assembly = guides.get(key
    .replace(/^(?:front|rear|left|right) (?:(?:front|rear|left|right) )?/, "")
    .replace(/^(?:cv constant velocity|constant velocity cv) /, "cv "));
  if (assembly?.name === "CV axle" || assembly?.name === "Suspension strut") return assembly;
  // Strip position only from complete, unambiguous wheel-area names. Adding
  // "front wheel" as a phrase would swallow "wheel bearing" in a question.
  const match = /^(?:(?:front|rear) )?(?:left |right )?(?:(?:upper|lower) )?(control arm|ball joint|tie rod end|wheel bearing|wheel|tire|tyre)$/.exec(key);
  return match ? guides.get(match[1]) : undefined;
}

// Ambiguous labels can suggest a view without choosing a part or confirming a match.
const contextViews = new Map<string, string>();
const requests: [string[], string][] = [
  [["A/C compressor switch", "AC compressor switch", "Air conditioning compressor switch"],
    "Use an existing wider view showing the switch symbol and whether it sits among dashboard controls or on a fitting."],
  [["EV charging port release button", "charge port release button", "charging port release button"],
    "Use an existing photo showing the button symbol and whether it sits on the car or the cable handle."],
  [["Side air vent assembly", "side air vent"],
    "Show the surrounding panel so the dashboard or outside bodywork is visible."],
  [["Corner marker light", "corner turn signal light assembly"],
    "Show the light with the nearest vehicle corner and enough of the body to tell front from rear."],
  [["Trailer wiring connector", "trailer wiring connector housing", "trailer light plug"],
    "Use an existing photo showing the connector body, mounting point and cable entry, if visible."],
  [["Timing chain sprocket"],
    "Use an existing photo showing the chain path and where the wheel sits relative to the other sprockets."],
  [["Valve core"],
    "Use an existing wider photo showing the surrounding stem or fitting and where it sits."],
  [["Battery"],
    "Use an existing wider photo that includes the case and any visible voltage marking."],
  [["Clutch torsion spring", "Clutch damper spring", "Torsion spring"],
    "Use an existing photo that shows both ends of the spring and where it sits in the assembly."],
  [["Wheel and tire assembly", "wheel and tyre assembly"],
    "Show the wheel face, tire sidewall and valve together, with the feature you mean near the center."],
];
for (const [names, request] of requests) {
  for (const name of names) contextViews.set(words(name), request);
}

export function referencePhoto(name: string) {
  return referenceFor(name)?.photo ?? contextViews.get(words(name));
}

// Names are hypotheses to compare on demand. They never score or label a scan.
const comparisons = [
  ["Alternator", "A/C compressor", "Power steering pump"],
  ["Starter motor", "Starter solenoid"],
  ["Serpentine belt", "Timing belt", "Timing chain"],
  ["Belt tensioner", "Idler pulley", "Alternator pulley"],
  ["Engine cover", "Air filter housing", "Intake manifold"],
  ["Air intake hose", "Charge pipe", "Radiator hose"],
  ["Engine air filter", "Cabin air filter"],
  ["Radiator", "A/C condenser", "Intercooler"],
  ["Tire valve stem", "Tire valve core", "Tire valve cap"],
  ["Clutch disc", "Clutch pressure plate", "Flywheel"],
  ["Wheel", "Wheel cover", "Wheel center cap"],
  ["Wiper arm", "Wiper blade"],
  ["EV charge port", "EV charging connector", "EV charge adapter"],
  ["Charge port door", "Charge inlet cap"],
  ["Camshaft position sensor", "Crankshaft position sensor"],
  ["Mass air flow sensor", "Manifold absolute pressure sensor"],
  ["Headlight", "Fog light", "Turn signal light"],
  ["Oil filler cap", "Coolant reservoir cap", "Washer reservoir cap"],
  ["Headlight bulb", "Headlight ballast"],
  ["Wheel stud", "Wheel bolt", "Lug nut"],
  ["Wheel hub", "Wheel bearing"],
  ["Brake rotor", "Brake drum"],
  ["Air conditioning button", "Rear defogger switch"],
  ["Manual window crank", "Interior door handle"],
  ["Gear selector", "Gear shift knob"],
  ["Cabin air vent", "Speaker grille"],
  ["Engine oil dipstick", "Engine oil dipstick tube"],
  ["Coolant reservoir", "Windshield washer reservoir"],
  ["Ignition coil", "Spark plug", "Fuel injector"],
  ["Engine mount", "Transmission mount"],
  ["Suspension control arm", "Outer tie rod end", "Sway bar link"],
  ["Battery hold-down", "Battery terminal clamp"],
  ["Oxygen sensor", "Exhaust gas temperature sensor"],
  ["Grille", "Body emblem", "Front bumper cover"],
  ["Fan shroud", "Radiator fan"],
  ["Tail light", "Reverse light", "Stop lamp"],
  ["Electrical relay", "Relay socket"],
  ["CV axle", "CV joint", "CV boot"],
  ["Suspension strut", "Shock absorber", "Coil spring"],
  ["Brake pedal", "Accelerator pedal", "Clutch pedal"],
  ["Clutch fluid reservoir", "Brake fluid reservoir"],
  ["Camshaft sprocket", "Crankshaft timing sprocket", "Oil pump sprocket"],
];

// Match complete phrases only. Never treat a user-suggested family as an observation.
export function partHints(question: string, savedName = "") {
  const tokens = words(question).split(" ");
  const matches = new Set<typeof mechanicalParts[number]>();
  let contextView: string | undefined;
  for (let i = 0; i < tokens.length && matches.size < 3; i++) {
    for (let end = Math.min(tokens.length, i + 6); end > i; end--) {
      const key = tokens.slice(i, end).join(" ");
      const guide = guides.get(key);
      const view = contextViews.get(key);
      if (!guide && !view) continue;
      if (guide) matches.add(guide);
      else contextView ??= view;
      i = end - 1;
      break;
    }
  }
  const saved = referenceFor(savedName);
  if (saved && matches.size < 3) matches.add(saved);
  if (saved && question === COMPARE_QUESTION) {
    const family = comparisons.find(names => names.includes(saved.name));
    for (const name of family ?? []) {
      const candidate = referenceFor(name);
      if (candidate && matches.size < 3) matches.add(candidate);
    }
  }
  if (question === COMPARE_QUESTION) contextView ??= contextViews.get(words(savedName));
  if (!matches.size && !contextView && question !== COMPARE_QUESTION) return "";
  return [
    "Comparison guides only, not observations. Test each hypothesis against the target pixels. Ignore absent features and reject mismatches. Never use a guide to infer a number or fitment.",
    ...(question === COMPARE_QUESTION ? [
      "Check the selection first. Compare just one plausible lookalike. Point out a visible difference. If the decisive feature is hidden, say so and suggest one passive view. Do not assume that either name is correct.",
    ] : []),
    ...(contextView ? ["If the target is unclear: " + contextView] : []),
    ...Array.from(matches, (part) => part.name + ": " + part.cues.join(", ") + ". If unclear: " + part.photo),
  ].join("\n");
}

type VehicleIndex = Record<string, Record<string, number[]>>;
let vehicles: VehicleIndex | undefined;
let testVehicles: VehicleIndex | undefined;

function loadVehicleIndex(file: string): VehicleIndex {
  try {
    return JSON.parse(readFileSync(resolve(process.cwd(), "datasets/verified", file), "utf8"));
  } catch {
    // An absent optional index must not prevent a scan or follow-up.
    console.warn("EPA vehicle reference unavailable", file);
    return {};
  }
}

// Related labels can identify a question. Their specifications never become
// options for the selected vehicle.
const hybrid = /\b(?:hybrid|hev|phev)\b/;
const variantDetails = [
  ["door count", /\b[2-5]dr\b/],
  ["body style", /\b(?:coupe|roadster|convertible|cabriolet|sedan|wagon|hatchback|sportback|pickup)\b/],
  ["drivetrain", /\b(?:awd|fwd|rwd|4wd|2wd|quattro|xdrive)\b/],
  ["hybrid status", hybrid],
] as const;

function variantQuestion(index: VehicleIndex, key: string, options: string[]) {
  if (options.length > 1) return "";
  const prefix = key + " ";
  const related = Object.keys(index).filter(k => k.startsWith(prefix)
    && variantDetails.some(([, pattern]) => k.slice(prefix.length).search(pattern) === 0));
  if (related.length + options.length < 2) return "";
  const listedEngine = options[0]?.split(",")[0];
  const labels = related.map(k => k.slice(prefix.length)).join(" ");
  // A hybrid and its conventional sibling may use the same displacement.
  if (listedEngine && !hybrid.test(labels)
    && related.every(k => Object.keys(index[k]).every(o => o.split(",")[0] === listedEngine))) return "";
  const details = variantDetails.filter(([, pattern]) => pattern.test(labels)).map(([name]) => name);
  const gap = listedEngine ? "This listing alone cannot distinguish the trims." : "There is no exact model entry.";
  return `US EPA reference for the first original only. ${gap} If needed, ask for missing variant details (${details.join(", ")} or exact trim). Never infer engine, part identity or fitment from related names or override confirmed information.`;
}

export function vehicleOptions(context?: VehicleContext) {
  return vehicleReference(context).text;
}

export function vehicleReference(context?: VehicleContext): { text: string; kind: SelectionInput["epa"] } {
  const keys = ["year", "make", "model"] as const;
  if (!context || !keys.every((key) => isVehicleFieldConfirmed(context, key))) return { text: "", kind: "none" };
  const [year, make, model] = keys.map((field) => context[field]!.toLowerCase().trim().replace(/\s+/g, " "));
  const key = [year, make, model].join("|");
  vehicles ??= loadVehicleIndex("epa-vehicles.json");
  const useTests = !vehicles[key] && /^202[567]\|/.test(key);
  const index = useTests ? (testVehicles ??= loadVehicleIndex("epa-test-vehicles.json")) : vehicles;
  const options = Object.keys(index[key] ?? {});
  // A spelling like F-150 can suggest a question for F150, never a specification.
  const compact = model.replace(/([a-z])-(?=\d)/g, "$1");
  const question = variantQuestion(index, key, options)
    || (useTests && !options.length ? variantQuestion(vehicles, key, options) : "")
    || (!options.length && compact !== model ? variantQuestion(index, [year, make, compact].join("|"), []) : "");
  if (question) return { text: question, kind: "question" };
  if (!options.length) return { text: "", kind: "none" };
  const text = [
    useTests
      ? "US EPA test configurations for the confirmed year, make and model (2025–2027 Test Car Lists, incomplete). Test fuel and transmission may differ from retail specifications. Never infer drivetrain, actual engine, part identity or fitment from a test. Consider only the first original. Ask for confirmation if variants matter. Never override visible or confirmed details."
      : "US EPA vehicle options for the supplied year, make and model (June 2024 snapshot, incomplete). These are possibilities only for the first original, never evidence of fitment or the actual engine. If variants matter, ask for confirmation. Never override the photo or confirmed details.",
    options.length <= 6 ? options.join("\n") : "Multiple configurations. Confirm the engine and drivetrain before narrowing.",
  ].join("\n");
  return { text, kind: options.length > 6 ? "question" : useTests ? "tests" : "options" };
}
