# Part number lookup

Open **Parts** in the scanner or saved scans. On a result, expand **Look up or compare part numbers**. Enter one full label, or add a second number to compare. For example, `04627479AB` is listed as a fuel injector in one EPA source row. Try `1084168-S0-E` and `1084168-00-D` together to see overlapping bumper listings.

Use the last letters, the side and the number on the actual part. The lookup ignores case, hyphens and spaces. It preserves leading zeros, periods and short filter suffixes such as `/1`. It does not guess from a partial ID, substitute similar letters or extract a number from unrelated text in a photo. You can explicitly reuse a saved inspection number after checking the current label.

A reference is a source listing. Multiple names can describe one component, several components can have the same code, and one listing can group several numbers. A shared listing does not establish interchangeability. No search modifies a scan, consumes scan credits or changes [fitment status](fitment-verification-boundary.md).

## Measure a part

Open **Parts → Measure a part** (`/measure`). Put a ruler level with the surface you want to measure and photograph both straight on. Enter the known distance between two marks, such as 100 mm. Tap those two marks, then tap the two ends of the part. **Enlarge photo** gives you more room to place points when the picture is small. **New length** keeps the scale for another dimension on the same photo. **Save marked photo** downloads a separate copy. The standalone tool processes the image on the device without sending it for identification.

