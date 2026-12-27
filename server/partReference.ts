import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isVehicleFieldConfirmed } from "../src/lib/vehicleContext.js";
import type { VehicleContext } from "../src/types/index.js";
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
  // Strip position only from complete, unambiguous wheel-area names. Adding
  // "front wheel" as a phrase would swallow "wheel bearing" in a question.
  const match = /^(?:(?:front|rear) )?(?:left |right )?(?:(?:upper|lower) )?(control arm|ball joint|tie rod end|wheel bearing|wheel|tire|tyre)$/.exec(key);
  return match ? guides.get(match[1]) : undefined;
}

// Match complete phrases only. Never treat a user-suggested family as an observation.
export function partHints(question: string, savedName = "") {
  const tokens = words(question).split(" ");
  const matches = new Set<typeof mechanicalParts[number]>();
  for (let i = 0; i < tokens.length && matches.size < 3; i++) {
    for (let end = Math.min(tokens.length, i + 6); end > i; end--) {
      const guide = guides.get(tokens.slice(i, end).join(" "));
      if (!guide) continue;
      matches.add(guide);
      i = end - 1;
      break;
    }
  }
  const saved = referenceFor(savedName);
  if (saved && matches.size < 3) matches.add(saved);
  if (!matches.size) return "";
  return [
    "Comparison guides only, not observations. Test each hypothesis against the target pixels. Ignore absent features and reject mismatches. Never use a guide to infer a number or fitment.",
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

export function vehicleOptions(context?: VehicleContext) {
  const keys = ["year", "make", "model"] as const;
  if (!context || !keys.every((key) => isVehicleFieldConfirmed(context, key))) return "";
  const key = keys.map((field) => context[field]!.toLowerCase().trim().replace(/\s+/g, " ")).join("|");
  vehicles ??= loadVehicleIndex("epa-vehicles.json");
  const useTests = !vehicles[key] && /^202[567]\|/.test(key);
  if (useTests) testVehicles ??= loadVehicleIndex("epa-test-vehicles.json");
  const options = Object.keys((useTests ? testVehicles : vehicles)?.[key] ?? {});
  if (!options.length) return "";
  return [
    useTests
      ? "US EPA test configurations for the confirmed year, make and model (2025–2027 Test Car Lists, incomplete). Test fuel and transmission may differ from retail specifications. Never infer drivetrain, actual engine, part identity or fitment from a test. Consider only the first original. Ask for confirmation if variants matter. Never override visible or confirmed details."
      : "US EPA vehicle options for the supplied year, make and model (June 2024 snapshot, incomplete). These are possibilities only for the first original, never evidence of fitment or the actual engine. If variants matter, ask for confirmation. Never override the photo or confirmed details.",
    options.length <= 6 ? options.join("\n") : "Multiple configurations. Confirm the engine and drivetrain before narrowing.",
  ].join("\n");
}
