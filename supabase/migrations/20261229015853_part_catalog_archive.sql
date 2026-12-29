-- Only publish an identifier once it is safe to look up. Preserve suspect source rows for review.
alter table private.part_catalog
  add column is_listed boolean generated always as (
    upper(replace(number, '-', '') collate "C") not in ('00000000AA', '1234567', '9999999', '99999999')
  ) stored,
  drop constraint part_catalog_check,
  add constraint part_catalog_source_check check (
    (source = 'epa-hd-2026-10' and ref ~ '^[1-9][0-9]{0,6}$'
      and models is not null and models > 0 and side is null)
    or (source = 'epa-hd-2018-11' and ref ~ '^(1996-2011|2012-2016) ([EFGHILNPRTVXZ]|AB)[1-9][0-9]{0,5}$'
      and models is not null and models > 0 and side is null)
    or (source = 'maplev-2026-10' and ref ~ '^P-[0-9]{3}$'
      and models is null and side is not null and side in ('', 'Left', 'Right'))
  );
