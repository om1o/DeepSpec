# Component and vehicle evidence

DeepSpec sends the original image, the selected rectangle and any declared crop through the existing provider request. The model should distinguish visible features from hypotheses and compare the nearest lookalike. A plain image scan starts without suggested part names. When the question names a component, the server can supply up to three short guides for comparison. Follow-up chat can also use the saved part name when identity belongs to the first photo. These hints do not become observations, score boosts, source links or proof of fitment.

When a selection matches a known component, the server requests an already visible feature or readable marking instead of asking the driver to manipulate parts. Professional safety guidance takes priority. Unselected scans can use the guides for generic retake instructions. These checks do not add another model call. See [the guide lookup](../server/partReference.ts) and [integration checks](../server/partReference.test.ts).

## Coverage

- The eight guide files cover 1,024 component families, 2,190 aliases and 3,085 possible visual cues. The tests check that every one of the 3,214 names and aliases resolves to a single guide. Designs vary and a catalog match does not prove a visual identification.
- The photo comparisons use [steering gear anatomy](https://static.nhtsa.gov/odi/tsbs/2023/MC-10245039-0001.pdf#page=8), [lever arm dampers](https://www.mgocspares.co.uk/parts/mg/mgb/suspension-steering/front-suspension/shock-absorbers-crossmember), [Schrader valve cores](https://schrader-pacific.com/wp-content/uploads/Valve-Core.pdf#page=2), [HELLA trailer connectors](https://www.hella.com/australiansolutions/assets/documents_global/Towing-and-Trailer-Lighting-Connectors.pdf#page=1), [Ford controls](https://www.fordservicecontent.com/Ford_Content/catalog/owner_guides/04f96og3e.pdf#page=105), [hydraulic reservoirs](https://www.fordservicecontent.com/Ford_Content/catalog/owner_guides/98f23og1e.pdf#page=155) and [US charging connectors](https://afdc.energy.gov/fuels/electricity-stations). See also the catalog examples for [headlamp wipers](https://www.skandix.de/en/spare-parts/body/wipers-parts/headlight-cleaning-system/wiper-arm-headlight-cleaning-left/1017041/) and [corner lamps](https://www.proparts.se/en/artiklar/corner-lamp-double-reflector-left.html).
- The [mechanical](../server/mechanicalParts.ts) and [vehicle](../server/vehicleParts.ts) guides use terminology from [DENSO](https://www.denso-am.eu/products/engine-management-systems/mass-air-flow-sensors), [Bosch](https://www.bosch-mobility.com/en/solutions/fuel-supply/fuel-rail-di/), [DOE](https://afdc.energy.gov/vehicles/how-do-all-electric-cars-work), [MOOG](https://www.moogparts.com/parts-matter/all-about-tie-rods.html), [Bosch radar](https://www.bosch-mobility.com/en/solutions/sensors/radar-sensor/), [HELLA](https://www.hella.com/techworld/uk/technical/exhaust-systems/exhaust-gas-aftertreatment-design-diagnostics/) and [DOE plug-in hybrids](https://afdc.energy.gov/vehicles/how-do-plug-in-hybrid-electric-cars-work).
- [Body](../server/bodyParts.ts), [cabin](../server/cabinParts.ts) and [electrical](../server/electricalParts.ts) components include closures, trim, controls, harnesses, lighting and charging equipment. High-voltage internals can be compared only in an existing image.
- [Powertrain details](../server/powertrainDetails.ts) cover items such as coolant lines, turbo hardware and fuel return lines. See [Garrett](https://www.garrettmotion.com/racing-and-performance/choosing-a-turbocharger/water-cooling-for-your-turbo/), [Bosch fuel rail](https://www.bosch-mobility.com/en/solutions/fuel-supply/high-pressure-rail-for-common-rail-systems/), [Cummins](https://www.cummins.com/en-eu/components/aftertreatment/how-it-works) and [HELLA cooling](https://www.hella.com/techworld/us/technical/car-cooling-system/engine-cooling/).
- [Undercarriage details](../server/undercarriageDetails.ts) include steering gears, transmission shafts, bearing retainers and brake hardware. Sources include [TREMEC](https://tremec.com/wp-content/uploads/2023/05/TRSM-T5-0510-R1_173.pdf), [Bosch CVT](https://www.bosch-mobility.com/en/solutions/transmission-technology/pushbelt/), [Spicer](https://spicerparts.com/parts/driveshaft/automotive-performance/u-bolt-kits-and-bearing-straps) and [Brembo](https://www.bremboparts.com/europe/en/support/car/insights/repair-kits-for-brake-calipers-207813).
- [Vehicle details](../server/vehicleDetails.ts) include washer parts, switches, cable management and roof accessories. See [Ford](https://www.ford.com/cl/parts/wiper-and-washer/ford/f150/2026?currentPage=1), [Mazda](https://owners-manual.mazda.com/gen/en/cx-5/cx-5_8fy4ee17e/contents/04030200.html), [HellermannTyton](https://www.hellermanntyton.com/competences/cable-clips-for-edges) and [Thule](https://www.thule.com/en-us/roof-rack/roof-racks-and-accessories).
- Body, cabin and electrical terminology was checked against examples from [Tesla](https://service.tesla.com/docs/BodyRepair/Body_Repair_Procedures/Model_3_2024/HTML/en-us/GUID-293A166F-38B6-4E10-B2D1-9ABA21E25712.html), [Nissan](https://parts.nissanusa.com/v/2014/nissan/rogue/body--hood-and-components), [Mazda climate controls](https://owners-manual.mazda.com/gen/en/mazda3/mazda3_8jr6ee20e/contents/06010401.html), [Mazda seats](https://owners-manual.mazda.com/gen/en/mazda6/mazda6_8fk7ee16f/contents/03010202.html), [Littelfuse](https://www.littelfuse.com/products/fuses-overcurrent-protection/fuses/blade-bolt-down-fuses), [Bosch](https://www.bosch-mobility.com/en/solutions/powertrain/fuel-cell-electric/battery-management-system/) and [TE Connectivity](https://www.te.com/en/products/connectors/automotive-connectors/intersection/amp-manual-service-disconnect.html). The descriptions and photo requests are original. They do not represent manufacturer approval or verification of every design.
- The December 27 additions cover engine internals, emissions, steering, brake hardware, transmissions and towing. Sources include [MAHLE engine components](https://www.mahle-aftermarket.com/ap/en/products/engine-components/), [Bosch exhaust treatment](https://www.bosch-mobility.com/en/solutions/exhaust-gas-treatment/denoxtronic-exhaust-gas-treatment-system/), [Brembo caliper parts](https://www.bremboparts.com/europe/en/products/essential/repair-kit), [Spicer gears](https://spicerparts.com/parts/axle/automotive-performance/spicer-inner-gear-kits), [Sonnax transmissions](https://www.sonnax.com/tech_resources/983-the-evolution-of-automatic-transmissions-part-2-inner-workings-of-hydraulic-planetary-transmissions) and [CURT towing terms](https://www.curtmfg.com/glossary). Internal components can only be compared if already visible. No disassembly is required for a scan.
- The [EPA vehicle extract](../datasets/verified/epa-vehicles.json) is derived from the [OpenDataSoft mirror](https://public.opendatasoft.com/explore/dataset/all-vehicles-model/information/) of US EPA data. [Metadata](https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/all-vehicles-model) identifies the June 3, 2024 snapshot as public domain. See the [EPA data license](https://edg.epa.gov/EPA_Data_License.htm) and [field descriptions](https://www.fueleconomy.gov/feg/ws/). No agency endorsement is implied.
- The extract has 47,523 source IDs across 23,988 normalized year, make and model keys for model years 1984 through partial 2025. The 43,839 grouped descriptions use displacement, cylinders, alternative powertrain type or primary fuel, drive and transmission where available. Source IDs stay in the index to trace merged records. A description is not a trim, an engine code or a unique vehicle. Coverage is incomplete, including omissions mentioned in the source metadata. No emissions, price, MPG or replacement claims are derived from it.
- A second [index of US EPA test configurations](../datasets/verified/epa-test-vehicles.json) adds 2,252 exact keys from the [EPA Test Car Lists](https://www.epa.gov/compliance-and-fuel-economy-data/data-cars-used-testing-fuel-economy). The two indexes together cover 26,240 keys. This fallback is used only when the primary index has no entry. As with the primary extract, US EPA data are public domain under its [open data license](https://edg.epa.gov/EPA_Data_License.htm). The EPA has not reviewed or endorsed these groupings.
- The fallback groups 11,144 test rows into 2,483 descriptions. Numbers in each group are worksheet row numbers, counting the header as row 1. The year identifies the workbook. Another 375 rows had keys already in the primary index. The [2025 workbook](https://www.epa.gov/system/files/documents/2026-01/25-testcar-2026-01-21.xlsx) adds 798 keys, [2026](https://www.epa.gov/system/files/documents/2026-11/26-testcar-2026-11-24.xlsx) adds 854 and [2027](https://www.epa.gov/system/files/documents/2026-11/27-testcar-2026-11-24.xlsx) adds 600. Model names can include the trim and the set is incomplete.
- In the pinned sheets 57 Lucid rows list a year as the make. The builder checks the manufacturer name and code before indexing those vehicles under Lucid. It preserves the workbook model year and removes a repeated make at the start of the model name. The [Lucid model list](https://lucidmotors.com/compare?vehicles=air-grand-touring-2025%2Cair-sapphire-2025%2Cair-touring-2025) corroborates the Air names. The 2025 workbook also uses the manufacturer code BMX as the make for rows 503–514. The [three BMW M8 models](https://www.press.bmwgroup.com/canada/article/detail/T0365582EN/the-new-bmw-m8-competition-coup%C3%A9-the-new-bmw-m8-competition-convertible-the-new-bmw-m8-competition-gran-coup%C3%A9?language=en) already exist in the primary index, so the builder excludes those rows after correcting the make.
- A test car may differ from a retail vehicle. The extract omits test IDs, test drive axle settings, emissions and mileage. It preserves only the reported test transmission and, where available, displacement and cylinder or rotor count. Electricity and hydrogen tests use the test fuel description without a placeholder displacement. Never use a test fuel or configuration to assign a powertrain, determine part compatibility or override confirmed car details.
- The server uses only a confirmed year, make and model for lookup. Only exact normalized keys can supply configuration data. Where more than six configurations exist the prompt requests clarification. This lookup stays local and needs no VIN.
- A 2020 Civic without an exact entry can prompt a door-count question when separate variants are listed. One exact entry plus a differently powered sibling also warrants clarification. The 2022 Camry lists 3.5 L and its LE/SE entry lists 2.5 L. The 2024 RAV4 and RAV4 Hybrid have equal displacement, but that does not establish which system is present. A hyphen change such as [F-150](https://www.fromtheroad.ford.com/content/dam/fordmediasite/us/en/library/2026/specs/2026_Ford_F150_Specs.pdf#page=2) to F150 can prompt a variant question only. None of these questions borrows a configuration from a related model.
- The December 29 offline comparison checked both indexes for single-configuration keys with a recognized suffix on a separate entry. Among 997 such keys, 171 changed from a configuration to a question, including 86 asking about hybrid status. The other 826 responses were identical. This checks lookup behavior on confirmed vehicle details. It cannot verify a vehicle in a photo.
- [Three licensed photos](../server/fixtures/parts/README.md) exercise five selections. The tests send the actual bytes to a mocked provider and check the request. Model answers are fixtures. These photos are excluded from training and held-out evaluation. Follow the [selected-part comparison protocol](SELECTED_PART_COMPARISON.md) for real scoring.

## Check selected parts with real photos

Run `node scripts/check-gemini-photos.mjs --crop` from the repository root to check hashes, browser-generated crops and request validation offline. The command uses the scanner crop function in Playwright Chromium. Use `--selection` instead for the exact rectangle used in scene selection, without camera padding. Omit both flags to test the original image and rectangle alone. All modes retain the normalized original rectangle and include the equivalent [Gemini box coordinates](https://ai.google.dev/gemini-api/docs/image-understanding). Selected-part results exclude whole-scene dataset keyword matches because the labels have no location in the photo.

Only for authorized live tests with a process-scoped `GEMINI_API_KEY`, add `--live`. This sends six selections from three public-domain photos to Gemini through the server identification module. Provider retries can cause additional requests. Add `--with-chat` for one follow-up on the engine photo. The script keeps its answer key, file path and vehicle metadata out of the request. The app's general instructions may still mention component families. See [vehicle credits and regions](../server/fixtures/parts/exterior/README.md) and [suspension credits](../server/fixtures/parts/README.md).

Use `--inspection` to select a separate set of six targets across three additional [public-domain photos](../server/fixtures/parts/inspection/README.md). The two sets run separately to bound live requests. Chat targets the first selection of the requested set.

Live checks now return a failing exit code for a missing, repeated or failed case, a wrong primary label, missing evidence or a positive fitment claim on these unverified vehicles. The [accepted names](../scripts/part-photo-fixtures.mjs) apply only to development checks. Alternatives in evidence and compound guesses receive no credit. Run `node scripts/check-gemini-photos.mjs --replay artifacts/pilot/parts/live-crop.log` to rescore one saved log locally. Use `--inspection` for inspection logs. Replay never calls the model. Manually review the evidence, next actions and any chat reply. A label match cannot establish visual reasoning, safety or accuracy on unseen cases. These checks exclude hosted sign-in, scan credits and storage.

### Additional public photos and vehicle context

The [workshop set](../server/fixtures/parts/workshop/README.md) adds 15 public domain or CC0 photos and 32 selected regions. Run one group at a time. These commands are offline by default.

```sh
node scripts/check-gemini-photos.mjs --workshop --selection
node scripts/check-gemini-photos.mjs --cabin --selection
node scripts/check-gemini-photos.mjs --underhood --selection
node scripts/check-gemini-photos.mjs --charging --selection
node scripts/check-gemini-photos.mjs --wheels --selection
node scripts/check-gemini-photos.mjs --lighting --selection
node scripts/check-gemini-photos.mjs --labels
node scripts/check-gemini-photos.mjs --vehicles --selection
```

The first six groups each contain four to six targets. The separate labels check uses six crops from the same photos. It tests a dipstick marking, a truck badge, tire size and three areas without readable text. Do not combine label checks with `--with-chat`. For a replay, use only the group flag and `--replay` with its log path.

Only `--vehicles` adds the public year, make and model to the request. It revisits two selected parts on the [1991 Camry](../server/fixtures/parts/exterior/README.md) and two on the [2006 Lincoln LS](../server/fixtures/parts/inspection/README.md). It uses the app's confirmation function to simulate owner input and withholds the engine and trim. The vehicle record can narrow possibilities but cannot establish which part is in the box. The scorer rejects logs with missing or switched vehicle fields. Every picture, including its original download and intermediate copies, stays out of the held-out comparison.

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

Both complete cropped logs matched all six family names. The rectangle-only log matched four. It named the bumper for the grille and gave a compound wheel / wheel cover answer. The earlier four-attempt log and the later one-case retest both failed the completeness check as intended. Replaying these outputs with the later action checks also flags the hands-on requests above. All eight part fixture hashes are excluded from the held-out comparison, including the two offline-only examples.

### Selected markings

The original selection instructions used an alternator beside a hose to illustrate label attribution. That example could have biased the alternator checks above. The December 27 selected-evidence prompt removes the example. It asks for a separate sentence per readable marking and keeps codes out of part names. The server checks each code independently, including when two different numbers appear in the main answer and a ranked alternative. A readable marking in one sentence cannot substantiate a different number in chat.

The checks are conservative text rules. They cannot verify that Gemini actually read the pixels. Unusual code formats and phrasing can still be missed or trigger a retake. Simulated replies reproduced unsupported numbers and contradictory readings before the fix. The updated flow passed 334 local checks across 13 suites. The earlier live runs used the previous wording.

### Second real-photo set and follow-up

On December 27 the server at `634e8f8c` identified both targets on each new public-domain image using [Gemini 3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite). The six targets were the engine cover and intake hose, instrument cluster and steering wheel, caliper and rotor. The engine-cover follow-up asked for a label instead of answering. One next step referred to the underside after removal.

The revised prompt asks for the family and a visible clue first. A separate regression reproduced box coordinates being misread as part numbers. The follow-up now excludes coordinate syntax from that check. Two fresh camera-crop runs matched 12 of 12 family names and both chat replies gave a specific clue. An oil dipstick request still asked for extraction and reinsertion. The server now uses passive guide requests for known selected parts. The checker also fails the run on a missing next step, previously observed hands-on language or a follow-up without the expected name and clue. These text checks cannot guarantee safe instructions or accurate visual reasoning.

### Choose a part before scanning

On an ordinary upload, select **Choose a part**, draw a box on Photo 1 or use the sliders, then select **Analyze selected part**. Cancel returns to the same draft without a model call. **Analyze 1 photo** still works without a selection. The original and up to three other uploads stay in order. With space for another image, the browser adds an exact JPEG crop linked to Photo 1. At the four-photo limit or after a failed crop it sends only the originals and the rectangle. A crop adds no new angle.

The session snapshot keeps the selection while the provider request is pending. A quality rejection saves the rectangle with the original and makes no provider request. The reusable upload draft contains the originals. Automatic segmentation cannot move a user-drawn primary area to a nearby object. Camera captures, component links and comparison drafts keep their existing workflows.

On December 27 the first six-case exact-crop check reached the local eight-call cap after two HTTP 503 responses. Five answers matched and the last case had no answer. A full repeat and the six-case inspection set at `fd6d7f6a` returned all 12 expected families and both requested follow-ups. The tire response quoted a marking visible on the same tire outside the selected rectangle. A family match does not verify where lettering was read.

On the upload UI, Playwright checked cancellation, keyboard focus, box alignment, one request, save and reopen with simulated responses in Chromium at 320, 390 and 430 pixels and WebKit at 390 pixels. An earlier attempt missed the file chooser. The passing checks waited for the camera-denied screen before tapping Upload photo.

Two Chromium checks passed the browser's validated public photos and computed crops through the real local identify handler and Gemini 3.5 Flash-Lite. At 390 pixels it returned Grille in 4,333 ms and at 430 pixels Engine oil dipstick handle in 3,596 ms. Both requested vehicle context and reopened with the original and crop intact. Times are handler-reported model latency. Auth and account services were fixtures. These checks do not verify hosted endpoints, physical phones, fitment or held-out accuracy.

### Read the answer before opening inspection tools

For a selected upload with one original and one linked detail, the first screen pairs both photos with the proposed name. The next step appears before model details. Tap **Overview** for the unaltered photo or **Selected area** to inspect the crop. **Back to answer** restores keyboard focus to the thumbnail. Inspection and reopening use the saved response. Safety guidance and observations about possible damage stay visible, with a reminder that a reported issue may involve a neighboring part.

On December 27 all four simulated browser checks passed. The same checks ran with real Gemini responses in Chromium at 320, 390 and 430 pixels and WebKit at 390 pixels. All four showed the title within the first screen, returned focus, reopened both images and preserved the next step without another request. The first live preview identified all four families. On the revised screen Gemini matched the alternator, dipstick handle and brake caliper but called the selected Mustang grille a front bumper. The harness stopped at the miss, then ran the two remaining cases separately. The caliper answer correctly kept a hub observation separate. These repeated public examples are development checks.

### Keep corrections separate

Moving the box leaves the earlier crop and conversation available for review. The next scan or follow-up excludes the old crop, answer and earlier messages. This also applies when four originals left no room for a crop. A new answer or message for the edited area remains usable. An unchanged box keeps its original crop.

On December 27 the correction flow passed four simulated browser checks including reload. The associated scanner, results, chat, storage and server checks passed 802 tests in 14 suites. These checks used local fixtures.

After a change, **Scan updated area** brings the exact new crop into view. The first request uses one scan and saves a separate answer with the original and fresh crop. Returning to that area reopens the saved answer. An edited child stays in Saved scans and cannot silently stand in for the original area. Leaving and reopening a part while a request is pending shares that request only within the same account session.

The new action passed 515 tests in ten local suites. With simulated responses, Playwright checked focus after a change, reload, crop replacement, separate results and reopening without a third request in Chromium at 320, 390 and 430 pixels and WebKit at 390 pixels. Each check had zero page errors.

When a scene map picks a different primary component, the selected upload keeps the driver's rectangle, the answer's name and its category. A separately located suggestion remains selectable. If no cutouts were saved, reopening rebuilds the same primary from the selection. Corrections start at that box and cannot write through a reconstructed neighbor's index. A camera mask still uses its own geometry.

### Change the target and read markings

The [eight additional public-domain and CC0 images](../server/fixtures/parts/contrast/README.md) test 12 component selections and six marking questions. The app prepared the JPEGs and exact crops. Source, intermediate and stored image hashes stay out of the paired benchmark. Run each check separately from the repository root.

```sh
node scripts/check-gemini-photos.mjs --selection --contrast
node scripts/check-gemini-photos.mjs --selection --engine-room
node scripts/check-gemini-photos.mjs --markings
```

These commands validate input and crop generation offline. For an authorized Gemini check add `--live`. The first two accept `--with-chat`. The last sends a neutral transcription question for each region. For offline replay supply the set flag and `--replay` with the saved log path. A component match requires the primary choice and customer title to agree with the predefined family or its aliases. The marking screen checks a stamp, a fuse rating, a window code and three unmarked areas. Review answers manually for unsupported text or catalog claims.

The first contrast run on December 27 identified all six families. The server replaced a useful battery follow-up with an unrelated label request. The first engine-room run stopped on a 503 and a failed retry, before any answer. Unreturned cases stay in the total.

For a direct reading in ordinary chat, the server now sends only the declared crop and current question when that crop is available. This avoids carrying in text from the overview, a different part or a saved guess. General questions about the part keep their context. A voltage or fuse rating can be useful without being an orderable identifier. No OCR result verifies fitment.

Before that change the marking check returned four of six expected results. Two subsequent live runs each returned the three expected readings (`CR9EK`, `30A`, `43R-000981`) and declined to assign a number in all three blank areas. The check covers those target strings only, not every character on the glass. These are repeated development cases. One later contrast run stopped on two 503 responses. The next one returned the battery family before chat received a 503. Neither run completed.

The repeated engine-room run returned six matching names, but the radiator cap's only evidence repeated the answer. Offline replay now flags that case under `reviewEvidence`. It checks all logged evidence lines for a fixture-specific clue and separately checks both the displayed and primary name. Legacy logs without a title cannot establish both. Missing clues, unsupported next actions, ambiguous chat replies and incomplete attempts fail the screen. A matching keyword can still describe the wrong object. Compare the clue to the selected pixels before treating it as evidence.

### Evidence at the selected location

The v3 prompt marks the detail immediately before its image. A selected answer without a visible clue stays tentative. The server preserves real nested evidence, validates its shape, and stops an unlocalized identifier from spreading into the title, alternatives, scene map, photo summaries and condition report. A safety warning still takes precedence if filtering removes the phrase that contained it.

In the first live engine-room run on v3, five of six names matched. The cap answer now described the metal ears. On the timing chain selection the answer named the adjacent camshaft sprocket with high confidence. It also claimed to read a fluid specification on the reservoir cap. A side-by-side inspection of the detail did not support that transcription. Location words alone cannot validate a reading. The first six-case exterior run stopped after the alternator and follow-up when both dipstick attempts received 503 responses.

In v4 an ordinary selected scan asks for visible features without transcribing text. The server filters unsolicited readings and common service specifications. A deliberate marking question is separate. This reduces one source of false claims and cannot validate every reading. The repeated engine check again matched five of six families, still missing the timing chain. The reservoir answer described the container and cap without a fluid specification. One 503 recovered.

The next battery follow-up preserved the visual clue about the red terminal cover. Its scan said “12-volt vehicle battery”, outside the predefined exact name list. It was a family match on inspection, but the photo did not verify the voltage. The automated score remains a miss for that run. The air filter housing attempt and its retry received 503 responses. Four later cases were not reached.

### Show Gemini the selected detail first

In v5 the Gemini identification request presents a declared crop first. It asks which structure spans that detail, then uses the first original for location and the scene map. The photo numbers, ids, stored order, coordinates and image bytes stay unchanged. The compact fallback uses the same order. Other close-ups do not become selection crops.

On December 27 a paired development check used nine public selections. It alternated which version went first and sent the same image bytes and question in each pair. The experiment changed both the order and the visual instructions. The expected answers stayed outside the request. A separate check of the resulting request parts confirmed the v5 implementation matched the trial.

| Gemini 3.5 Flash-Lite | Answers | Matched names | Passed name, clue and next step checks | Median time for returned answers |
| --- | ---: | ---: | ---: | ---: |
| Original first, v4 | 8/9 | 7/9 | 7/9 | 5.14 s |
| Detail first, v5 | 9/9 | 9/9 | 8/9 | 6.34 s |

The original-first answer named a sprocket in the timing chain selection. The battery request received two 503 responses. Detail first identified the chain after a 503, but the radiator cap explanation described a valve that the top view did not establish. The clue check flagged it. A reverse-order repeat on the chain, grille and tire returned three matching names for detail first and two for original first. The repeated chain answer described the link plates without a retry.

Changing only the thinking setting or adding another framing instruction still yielded a gear or sprocket. Sending just the crop identified the chain but lost the grille to its emblem. The comparison supports keeping both views. Repeated development photos, provider errors and overlapping views make these small counts unsuitable as an accuracy estimate.

With v5 in the application, Gemini returned answers for all 24 development selections across the four six-case groups. Both displayed names matched the preset family list in 23 cases. The fog light answer was “front fog lamp assembly”, outside that list. The clue check also flagged the headlamp and door handle evidence. The headlamp next step requested an operational check instead of a photo. Keep those gaps in the results. The median recorded model time was 6.33 seconds. All 24 required vehicle context. One control arm request ran separately after the local eight-request limit interrupted its group.

### Read a marking from a saved selection

From a selected scan or its saved result, choose **Read marking**. Check the crop, edit the question if needed and press **Send**. Choose **Use full chat** for broader questions. Moving the box in another tab blocks the draft and old save retries. Reopen the result to start with the new area. Scans restricted to professional guidance do not offer transcription.

The app rebuilds the exact crop from the first original for each reading. The server receives that pair and forwards only the detail and the current question to the vision model. A failed crop stops the request. Vehicle data, the previous answer, other photos and chat history stay out of the reading. A code on the part does not establish fitment.

On December 27, a local browser check used a simulated initial identification and a real Gemini follow-up. Four Chromium and two WebKit cases at widths of 320, 390 and 430 pixels passed. The test compared the selected rectangle and crop bytes before sending. It checked the visible answer and reopened the conversation without a second request. Gemini returned `30A`, `CR9EK` and `43R-000981` and declined to read text in the other three selections. The glass response added an interpretation. Only the requested literals and abstentions were scored. These are repeated development examples, with no physical phone or hosted service involved.

For the unedited **Read marking** question Gemini now returns a [structured list](https://ai.google.dev/gemini-api/docs/structured-output) of visible lines. The app checks the format, marks the readings unverified and asks for a close-up if none are reliable. Edited questions keep their conversation behavior. The CLI `--markings` check uses the same draft as the app.

The first structured run passed six of six. In a local browser run with Gemini performing both steps, the test checked the JPEG bytes at the provider boundary. Identification received the selected detail followed by the original. Each reading received only the same detail. Six of six target readings or abstentions matched after save and reload. One identification recovered from HTTP 503. The initial descriptions still included a whole plug for the insulator and a thread inspection suggestion on the stamped band.

After tightening the ownership instruction, five of six CLI cases matched and the handle request received HTTP 503. A separate browser repeat correctly declined to read text on that handle and read the glass code. The repeated fuse scan requested professional guidance, so it offered no reading. The first scan had allowed a reading. This variability is a limitation of the initial assessment.

Selected photos now get a short, bounded pause on [Gemini HTTP 503](https://ai.google.dev/gemini-api/docs/troubleshooting). Identification waits before its existing compact retry. Selected chat without another configured model can repeat once outside research mode. The wait respects [Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3), skips a delay over five seconds and leaves the original deadline in place. This adds no retry for quota, billing or authentication errors.

The next six live marking requests all succeeded on their first attempts, including the handle abstention. Automated tests simulate the busy response, verify the same selected pixels on retry and check the request limits. This live repeat did not exercise a 503.

### When two names disagree

The selected-part pipeline now compares the title with the primary choice after cleaning unsupported codes. If both names resolve to different guide entries, the app withholds the match and asks for another view. A missing label takes priority. A safety warning still calls for a qualified mechanic. A different alternative or neighboring object does not veto the selection. This check cannot detect two matching wrong answers or resolve an unfamiliar phrase.

In development, one stamped plug follow-up suggested inspecting threads before reinstallation. Another recommended checking headlamp operation at night. For names outside the guide, the server now keeps only simple photo requests and otherwise asks for a view with the surroundings. Regression tests cover both replies and instructions hidden in secondary actions.

### Vehicle identity and pasted VINs

The app requires a [17-character VIN](https://www.nhtsa.gov/vin-decoder) with [no I, O or Q](https://static.nhtsa.gov/nhtsa/downloads/GES/GES15/2015%20FARS%20GES%20Coding%20and%20Validation%20Manual.pdf#page=399) before enabling confirmation. This is a format check. It does not validate a check digit, decode a vehicle or establish fitment.

Partial and overlong entries remain visible for correction within the editor's 120-character field limit. They stay out of provider requests. Saved confirmation metadata cannot make an invalid value usable. Editing a confirmed value clears its confirmation. A previously truncated 17-character value cannot be distinguished from a correctly entered one, so recheck older saved VINs against the vehicle.

### Vehicle questions and replacement fit

The app answers “Which vehicle did I confirm?” from the confirmed year, make and model. It omits missing or edited fields. A model name like F-150 can appear in this recap without being mistaken for a number on the selected part. A question such as “Will it fit?” returns the catalog requirement locally. Neither question needs a model call. The safety action still takes precedence when appropriate.

Pipeline v7 also filters common unsupported compatibility claims in English from scan text and ordinary follow-ups. Regression tests distinguish a fitment guarantee from a physical description such as a cap sitting over a filler neck. The filter cannot recognize every paraphrase. Even an accurate part name, a visible marking and a matching vehicle record do not prove interchangeability. Check the exact part against the vehicle in an authorized catalog.

### Public workshop photos, December 27 (Eastern)

The local handler on `f598258b` sent the selected crop and original to Gemini 3.5 Flash-Lite. The prompt contained no expected names or filenames. The scores below use the same targets and aliases that were committed before the run. The chat check asks for a part and one clue on the first selection of each group.

| Group | Primary and display names | Chat | What required review |
| --- | ---: | ---: | --- |
| Workshop | 3/5 | Pass | Steering box for a lever arm damper, plug for a trailer socket |
| Cabin | 5/6 | Fail | Accelerator for the middle brake pedal. The follow-up described the A/C switch but used two alternative names. |
| Underhood | 4/6 | Pass | Intake bellows for the duct, brake reservoir for the photographer's clutch reservoir. The oil cap clue also triggered review. |
| Charging | 2/5 | Fail | Both inlets received the generic port name. The unlock button got a broader release label. Chat lost the connector layout when a comparison included a code. |
| Wheels | 2/4 | Pass | Stem for the valve core. The title identified the tire and only the explanation mentioned the sidewall. |
| Lighting | 5/6 | Pass | The answer called the corner lamp a marker light. The exact signaling function was not established. |

That gives 21/32 strict name matches on 15 photos and 4/6 chat checks. Some misses are differences in specificity. High confidence on the brake pedal and reservoir errors shows why confidence alone cannot establish identity. The first wheel request failed in transport before any response. A separate run completed the four cases. The underhood check recovered from one 503.

The six marking targets on these photos passed. Gemini read ENGINE OIL, F-150 and 205/55R16 and declined three blank targets. The additional PLATINUM text is visible on the truck badge. Replaying the earlier messages with a stricter check for alphabetic readings kept the latest run at 6/6.

The car-context run reused two existing public photos. Inspection of the outgoing requests verified two images, user-confirmed year, make and model, unknown engine and VIN, and the appropriate EPA configurations. The alternator, dipstick, cover and intake duct passed 4/4 after one 503 retry. Fitment stayed unverified. The cover explanation incorrectly described V8 lettering as confirmation of the engine configuration. These reused photos are development checks only.

### Locating small parts in a row

On `d9db0d42` we repeated 12 difficult targets from the workshop set. These were chosen because they were challenging. They are unsuitable for measuring overall accuracy. A match required both the returned part and the displayed name to pass the frozen alias check.

| Gemini 3.5 Flash-Lite experiment | Names matched | Mean input tokens | Mean reported latency |
| --- | ---: | ---: | ---: |
| Existing detail and original | 3/12 | 5,156 | 5.1 s |
| More comparison instructions | 4/12 | 5,265 | 4.9 s |
| Higher reasoning setting (low) | 5/12 | 5,107 | 4.6 s |
| Extra outlined view, minimal reasoning | 8/12 | 6,297 | 6.0 s |

Each pair used the same original and detail bytes. The experimental outline went to every case in that comparison. It improved the middle brake pedal, tire valve core and sidewall on this run. It did not resolve the fluid circuit, lever damper or the two charging standards. Response variation and the very small sample matter.

We then tested a server-generated view using three selections each for the brake and accelerator on one photo, plus three other controls. Both versions of the view got all six pedal names right. Asking for position evidence helped explain the choice, but some responses still described tread alone. In one control, Gemini mentioned a valve core inside the stem and named the stem. Describing a feature does not establish that the containing assembly is the selection.

The app limits the extra view to small selected targets with a detail crop. It draws the outline on a temporary copy of the surrounding area only. Geometry, storage, photo identifiers and marking reads continue to use the original inputs. Large selections and unsupported images follow the existing path. A retry reuses the same derived bytes. The server withholds a specific pedal function without position evidence or when the names disagree. A claim about the steering idler arm needs a visible frame and center link connection. These checks cannot verify the model's description of the pixels.

Reference points include the [pedal diagram in the vehicle handbook](https://assets.publishing.service.gov.uk/government/uploads/system/uploads/attachment_data/file/502706/FOI2016-00702_2320-D-128-201_Final.pdf#page=160), [adapted controls](https://www.nsw.gov.au/driving-boating-and-transport/driver-and-rider-licences/health-conditions-and-disability/driving-or-riding-disability/driving-assessments) and [Mevotech's linkage description](https://www.mevotech.com/product/steering-components/). The layout of one vehicle does not prove the layout of another.

### Compare a selected part with a lookalike

For a saved, identified selection, choose **Compare lookalikes**, review the question and tap **Send**. A changed area needs a fresh scan before comparison. The shortcut stays hidden on unrelated photos, unresolved identifications and safety-critical results. **Read marking** still uses only the selected crop.

The preset asks for one distinguishing feature or a useful next photo. It rebuilds the detail from the original, sends the pair with the selection and confirmed vehicle context, and omits earlier messages and other photos. A previous name can suggest a guide only when the scan recorded that the name belongs to the first photo. The 42 comparison groups connect 105 existing guides, with at most three guides per request. For example, an alternator can be checked against an A/C compressor or a power steering pump. These are possible alternatives. Only the image can show whether a distinguishing feature is visible.

Other comparisons include the [grille, emblem and bumper](https://static.nhtsa.gov/odi/tsbs/2019/MC-10160748-9999.pdf#page=17), [fan and shroud](https://static.nhtsa.gov/odi/tsbs/2014/MC-10074007-2280.pdf#page=68), [rear lamp sections](https://ownersmanual.hyundai.com/full_pdf/MX5A/2026/en_US#page=15) and [relay and socket](https://static.nhtsa.gov/odi/tsbs/2018/MC-10133320-9999.pdf#page=5). These are examples of different layouts. A question does not establish which design is present.

Editing the draft keeps the same photo boundary. Asking for a marking narrows it to the detail alone. Choose **Use full chat** for other photos or research. A rescan in another tab invalidates the original draft or reply even when the rectangle stays the same. No guide supplies a part number or confirms replacement fit.

On `34539223`, three local phone-width journeys with live Gemini completed after an initial connection failure. Chromium at 320 and 430 pixels showed the Camry alternator and kept the safety follow-up local. WebKit at 390 pixels showed the Lincoln engine cover and sent the saved original and a fresh crop to Gemini for comparison. Sign-in and storage were simulated. These checks used public development photos and do not measure accuracy on new vehicles.

The first Lincoln comparison took 186 words and named two alternatives. Asking for 45 words still produced 75 and attributed a cooling function to visible ridges. The preset now asks for one visible clue and one lookalike in two short sentences. With identical image hashes, the next reply took 23 words and contrasted the ribbed panel with lid clips on an air filter housing. The answer survived reload. Gemini can still exceed the requested length. Editing the question preserves the selected photo boundary and lets the driver ask for more detail.

### When a part name needs more context

A shift knob and a lever are separate [Nissan catalog entries](https://parts.nissanusa.com/v/2014/nissan/versa/manual-transmission--gear-shift-control). The guide checks for the whole phrase before looking for a shorter part name. For example, a question about an A/C compressor switch should not prompt Gemini to describe a belt pulley.

For 21 ambiguous expressions, the app can ask for a specific visible detail without selecting a family. A side vent could be on the [dashboard](https://www.fordservicecontent.com/Ford_Content/catalog/owner_guides/ENUSA_CG3549_KAA_og_201011.pdf#page=3) or the [outside of the vehicle](https://accessories.landrover.com/me/en/range-rover-2013-2021/exterior/exterior-styling/vplgb0429-side-vents-dark-atlas/). A [battery](https://ownersmanual.kia.com/full_webhelp/CV1/2025/en_RG/topics/chapter1_1_2.html) needs voltage context. A corner marker can even be on the [cab roof](https://horpol.pl/oferta/lampa-obrysowa-dachowa-ld-3113/). These prompts do not establish what appears in the photo. Specific label requests and professional inspection guidance still take priority.

Other vocabulary checks include the [LEAF port cap and lid](https://www.nissanusa.com/content/dam/Nissan/us/manuals-and-guides/leaf/2021/2021-nissan-leaf-owner-manual.pdf#page=71), [turbocharger wastegate actuator](https://www.dormanproducts.com/p-144876-667-714.aspx), [manual window crank](https://static.nhtsa.gov/odi/tsbs/2020/MC-10175409-0001.pdf#page=1) and [tire terminology](https://www.michelinman.com/auto/assistance/glossary).

We replayed guide lookup offline on 271 saved Gemini development responses, including repeats and incorrect identifications. Before the vocabulary changes, 228 names resolved to a guide. After the changes 240 resolved, 15 had a request for context and 16 remained unsupported. Among the 209 responses that had passed the original name check, 197 resolved and 12 had a request for context. These counts describe what the server could suggest. They exclude failures without a model response, and do not measure identification accuracy or how often the UI displays the suggestion.

Two other cases came from fresh workshop checks on `1c097947`. The model described the brake pedal as central among the floor controls. The position check failed to recognize that wording. It now accepts the relative position while still rejecting speculative descriptions, requests for a photo and references to a neighboring pedal. A different scan described the housing and arms of a lever damper as a steering relay rod. To keep a center link identification, the selected rod must be described as joining a Pitman arm and an idler arm. [Mevotech shows other layouts](https://www.mevotech.com/article/article-the-low-down-on-conventional-steering-systems/) where the name varies. A [knuckle connection can also indicate a drag link](https://static.nhtsa.gov/odi/rcl/2016/RCRIT-16V735-0869.pdf#page=6), so that alone leaves the identity unresolved. Professional inspection guidance remains in place.

In an expanded offline check of 313 saved development answers, the earlier guide matched 274 names and offered context for 18. With the new terms, 275 resolve to a guide and 23 get a request for context. Fifteen remain unsupported, including 12 unresolved titles. All 240 answers that had passed the original name check now have a guide (225) or a context request (15). This measures what the server can look up. An incorrect title can also resolve, and safety guidance can take priority. The check did not change any name score.

Examples include the difference between a [charging inlet](https://afdc.energy.gov/files/u/publication/pev_consumer_handbook.pdf#page=9) and a [release control](https://www.fordservicecontent.com/Ford_Content/Catalog/owner_information/2025_Ford_F150_Lightning_OM_ENG_v1.pdf#page=215). A [clutch and brake can share a reservoir](https://www.fordservicecontent.com/Ford_Content/vdirsnet/OwnerManual/Home/Content?ProcUid=G1717970&Uid=G1717968&buildtype=web&countryCode=USA&div=f&languageCode=en&userMarket=gbr&vFilteringEnabled=False&variantid=7143). A photo can also show several [pedals](https://www.fordservicecontent.com/Ford_Content/catalog/owner_guides/01ranog4e.pdf#page=136), [timing sprockets](https://static.nhtsa.gov/odi/tsbs/2016/MC-10192723-9999.pdf#page=20) or a separate [oil pump sprocket](https://static.nhtsa.gov/odi/tsbs/2016/MC-10192723-9999.pdf#page=24).

### First attempts on separate photographs

Gemini 3.5 Flash-Lite, revision `1c097947`, December 29, 2026 UTC. The local identify handler sent the selected JPEG, a locator when needed and the original photo. The public photos are CC0 or public domain. No reference names, filenames or vehicle hints were sent. One photo registered for development was excluded before scoring.

For each target, both the displayed title and the primary suggestion had to match a name or synonym fixed before inference, ignoring case, spacing and hyphens. Contributor descriptions and image notes supplied the references. The test team prepared the crops and acceptable wording. This checks these images against their references. It does not establish accuracy across vehicles or whether Google saw a public photo during training.

| Photo group | Selections | Matched | Other name | Unresolved | No answer |
|---|---:|---:|---:|---:|---:|
| Contributor descriptions | 7 | 5 | 0 | 0 | 2 |
| One [Subaru engine bay](https://commons.wikimedia.org/wiki/File:2023_Subaru_Outback_Limited_2.5_liter_4_cyl_engine_bay.jpg) | 12 | 9 | 2 | 1 | 0 |
| Other source photos | 16 | 5 | 7 | 1 | 3 |
| **24 distinct source photos** | **35** | **19** | **9** | **2** | **5** |

Eight of the nine different names carried high confidence. Some are plausible longer names, including the ABS hydraulic unit. Others change the answer. The scan called the A/C compressor a fuel pump and a hubcap an alloy wheel. All five missing answers had two HTTP 503 responses on the first app attempt. Separate retries returned four matches and called a relay socket a relay. The original scores remain unchanged.

A second check held each photo fixed and moved the selection among contributor annotations. The [brake photo](https://commons.wikimedia.org/wiki/File:Callipers_Twin_Pot.jpg) matched all four targets, the [restored engine](https://commons.wikimedia.org/wiki/File:GAZ-21_engine_restored_left.jpg) matched five of eight and the [engine bay](https://commons.wikimedia.org/wiki/File:M21i_engine_bay_original_parts.jpg) matched three of four. Choices included the dipstick tube for the stick and a resistor block for the voltage regulator. These 16 selections share only three photos.

The [Toyota transmission cutaway](https://commons.wikimedia.org/wiki/File:Toyota_Super_CVT-i_01.JPG) contains printed labels, so it was reserved for reading text. Gemini received only the selected detail. Three Japanese labels matched exactly. The adjacent gear returned no text. The app kept the readings unverified.

### Development checks on the same revision

- The first complete group for each workshop, cabin, underhood, charging, wheel and lighting set returned 22 strict name matches across 32 selections. Service interruptions and incomplete groups were logged separately. Four of six selected-area questions met the wording checks. One A/C switch reply used a longer name, and the charging reply did not establish the connector standard.
- Four selections with confirmed year, make and model matched on the Camry and Lincoln. The requests included the US EPA options and left the engine and VIN unknown. Six additional marking checks passed.
- Nine selected parts received short lookalike comparisons after one initial service outage and a separate retry. All nine replies were within 29 words. Brevity does not guarantee a useful distinction. The wiper comparison distinguished the strip from its supporting arm. The vent comparison contrasted two vent shapes and the lamp comparison relied partly on lens color.

### Selection instructions on two development sets

We retained the existing Gemini instruction. The alternative emphasized the selection, visible connections and two distinguishing features before high confidence. The first set was promising. We then locked a second set of 24 selections from 11 different photos and reversed the starting order. The change needed more paired name matches overall, no increase in high-confidence mismatches and at most one net lost match in the second set. It missed all three requirements.

| Set | Both answered | Current matched | Alternative matched | Current high-confidence misses | Alternative high-confidence misses |
|---|---:|---:|---:|---:|---:|
| Workshop and related sets | 26 of 32 | 16 | 18 | 7 | 5 |
| Additional photos | 18 of 24 | 17 | 14 | 0 | 3 |
| All completed pairs | 44 of 56 | 33 | 32 | 7 | 8 |
| Of those, both on a single request | 24 | 18 | 18 | 4 | 4 |

The current instruction returned a usable result in 47 of 56 app attempts and the alternative in 50. That includes successful compact retries. Across both arms there were 102 HTTP 200 responses, 45 HTTP 503 responses and six requests without a recorded HTTP response, including a local limit. Throttling can consume part of the timeout. A 200 response can still contain unusable JSON. Unavailable results do not count as incorrect names in the paired comparison.

We checked that each pair sent the same user question, coordinates and image bytes. For the second set, a slow local decode sometimes omitted the optional outline. The comparison harness reused the actual outlined view across both requests and checked its digest against the unmodified rendering. The application still falls back to the crop and original when the extra view is unavailable.

The three lost matches in the second set were longer names for the grille, battery and air filter box. The frozen test is deliberately strict. A high-confidence mismatch is a review signal, not proof of a different component. On the first set, the alternative called a lever damper a steering relay rod while the current result withheld the name. Safety flags also varied for equal names, including the tire. Every usable response still required vehicle context for fitment. Neither instruction establishes a safety verdict or a rate of accuracy on new cars.

### Recovery after an interruption

For a saved, selected upload, **Review and retry** opens the saved selection. Inspect the original and detail, then choose **Try again** to make a fresh request. Opening the review or reloading the page does not start another attempt. When sign-in, a scan limit, a blocked response, an unsupported group or a new photo is required, the scanner keeps the specific guidance.

Local Playwright checks simulated an initial HTTP 503 before the provider call. Chromium at 320 × 568 and 430 × 932 and WebKit at 390 × 844 kept the same original and crop bytes, selection rectangle and confirmed vehicle fields through the retry and reload. The smaller screen originally put the link below the fold. In the revised view the link fit on the first screen with a 46-pixel height. Auth and storage used local test fixtures.

### What was sent for the scan

For a new selected Gemini answer, **Sent to Gemini for this answer** lists the source photo count, the selection box or linked close-up and whether the server included a temporary outline. The app builds the detail and outline from Photo 1. The API validates the link to a supplied detail without verifying how it was made. The note distinguishes EPA configurations, test examples, a request for variant details and no EPA data. It cannot establish which features Gemini considered or whether a replacement fits.

The server records the inputs of the successful identification request, including a compact retry. Only a count and two fixed choices are added to the model run. No extra image, vehicle identifier or free text is stored in this field. Local storage and cloud sync validate the same three fields on write and on read. A later correction, marking read or comparison can send different inputs. Earlier results without this record do not gain one by inference.

In a local replay of the two development sets, 56 first request bodies and 22 recorded retry bodies matched their previous checksums. The additional view was present for 25 targets in this replay. A later offline run with a longer rendering limit produced one more outline, for a tire valve stem. The application still uses a two-second image-processing limit that can expire under load. The server then sends the crop and the original without the outline. The note shows which version was sent.

Local checks with simulated sign-in, storage and model answers verified the saved note after a retry and reload at all three phone widths. Chromium at 320 and 430 pixels included an outlined view. WebKit at 390 pixels recorded the original and close-up only. These checks do not exercise hosted storage or physical cameras.

### Safety guidance and rejected names

When a function cannot be established, the explanation of the rejected name must not reclassify the result. For example, the word “pad” in a message about a pedal previously caused an unresolved selection to be categorized as brakes. The category stays unknown and the professional warning remains.

The previous electrical filter could drop an explicit professional warning on high-voltage hardware or a damaged charging connector. Nine simulated examples reproduced this. The server now retains such a warning for those components. Four controls distinguish a USB port, charging door, button or decal. See [NHTSA on EV service and high voltage](https://www.nhtsa.gov/vehicle-safety/electric-and-hybrid-vehicles) and [USFA on damaged charging equipment](https://www.usfa.fema.gov/prevention/vehicle-fires/electric-vehicles/). A scan cannot certify that a component is safe.

### Camera and cancellation checks

On December 29 the local browser suite ran the 920 cases on `1c097947`. There were 905 first passes, 14 timeouts and one WebKit load error. Chromium passed 314 of 320, Firefox 298 of 300 and WebKit 293 of 300. Sixty rechecks of the 15 failed cases included 10 further failures. All 920 cases passed on their latest attempt, with 5,000 completed steps. Fourteen of the 15 had three consecutive successful rechecks at the end. The 430 × 932 camera case with default motion passed only five times in ten attempts.

The same [browser journeys](../scripts/qa/daily-cloud-walkthrough.mjs) used local sign-in, storage and provider fixtures. Each check used its original action limits. The first three rounds of rechecks captured traces for every attempt. The last round used the suite’s regular sampling. The first 920 result rows have SHA-256 `c16ce4014baea9dc984ccf6c855b881da901b579ca135d6718e4fbaee11ac210`. A timeout on a shared computer does not identify its cause. Eight of the ten failed rechecks also recorded an HTTP 200 identification response.

The camera previously encoded a JPEG at the camera resolution, decoded it, then encoded the saved original again. Capture now scales the video frame before encoding it once, keeping the 2,048-pixel long-edge limit. A selection can still produce its own detail. Large inputs can still require extra compression to meet the provider request limit.

While analysis is pending, the status shows the current step without predicting when it will finish. A native dialog keeps Cancel accessible above the part picker. Canceling a draft check lets the driver try the same area again even if the old check is still pending. A request already sent to the identification service keeps its lock until the request finishes or aborts.

In two local landscape checks at 568 × 320, Chromium and WebKit kept Cancel visible while a draft write was delayed. A second attempt could start before the old validation settled. No identification request left the browser when both attempts were canceled. A simulated 4K portrait camera exceeded the 150-second test limit once. Both repeats took about 49 seconds and submitted the 1,152 × 2,048 original and its separate crop. These timings are from a shared computer.

On a reopened selection, **View answer** focuses the part name. Safety-critical results put the professional warning directly under it. In the three simulated recovery journeys, the shortcut was 44 pixels tall and moved the heading to within 48 pixels of the top. Each journey also checked chat after reload and the limit on replacement-fit claims.

### A separate 14-photo check on December 29

On `17f9d22d`, a reviewer used captions and selected areas on 14 additional public-domain and CC0 photos from 14 contributors. The names and accepted alternatives were fixed before the first call. Both the displayed name and the first suggestion had to match. The local handler sent real photos to Gemini 3.5 Flash-Lite. Five first requests matched. Including the automatic retry, eight matched, two gave high-confidence mismatches and four had no usable answer. A separate retry recovered the parking brake lever. The original scores are unchanged. These labels are not a mechanic's inspection and the set is too small for a general accuracy claim.

The two misses involved a damper surrounded by a spring and one end of a drive axle. The [spring and damper](https://www.monroe.com/technical-resources/shocks-101/what-is-a-strut-assembly.html) do not establish the [structural mounting](https://www.monroe.com/en-za/support/technical-tips/lv/shock-absorbers/shocks-vs-struts.html). A [joint and boot](https://www.trakmotive.com/wp-content/uploads/2025/09/TMO-191-2508-TrakMotive-HD-Xtreme-Winter-Flyer.pdf#page=1) are part of a [complete axle](https://www.cardone.com/product/cv-axle-assembly-66-1031). The name [CV axle shaft assembly](https://www.ford.com/product/shaft-assembly-p4000086044) is distinct from the [carrier bearing bracket](https://parts.nissanusa.com/v/2018/nissan/micra/suspension--drive-axles).

The server checks whether the description ties the strut to a knuckle or connects the selected shaft to both end joints. Missing evidence leaves the identity unresolved and suggests an existing wider view. These English-language checks can miss valid descriptions or accept a mistaken observation. They cannot establish what is in a photo independently of the model.

On development retests, the first changes missed “Suspension Strut Assembly” and later “CV axle shaft assembly”. The revised lookup handles both. With the same image and prompt checksums, the final three live checks withheld the two unsupported assembly claims and retained the correct steering wheel name after an HTTP 503. These later checks reuse known photos. Withholding a name earns no identification credit.

### Reading a saved answer

On `17f9d22d` three local browser journeys with real Gemini completed 14 steps each. Chromium at 320 and 430 pixels identified the Camry alternator and kept safety follow-up local. WebKit at 390 pixels identified the Lincoln engine cover and received a live comparison. Each test simulated the initial interruption, sign-in and storage. The guest journey also encountered a real 503 and passed a separate run with the same image bytes.

WebKit painted the selected part in white on a light field. The selector now uses native dark controls. Simulated browser checks at all three widths confirmed a readable selection, keyboard handling and a single copy of repeated evidence. Distinct locations and details remain separate.

The follow-up browser matrix on `17f9d22d` stopped at its cutoff after 460 of 920 scheduled journeys. Of these, 436 passed and 24 failed. Its incomplete run is separate from the completed runs above. The first-attempt log hash is `aa09895de1cbab9ef3725ccd25c80470c2c3784846a70aae4e79550e1ca844dc`.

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

To regenerate the recent-model fallback after the primary extract, use Python 3 with `openpyxl` (tested with 3.1.5). Download the three linked EPA workbooks into `artifacts/pilot/parts` with their original filenames. The [builder](../scripts/build-epa-tests.py) checks all three SHA-256 pins and the relevant column headers before writing the fallback.

```powershell
python scripts/build-epa-tests.py artifacts/pilot/parts
git diff --exit-code -- datasets/verified/epa-test-vehicles.json
npm test -- server/partReference.test.ts server/vercel-layout.test.ts
```
