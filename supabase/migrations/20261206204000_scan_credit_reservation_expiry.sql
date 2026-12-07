-- Add bounded expiry and auditable fail-closed reconciliation for paid scan
-- credit reservations. If a serverless handler crashes between reserve and
-- finalize, stale holds no longer persist forever across billing cycles, while
-- unknown provider outcomes still settle fail-closed by default so spend cannot
-- silently exceed the paid allowance.
alter table public.scan_credit_reservations
  add column if not exists expires_at timestamptz;

update public.scan_credit_reservations
  set expires_at = created_at + interval '15 minutes'
  where expires_at is null;

alter table public.scan_credit_reservations
  alter column expires_at set default (now() + interval '15 minutes'),
  alter column expires_at set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'scan_credit_reservations_expires_after_created'
      and conrelid = 'public.scan_credit_reservations'::regclass
  ) then
    alter table public.scan_credit_reservations
      add constraint scan_credit_reservations_expires_after_created
      check (expires_at > created_at);
  end if;
end;
$$;

create index if not exists scan_credit_reservations_expires_idx
  on public.scan_credit_reservations (expires_at);

create index if not exists scan_credit_reservations_user_expires_idx
  on public.scan_credit_reservations (user_id, expires_at);

-- Append-only service audit ledger recording every expired reservation settled
-- or explicitly released by an operator after verifying provider logs.
create table if not exists public.scan_credit_reservation_expirations (
  reservation_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  reservation_created_at timestamptz not null,
  expired_at timestamptz not null,
  reconciled_at timestamptz not null default now(),
  outcome text not null check (outcome in ('charged', 'released', 'expired_inactive')),
  reason text not null check (length(trim(reason)) between 1 and 120)
);

create index if not exists scan_credit_reservation_expirations_user_idx
  on public.scan_credit_reservation_expirations (user_id, reconciled_at desc);

alter table public.scan_credit_reservation_expirations enable row level security;
revoke all on public.scan_credit_reservation_expirations from public, anon, authenticated, service_role;
grant select, insert on public.scan_credit_reservation_expirations to service_role;

do $$
begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on table public.scan_credit_reservation_expirations from public, anon, authenticated, service_role';
  end if;
end;
$$;

