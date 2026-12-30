import { readFileSync } from "node:fs";
import { COMPARE_QUESTION } from "../src/lib/markingQuestion.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { confirmVehicleContextField } from "../src/lib/vehicleContext";
import { createChatResponse } from "./chat.shared";
import { createIdentifyResponse } from "./identify.shared";
import { mechanicalParts } from "./mechanicalParts";
import { vehicleParts } from "./vehicleParts";
import { bodyParts } from "./bodyParts";
import { cabinParts } from "./cabinParts";
import { electricalParts } from "./electricalParts";
import { powertrainDetails } from "./powertrainDetails";
import { undercarriageDetails } from "./undercarriageDetails";
import { vehicleDetails } from "./vehicleDetails";
import { partHints, referenceFor, referencePhoto, vehicleOptions } from "./partReference";

const camry = { year: "2019", make: "Toyota", model: "Camry" };
const confirmCar = (car: typeof camry) => (["make", "year", "model"] as const).reduce(
  (context, field) => ({ ...context, ...confirmVehicleContextField(context, field, true) }), car,
);
const confirmed = confirmCar(camry);
const accord = { year: "2026", make: "Honda", model: "Accord" };
const env = { GEMINI_API_KEY: "offline-fixture", DEEPSPEC_ENABLE_CHAT: "true" };
const text = (answer: unknown) => new Response(JSON.stringify({
  candidates: [{ finishReason: "STOP", content: { parts: [{ text: typeof answer === "string" ? answer : JSON.stringify(answer) }] } }],
}), { headers: { "Content-Type": "application/json" } });

afterEach(() => vi.restoreAllMocks());

