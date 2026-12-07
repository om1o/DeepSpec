-- Run after the billing entitlement, free_scan_usage, and scan_credit_reservation_expiry
-- migrations. All fixtures roll back.
begin;
do $$
declare
  paid_id uuid := gen_random_uuid();
  canceled_id uuid := gen_random_uuid();
  hold uuid;
  second_hold uuid;
  result jsonb;
  reconcile jsonb;
  used integer;
  audit_outcome text;
begin
  insert into auth.users(id) values (paid_id), (canceled_id);

  insert into public.billing_entitlements(user_id, plan_id, stripe_customer_id, status, scan_allowance, scans_used)
    values (paid_id, 'plus_monthly', 'qa-expiry-paid', 'active', 2, 0);

  -- 1. New paid reservations include an expires_at timestamp after created_at.
  result := public.reserve_scan_credit(paid_id, false);
  hold := (result->>'reservation_id')::uuid;
  if result->>'ok' <> 'true' or hold is null or result->>'expires_at' is null then
    raise exception 'Paid reservation missing id or expires_at';
  end if;
  if not exists (
    select 1 from public.scan_credit_reservations
    where id = hold and expires_at > created_at
  ) then
    raise exception 'Reservation expires_at not strictly after created_at';
  end if;

  -- 2. Unexpired holds are untouched by reconciliation.
  reconcile := public.reconcile_expired_scan_credit_reservations(now(), true, paid_id);
  if (reconcile->>'reconciled_count')::integer <> 0 then
    raise exception 'Unexpired hold was reconciled early';
  end if;

  -- 3. An expired hold on an active entitlement settles fail-closed on the next
  -- reserve_scan_credit call: charged once, zombie removed, audit recorded.
  update public.scan_credit_reservations
    set created_at = now() - interval '20 minutes',
        expires_at = now() - interval '5 minutes'
    where id = hold;

  result := public.reserve_scan_credit(paid_id, false);
  second_hold := (result->>'reservation_id')::uuid;
  if result->>'ok' <> 'true' or second_hold is null then
    raise exception 'Second paid reservation failed after single expired hold';
  end if;
  if exists (select 1 from public.scan_credit_reservations where id = hold) then
    raise exception 'Expired hold was not removed during reserve_scan_credit';
  end if;
  select scans_used into used from public.billing_entitlements where user_id = paid_id;
  if used <> 1 then
    raise exception 'Expired hold did not settle fail-closed into scans_used (got %)', used;
  end if;
  select outcome into audit_outcome
    from public.scan_credit_reservation_expirations
    where reservation_id = hold;
  if audit_outcome <> 'charged' then
    raise exception 'Expected charged audit row for fail-closed expiry (got %)', audit_outcome;
  end if;

  -- 4. A third attempt is still rejected (1 charged + 1 active hold = allowance 2).
  if public.reserve_scan_credit(paid_id, true)->>'ok' <> 'false' then
    raise exception 'Fail-closed expiry allowed overbooking or free fallthrough';
  end if;

  -- 5. Late finalize_scan_credit for an already-reconciled hold is an idempotent no-op.
  perform public.finalize_scan_credit(paid_id, hold, true);
  select scans_used into used from public.billing_entitlements where user_id = paid_id;
  if used <> 1 then
    raise exception 'Late finalize double-charged an already-reconciled hold';
  end if;

  -- 6. Operator-audited release (p_charge_unknown => false) releases expired
  -- holds without charging scans_used and writes a 'released' audit row.
  update public.scan_credit_reservations
    set created_at = now() - interval '25 minutes',
        expires_at = now() - interval '10 minutes'
    where id = second_hold;

  reconcile := public.reconcile_expired_scan_credit_reservations(now(), false, paid_id);
  if (reconcile->>'reconciled_count')::integer <> 1
    or (reconcile->>'released_count')::integer <> 1
    or (reconcile->>'charged_count')::integer <> 0 then
    raise exception 'Operator release returned unexpected summary: %', reconcile;
  end if;
  select scans_used into used from public.billing_entitlements where user_id = paid_id;
  if used <> 1 then
    raise exception 'Operator release unexpectedly charged scans_used';
  end if;
  select outcome into audit_outcome
    from public.scan_credit_reservation_expirations
    where reservation_id = second_hold;
  if audit_outcome <> 'released' then
    raise exception 'Expected released audit row (got %)', audit_outcome;
  end if;

  -- 7. After period reset, no zombie holds remain to reduce the new period's allowance.
  update public.billing_entitlements set scans_used = 0 where user_id = paid_id;
  result := public.reserve_scan_credit(paid_id, false);
  hold := (result->>'reservation_id')::uuid;
  result := public.reserve_scan_credit(paid_id, false);
  second_hold := (result->>'reservation_id')::uuid;
  if hold is null or second_hold is null then
    raise exception 'Full next-period allowance was not available after reconciliation';
  end if;
  perform public.finalize_scan_credit(paid_id, hold, false);
  perform public.finalize_scan_credit(paid_id, second_hold, false);

  -- 8. Expired hold on a canceled/inactive entitlement cleans up as expired_inactive
  -- without mutating free_scan_usage or inactive scans_used.
  insert into public.billing_entitlements(user_id, plan_id, stripe_customer_id, status, scan_allowance, scans_used)
    values (canceled_id, 'plus_monthly', 'qa-expiry-canceled', 'active', 2, 0);
  result := public.reserve_scan_credit(canceled_id, false);
  hold := (result->>'reservation_id')::uuid;
  update public.billing_entitlements set status = 'canceled' where user_id = canceled_id;
  update public.scan_credit_reservations
    set created_at = now() - interval '30 minutes',
        expires_at = now() - interval '15 minutes'
    where id = hold;

  reconcile := public.reconcile_expired_scan_credit_reservations(now(), true, canceled_id);
  if (reconcile->>'inactive_count')::integer <> 1
    or (reconcile->>'charged_count')::integer <> 0 then
    raise exception 'Inactive expired hold returned unexpected summary: %', reconcile;
  end if;
  if (select scans_used from public.billing_entitlements where user_id = canceled_id) <> 0 then
    raise exception 'Inactive expired hold mutated canceled scans_used';
  end if;
  if (select scans_used from public.free_scan_usage where user_id = canceled_id) <> 0 then
    raise exception 'Inactive expired hold mutated free_scan_usage';
  end if;
  if (select outcome from public.scan_credit_reservation_expirations where reservation_id = hold) <> 'expired_inactive' then
    raise exception 'Expected expired_inactive audit row';
  end if;

  -- 9. Privileges: clients cannot read/write audit table or call reconciliation RPC;
  -- service_role audit ledger is append-only (SELECT + INSERT only).
  if has_function_privilege('anon', 'public.reconcile_expired_scan_credit_reservations(timestamptz,boolean,uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.reconcile_expired_scan_credit_reservations(timestamptz,boolean,uuid)', 'execute')
    or has_table_privilege('anon', 'public.scan_credit_reservation_expirations', 'select')
    or has_table_privilege('authenticated', 'public.scan_credit_reservation_expirations', 'select')
    or has_table_privilege('authenticated', 'public.scan_credit_reservation_expirations', 'insert')
    or has_table_privilege('authenticated', 'public.scan_credit_reservation_expirations', 'truncate')
    or has_table_privilege('authenticated', 'public.scan_credit_reservation_expirations', 'references')
    or has_table_privilege('authenticated', 'public.scan_credit_reservation_expirations', 'trigger') then
    raise exception 'Clients have unexpected access to reservation expiration objects';
  end if;
  if not has_table_privilege('service_role', 'public.scan_credit_reservation_expirations', 'select')
    or not has_table_privilege('service_role', 'public.scan_credit_reservation_expirations', 'insert')
    or has_table_privilege('service_role', 'public.scan_credit_reservation_expirations', 'update')
    or has_table_privilege('service_role', 'public.scan_credit_reservation_expirations', 'delete')
    or has_table_privilege('service_role', 'public.scan_credit_reservation_expirations', 'truncate') then
    raise exception 'Service reservation expiration ledger must be append-only';
  end if;
end;
$$;

-- Verify SECURITY INVOKER execution as service_role.
set local role service_role;
select public.reconcile_expired_scan_credit_reservations(now(), true, null);
reset role;
rollback;
