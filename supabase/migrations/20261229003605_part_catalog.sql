-- Public-source reference material only. A label lookup is not a fitment decision.
create table private.part_catalog (
  source text not null,
  ref text not null,
  number text not null check (number collate "C" ~ '^[A-Za-z0-9]+([.-][A-Za-z0-9]+)*$'),
  number_key text generated always as (upper(replace(number, '-', '') collate "C")) stored,
  name text not null check (length(btrim(name)) between 1 and 180),
  company text not null check (length(btrim(company)) between 1 and 100),
  context text not null check (length(btrim(context)) between 1 and 180),
  models integer,
  side text,
  primary key (number_key, source, ref, number),
  check (length(number_key) between 5 and 32 and number_key ~ '[0-9]'
    and number_key !~ '^[0.]+$' and number_key not like '%XX%'),
  check (
    (source = 'epa-hd-2026-10' and ref ~ '^[1-9][0-9]{0,6}$'
      and models is not null and models > 0 and side is null)
    or (source = 'maplev-2026-10' and ref ~ '^P-[0-9]{3}$'
      and models is null and side is not null and side in ('', 'Left', 'Right'))
  )
);

-- The app reads a reviewed static export. Keep SQL access limited to the database owner.
alter table private.part_catalog enable row level security;
revoke all on private.part_catalog from public, anon, authenticated, service_role;