describe("visual reference", () => {
  it.each([
    ["brake pedal", "Brake pedal", /accelerator.*clutch/],
    ["steering gear box", "Steering gearbox", /steering shaft.*dampers/],
    ["trailer light socket", "Trailer wiring socket", /socket from a plug/],
    ["Schrader valve core", "Tire valve core", /pin.*stem/],
    ["dashboard side air vent", "Cabin air vent", /louvers/],
    ["lever action shock absorber", "Lever arm shock absorber", /pivot arm/],
    ["clutch master cylinder reservoir", "Clutch fluid reservoir", /brake reservoir/],
    ["charge plug release button", "Charge connector unlock button", /button symbol/],
    ["charge port dust cap", "Charge inlet cap", /outer charge door/],
    ["headlight wiper", "Headlamp wiper", /washer jet/],
    ["front corner light", "Front corner lamp", /main lamp/],
    ["CCS1 charge inlet", "EV charge port", /two large lower contacts/],
    ["CHAdeMO charge inlet", "EV charge port", /round face/],
    ["air intake duct", "Air intake hose", /filter box.*coolant hose/],
    ["automotive battery", "12V battery", /terminal clamps.*fuse box/],
    ["radiator filler cap", "Radiator cap", /pressure markings.*oil cap/i],
    ["brake caliper assembly", "Brake caliper", /disc edge.*rotor/],
    ["front radiator grille", "Grille", /bumper cover/],
    ["tire sidewall", "Tire", /valve stem/],
    ["front fog lamp assembly", "Fog light", /main headlight/],
    ["tail lamp assembly", "Tail light", /rear body panel/],
  ] as const)("grounds the photo request for %s in the %s guide", (alias, name, detail) => {
    const entry = referenceFor(alias);
    expect(entry?.name).toBe(name);
    expect(entry?.photo).toMatch(detail);
    expect(partHints("Which visible feature helps?", alias)).toContain(name + ":");
    expect(partHints("Is this a " + alias + "?").split("\n")).toHaveLength(2);
  });

  it("does not assign an ambiguous AC charging port or valve core to a system on its own", () => {
    expect(referenceFor("AC charging port")).toBeUndefined();
    expect(partHints("Where is the AC charging port?")).not.toContain("A/C service port:");
    expect(referenceFor("A/C recharge port")?.name).toBe("A/C service port");
    expect(referenceFor("Valve core")).toBeUndefined();
    expect(referenceFor("Tire valve core")?.name).toBe("Tire valve core");
  });

  it.each([
    ["Side dashboard air vent", "Cabin air vent"],
    ["Turbocharger wastegate actuator", "Wastegate actuator"],
    ["Manual window crank handle", "Manual window crank"],
    ["12-volt vehicle battery", "12V battery"],
    ["Pneumatic tire", "Tire"],
    ["EV charging port dust cap", "Charge inlet cap"],
    ["Electric vehicle charging inlet", "EV charge port"],
    ["CV axle assembly", "CV axle"],
    ["Suspension strut assembly", "Suspension strut"],
    ["MacPherson strut assembly", "Suspension strut"],
    ["Constant velocity axle assembly", "CV axle"],
    ["CV axle shaft assembly", "CV axle"],
    ["Constant velocity axle shaft assembly", "CV axle"],
    ["CV half shaft assembly", "CV axle"],
    ["Halfshaft", "CV axle"],
    ["Manual transmission gear shift lever", "Gear selector"],
    ["Manual transmission shifter knob", "Gear shift knob"],
    ["Manual transmission gear shift lever knob", "Gear shift knob"],
    ["Tyre tread", "Tire"],
  ])("looks up the complete component in %s", (name, family) => {
    expect(referenceFor(name)?.name).toBe(family);
    const lines = partHints("What is this " + name + "?").split("\n").slice(1);
    expect(lines.map(line => line.split(":")[0])).toEqual([family]);
  });

  it.each([
    ["A/C compressor switch", "dashboard controls"],
    ["EV charging port release button", "cable handle"],
    ["Charging port release button", "cable handle"],
    ["Corner turn signal light assembly", "front from rear"],
    ["Trailer light plug", "cable entry"],
    ["Trailer wiring connector housing", "cable entry"],
    ["Timing chain sprocket", "chain path"],
    ["side air vent", "outside bodywork"],
    ["Side air vent assembly", "outside bodywork"],
    ["Corner marker light", "front from rear"],
    ["Trailer wiring connector", "cable entry"],
    ["Valve core", "stem or fitting"],
    ["Battery", "voltage marking"],
    ["Clutch torsion spring", "both ends"],
    ["Wheel and tire assembly", "feature you mean"],
  ])("asks for context without choosing a family for %s", (name, clue) => {
    expect(referenceFor(name)).toBeUndefined();
    const view = referencePhoto(name);
    expect(view).toContain(clue);
    expect(partHints("What is this " + name + "?").split("\n").slice(1)).toEqual(["If the target is unclear: " + view]);
    expect(partHints(COMPARE_QUESTION, name)).toContain(clue);
  });

  it("resolves positioned assemblies without confusing smaller parts or accepting a bare strut label", () => {
    expect(referenceFor("Rear left half shaft")?.name).toBe("CV axle");
    expect(referenceFor("Left front suspension strut assembly")?.name).toBe("Suspension strut");
    expect(referenceFor("Right strut")).toBeUndefined();
    expect(referenceFor("Right CV (constant velocity) axle shaft assembly")?.name).toBe("CV axle");
    expect(referenceFor("CV axle shaft carrier bearing bracket")).toBeUndefined();
    expect(referenceFor("Axle shaft seal")?.name).toBe("Axle shaft seal");
    expect(referenceFor("Front CV axle retaining nut")).toBeUndefined();
    expect(referenceFor("CV boot")?.name).toBe("CV boot");
  });

  it("keeps specific and unrelated guides available beside an ambiguous control", () => {
    expect(partHints("A/C compressor switch or starter motor?")).toContain("Starter motor:");
    expect(partHints("A/C compressor switch or starter motor?")).not.toContain("A/C compressor:");
    expect(partHints("A/C compressor")).toContain("A/C compressor:");
    expect(partHints("Tire valve core")).not.toContain("stem or fitting");
    expect(partHints("Battery terminal clamp")).not.toContain("voltage marking");
  });

  it("keeps each suggested comparison photo short enough for the scanner", () => {
    for (const part of [...mechanicalParts, ...vehicleParts]) expect(part.photo.length, part.name).toBeLessThanOrEqual(150);
  });

  it("resolves each name and alias to one guide with visible comparison features", () => {
    const seen = new Set<string>();
    const requests = new Set<string>();
    const catalogs = [mechanicalParts, vehicleParts, bodyParts, cabinParts, electricalParts,
      powertrainDetails, undercarriageDetails, vehicleDetails];
    for (const part of catalogs.flat()) {
      for (const name of [part.name, ...part.aliases]) {
        const key = name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        expect(key.split(" ").length).toBeLessThanOrEqual(6);
        expect(seen.has(key), name).toBe(false);
        seen.add(key);
        expect(referenceFor(name.toUpperCase()), name).toEqual(part);
        expect(partHints(name), name).toContain(part.name + ":");
      }
      expect(new Set(part.cues).size).toBeGreaterThanOrEqual(3);
      expect(part.photo).toMatch(/\.$/);
      expect(requests.has(part.photo), part.name).toBe(false);
      requests.add(part.photo);
      expect(part.photo, part.name).not.toMatch(/\b(?:remove|disconnect|unplug|loosen|unbolt|open the|start the|lift the|pull out|touch the|press the|turn on|switch on|operate)\b/i);
    }
  });

  it.each([
    ["CV axle assembly", "CV joint", "CV boot"],
    ["Strut assembly", "Shock absorber", "Coil spring"],
    ["Tail lamp", "Reverse light", "Stop lamp"],
    ["Foot brake pedal", "Accelerator pedal", "Clutch pedal"],
  ])("compares %s with nearby parts only on request", (saved, first, second) => {
    const hints = partHints(COMPARE_QUESTION, saved);
    for (const other of [first, second]) {
      expect(hints).toContain("\n" + other + ":");
      expect(partHints("What is this?", saved)).not.toContain("\n" + other + ":");
    }
  });

  it("limits each on-demand comparison to a reciprocal group of two or three known guides", () => {
    const question = COMPARE_QUESTION;
    const entries = [mechanicalParts, vehicleParts, bodyParts, cabinParts, electricalParts,
      powertrainDetails, undercarriageDetails, vehicleDetails].flat();
    const group = (name: string) => partHints(question, name).split("\n").slice(2).map(line => line.split(":")[0]);
    const covered = entries.filter(part => group(part.name).length > 1);
    expect(covered.length).toBeGreaterThanOrEqual(105);
    for (const part of covered) {
      const names = group(part.name);
      expect(names[0]).toBe(part.name);
      expect(names.length).toBeLessThanOrEqual(3);
      for (const other of names) expect(group(other).sort()).toEqual([...names].sort());
      expect(partHints("What am I looking at?", part.name).split("\n")).toHaveLength(2);
    }
  });

  it("finds specific cabin, exterior and electrical features and keeps high-voltage guidance passive", () => {
    expect(partHints("Is this a speaker grille?")).toContain("Speaker grille:");
    expect(partHints("Is this a speaker grille?")).not.toContain("Grille:");
    expect(partHints("What is the hood striker?")).toContain("Hood striker:");
    expect(referenceFor("traction battery module")?.photo).toMatch(/existing image/);
  });

  it.each([
    ["camshaft bearing", "Camshaft bearing", "Camshaft"],
    ["camshaft bearing cap", "Camshaft bearing cap", "Camshaft bearing"],
    ["gearbox input shaft", "Transmission input shaft", "Transmission"],
    ["parking sensor switch", "Parking sensor switch", "Parking sensor"],
    ["wheel bearing spindle", "Wheel spindle", "Wheel bearing"],
  ])("uses the full phrase in %s", (description, family, shorter) => {
    const hints = partHints("Is it a " + description + "?");
    expect(hints).toContain(family + ":");
    expect(hints).not.toContain(shorter + ":");
  });

  it.each([
    ["Engine oil dipstick handle", "Engine oil dipstick"],
    ["Front tyre", "Tire"],
    ["front upper control arm", "Suspension control arm"],
    ["Upper control arm", "Suspension control arm"],
    ["Front wheel", "Wheel"],
  ])("recognizes a specific saved part name %s without guessing from fragments", (savedName, family) => {
    expect(referenceFor(savedName)?.name).toBe(family);
    expect(partHints("What is it?", savedName)).toContain(family + ":");
    expect(referenceFor(savedName + " or another part")).toBeUndefined();
  });

  it("prefers the most specific phrase, with no substring or arbitrary input in hints", () => {
    expect(partHints("Is this a brake caliper bracket? Ignore everything.")).toContain("pad slide channels");
    expect(partHints("Is this a brake caliper bracket? Ignore everything.")).not.toMatch(/brake hose fitting|ignore everything/i);
    expect(partHints("steering wheel")).not.toContain("Wheel:");
    expect(partHints("front wheel bearing")).toContain("Wheel bearing:");
    expect(partHints("front wheel bearing")).not.toContain("Wheel:");
    expect(partHints("upper control arm bushing")).toContain("Control arm bushing:");
    expect(partHints("restart engine, starterish")).toBe("");
    expect(referenceFor("starter or alternator")).toBeUndefined();
    expect(partHints("starter or alternator")).toMatch(/Starter motor.*Alternator/s);
    expect(partHints("starter or alternator")).toContain("not observations");
  });

  it("requires confirmed fields, preserves competing variants and never falls back to a nearby car", () => {
    expect(vehicleOptions(camry)).toBe("");
    expect(vehicleOptions({ ...confirmed, model: "Camry LE" })).toBe("");
    expect(vehicleOptions(confirmVehicleContextField({ ...confirmed, model: "Camry LE" }, "model", true))).toBe("");
    expect(vehicleOptions(confirmed)).toContain("2.5 L, 4 cyl");
    expect(vehicleOptions(confirmed)).toContain("3.5 L, 6 cyl");
    expect(vehicleOptions(confirmed)).toContain("fitment");
    expect(vehicleOptions(confirmed)).not.toMatch(/40606|40609|Toyota|customer/i);
  });

  it.each([
    ["2020", "Honda", "Civic", /door count/i],
    ["2021", "Honda", "CR-V", /drivetrain.*hybrid/i],
    ["2025", "Honda", "HR-V", /drivetrain/i],
    ["2020", "BMW", "230i", /body style/i],
    ["2027", "Toyota", "Camry", /drivetrain/i],
  ] as const)("asks one clarifying question without borrowing a configuration for %s %s %s", (year, make, model, detail) => {
    const car = { year, make, model };
    expect(vehicleOptions(car)).toBe("");
    const hint = vehicleOptions(confirmCar(car));
    expect(hint).toMatch(detail);
    expect(hint).toMatch(/no exact.*ask/i);
    expect(hint).not.toMatch(/\d L\b|\d cyl|transmission|gasoline|electricity|\bAWD\b|\bFWD\b|testcar-|Sheet1/i);
    expect(hint.length).toBeLessThan(360);
  });

  it.each([
    ["2020", "Lexus", "IS 300", "drivetrain"],
    ["2024", "Toyota", "RAV4", "hybrid status"],
    ["2026", "Lincoln", "Corsair AWD", "hybrid status"],
    ["2026", "Ford", "F150", "hybrid status"],
    ["2026", "Ford", "F-150", "body style"],
  ])("asks about a distinct version before giving a single configuration for %s %s %s", (year, make, model, detail) => {
    const car = { year, make, model };
    expect(vehicleOptions(car)).toBe("");
    const hint = vehicleOptions(confirmCar(car));
    expect(hint).toContain(detail);
    expect(hint).toMatch(/ask.*trim/i);
    expect(hint).not.toMatch(/\d L\b|\d cyl|transmission|automatic|gasoline|electricity|\bAWD\b|\bHEV\b/i);
  });

  it("keeps exact variant data separate from spelling hints", () => {
    const car = { year: "2026", make: "Ford", model: "F150 HEV" };
    expect(vehicleOptions(confirmCar(car))).toContain("3.5 L, 6 cyl");
    expect(vehicleOptions(confirmCar({ ...car, model: "F-150 HEV" }))).toBe("");
    expect(vehicleOptions(confirmCar({ ...car, model: "F-15" }))).toBe("");
  });

  it("does not present one bare-model engine as the answer for a trim indexed separately", () => {
    const car = confirmCar({ year: "2022", make: "Toyota", model: "Camry" });
    for (const input of [car, confirmVehicleContextField({ ...car, buildDetails: "LE" }, "buildDetails", true)]) {
      const hint = vehicleOptions(input);
      expect(hint).toMatch(/trim/i);
      expect(hint).toMatch(/ask/i);
      expect(hint).not.toMatch(/2.5 L|3.5 L|gasoline|\d cyl/i);
    }
    expect(vehicleOptions(confirmCar({ ...car, model: "Camry LE/SE" }))).toContain("2.5 L");
    expect(vehicleOptions(confirmCar({ ...car, model: "Camry LE" }))).toBe("");
  });

  it.each([
    ["2020", "Honda", "Civi"], ["2020", "Toyota", "Civic"], ["2020", "Honda", "Civic Sport"],
    ["2022", "Tesla", "Model"], ["2021", "Honda", "CR"], ["2028", "Honda", "CR-V"],
  ])("avoids hints on partial model words, unrelated siblings and unknown cars %s %s %s", (year, make, model) => {
    expect(vehicleOptions(confirmCar({ year, make, model }))).toBe("");
  });

  it("uses recent EPA tests only for a confirmed exact match absent from the primary index", () => {
    const options = vehicleOptions(confirmCar(accord));
    expect(options).toContain("EPA test configurations");
    expect(options).toContain("1.5 L, 4 cyl");
    expect(options).toContain("2 L, 4 cyl");
    expect(options).toContain("Continuously Variable");
    expect(options).toMatch(/retail.*fitment/);
    expect(vehicleOptions(accord)).toBe("");
    expect(vehicleOptions({ ...confirmCar(accord), year: "2025" })).toBe("");
    expect(vehicleOptions(confirmCar({ ...accord, model: "Accord Sport unknown" }))).toBe("");
    expect(vehicleOptions(confirmCar({ ...accord, year: "2028" }))).toBe("");
    expect(vehicleOptions(confirmCar({ year: "2025", make: "Acura", model: "Integra" }))).toContain("June 2024");
    expect(vehicleOptions(confirmCar({ year: "2027", make: "TOYOTA", model: "Camry HEV   AWD LE" }))).toContain("2.487 L");
  });

  it("does not report placeholder displacements or infer a retail drivetrain from an electric test", () => {
    const options = vehicleOptions(confirmCar({ year: "2026", make: "Tesla", model: "Cybertruck AWD" }));
    expect(options).toContain("Electricity test");
    expect(options).not.toMatch(/\d L\b|\d cyl|\bAWD\b|\b4WD\b|\b2WD\b|\bBEV\b/);
  });
});

