-- Disposable local PostgreSQL only. Run after the catalog migration.
-- Synthetic rows use the real constraints and index, never the real table.
begin;
create temporary table catalog_bench (like private.part_catalog including all) on commit drop;

insert into catalog_bench (source, ref, number, name, company, context, models)
select 'epa-hd-2026-10', i::text, 'QA-' || lpad(i::text, 7, '0') || '-R1',
       'Synthetic item ' || i, 'Test only', 'Fixture', 1
from generate_series(1, 2000000) i;
analyze catalog_bench;

explain (analyze, buffers, format json)
select * from catalog_bench where number_key in ('QA0000001R1', 'QA2000000R1');

-- Check every distinct key in a permuted order so sorting or counting rows
-- cannot mask a wrong reference. A missing lookup also counts as a failure.
do $$
declare
  wrong bigint;
begin
  select count(*) into wrong
  from (select 1 + ((i::bigint * 65537) % 2000000) as probe from generate_series(0, 1999999) i) p
  where (select b.name from catalog_bench b
         where b.number_key = 'QA' || lpad(p.probe::text, 7, '0') || 'R1')
        is distinct from 'Synthetic item ' || p.probe;
  if wrong <> 0 then raise exception '% mismatched catalog numbers', wrong; end if;
  if exists (select 1 from catalog_bench where number_key in ('QA2000001R1', 'QA0000001R2')) then
    raise exception 'Matched a missing number or wrong revision';
  end if;
end;
$$;

select count(*) as checked, pg_total_relation_size('catalog_bench') as bytes
from catalog_bench;
rollback;
