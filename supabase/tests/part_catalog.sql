-- Only run on a disposable database.
begin;

insert into private.part_catalog (source, ref, number, name, company, context, models)
values ('epa-hd-2026-10', '999990', '001-AB5', 'Test one', 'A', 'Sample A', 1),
       ('epa-hd-2026-10', '999991', '001AB5', 'Test two', 'B', 'Sample B', 2),
       ('epa-hd-2026-10', '999992', '001AB6', 'Revision', 'B', 'Sample B', 1);

insert into private.part_catalog (source, ref, number, name, company, context, models)
values ('epa-hd-2018-11', '1996-2011 E8', '004981', 'Pump', 'A', 'Sample A', 1),
       ('epa-hd-2026-10', '999993', '9999999', 'Held for review', 'A', 'Sample A', 1);

insert into private.part_catalog (source, ref, number, name, company, context)
values ('hdasher-2026-12', 'DO-3530', 'HU8007/1z', 'Oil filter', 'MANN-FILTER', 'OD 76.5 × ID 29 × H 110.5')
on conflict (number_key, source, ref, number) do nothing;

do $$
declare
  role_name text;
  operation text;
begin
  if not exists (select 1 from private.part_catalog
                 where number_key = 'HU8007/1Z' and ref = 'DO-3530' and is_listed) then
    raise exception 'A filter revision was lost';
  end if;
  begin
    insert into private.part_catalog (source, ref, number, name, company, context)
    values ('hdasher-2026-12', 'DO-3530', 'AB123/1-2', 'Oil filter', 'MAHLE', 'Sample');
    raise exception 'Ambiguous filter suffix accepted';
  exception when check_violation then null;
  end;
  begin
    insert into private.part_catalog (source, ref, number, name, company, context, models)
    values ('epa-hd-2026-10', '999994', 'AB123/2', 'Pump', 'A', 'Sample', 1);
    raise exception 'Accepted a supplier-only number format in an engine filing';
  exception when check_violation then null;
  end;
  if not exists (select 1 from private.part_catalog where number = '004981' and is_listed)
     or exists (select 1 from private.part_catalog where number = '9999999' and is_listed) then
    raise exception 'Archive or placeholder filter failed';
  end if;
  begin
    insert into private.part_catalog (source, ref, number, name, company, context, models)
    values ('epa-hd-2018-11', '1996-2011 D8', '004981', 'Wrong column', 'A', 'Sample A', 1);
    raise exception 'Archive reference without a part number cell accepted';
  exception when check_violation then null;
  end;
  if (select count(*) from private.part_catalog where number_key = '001AB5') <> 2
     or exists (select 1 from private.part_catalog where number_key = '1AB5') then
    raise exception 'Leading zeros, identifier collisions or revision boundary lost';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'private.part_catalog'::regclass) then
    raise exception 'Missing catalog RLS';
  end if;
  foreach role_name in array array['anon', 'authenticated', 'service_role'] loop
    foreach operation in array array['select', 'insert', 'update', 'delete'] loop
      if has_table_privilege(role_name, 'private.part_catalog', operation) then
        raise exception 'Unexpected % privilege for %', operation, role_name;
      end if;
    end loop;
  end loop;
  begin
    insert into private.part_catalog (source, ref, number, name, company, context, models)
    values ('epa-hd-2026-10', '999990', '001-AB5', 'Duplicate', 'A', 'Sample A', 1);
    raise exception 'Duplicate source reference accepted';
  exception when unique_violation then null;
  end;
  begin
    insert into private.part_catalog (source, ref, number, name, company, context, models)
    values ('epa-hd-2026-10', '999993', '000000', 'Placeholder', 'A', 'Sample A', 1);
    raise exception 'Placeholder accepted';
  exception when check_violation then null;
  end;
end;
$$;

rollback;