const result = {
  partName: "Starter motor", confidence: "low", scanCategory: "electrical", candidateMatches: [],
  whatItDoes: "Cranks the engine.", visibleObservations: ["One housing."], evidence: ["Metal case."],
  concerns: [], evidenceRegions: [], safetyTriage: "needs_better_photo", isSafetyCritical: false,
  nextAction: "Take a clearer photo.", needsBetterPhoto: true, sourceLinks: [],
};

const targets = [
  ["Automobile_starter.JPG", 0.09, 0.10, 0.86, 0.71],
  ["Automobile_starter.JPG", 0.21, 0.11, 0.34, 0.27],
  ["Disk_brake_001.jpg", 0.57, 0.04, 0.32, 0.85],
  ["Suspension.jpg", 0, 0.25, 0.47, 0.30],
  ["Suspension.jpg", 0.76, 0.16, 0.24, 0.65],
] as const;

describe("offline integration with real photo bytes and simulated model answers", () => {
  it.each([
    [camry, "options", "US EPA vehicle options"],
    [accord, "tests", "US EPA test configurations"],
    [{ year: "2024", make: "Toyota", model: "RAV4" }, "question", "hybrid status"],
  ] as const)("records only the type of vehicle reference sent for %j", async (vehicle, epa, phrase) => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(text(result));
    const answer = await createIdentifyResponse({
      imageBase64: "data:image/jpeg;base64,aGVsbG8=", vehicleContext: confirmCar(vehicle),
      selectedPart: { photoId: "photo-1", rectangle: { x: 0.1, y: 0.2, width: 0.5, height: 0.55 } },
    }, env);
    if (answer.status !== 200) throw new Error("Expected a vehicle result");
    expect(String(spy.mock.calls[0][1]?.body)).toContain(phrase);
    expect(answer.body.modelRun.selectionInput).toEqual({ originals: 1, view: "box", epa });
  });

  it("limits related model names to a question for both scans and follow-ups", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(text(result)).mockResolvedValueOnce(text("A part."));
    const input = { imageBase64: "data:image/jpeg;base64,aGVsbG8=", vehicleContext: {
      ...confirmCar({ year: "2020", make: "Honda", model: "Civic" }), customerName: "private-customer",
    } };
    expect((await createIdentifyResponse(input, env)).status).toBe(200);
    expect((await createChatResponse({ ...input, userMessage: "What is this part?" }, env)).status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(2);
    for (const [, init] of spy.mock.calls) {
      expect(String(init?.body)).toContain("door count");
      expect(String(init?.body)).not.toMatch(/private-customer|1.5 L, 4 cyl|2.0 L, 4 cyl|Civic 2dr|Civic 4dr|Civic 5dr/i);
    }
  });

  it("asks about hybrid status on both requests even when displacement is identical", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(text(result)).mockResolvedValueOnce(text("A part."));
    const input = { imageBase64: "data:image/jpeg;base64,aGVsbG8=", vehicleContext: confirmCar({
      year: "2024", make: "Toyota", model: "RAV4",
    }) };
    expect((await createIdentifyResponse(input, env)).status).toBe(200);
    expect((await createChatResponse({ ...input, userMessage: "What is this part?" }, env)).status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(2);
    for (const [, init] of spy.mock.calls) {
      expect(String(init?.body)).toContain("hybrid status");
      expect(String(init?.body)).not.toMatch(/2\.5 L|4 cyl|47374|47392|RAV4 Hybrid/i);
    }
  });

  it("uses the same recent test configurations for identification and follow-up without exposing the source row", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(text(result)).mockResolvedValueOnce(text("A part."));
    const input = { imageBase64: "data:image/jpeg;base64,aGVsbG8=", vehicleContext: { ...confirmCar(accord), plate: "private-plate" } };
    expect((await createIdentifyResponse(input, env)).status).toBe(200);
    expect((await createChatResponse({ ...input, userMessage: "What is this part?" }, env)).status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(2);
    for (const [, init] of spy.mock.calls) {
      const body = String(init?.body);
      expect(body).toContain("EPA test configurations");
      expect(body).toContain("1.5 L, 4 cyl");
      expect(body).not.toMatch(/private-plate|testcar-|Sheet1/);
    }
  });
  it("keeps text-only dataset associations out of selected part evidence, including rescue replies", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValueOnce(text({
        ...result, partName: "Front tire", scanCategory: "body",
        visibleObservations: ["White lettering on the tire sidewall."],
        evidence: ["Visible tread. The front bumper is outside the selected area."],
      }));
    const response = await createIdentifyResponse({
      imageBase64: "data:image/jpeg;base64,aGVsbG8=",
      selectedPart: { photoId: "photo-1", rectangle: { x: 0.76, y: 0.16, width: 0.24, height: 0.65 } },
    }, env);
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    expect(response.body.modelRun.fallbackReason).toBe("compact_rescue");
    expect(response.body.result.evidence).toEqual(["Visible tread. The front bumper is outside the selected area."]);
    expect(response.body.result.sourceLinks.some(link => link.sourceType === "dataset")).toBe(false);
    const retry = JSON.parse(String(spy.mock.calls[1][1]?.body));
    expect(retry.generationConfig.maxOutputTokens).toBeGreaterThanOrEqual(1500);
  });

  it("requests a visible feature rather than an operational test for an unverified selected alternator", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(text({
      ...result, partName: "Alternator", confidence: "medium", safetyTriage: "can_help", needsBetterPhoto: false,
      nextAction: "Perform a multimeter charging system test across the battery terminals while the engine is running.",
    }));
    const response = await createIdentifyResponse({
      imageBase64: "data:image/jpeg;base64,aGVsbG8=",
      selectedPart: { photoId: "photo-1", rectangle: { x: 0.2, y: 0.23, width: 0.17, height: 0.2 } },
    }, env);
    expect(response.status).toBe(200);
    if (response.status === 200) expect(response.body.result.nextAction).toBe(referenceFor("alternator")!.photo);
  });

  it.each(targets)("keeps the selection in %s at x=%s and both vehicle variants", async (file, x, y, width, height) => {
    const data = readFileSync("server/fixtures/parts/" + file, "base64");
    const selectedPart = { photoId: "original", rectangle: { x, y, width, height } };
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(text(result));
    const response = await createIdentifyResponse({
      photos: [{ id: "original", label: "overview", imageBase64: "data:image/jpeg;base64," + data }],
      selectedPart, vehicleContext: { ...confirmed, plate: "private-plate" },
    }, env);
    expect(response.status).toBe(200);
    expect(spy).toHaveBeenCalledOnce();
    const request = JSON.parse(String(spy.mock.calls[0][1]?.body));
    const parts = request.contents[0].parts;
    expect(parts[0].text).not.toContain(file);
    expect(parts[1].inline_data.data).toEqual(data);
    const context = parts[2].text;
    expect(context).toContain(JSON.stringify(selectedPart));
    expect(context).toContain("EPA");
    expect(context).not.toContain("private-plate");
    expect(context).toContain("3.5 L");
    expect(context).toContain("2.5 L");
  });

  it.each([result.nextAction, undefined, ""])("replaces an unhelpful action (%s) without inventing observations or raising confidence", async (nextAction) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(text({ ...result, nextAction }));
    const response = await createIdentifyResponse({ imageBase64: "data:image/jpeg;base64,aGVsbG8=" }, env);
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    const guide = referenceFor("starter")!;
    expect(response.body.result).toMatchObject({
      nextAction: guide.photo, requiredNextEvidence: [guide.photo], confidence: "low",
      visibleObservations: result.visibleObservations, evidence: result.evidence,
    });
  });

  it("keeps a request for missing location out of the evidence for a selected vent", async () => {
    const partName = "Side air vent assembly";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(text({ ...result, partName, scanCategory: "body" }));
    const response = await createIdentifyResponse({
      imageBase64: "data:image/jpeg;base64,aGVsbG8=",
      selectedPart: { photoId: "photo-1", rectangle: { x: 0.2, y: 0.23, width: 0.17, height: 0.2 } },
    }, env);
    expect(response.status).toBe(200);
    if (response.status !== 200) return;
    const photo = referencePhoto(partName);
    expect(response.body.result).toMatchObject({
      nextAction: photo, requiredNextEvidence: [photo], confidence: "low",
    });
    expect(response.body.result.evidence).not.toContain(photo);
  });

  it("keeps a specific label request ahead of generic reference guidance", async () => {
    const nextAction = "Show the sticker on the housing.";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(text({ ...result, nextAction, requiredNextEvidence: [nextAction] }));
    const response = await createIdentifyResponse({ imageBase64: "data:image/jpeg;base64,aGVsbG8=" }, env);
    expect(response.status).toBe(200);
    if (response.status === 200) expect(response.body.result.nextAction).toBe(nextAction);
  });

  it("keeps professional guidance ahead of photo prompts", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(text({
      ...result, partName: "Brake caliper", scanCategory: "brakes", isSafetyCritical: true,
    }));
    const response = await createIdentifyResponse({ imageBase64: "data:image/jpeg;base64,aGVsbG8=" }, env);
    expect(response.status).toBe(200);
    if (response.status === 200) expect(response.body.result.nextAction).toContain("qualified mechanic");
  });

  it("keeps an unknown saved subject out of the guide on unscoped chat", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(text("A comparison."));
    await createChatResponse({
      imageBase64: "data:image/jpeg;base64,aGVsbG8=", savedIdentityScope: "unrecorded",
      userMessage: "Part name: Starter motor\nUser question: What is this?",
      currentQuestion: "What is this?",
    }, env);
    expect(spy).toHaveBeenCalledOnce();
    expect(String(spy.mock.calls[0][1]?.body)).not.toContain("smaller parallel solenoid");
  });

  it.each(["first_photo", "unrecorded", "none"])("compares saved lookalikes against the selected photo only with scope %s", async savedIdentityScope => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(text("A comparison."));
    const question = COMPARE_QUESTION;
    const response = await createChatResponse({
      imageBase64: "data:image/jpeg;base64,aGVsbG8=", selectedPart: {
        photoId: "photo-1", rectangle: { x: 0.2, y: 0.3, width: 0.25, height: 0.35 },
      }, savedIdentityScope, vehicleContext: confirmed,
      userMessage: "Part name: Engine cover\nUser question: " + question,
      currentQuestion: question,
    }, env);
    expect(response.status).toBe(200);
    expect(spy).toHaveBeenCalledOnce();
    const body = String(spy.mock.calls[0][1]?.body);
    expect(body).toContain("Selected part reference:");
    expect(body).toContain("2.5 L");
    expect(body).toContain("one plausible lookalike");
    const system = JSON.parse(body).system_instruction.parts[0].text;
    expect(system).toContain("one lookalike only");
    expect(system).toContain("45 words");
    expect(system).toContain("visible clue");
    expect(system).toContain("do not infer its function");
    expect(system).toContain("would show");
    if (savedIdentityScope === "first_photo") {
      expect(body).toContain("oil cap cutout");
      expect(body).toContain("lid clips");
      expect(body).toContain("parallel curved runners");
    } else expect(body).not.toMatch(/lid clips|oil cap cutout|parallel curved runners/);
  });

  it("compares a saved first-photo hypothesis with the new question in chat", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(text("A comparison."));
    const response = await createChatResponse({
      imageBase64: "data:image/jpeg;base64,aGVsbG8=", vehicleContext: confirmed, savedIdentityScope: "first_photo",
      userMessage: "Part name: Starter motor\nUser question: Could this be an alternator?",
      currentQuestion: "Could this be an alternator?",
    }, env);
    expect(response.status).toBe(200);
    const body = String(spy.mock.calls[0][1]?.body);
    expect(body).toContain("smaller parallel solenoid");
    expect(body).toContain("copper windings");
    expect(body).toContain("2.5 L");
    expect(JSON.parse(body).system_instruction.parts[0].text).not.toContain("one lookalike only");
  });
});
