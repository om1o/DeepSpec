"""Rebuild the reviewed public number index. See docs/PART_CATALOG.md."""
import hashlib
import json
import re
import zipfile
from collections import defaultdict
from io import BytesIO
from pathlib import Path

BASE = Path("datasets/raw/catalog")
OUTPUT = Path("datasets/verified/parts-v1")
EPA = "epa-hd-2026-10"
ARCHIVE = "epa-hd-2018-11"
TESLA = "maplev-2026-10"
FILTERS = "hdasher-2026-12"
HELD = {"00000000AA", "1234567", "9999999", "99999999"}
EXCLUDE = re.compile(
    r"soft[ -]?ware|calib|^CAN Bus|firmware|programming|^SW | version|data file|warranty|service manual|label|decal|^EPA ",
    re.I,
)


def checked_file(name, sha):
    path = BASE / name
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != sha:
            raise ValueError(f"{name} differs from the reviewed release")
    return path


def catalog_key(number):
    if not isinstance(number, str):
        return None
    if not (re.fullmatch(r"[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*", number)
            or re.fullmatch(r"[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*(?:/[A-Za-z0-9]{1,3})+", number)):
        return None
    key = number.upper().replace("-", "")
    if not 5 <= len(key) <= 32 or "XX" in key or not re.search(r"[0-9]", key) or not key.strip("0."):
        return None
    return key


def grouped_parts(source, rows):
    groups = {}
    for ref, company, model, name, number in rows:
        if not all(isinstance(x, str) and x.strip() for x in (company, model, name, number)):
            continue
        company, model, name, number = (" ".join(x.split()) for x in (company, model, name, number))
        normalized = catalog_key(number)
        if not normalized or "/" in number or normalized in HELD or EXCLUDE.search(name):
            continue
        # Keep the first source row as a retrievable example, never as a fitment rule.
        key = company, name, number
        if key not in groups:
            groups[key] = (ref, model, set())
        groups[key][2].add(model)

    for (company, name, number), (ref, example, models) in groups.items():
        yield dict(source=source, ref=ref, number=number, name=name,
                   company=company, context=example, models=len(models))


def epa_parts(rows):
    return grouped_parts(EPA, (
        (str(line), company, model, description if name == "Other" else name, number)
        for line, (_, _, company, model, name, description, number) in enumerate(rows, 3)
    ))


def archive_cells(period, families, rows):
    # The first column changed from model year to manufacturer in the second workbook.
    later = period == "2012-2016"
    by_family = defaultdict(set)
    for r in families:
        if r[0] and r[2]:
            by_family[r[0], r[2]].add((r[0], r[7]) if later else (r[1], r[5]))

    primary = ("Injection pump", "Fuel injector", "Turbocharger", "Engine control module", "Aftertreatment")
    additional = re.compile(
        r"\b(sensor|valve|pump|filter|regulator|injector|cooler|canister|throttle|breather|rail|doser|"
        r"module|manifold|gasket|actuator|heater|compressor|tank|thermostat|switch|harness|spark plug)\b", re.I)
    for line, row in enumerate(rows, 5 if later else 4):
        candidates = by_family.get((row[0], row[1]), set())
        if len(candidates) != 1 or not isinstance(row[3], str) or not re.search(r"[a-zA-Z0-9]", row[3]):
            continue
        if row[3].strip().upper() in {"NA", "N/A", "NONE", "UNKNOWN"}:
            continue
        (company, category), = candidates
        if not (category or "").startswith("On-highway "):
            continue
        for pos, column in zip((4, 5, 6, 7, 8, 11, 13, 15, 17, 19, 21, 23, 25, 27),
                               ("E", "F", "G", "H", "I", "L", "N", "P", "R", "T", "V", "X", "Z", "AB")):
            if pos >= len(row):
                break
            number = row[pos]
            if not isinstance(number, str) or len(re.findall(r"[0-9]", number)) < 3:
                continue
            if pos < 9:
                name = primary[pos - 4]
            else:
                name = row[pos - 1]
                if not isinstance(name, str) or not re.search(r"[A-Za-z]{2}", name):
                    continue
                if name.rstrip().endswith(("&", "/", "-", ",", "+")) or name.count("(") != name.count(")"):
                    continue
                if pos == 11:
                    name = "Sensor assembly · " + name
                elif not additional.search(name):
                    continue
            yield f"{period} {column}{line}", company, row[3], name, number