-- Reconcile expired reservations in deterministic lock order
-- (free_scan_usage -> billing_entitlements -> scan_credit_reservations).
-- Default p_charge_unknown = true fails closed: unknown provider outcomes
-- consume one paid credit in the active period rather than silently authorizing
-- extra spend, while removing the zombie hold so future billing periods stay
-- clean. Passing p_charge_unknown = false lets an operator release expired
-- holds after confirming in provider logs that no inference occurred.
create or replace function public.reconcile_expired_scan_credit_reservations(
  p_as_of timestamptz default now(),
  p_charge_unknown boolean default true,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_as_of timestamptz := coalesce(p_as_of, now());
  v_charge_unknown boolean := coalesce(p_charge_unknown, true);
  v_user_id uuid;
  v_entitlement public.billing_entitlements%rowtype;
  v_reservation public.scan_credit_reservations%rowtype;
  v_outcome text;
  v_reason text;
  v_charged_count integer := 0;
  v_released_count integer := 0;
  v_inactive_count integer := 0;
  v_reconciled_ids uuid[] := array[]::uuid[];
begin
  for v_user_id in
    select distinct r.user_id
    from public.scan_credit_reservations r
    where r.expires_at <= v_as_of
      and (p_user_id is null or r.user_id = p_user_id)
    order by r.user_id asc
  loop
    insert into public.free_scan_usage(user_id) values (v_user_id) on conflict do nothing;
    perform 1 from public.free_scan_usage where user_id = v_user_id for update;
    select * into v_entitlement from public.billing_entitlements where user_id = v_user_id for update;

    for v_reservation in
      select *
      from public.scan_credit_reservations
      where user_id = v_user_id
        and expires_at <= v_as_of
      order by created_at asc, id asc
      for update
    loop
      if v_entitlement.status = 'active' and v_charge_unknown then
        v_outcome := 'charged';
        v_reason := 'expired_reservation_fail_closed';
        update public.billing_entitlements
          set scans_used = scans_used + 1, updated_at = now()
          where user_id = v_user_id;
        v_charged_count := v_charged_count + 1;
      elsif v_entitlement.status = 'active' then
        v_outcome := 'released';
        v_reason := 'expired_reservation_operator_release';
        v_released_count := v_released_count + 1;
      else
        v_outcome := 'expired_inactive';
        v_reason := 'expired_reservation_inactive_entitlement';
        v_inactive_count := v_inactive_count + 1;
      end if;

      insert into public.scan_credit_reservation_expirations (
        reservation_id,
        user_id,
        reservation_created_at,
        expired_at,
        reconciled_at,
        outcome,
        reason
      ) values (
        v_reservation.id,
        v_reservation.user_id,
        v_reservation.created_at,
        v_reservation.expires_at,
        now(),
        v_outcome,
        v_reason
      )
      on conflict (reservation_id) do nothing;

      delete from public.scan_credit_reservations
        where id = v_reservation.id and user_id = v_user_id;

      v_reconciled_ids := array_append(v_reconciled_ids, v_reservation.id);
    end loop;
  end loop;

  return jsonb_build_object(
    'as_of', v_as_of,
    'charge_unknown', v_charge_unknown,
    'reconciled_count', coalesce(array_length(v_reconciled_ids, 1), 0),
    'charged_count', v_charged_count,
    'released_count', v_released_count,
    'inactive_count', v_inactive_count,
    'reservation_ids', to_jsonb(v_reconciled_ids)
  );
end;
$$;

-- Keep the exact two-argument signature for callers. Before counting active
-- pending holds, settle any expired holds for this user fail-closed so zombie
-- rows cannot leak across billing cycles while preserving spend bounds.
create or replace function public.reserve_scan_credit(p_user_id uuid, p_free_eligible boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  entitlement public.billing_entitlements%rowtype;
  free_used integer;
  pending bigint;
  reservation_id uuid;
  reservation_expires_at timestamptz;
  expired_row public.scan_credit_reservations%rowtype;
  expired_outcome text;
  expired_reason text;
begin
  -- The first-use insert and row lock serialize every reservation for this user.
  insert into public.free_scan_usage(user_id) values (p_user_id) on conflict do nothing;
  select scans_used into free_used from public.free_scan_usage where user_id = p_user_id for update;
  select * into entitlement from public.billing_entitlements where user_id = p_user_id for update;

  for expired_row in
    select *
    from public.scan_credit_reservations
    where user_id = p_user_id
      and expires_at <= now()
    order by created_at asc, id asc
    for update
  loop
    if entitlement.status = 'active' then
      expired_outcome := 'charged';
      expired_reason := 'reserve_expired_fail_closed';
      update public.billing_entitlements
        set scans_used = scans_used + 1, updated_at = now()
        where user_id = p_user_id
        returning * into entitlement;
    else
      expired_outcome := 'expired_inactive';
      expired_reason := 'reserve_expired_inactive_entitlement';
    end if;

    insert into public.scan_credit_reservation_expirations (
      reservation_id,
      user_id,
      reservation_created_at,
      expired_at,
      reconciled_at,
      outcome,
      reason
    ) values (
      expired_row.id,
      expired_row.user_id,
      expired_row.created_at,
      expired_row.expires_at,
      now(),
      expired_outcome,
      expired_reason
    )
    on conflict (reservation_id) do nothing;

    delete from public.scan_credit_reservations
      where id = expired_row.id and user_id = p_user_id;
  end loop;

  if entitlement.status = 'active' then
    select count(*) into pending from public.scan_credit_reservations
      where user_id = p_user_id;
    if entitlement.scans_used + pending >= entitlement.scan_allowance then
      return jsonb_build_object('ok', false);
    end if;
    insert into public.scan_credit_reservations(user_id, expires_at)
      values (p_user_id, now() + interval '15 minutes')
      returning id, expires_at into reservation_id, reservation_expires_at;
    return jsonb_build_object(
      'ok', true,
      'reservation_id', reservation_id,
      'expires_at', reservation_expires_at
    );
  end if;
  if not coalesce(p_free_eligible, false) or free_used >= 5 then
    return jsonb_build_object('ok', false);
  end if;
  update public.free_scan_usage set scans_used = scans_used + 1 where user_id = p_user_id;
  return jsonb_build_object('ok', true, 'reservation_id', null);
end;
$$;

revoke all on function public.reserve_scan_credit(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.reserve_scan_credit(uuid, boolean) to service_role;

revoke all on function public.reconcile_expired_scan_credit_reservations(timestamptz, boolean, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.reconcile_expired_scan_credit_reservations(timestamptz, boolean, uuid)
  to service_role;

notify pgrst, 'reload schema';
