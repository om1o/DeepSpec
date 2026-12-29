-- Read-only check of DeepSpec objects declared in supabase/migrations.
-- Run with catalog and storage.buckets access. Object presence does not verify
-- columns, policies, grants, trigger bindings, applied versions or user access.
with expected(area, kind, object_name) as (
  values
    ('Catalog', 'table', 'private.part_catalog'),
    ('Scans', 'table', 'public.scan_lookups'),
    ('Scans', 'table', 'public.scan_model_runs'),
    ('Scans', 'table', 'public.scan_candidates'),
    ('Scans', 'table', 'public.scan_evidence'),
    ('Scans', 'table', 'public.scan_corrections'),
    ('Scans', 'table', 'public.sync_events'),
    ('Scans', 'function', 'public.sync_scan_details(text,bigint,jsonb,jsonb,jsonb,jsonb)'),
    ('Scans', 'function', 'private.guard_scan_lookup_revision()'),
    ('Scans', 'bucket', 'scan-images'),
    ('Inspection', 'table', 'public.component_maps'),
    ('Inspection', 'table', 'public.human_service_records'),
    ('Inspection', 'table', 'public.inspection_comparisons'),
    ('Inspection', 'table', 'public.diagnostic_reports'),
    ('Inspection', 'function', 'private.guard_component_map()'),
    ('Inspection', 'function', 'private.guard_human_service_record()'),
    ('Inspection', 'function', 'private.guard_inspection_comparison()'),
    ('Inspection', 'function', 'private.guard_diagnostic_report()'),
    ('Inspection', 'function', 'private.valid_diagnostic_timestamp(jsonb)'),
    ('Shop', 'table', 'public.organizations'),
    ('Shop', 'table', 'public.organization_members'),
    ('Shop', 'table', 'public.shop_feedback_permissions'),
    ('Shop', 'table', 'public.shop_jobs'),
    ('Shop', 'table', 'public.job_scans'),
    ('Feedback', 'table', 'public.waitlist_signups'),
    ('Feedback', 'table', 'public.feedback_submissions'),
    ('Feedback', 'table', 'public.feedback_reviews'),
    ('Feedback', 'view', 'public.feedback_review_queue'),
    ('Feedback', 'function', 'public.clear_feedback_link_on_owner_removal()'),
    ('Feedback', 'function', 'public.enforce_form_write_quota()'),
    ('Rate limits', 'table', 'public.rate_limit_hits'),
    ('Rate limits', 'function', 'public.check_rate_limit(text,integer,integer)'),
    ('Rate limits', 'function', 'public.cleanup_rate_limit_hits()'),
    ('Billing', 'table', 'public.billing_entitlements'),
    ('Billing', 'table', 'public.billing_purchase_events'),
    ('Billing', 'table', 'public.free_scan_usage'),
    ('Billing', 'table', 'public.scan_credit_reservations'),
    ('Billing', 'function', 'public.apply_billing_purchase(text,text,uuid,text,text,text,text,text,integer,timestamptz,boolean)'),
    ('Billing', 'function', 'public.reserve_scan_credit(uuid,boolean)'),
    ('Billing', 'function', 'public.finalize_scan_credit(uuid,uuid,boolean)'),
    ('Dataset', 'table', 'public.scan_training_consent'),
    ('Dataset', 'table', 'public.scan_training_reviews'),
    ('Dataset', 'table', 'public.dataset_versions'),
    ('Dataset', 'table', 'public.dataset_members'),
    ('Dataset', 'view', 'public.scan_training_review_queue'),
    ('Dataset', 'view', 'public.dataset_export_queue'),
    ('Dataset', 'function', 'private.stamp_scan_training_consent()'),
    ('Dataset', 'function', 'private.reject_dataset_update()'),
    ('Service outcomes', 'table', 'public.service_outcome_consents'),
    ('Service outcomes', 'table', 'public.dataset_outcome_reviews'),
    ('Service outcomes', 'view', 'public.dataset_outcome_export_queue'),
    ('Service outcomes', 'function', 'private.stamp_service_outcome_consent()')
),
inventory as (
  select area, kind, object_name,
    case
      when kind = 'function' then
        case when to_regprocedure(object_name) is null then 'missing' else 'present' end
      when kind = 'bucket' then
        case when b.id is null then 'missing' when b.public is false then 'private' else 'check visibility' end
      when c.oid is null then 'missing'
      when kind = 'view' and c.relkind = 'v' then 'present'
      when kind = 'table' and c.relkind in ('r', 'p') then
        case when c.relrowsecurity then 'RLS enabled' else 'RLS disabled' end
      else 'wrong object type'
    end as status
  from expected
  left join pg_catalog.pg_class c
    on c.oid = to_regclass(case when kind in ('table', 'view') then object_name end)
  left join storage.buckets b on kind = 'bucket' and b.id = object_name
)
select area, kind, object_name, status
from inventory
order by status in ('present', 'RLS enabled', 'private'), area, kind, object_name;