On a saved result, choose the original photo and open **Measure this part**. If there is no reliable scale, select **iPhone Measure** to enter a reading manually from [Apple’s Measure app](https://support.apple.com/guide/iphone/measure-dimensions-iphd8ac2cfea/ios). DeepSpec does not read the iPhone depth sensor. Both methods produce estimates. Perspective and different heights can distort a photo measurement. Verify critical dimensions with a physical gauge before ordering.

**Use in service record** opens a draft. Enter the part and recorder, describe the dimension, then save on the device. A photo estimate links the selected original. A typed reading has no automatic photo link. Use **Sync service history** for a cloud copy when sync is enabled. These entries leave the AI result, fitment status and catalog unchanged.

## Release 1

The [index](../datasets/verified/parts-v1/index.json) contains **13,568** searchable numbers, including **1,762** with multiple references. There are 13,595 code forms and 16,132 number-to-listing associations. Numbers can occur in several sources, so the source counts overlap. These counts do not measure unique physical parts or vehicle applications.

| Source | Searchable numbers | Associations | Scope |
| --- | ---: | ---: | --- |
| U.S. EPA, October 2026 | 5,775 | 6,806 | Heavy-duty highway gas and diesel engines |
| U.S. EPA, November 2018 archive | 2,721 | 3,452 | Selected on-highway engine records from two older workbooks |
| MapleV | 513 | 546 | 282 Model 3 and Model Y listings |
| HDASHER | 4,701 | 5,328 | 1,014 cabin air, engine air and oil filter listings |

These sources were downloaded on December 28–29, 2026 UTC. This is a partial catalog. No live price, availability, full passenger-car coverage, installation procedure or authorized vehicle-specific fitment is provided.

### Sources and rights

- [EPA annual certification data](https://www.epa.gov/compliance-and-fuel-economy-data/annual-certification-data-vehicles-engines-and-equipment), heavy-duty highway gasoline and diesel engines, October 2026. [Download the workbook](https://www.epa.gov/system/files/documents/2026-03/heavy-duty-gas-and-diesel-engines-2015-present.xlsx). The [federal metadata](https://catalog.data.gov/dataset/extramural-research-certificate-data-for-vehicles-engines-and-equipment) points to the [EPA public-domain data terms and limitations](https://edg.epa.gov/EPA_Data_License.html). The reference is the first matching row in the Parts Info sheet, counting the two header rows. Company means the manufacturer named in the engine filing. The engine is an example only. We count distinct model labels per reporting company, part name and printed number. The builder skips missing or compound identifiers, obvious placeholders and selected software, paperwork and label categories. Names follow the filing and may vary.
- [Tesla OE cross-reference by MapleV (maplev.ca)](https://maplev.ca/oe-lookup/), [October 13, 2026 snapshot](https://github.com/maplev-ca/tesla-oe-cross-reference/tree/9dbe331726d73bbc2e321c31b247858540d0d6ea), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Download the JSON](https://raw.githubusercontent.com/maplev-ca/tesla-oe-cross-reference/9dbe331726d73bbc2e321c31b247858540d0d6ea/data/tesla-oe-cross-reference.json). Adapted to one entry per complete OE number, retaining English name, side, source ID and model context. Partslink numbers, product links and images are excluded. MapleV is an independent supplier. Tesla identifies the vehicle brand. There is no endorsement or manufacturer confirmation.
- [HDASHER filter catalog](https://www.dasherfilter.com/lookup/), [supplier index](https://www.dasherfilter.com/api/v1/skus/index.json) downloaded December 29, 2026 UTC under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [supplier documentation](https://www.dasherfilter.com/developers/) describes the OE and aftermarket references. The import keeps full numbers, removes grouping spaces and links each to the filter category, supplier code and HDASHER dimensions in millimeters. It omits vehicle applications, images, order data and 20 associations with short or ambiguous codes.

The [November 2018 EPA archive](https://www.epa.gov/sites/default/files/2018-11/heavy-duty-gas-and-diesel-engines-archive1982-2016.zip) also contains nonroad and stationary equipment. For this release, a row must identify an engine model and match one on-highway manufacturer and category in Family Info. The 1996–2011 workbook uses model year and engine family to join sheets. The 2012–2016 workbook uses manufacturer and engine family. Blank fields are never filled from nearby rows. Archive references point to the exact cell in **Parts Info** or **Parts**, respectively. For example, `2012-2016 F5` is the injector number in column F, row 5 of **Parts**.

The archive import keeps selected hardware columns, named sensor assemblies and a limited set of additional component names. It requires at least three digits anywhere in an archive number to screen out general equipment descriptions. This deliberately misses some genuine identifiers. The release also holds back four suspicious identifiers pending corroboration. The database preserves prior records for review with `is_listed = false`.

HDASHER is an independent manufacturer. Its dimensions describe its own filters. For 188 numbers, the catalog lists different sizes. Try `LAK 516` and `87139-0N010` to see two shared listings and an additional size for the first number. Verify dimensions, sealing and fit on a sample for the exact vehicle before ordering.

## How the lookup works

The browser uses a compact, sorted list of page boundaries. A binary search chooses a static file with at most 512 distinct keys. A comparison needs at most two files. The browser checks complete keys and shows all their candidates. File requests can reveal which range was requested. They do not include the typed number, photo, VIN, account ID, or inspection notes. A connection is needed to load uncached files. An unavailable file is shown as an error.

The [database](../supabase/migrations/20261229003605_part_catalog.sql) stores the same release in `private.part_catalog`. Use [the publication filter](../supabase/migrations/20261229015853_part_catalog_archive.sql) with `where is_listed` to omit entries held for review. The primary key begins with the normalized number. The table has row-level security and intentionally has no client policies. The application uses the static release, so authenticated, anonymous and service clients have no direct table privileges. A database update alone does not refresh the app. Keep a new release under a new version and verify both copies before switching. Never add scan photos, private records or restricted catalogs to a browser release.

## Rebuild and check

Use Python 3.12 with `openpyxl==3.1.5` to rebuild. Under `datasets/raw/catalog/`, save the current EPA workbook as `epa.xlsx`, the unmodified archive as `heavy-duty-gas-and-diesel-engines-archive1982-2016.zip`, the MapleV snapshot as `maplev.json` and the HDASHER supplier index as `hdasher.json`. The [builder](../scripts/catalog/build.py) verifies the pinned SHA-256 hashes. The EPA and HDASHER downloads change over time. Stop if the file changed and review its metadata and layout before accepting a different release.

```sh
python -B scripts/catalog/test_build.py
python -B scripts/catalog/build.py
python -B scripts/catalog/seed.py
npm test -- src/services/partCatalog.test.ts src/components/PartCatalog.test.tsx src/screens/Result.test.tsx
```

By default the lookup test compares every catalog key with its neighbor. Set `DEEPSPEC_CATALOG_SCALE=1` to run one million different ordered pairs and check both complete sets of listings. This reuses parsed data in memory. It measures the search logic without network, rendering or provider calls. The optional million-pair test allows up to one hour on a busy machine.

```sh
DEEPSPEC_CATALOG_SCALE=1 npm test -- src/services/partCatalog.test.ts
```

The checked-in static files are sufficient for an app build. The [seed generator](../scripts/catalog/seed.py) needs only the Python standard library and writes `datasets/derived/parts-v1.sql` locally. Run it as owner against an isolated database with the project's migrations applied. The transaction checks existing records against the release, rejects drift and fills missing rows. For example, on a disposable local PostgreSQL instance with the Supabase roles and schemas, use the following commands.

```sh
psql -X -v ON_ERROR_STOP=1 -f datasets/derived/parts-v1.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/part_catalog.sql
psql -X -v ON_ERROR_STOP=1 -f scripts/catalog/benchmark.sql
```

The [scale test](../scripts/catalog/benchmark.sql) inserts two million synthetic records into a separate temporary table with the same index and constraints. It checks every key in permuted order, checks missing and wrong-revision cases, prints a paired query plan and rolls back. Run this locally only. It measures lookup mechanics and cannot demonstrate image recognition accuracy or real coverage.

## Growing toward a million numbers

Start with a supplier sample covering the makes, model years and repairs your shop sees. Confirm the rights to retain, update and display each field. Keep restricted data on the server. Collect printed numbers, brand, revision, part name, installation side, supersessions, source version and vehicle applications with their required options. [MOTOR](https://www.motor.com/products-services/data-products/parts/) describes an example of this kind of feed. No subscription is included here.

Compare each new release with a set of independently verified labels from real repairs. Count correct matches, conflicting listings, missed numbers and incorrect recommendations separately. Track the time from tapping **Look up number** to seeing results on a phone. Test vehicle-specific fit independently using the [fitment rules](fitment-verification-boundary.md) before recommending a replacement.
