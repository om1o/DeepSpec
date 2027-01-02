-- Run as an administrator on a disposable database after the shop migrations.
-- Synthetic identities, jobs and scans are rolled back together.
begin;
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.job_scans'::regclass
      and conname = 'job_scans_job_org_fk'
      and contype = 'f'
  ) then
    raise exception 'job_scans is not bound to the job organization';
  end if;

  if has_column_privilege('authenticated', 'public.shop_jobs', 'org_id', 'update')
    or has_column_privilege('authenticated', 'public.shop_jobs', 'created_by_user_id', 'update') then
    raise exception 'Authenticated clients can rewrite shop job identity';
  end if;

  if has_column_privilege('authenticated', 'public.job_scans', 'job_id', 'update')
    or has_column_privilege('authenticated', 'public.job_scans', 'user_id', 'update')
    or has_column_privilege('authenticated', 'public.job_scans', 'scan_local_id', 'update') then
    raise exception 'Authenticated clients can rewrite job scan identity';
  end if;

  if not has_column_privilege('authenticated', 'public.shop_jobs', 'status', 'update')
    or not has_column_privilege('authenticated', 'public.job_scans', 'org_id', 'update')
    or not has_column_privilege('authenticated', 'public.job_scans', 'review_status', 'update') then
    raise exception 'Expected shop workflow updates are unavailable';
  end if;
end;
$$;

do $$
declare
  technician uuid := gen_random_uuid();
  viewer uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  shop uuid := gen_random_uuid();
  job uuid := gen_random_uuid();
  scan_id text := 'qa-shop-' || gen_random_uuid()::text;
begin
  insert into auth.users(id) values (technician), (viewer), (outsider);
  insert into public.organizations(id, owner_user_id, name, slug)
    values (shop, technician, 'Fixture shop', 'qa-' || shop::text);
  insert into public.organization_members(org_id, user_id, role)
    values (shop, technician, 'owner'), (shop, viewer, 'viewer');

  perform set_config('request.jwt.claim.sub', technician::text, true);
  perform set_config('role', 'authenticated', true);
  insert into public.scan_lookups(user_id, local_id, created_at, captured_at, result_json)
    values (technician, scan_id, now(), now(), '{"partName":"Alternator"}');
  insert into public.shop_jobs(id, org_id, created_by_user_id, title, year, make, model, symptom, technician_name)
    values (job, shop, technician, 'Charging check', '2019', 'Honda', 'Civic', 'Check connector', 'QA tech');
  insert into public.job_scans(org_id, job_id, user_id, scan_local_id)
    values (shop, job, technician, scan_id);
  update public.shop_jobs set status = 'ready_for_review' where id = job;
  if not found then raise exception 'Owner could not submit the job for review'; end if;

  perform set_config('request.jwt.claim.sub', viewer::text, true);
  if not exists (select 1 from public.shop_jobs where id = job and status = 'ready_for_review')
    or not exists (select 1 from public.job_scans where job_id = job and scan_local_id = scan_id) then
    raise exception 'Shop viewer could not see the job and linked scan';
  end if;
  if exists (select 1 from public.scan_lookups where user_id = technician and local_id = scan_id) then
    raise exception 'Shop membership exposed a private scan';
  end if;
  update public.shop_jobs set status = 'closed' where id = job;
  if found then raise exception 'Read-only viewer closed the job'; end if;

  perform set_config('request.jwt.claim.sub', outsider::text, true);
  if exists (select 1 from public.shop_jobs where id = job)
    or exists (select 1 from public.job_scans where job_id = job) then
    raise exception 'Unrelated account could see a shop job or scan link';
  end if;
end;
$$;
rollback;
