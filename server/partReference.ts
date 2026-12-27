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

export function vehicleOptions(context?: VehicleContext) {
  const keys = ["year", "make", "model"] as const;
  if (!context || !keys.every((key) => isVehicleFieldConfirmed(context, key))) return "";
  if (!vehicles) {
    try {
      vehicles = JSON.parse(readFileSync(resolve(process.cwd(), "datasets/verified/epa-vehicles.json"), "utf8"));
    } catch {
      // Scan and chat still work when the optional index is absent.
      vehicles = {};
      console.warn("EPA vehicle reference unavailable");
    }
  }
  const key = keys.map((field) => context[field]!.toLowerCase().trim().replace(/\s+/g, " ")).join("|");
  const options = Object.keys(vehicles?.[key] ?? {});
  if (!options.length) return "";
  return [
    "US EPA vehicle options for the supplied year, make and model (June 2024 snapshot, incomplete). These are possibilities only for the first original, never evidence of fitment or the actual engine. If variants matter, ask for confirmation. Never override the photo or confirmed details.",
    options.length <= 6 ? options.join("\n") : "Multiple configurations. Confirm the engine and drivetrain before narrowing.",
  ].join("\n");
}
