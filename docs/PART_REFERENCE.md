# Component and vehicle evidence

DeepSpec sends the original image, the selected rectangle and any declared crop through the existing provider request. The model should distinguish visible features from hypotheses and compare the nearest lookalike. A plain image scan starts without suggested part names. When the question names a component, the server can supply up to three short guides for comparison. Follow-up chat can also use the saved part name when identity belongs to the first photo. These hints do not become observations, score boosts, source links or proof of fitment.

If an uncertain scan names a known component and supplies only a generic retake instruction, the result can ask for a more specific angle. Safety, condition evidence, a selected label request and existing specific guidance have priority. This does not add another model call. See [the guide lookup](../server/partReference.ts) and [integration checks](../server/partReference.test.ts).

## Coverage

- The [mechanical](../server/mechanicalParts.ts) and [vehicle](../server/vehicleParts.ts) guides contain 487 component descriptions, 969 aliases and 1,471 possible visual cues. Actual designs vary. These are descriptive aids. Terminology references include [DENSO](https://www.denso-am.eu/products/engine-management-systems/mass-air-flow-sensors), [Bosch](https://www.bosch-mobility.com/en/solutions/fuel-supply/fuel-rail-di/), [DOE](https://afdc.energy.gov/vehicles/how-do-all-electric-cars-work), [MOOG](https://www.moogparts.com/parts-matter/all-about-tie-rods.html), [Bosch radar](https://www.bosch-mobility.com/en/solutions/sensors/radar-sensor/), [HELLA](https://www.hella.com/techworld/uk/technical/exhaust-systems/exhaust-gas-aftertreatment-design-diagnostics/) and [DOE plug-in hybrids](https://afdc.energy.gov/vehicles/how-do-plug-in-hybrid-electric-cars-work).
- The December 27 additions cover engine internals, emissions, steering, brake hardware, transmissions and towing. Sources include [MAHLE engine components](https://www.mahle-aftermarket.com/ap/en/products/engine-components/), [Bosch exhaust treatment](https://www.bosch-mobility.com/en/solutions/exhaust-gas-treatment/denoxtronic-exhaust-gas-treatment-system/), [Brembo caliper parts](https://www.bremboparts.com/europe/en/products/essential/repair-kit), [Spicer gears](https://spicerparts.com/parts/axle/automotive-performance/spicer-inner-gear-kits), [Sonnax transmissions](https://www.sonnax.com/tech_resources/983-the-evolution-of-automatic-transmissions-part-2-inner-workings-of-hydraulic-planetary-transmissions) and [CURT towing terms](https://www.curtmfg.com/glossary). Internal components can only be compared if already visible. No disassembly is required for a scan.
- The [EPA vehicle extract](../datasets/verified/epa-vehicles.json) is derived from the [OpenDataSoft mirror](https://public.opendatasoft.com/explore/dataset/all-vehicles-model/information/) of US EPA data. [Metadata](https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/all-vehicles-model) identifies the June 3, 2024 snapshot as public domain. See the [EPA data license](https://edg.epa.gov/EPA_Data_License.htm) and [field descriptions](https://www.fueleconomy.gov/feg/ws/). No agency endorsement is implied.
- The extract has 47,523 source IDs across 23,988 normalized year, make and model keys for model years 1984 through partial 2025. The 43,839 grouped descriptions use displacement, cylinders, alternative powertrain type or primary fuel, drive and transmission where available. Source IDs stay in the index to trace merged records. A description is not a trim, an engine code or a unique vehicle. Coverage is incomplete, including omissions mentioned in the source metadata. No emissions, price, MPG or replacement claims are derived from it.
- The server uses only a confirmed year, make and model for lookup. It matches exact normalized keys, never fuzzy model names. A missing match leaves the existing flow intact. Where more than six configurations exist the prompt requests clarification. The server does not send a VIN to this dataset or make a network request for this lookup.
- [Three licensed photos](../server/fixtures/parts/README.md) exercise five selections. The tests send the actual bytes to a mocked provider and check the request. Model answers are fixtures. These photos are excluded from training and held-out evaluation. Follow the [selected-part comparison protocol](SELECTED_PART_COMPARISON.md) for real scoring.

## Check selected parts with real photos

Run `node scripts/check-gemini-photos.mjs --crop` from the repository root to check hashes, browser-generated crops and request validation offline. The command uses the scanner crop function in Playwright Chromium. Omit `--crop` to test the original image and rectangle alone. Both modes retain the normalized original rectangle and include the equivalent [Gemini box coordinates](https://ai.google.dev/gemini-api/docs/image-understanding). Selected-part results exclude whole-scene dataset keyword matches because the labels have no location in the photo.

Only for authorized live tests with a process-scoped `GEMINI_API_KEY`, add `--live`. This sends six selections from three public-domain photos to Gemini through the server identification module. Provider retries can cause additional requests. Add `--with-chat` for one follow-up on the engine photo. The script keeps its answer key, file path and vehicle metadata out of the request. The app's general instructions may still mention component families. See [vehicle credits and regions](../server/fixtures/parts/exterior/README.md) and [suspension credits](../server/fixtures/parts/README.md).

Use `--inspection` to select a separate set of six targets across three additional [public-domain photos](../server/fixtures/parts/inspection/README.md). The two sets run separately to bound live requests. Chat targets the first selection of the requested set.

Live checks now return a failing exit code for a missing, repeated or failed case, a wrong primary label, missing evidence or a positive fitment claim on these unverified vehicles. The [accepted names](../scripts/part-photo-fixtures.mjs) apply only to development checks. Alternatives in evidence and compound guesses receive no credit. Run `node scripts/check-gemini-photos.mjs --replay artifacts/pilot/parts/live-crop.log` to rescore one saved log locally. Use `--inspection` for inspection logs. Replay never calls the model. Manually review the evidence, next actions and any chat reply. A label match cannot establish visual reasoning, safety or accuracy on unseen cases. These checks exclude hosted sign-in, scan credits and storage.

### Live Gemini development run, December 26, 2026

The local server called Gemini 3.5 Flash-Lite with the unchanged public images. The first four-target run identified the alternator, dipstick handle and tire. The control arm request failed after a 503 and a truncated retry. The tire result also carried an unrelated damage dataset label. Selected-part normalization now skips text-only dataset associations, and selected-part rescues request structured JSON with the same output limit as the primary request.

| Selection | Original and rectangle | Original, rectangle and scanner crop | Cropped scan latency |
|---|---|---|---:|
| Camry alternator | Alternator | Alternator | 4,629 ms |
| Camry dipstick loop | Engine Oil Dipstick Handle | Engine Oil Dipstick Handle | 3,530 ms |
| Mustang grille | Front Bumper | Grille | 4,411 ms |
| Mustang wheel assembly | Front Wheel / Wheel Cover | Front Wheel | 4,175 ms |
| Suspension tire | front tire | Tire | 4,635 ms |
| Upper suspension arm | front upper control arm | Upper Control Arm | 4,380 ms |

Six primary labels matched the intended component family on the cropped run, counting the wheel response as a family match. The dipstick loop alone cannot prove fluid type. Gemini chat independently named the alternator and cited the vented housing and electrical connection. None of the six responses established fitment. Both the input box description and crop changed between runs, so the difference cannot be attributed to either alone. One run per condition is insufficient for an accuracy estimate.

The cropped run exposed two hands-on requests in the condition guidance. The postprocessor was then updated and regression tested with the returned text. The table predates that last guidance change and records the model outputs, not hosted acceptance.

The repeat on `bf7e6ad5` again matched six component families and answered the alternator follow-up. It still returned a multimeter request. A regression test reproduced the instruction when the condition record labeled the request as a professional inspection. Selected-part responses now route that case through the fixed professional guidance and check model-written actions even when the initial triage is later downgraded.

The targeted live retest on December 27 identified the alternator in 4,163 ms and returned the fixed professional-inspection instruction. All 246 local checks across eight focused suites passed, including the reproduced bypass. This final check was one selected component, not a rerun of the entire set.

### December 27 replay and additional fixtures

Both complete cropped logs passed the new strict check on all six cases. The rectangle-only log passed four. It named the bumper for the grille and gave a compound wheel / wheel cover answer. The earlier four-attempt log and the later one-case retest both failed the completeness check as intended. This replay reuses the above model outputs. The additional engine, dashboard and brake cases passed offline hash, request and Chromium crop checks. No live result is recorded for those six targets. All eight part fixture hashes are excluded from the held-out comparison, including the two offline-only examples.

### Selected markings

The original selection instructions used an alternator beside a hose to illustrate label attribution. That example could have biased the alternator checks above. The December 27 selected-evidence prompt removes the example. It asks for a separate sentence per readable marking and keeps codes out of part names. The server checks each code independently, including when two different numbers appear in the main answer and a ranked alternative. A readable marking in one sentence cannot substantiate a different number in chat.

The checks are conservative text rules. They cannot verify that Gemini actually read the pixels. Unusual code formats and phrasing can still be missed or trigger a retake. Simulated replies reproduced unsupported numbers and contradictory readings before the fix. The updated flow passed 334 local checks across 13 suites. The earlier live runs used the previous wording.

## Rebuild and verify

From the repository root, obtain the semicolon-separated [CSV export](https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/all-vehicles-model/exports/csv) in the ignored pilot folder. Run the following commands with Python 3 and Node 22.

```powershell
New-Item -ItemType Directory -Force artifacts/pilot/parts
curl.exe -fsSL https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/all-vehicles-model/exports/csv -o artifacts/pilot/parts/all.csv
python scripts/build-epa-reference.py artifacts/pilot/parts/all.csv
git diff --exit-code -- datasets/verified/epa-vehicles.json
npm test -- server/partReference.test.ts server/selectedPart.shared.test.ts server/vercel-layout.test.ts src/services/selectedPartFlow.test.ts
```

The builder rejects changed CSV bytes. Before refreshing, check license, schema, sample rows, ID uniqueness, coverage and any changed ordering. Update the checksum, snapshot date, coverage assertions and documentation together. No application requests depend on the mirror being available.
