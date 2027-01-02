"""Write a PostgreSQL seed from the checked-in release. Never connects to a database."""
import json
from pathlib import Path

from build import OUTPUT, catalog_key

START = """begin;
create temporary table catalog_release (like private.part_catalog including all) on commit drop;"""
SQL = """insert into pg_temp.catalog_release (source,ref,number,name,company,context,models,side)
select source,ref,number,name,company,context,models,side
from jsonb_to_recordset($parts$__DATA__$parts$::jsonb)
as part(source text,ref text,number text,name text,company text,context text,models int,side text);"""
FINISH = """do $$
begin
  if exists (select * from pg_temp.catalog_release where not is_listed) then
    raise exception 'Release contains an identifier held for review';
  end if;
  if exists (select * from private.part_catalog where is_listed except select * from pg_temp.catalog_release) then
    raise exception 'The database already contains a different release';
  end if;
end;
$$;
insert into private.part_catalog (source,ref,number,name,company,context,models,side)
select source,ref,number,name,company,context,models,side from pg_temp.catalog_release
on conflict (number_key,source,ref,number) do nothing;
commit;
"""


def seed_statements(directory):
    index = json.loads((directory / "index.json").read_text(encoding="utf-8"))
    total = numbers = 0
    previous = ""
    for page, high in enumerate(index["upperBounds"]):
        data = json.loads((directory / "pages" / f"{page}.json").read_text(encoding="utf-8"))
        if not previous < min(data) or max(data) != high:
            raise ValueError(f"Wrong page boundary at {page}")
        previous = high
        rows = []
        for key, records in data.items():
            if not records or any(catalog_key(record["number"]) != key for record in records):
                raise ValueError(f"Incorrect key {key}")
            rows.extend(records)
        total += len(rows)
        numbers += len(data)
        payload = json.dumps(rows, ensure_ascii=True, separators=(",", ":"))
        if "$parts$" in payload:
            raise ValueError("Unexpected SQL delimiter in data")
        yield SQL.replace("__DATA__", payload)
    if (total, numbers) != (index["references"], index["numbers"]):
        raise ValueError("Catalog counts differ from the index")


if __name__ == "__main__":
    statements = list(seed_statements(OUTPUT))
    target = Path("datasets/derived/parts-v1.sql")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text("\n".join([START, *statements, FINISH]), encoding="utf-8", newline="\n")
    print(target)
