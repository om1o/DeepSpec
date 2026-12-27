# Phase 8: Supabase Cloud Sync Validation

Phase 8 is not "add Supabase code and hope." It is only done when a real Supabase project can pass an end-to-end sync check.

## Parent-Required Setup

A parent should help with the Supabase account, project ownership, and privacy terms before real users upload scan photos.

For a fresh, isolated QA project, follow these steps. For an existing project, [reconcile its history first](#existing-projects).

1. Create a project.
2. Apply every SQL file in `supabase/migrations` in timestamp order.
3. Enable signup, email and anonymous sign-ins. The [guest flow](../src/services/auth.ts) requires anonymous sign-ins. Use two dedicated confirmed accounts for the isolation test.
4. Confirm the `scan-images` storage bucket is private.
5. Copy the project URL and publishable/anon key.

In `.env.local`:

```bash
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your_publishable_or_anon_key
# Set these only after the matching provider is enabled in Supabase Auth.
VITE_ENABLE_GOOGLE_AUTH=
VITE_ENABLE_GITHUB_AUTH=
```

Do not put a service-role key in `.env.local`, especially not in a `VITE_` variable.

## Existing projects

Run the [read-only inventory](../supabase/diagnostics/backend_inventory.sql) in the intended project's SQL editor. Compare its results and the applied migration history with [this checkout](../supabase/migrations). The inventory checks object presence, table RLS flags and bucket visibility. It cannot detect changes to column constraints.

The repository uses the connected project's applied versions. On 2026-12-27, all 37 versions and names matched through [service outcome consent](../supabase/migrations/20261227035950_service_outcome_evaluation_consent.sql). The earlier 36 entries were preserved. To check another project, compare the filenames in `supabase/migrations` with the read-only result below.

```sql
select version || '_' || name || '.sql' as migration_file
from supabase_migrations.schema_migrations
order by version;
```

For a database built from older repository timestamps, compare the SQL and resulting definitions before applying anything. Do not replay a migration under another timestamp or mark an unapplied change as complete. Two restored migrations cover [client values](../src/types/index.ts) that older checkouts omitted.

| Historical SQL | What to compare |
| --- | --- |
| [Expand founding tester roles](../supabase/migrations/20261001232646_expand_founding_tester_roles.sql) | `waitlist_signups_user_type_check` allows six extra roles, including `mechanic` and `parts_seller`. |
| [Add unsure scan rating](../supabase/migrations/20261002013148_add_unsure_scan_rating.sql) | `scan_lookups_rating_check` and `scan_corrections_rating_check` allow `unsure` alongside `up`, `down` and null. |

Do not replay the full output of `npm run supabase:print-migration` against an initialized database.

## Revision-protected child sync rollout

Apply `20261006230827_scan_lookup_revision.sql`, then
`20261006231715_scan_child_revision.sql`, before releasing the updated client.
The client requires `sync_scan_details`; it fails closed if the RPC is missing.
Both runtime cloud health and `verify:supabase` now exercise that RPC.

The child RPC checks the authenticated owner's committed parent revision and
holds a parent row lock while replacing candidates, evidence, corrections and
the optional job bridge. A stale revision changes nothing; a child error rolls
back the whole child transaction. The parent remains committed, and the device
retains its revision for an explicit retry. Model-run writes keep their existing
`run_key` deduplication, and inspection-only saves keep their separate parent CAS.

Refresh older browser/PWA clients during rollout: direct child-table grants
remain available for existing tooling, so clients predating this RPC still use
their unprotected child-write path. This migration alone does not upgrade them.
Private scans do not require the optional shop migration to call the RPC.

Run `supabase/tests/scan_child_revision.sql` against a disposable database with
the parent, dataset, inspection, shop and revision migrations installed. Its
synthetic fixtures roll back. It covers delayed stale replacements/deletions,
rollback after evidence/job failures, retry behavior, owner isolation, missing
parents/revisions and anonymous execution. The client interleaving regression is
in `src/services/cloudSyncConcurrency.test.ts`.

## Verification Command

For Auth and login provider readiness, run:

```bash
npm run verify:auth
```

The Auth verifier checks that Supabase signup is enabled. It checks Google or GitHub only when `VITE_ENABLE_GOOGLE_AUTH=true` or `VITE_ENABLE_GITHUB_AUTH=true`, so a clean email-only Supabase project does not fail on unconfigured OAuth. For a real password and email-code or magic-link login proof, provide test credentials from a real inbox:

```bash
DEEPSPEC_AUTH_TEST_EMAIL=qa@example.com DEEPSPEC_AUTH_TEST_PASSWORD=... npm run verify:auth
DEEPSPEC_AUTH_SEND_CODE=true DEEPSPEC_AUTH_TEST_EMAIL=qa@example.com npm run verify:auth
DEEPSPEC_AUTH_TEST_EMAIL=qa@example.com DEEPSPEC_AUTH_TEST_EMAIL_CODE=123456 npm run verify:auth
```

Set `DEEPSPEC_AUTH_REQUIRE_CREDENTIALS=true` on release runs that must fail unless password and code entry are proven with a real Supabase session.
You can also pass `--require-credentials` through npm for a one-off strict local gate:

```bash
npm run verify:auth -- --require-credentials
```

Run:

```bash
npm run verify:supabase
```

The verifier must:

1. Check that signup, guest access and email sign-in are enabled.
1. Sign in with both confirmed QA accounts and verify their user IDs differ before writing fixtures.
2. Upload a tiny private test image to `scan-images`.
3. Upsert a test row in `public.scan_lookups` with image hash, MIME type, and byte length metadata.
4. Write representative durable dataset detail rows in `public.scan_candidates`, `public.scan_evidence`, `public.scan_corrections`, `public.scan_model_runs`, and `public.sync_events`.
5. Read the parent scan row and every detail table back as the owner.
6. Prove the second confirmed account cannot read the owner's parent scan rows or detail rows.
7. Download the private image as the owner.
8. Delete the sync audit event, test row, and test image.

If any step fails, Phase 8 is not complete yet. Fix the Supabase config, migration, bucket, Auth setting, or RLS policy, then run the verifier again.

## If Confirmed Sign-In Fails

Set `DEEPSPEC_AUTH_TEST_EMAIL` and `DEEPSPEC_AUTH_TEST_PASSWORD` for the owner,
and `DEEPSPEC_AUTH_TEST_OTHER_EMAIL` and `DEEPSPEC_AUTH_TEST_OTHER_PASSWORD` for
a separate confirmed QA account. These are dedicated test accounts in the target
project, not customer accounts. Keep credentials in local secret storage or CI
secrets; never commit them. Password whitespace is significant.

The verifier fails before fixture writes if either identity is missing,
unconfirmed, anonymous, or the same account. Check the target project, credentials,
confirmation status and Supabase Auth logs. Guest access cannot replace a
confirmed QA account. `npm run supabase:print-auth-diagnostics` prints read-only schema and
trigger diagnostics when account provisioning encounters a database error.

Billing checkout uses the owner QA credentials without making a payment. Billing
webhook replay instead provisions a fresh confirmed disposable identity with the
server-only admin key, signs in through the public client, and removes that identity
and its synthetic entitlement on completion or failure. `--keep-entitlement`
intentionally retains both for investigation. Never use real customer identities
for synthetic billing grants. Live verification remains a separate release gate.

## GitHub Actions

The GitHub CI workflow runs `npm run check` on pushes and pull requests. It also runs `npm run verify:supabase` when these repository secrets are configured:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `DEEPSPEC_AUTH_TEST_EMAIL` / `DEEPSPEC_AUTH_TEST_PASSWORD`
- `DEEPSPEC_AUTH_TEST_OTHER_EMAIL` / `DEEPSPEC_AUTH_TEST_OTHER_PASSWORD`

When configuration is missing, the [CI workflow](../.github/workflows/ci.yml) fails on `main`, PRs targeting `main` and `codex/production-readiness-release*` branches. Other branch pushes can skip verification with a warning. Check the auth and cloud steps separately.

Do not start Phase 9 until both confirmed QA accounts can sign in and the verifier passes.

## If scan_lookups Is Missing From The Schema Cache

If the verifier says `Could not find the table 'public.scan_lookups' in the schema cache`, the DeepSpec migration has not been applied to that Supabase project, the `public` schema is not exposed to the Data API, or the Data API schema cache has not refreshed yet.

1. Confirm the target project and inspect `public.scan_lookups` in the [inventory](#existing-projects).
2. If the table is absent, identify the missing migration and review its dependencies. If present, check Data API exposure, grants and schema cache refresh.
3. After the cause is resolved, rerun `npm run verify:supabase` with the two dedicated accounts. This writes and cleans up test fixtures.

## Phone Acceptance Test

After the command passes:

1. Run `npm run dev`.
2. Open the app on a phone through HTTPS.
3. Scan a harmless car part.
4. Open the saved result.
5. Tap `Sync this scan`.
6. Verify Supabase Storage has the uploaded image under the authenticated user's folder.
7. Verify `public.scan_lookups` has the scan row with category, training label/status, rating, correction, notes, and result JSON.
8. Verify `public.scan_candidates`, `public.scan_evidence`, `public.scan_corrections`, `public.scan_model_runs`, and `public.sync_events` have the matching durable dataset records for the scan.

Do not move to a dataset review dashboard until this passes.
