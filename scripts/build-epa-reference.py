"""Build the offline vehicle index from the pinned EPA All Vehicles Model export."""
import csv
import hashlib
import json
import sys
from pathlib import Path

source = Path(sys.argv[1])
if hashlib.sha256(source.read_bytes()).hexdigest() != "21ae0d350693ba03fb0c043784799c924ce4964278dadc18cdb906c1887c060f":
    raise ValueError("Unexpected export. Review its license, schema and coverage before updating the pin.")

index = {}
ids = set()
with source.open(encoding="utf-8-sig", newline="") as stream:
    for row in csv.DictReader(stream, delimiter=";"):
        if not all(row[field].strip() for field in ("year", "make", "model", "id")) or row["id"] in ids:
            raise ValueError("Missing vehicle key or duplicate EPA identifier")
        ids.add(row["id"])
        key = "|".join(" ".join(row[field].lower().split()) for field in ("year", "make", "model"))
        fields = [
            row["displ"] + " L" if row["displ"] else "",
            row["cylinders"] + " cyl" if row["cylinders"] else "",
            row["atvtype"] or row["fueltype1"], row["drive"], row["trany"],
        ]
        option = ", ".join(filter(None, fields))
        index.setdefault(key, {}).setdefault(option, []).append(int(row["id"]))

out = Path(__file__).resolve().parents[1] / "datasets" / "verified" / "epa-vehicles.json"
with out.open("w", encoding="utf-8", newline="\n") as stream:
    stream.write("{\n")
    for i, (key, options) in enumerate(sorted(index.items())):
        if i:
            stream.write(",\n")
        stream.write(json.dumps(key) + ":" + json.dumps(options, sort_keys=True, separators=(",", ":")))
    stream.write("\n}\n")
print(f"{len(ids)} EPA records, {len(index)} keys, {sum(map(len, index.values()))} configurations")
