-- Keep supplier revision suffixes intact. Restrict this extra syntax to filter listings.
alter table private.part_catalog
  drop constraint part_catalog_number_check,
  add constraint part_catalog_number_check check (
    number collate "C" ~ '^[A-Za-z0-9]+([.-][A-Za-z0-9]+)*$'
    or (source = 'hdasher-2026-12'
      and number collate "C" ~ '^[A-Za-z][A-Za-z0-9]*(-[A-Za-z0-9]+)*(/[A-Za-z0-9]{1,3})+$')
  ),
  drop constraint part_catalog_source_check,
  add constraint part_catalog_source_check check (
    (source = 'epa-hd-2026-10' and ref ~ '^[1-9][0-9]{0,6}$'
      and models is not null and models > 0 and side is null)
    or (source = 'epa-hd-2018-11' and ref ~ '^(1996-2011|2012-2016) ([EFGHILNPRTVXZ]|AB)[1-9][0-9]{0,5}$'
      and models is not null and models > 0 and side is null)
    or (source = 'maplev-2026-10' and ref ~ '^P-[0-9]{3}$'
      and models is null and side is not null and side in ('', 'Left', 'Right'))
    or (source = 'hdasher-2026-12' and ref ~ '^D[ACO]-[0-9]{4}(/[24])?[A-Z]?$'
      and name in ('Oil filter', 'Engine air filter', 'Cabin air filter')
      and company in ('OE', 'HDASHER', 'MANN-FILTER', 'MAHLE', 'BOSCH', 'HENGST', 'SOFIMA')
      and models is null and side is null)
  );