def archive_parts(period, families, rows):
    return grouped_parts(ARCHIVE, archive_cells(period, families, rows))


def archive_records(path):
    import openpyxl

    with zipfile.ZipFile(path) as archive:
        for period, sheet, start in [("1996-2011", "Parts Info", 4), ("2012-2016", "Parts", 5)]:
            data = archive.read(f"HD_Gas_and_Diesel_Archive({period}).xlsx")
            book = openpyxl.load_workbook(BytesIO(data), read_only=True, data_only=True)
            try:
                families = book["Family Info"].iter_rows(min_row=start - 1, max_col=8, values_only=True)
                rows = book[sheet].iter_rows(min_row=start, max_col=28, values_only=True)
                yield from archive_parts(period, families, rows)
            finally:
                book.close()


def tesla_parts(parts):
    for part in parts:
        for number in part["tesla_oe_numbers"]:
            yield dict(source=TESLA, ref=part["part_id"], number=number, name=part["name"]["en"],
                       company="Tesla", context=part["fitment"]["en"], side=part.get("side", ""))


def filter_parts(items):
    for item in items:
        groups = {"HDASHER": [item["sku"]], "OE": item["oe_numbers"], **item["cross_references"]}
        for brand, codes in groups.items():
            for code in codes:
                # These supplier fields contain one code per value, with optional grouping spaces.
                number = code.replace(" ", "")
                key = catalog_key(number)
                if not key or key in HELD:
                    continue
                yield dict(source=FILTERS, ref=item["sku"], number=number, name=item["category"] + " filter",
                           company=brand, context=item["dimensions_mm"])


def write_catalog(parts, output):
    by_number = defaultdict(list)
    seen = set()
    for part in parts:
        key = catalog_key(part["number"])
        identity = part["source"], part["ref"], part["number"]
        if not key or identity in seen:
            raise ValueError(f"Invalid or duplicate catalog entry {identity}")
        seen.add(identity)
        by_number[key].append(part)

    # Bound the amount a phone fetches. All candidates for a key stay together.
    keys = sorted(by_number)
    pages = []
    for start in range(0, len(keys), 512):
        page = keys[start:start + 512]
        data = {key: by_number[key] for key in page}
        pages.append((page[-1], data))
    manifest = dict(numbers=len(keys), references=len(seen), upperBounds=[high for high, _ in pages])
    (output / "pages").mkdir(parents=True, exist_ok=True)
    for i, (_, data) in enumerate(pages):
        lines = [json.dumps(k) + ":" + json.dumps(v, ensure_ascii=False, separators=(",", ":"))
                 for k, v in data.items()]
        (output / "pages" / f"{i}.json").write_text(
            "{\n" + ",\n".join(lines) + "\n}\n", encoding="utf-8", newline="\n")
    (output / "index.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
    return manifest


if __name__ == "__main__":
    import openpyxl

    epa = checked_file("epa.xlsx", "76dbb12a8be4dd4a3869e8b7a329415a52fd2b6cc685875615458de6c0dba32c")
    archive = checked_file("heavy-duty-gas-and-diesel-engines-archive1982-2016.zip",
                           "a5a6db9591c5ef69fe1277d1073dea9897fcb425e0a990b00bf46b1916313f62")
    tesla = checked_file("maplev.json", "9eadc9a58edc160f8cbb3a6ee0477529696d3a7532ab701824f4d6a2cc9e5942")
    filters = checked_file("hdasher.json", "ee55d46442a2cebc2d88dd38d325550cf94d0f1358c35bcbb12ba20e4349ca28")
    book = openpyxl.load_workbook(epa, read_only=True, data_only=True)
    try:
        sheet = book["Parts Info"]
        rows = sheet.iter_rows(min_row=2, max_col=7, values_only=True)
        if next(rows) != ("Engine Family", "Engine Code", "Manufacturer Name", "Engine Model",
                          "Part Name", "Part Description", "Part Number"):
            raise ValueError("Unexpected EPA columns")
        records = list(epa_parts(rows))
    finally:
        book.close()
    records.extend(archive_records(archive))
    records.extend(tesla_parts(json.loads(tesla.read_text(encoding="utf-8"))["parts"]))
    records.extend(filter_parts(json.loads(filters.read_text(encoding="utf-8"))["items"]))
    print(write_catalog(records, OUTPUT))
