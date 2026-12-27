"""Group EPA Test Car List rows for recent models missing from the primary index."""
import hashlib
import json
import sys
from pathlib import Path

from openpyxl import load_workbook

# Model year, download name and SHA-256. See docs/PART_REFERENCE.md for the source links.
sources = {
    2025: ("25-testcar-2026-01-21.xlsx", "f131cbb353d0737874e9d61215ba8055b47e4df845f34072bf77faaf780e9dbc"),
    2026: ("26-testcar-2026-11-24.xlsx", "0e2777c9aa98131076d46c6ea2943a0315c904f1b2f28dce2c88765a4baa5d89"),
    2027: ("27-testcar-2026-11-24.xlsx", "7269b6bae4ca58bddd2d805a46408d034e70523ca81257d5daa065bbdc69e454"),
}
columns = {
    0: "Model Year", 1: "Vehicle Manufacturer Name", 2: "Veh Mfr Code",
    3: "Represented Test Veh Make", 4: "Represented Test Veh Model",
    7: "Test Veh Displacement (L)", 11: "# of Cylinders and Rotors",
    14: "Tested Transmission Type", 15: "# of Gears", 36: "Test Fuel Type Description",
}


def vehicle_key(row):
    make, model = (" ".join(str(item).lower().split()) for item in row[3:5])
    # These pinned sheets put a year in the make field for Lucid and use
    # the manufacturer code for three BMWs. Keep the workbook model year.
    if row[1:3] == ("Lucid USA, Inc", "LMU") and make in {"2024", "2025", "2026"}:
        make = "lucid"
        model = model.removeprefix("lucid ")
    elif row[1:3] == ("BMW", "BMX") and make == "bmx" and model.startswith("m8 competition "):
        make = "bmw"
    if not make or not model or make.isnumeric() or make == "bmx" or "|" in make + model:
        raise ValueError(f"Review test vehicle key {row[0]} {make} {model}")
    return f"{row[0]}|{make}|{model}"


def configuration(row):
    liters, cylinders, transmission, gears, fuel = (row[i] for i in (7, 11, 14, 15, 36))
    fields = []
    # The sheets include sentinel displacements for motor-only tests. Fuel used
    # in one EPA test cannot establish the vehicle's retail powertrain.
    if fuel == "Electricity":
        fields.append("Electricity test")
    elif fuel.startswith("Hydrogen"):
        fields.append("Hydrogen test")
    elif cylinders and 0.2 <= liters < 20:
        fields.append(f"{liters} L, {cylinders} cyl/rotors")
    kind = transmission.split(" (")[0].replace("Manual- Selectable", "Manual Selectable")
    if "Continuously Variable" not in kind and gears > 1 and kind != "Other":
        kind = f"{gears}-speed {kind}"
    fields.append(kind if kind != "Other" else "Other transmission")
    return ", ".join(fields)


directory = Path(sys.argv[1])
verified = Path(__file__).resolve().parents[1] / "datasets" / "verified"
primary = json.loads((verified / "epa-vehicles.json").read_text(encoding="utf8"))
index = {}
kept = skipped = 0
for year, (filename, checksum) in sources.items():
    source = directory / filename
    if hashlib.sha256(source.read_bytes()).hexdigest() != checksum:
        raise ValueError(f"Review source, license and columns before changing the {year} pin.")
    book = load_workbook(source, read_only=True, data_only=True)
    try:
        rows = book.active.values
        header = next(rows)
        if any(header[i] != name for i, name in columns.items()):
            raise ValueError(f"Unexpected column layout in {filename}")
        for number, row in enumerate(rows, 2):
            if row[0] != year or not row[3] or not row[4]:
                raise ValueError(f"Invalid vehicle key at {filename} row {number}")
            key = vehicle_key(row)
            if key in primary:
                skipped += 1
                continue
            index.setdefault(key, {}).setdefault(configuration(row), []).append(number)
            kept += 1
    finally:
        book.close()

with (verified / "epa-test-vehicles.json").open("w", encoding="utf8", newline="\n") as output:
    output.write("{\n")
    for i, (key, options) in enumerate(sorted(index.items())):
        if i:
            output.write(",\n")
        output.write(json.dumps(key) + ":" + json.dumps(options, sort_keys=True, separators=(",", ":")))
    output.write("\n}\n")
print(f"{kept} EPA test rows, {skipped} rows covered by primary index, {len(index)} keys, {sum(map(len, index.values()))} configurations")
