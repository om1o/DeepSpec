# DeepSpec backend and tools

[API routes](#request-paths) · [Configuration](#shared-code-and-configuration) · [Database](#supabase-data-and-sql-checks) · [Local checks](#development-and-local-checks) · [Supabase tools](#supabase-tools) · [AI and data](#datasets-ai-evaluation-and-diagnostics) · [QA](#browser-and-device-qa) · [Billing](#billing-and-release-evidence) · [Workflows](#workflows-and-supporting-modules)

Use this directory from the repository root with Node 22. **`npm run tools -- billing`** searches these tables and migration filenames locally. Try `identify`, `scan_credit`, `outcome`, `phone` or `supabase sync`. Words match together, in any order. `npm run tools` lists the directory. Neither command loads credentials, imports the tools it describes or contacts a service.

| Start here | First step | What it proves |
| --- | --- | --- |
| `Server change` | Run `npm run test:backend` and `npm run check:server` | Local handler, script, schema and compiler checks. See [deployment layout tests](../server/vercel-layout.test.ts). |
| `Missing saved scan` | Follow [local storage](../src/services/storage.ts) → [cloud sync](../src/services/cloudSync.ts) → [history](../src/services/cloudHistory.ts) | Check the signed-in owner, sync setting, revision and private image path separately. |
| `Unexpected 401, 402, 429 or 503` | Start with [session verification](../server/requireSession.shared.ts), [credits](../server/billing.shared.ts) and [request limits](../server/rateLimit.shared.ts) | Read the response error code before blaming the provider. More than one dependency can return 503. |
| `Database mismatch` | Inspect [backend_inventory.sql](../supabase/diagnostics/backend_inventory.sql) on the intended project | Checks expected objects, table RLS flags and bucket visibility with a read-only query. |
| `Browser failure` | Start with [the doctor](../scripts/qa/qa-doctor.mjs) using `npm run qa:doctor` against the correct URL | Separates server, browser, settings and sign-in problems before a real scan. |

## Request paths

```mermaid
flowchart LR
  Browser["Browser"] --> Local["Device storage"]
  Browser --> Auth["Supabase Auth"]
  Browser -->|"Session"| API["Vercel api/ or Vite dev"]
  API --> Server["server/"]
  Server -->|"Identify and chat"| AI["AI providers"]
  Server -->|"Vehicle identity"| VIN["NHTSA vPIC"]
  Server -->|"Quota, credits and entitlements"| DB["Supabase Postgres"]
  Server --> Billing["Polar or Stripe"]
  Billing -->|"Signed webhook"| API
  Browser -->|"Owner sync and forms"| DB
  Browser -->|"Private photos"| Storage["Supabase Storage"]
```

[Deployment configuration](../vercel.json) defines the functions and their time limits. [Vite](../vite.config.ts) wires development middleware separately. Preview has method guards. For the built client with actual handlers, use `npm run qa:serve-production`. Local handlers can contact real providers when configured.

| Method and path | Source | Behaviour |
| --- | --- | --- |
| `POST /api/identify` | [Handler](../api/identify.ts) · [identification](../server/identify.shared.ts) · [client](../src/services/aiService.ts) | Verify session including guests, limit requests, validate photos, reserve credit, identify and finalize. Free attempts count at reservation. Paid holds are charged on success. |
| `POST /api/chat` | [Handler](../api/chat.ts) · [follow-up](../server/chat.shared.ts) · [client](../src/services/aiService.ts) | Check chat availability, verify session including guests and apply limits. Safety and fitment questions can get fixed guidance before provider calls. |
| `POST /api/vehicle-reference` | [Handler](../api/vehicle-reference.ts) · [lookup](../server/vehicleReference.shared.ts) · [client](../src/services/vehicleReference.ts) | Require a non-guest session and limit VIN decoding through NHTSA vPIC. Vehicle identity alone cannot verify exact fitment. |
| `GET /api/account-entitlement` | [Handler](../api/account-entitlement.ts) · [billing](../server/billing.shared.ts) · [account](../src/screens/Account.tsx) | Verify the caller and read the account's plan and usage. Guests and unconfirmed accounts get verification-required status. |
| `POST /api/billing-checkout` | [Handler](../api/billing-checkout.ts) · [billing](../server/billing.shared.ts) · [pricing](../src/screens/Pricing.tsx) | Validate plan, provider and confirmed account before creating a checkout session. |
| `POST /api/billing-portal` | [Handler](../api/billing-portal.ts) · [billing](../server/billing.shared.ts) · [account](../src/screens/Account.tsx) | Resolve the signed-in user's provider customer before creating a portal session. |
| `POST /api/billing-webhook` | [Handler](../api/billing-webhook.ts) · [billing](../server/billing.shared.ts) · [raw body test](../server/billing-webhook.raw.test.ts) | Verify the provider signature on the original body before processing entitlement changes. Purchase events use an idempotent ledger. |

## Shared code and configuration

Use [the environment template](../.env.example) for names. Keep credentials out of Git, browser builds, logs and test reports. A `VITE_` variable is visible to browser code.

| Area | Source | Boundary |
| --- | --- | --- |
| `Auth and guest sign-in` | [Browser](../src/services/auth.ts) · [server](../server/requireSession.shared.ts) · [admin client](../server/supabaseAdmin.shared.ts) | Browser auth uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Server calls use `SUPABASE_URL` or the public URL plus `SUPABASE_SECRET_KEY` or legacy `SUPABASE_SERVICE_ROLE_KEY`. A guest still needs a verified token. |
| `Rate limits and scan credits` | [IP limits](../server/rateLimit.shared.ts) · [credits](../server/billing.shared.ts) · [QA eligibility](../server/qaScanAccess.shared.ts) | `check_rate_limit` is separate from `reserve_scan_credit` and `finalize_scan_credit`. The QA exception requires verified server metadata and an expiry outside production. |
| `Guest preview quota` | [Preview switch](../server/guestPreview.shared.ts) · [quota client](../server/guestQuota.shared.ts) · [Edge Function](../supabase/functions/deepspec-guest-quota/index.ts) | Separate preview code. The current identify and chat handlers use the session and IP checks above. The Edge Function consumes fixed limits via `check_rate_limit` and does no inference. |
| `AI providers` | [Identify](../server/identify.shared.ts) · [chat](../server/chat.shared.ts) · [model pipeline](../docs/AI_MODEL_PIPELINE.md) | For scans, `GROQ_API_KEY` plus `DEEPSPEC_ENABLE_GROQ_IDENTIFY_FALLBACK=true` puts Groq ahead of Gemini. Identify also has optional Hugging Face and Ollama paths. Check `DEEPSPEC_ENABLE_CHAT` separately. Chat uses Groq when `GEMINI_API_KEY` is absent. |
| `Photos and prompts` | [Photo parsing](../server/inspectionPhotos.shared.ts) · [prompts](../src/services/systemPrompts.ts) · [selection](../src/lib/selectedPart.ts) · [safety](../src/lib/safetyGuidance.ts) | Trace selected regions, photo relationships and evidence before changing provider instructions. |
| `AI diagnostics` | [Requests](../server/aiRequestDiagnostics.shared.ts) · [identify](../server/identifyDiagnostics.shared.ts) · [guide](../docs/OPERATIONAL_DIAGNOSTICS.md) | Check `DEEPSPEC_DIAGNOSTICS` and use a private log export for local summaries. |
| `Vehicle recalls` | [Model recalls](../src/services/modelRecalls.ts) · [reference rules](../docs/vehicle-references.md) | The browser makes the model recall request separately from the VIN API. |
| `Billing configuration` | [Provider logic](../server/billing.shared.ts) · [plans](../src/services/revenue.ts) · [testing guide](../docs/POLAR_TESTING_ONLY_SETUP.md) | Check `BILLING_PROVIDER`, sandbox credentials, product or price IDs, webhook secret and `DEEPSPEC_PUBLIC_URL`. Leave live billing off for testing. |

## Supabase data and SQL checks

The browser also uses Supabase directly. `VITE_ENABLE_CLOUD_SYNC` controls synchronization separately from sign-in and server AI. Keep the photo, answer, category, rating, corrections, notes, timestamps and review status together when tracing a saved scan. Saving a scan grants no training permission.

| Area | Records and code | SQL regression tests |
| --- | --- | --- |
| `Scans and private images` | [Sync](../src/services/cloudSync.ts) writes `scan_lookups`, `scan_model_runs` and `sync_events`. `sync_scan_details` coordinates `scan_candidates`, `scan_evidence`, `scan_corrections` and job links. [History](../src/services/cloudHistory.ts) signs private `scan-images` paths. | [Foundation](../supabase/tests/v1_foundation.sql) · [parent revision](../supabase/tests/scan_lookup_revision.sql) · [child revision](../supabase/tests/scan_child_revision.sql) |
| `Inspection records` | [Component maps](../src/services/componentMapCloud.ts) → `component_maps`, [service history](../src/services/serviceRecordCloud.ts) → `human_service_records`, [comparisons](../src/services/inspectionComparisonCloud.ts) → `inspection_comparisons`, [reports](../src/services/diagnosticReportCloud.ts) → `diagnostic_reports`. | [Map revision](../supabase/tests/component_map_revision.sql) · [client privileges](../supabase/tests/client_table_administration.sql) |
| `Shop and jobs` | [Shop workspace](../src/services/shop.ts) and [sync](../src/services/cloudSync.ts). Trace `organizations`, `organization_members`, `shop_feedback_permissions`, `shop_jobs` and `job_scans`. | [Member authorization](../supabase/tests/organization_member_authorization.sql) · [job identity](../supabase/tests/shop_job_identity.sql) |
| `Feedback and waitlist` | [Engagement](../src/services/engagement.ts) and [form sync](../src/services/cloudSync.ts) → `waitlist_signups` and `feedback_submissions`. Review uses `feedback_reviews` and `feedback_review_queue`. | [Public writes](../supabase/tests/public_write_hardening.sql) · [structured feedback](../supabase/tests/structured_feedback.sql) |
| `Limits and billing` | [Rate limit](../server/rateLimit.shared.ts) → `rate_limit_hits`. [Credit reservations](../server/billing.shared.ts) use `free_scan_usage` and `scan_credit_reservations`. `apply_billing_purchase` records `billing_purchase_events` and updates `billing_entitlements`. | [Free usage](../supabase/tests/free_scan_usage.sql) · [webhook replay](../supabase/tests/billing_webhook_idempotency.sql) |
| `Training and review` | [Consent](../src/services/trainingConsent.ts) → `scan_training_consent`, `scan_training_reviews` and `scan_training_review_queue`. [Lineage](../docs/DATASET_LINEAGE.md) ties `dataset_versions` and `dataset_members` to `dataset_export_queue`. | [Consent](../supabase/tests/scan_training_consent.sql) · [lineage](../supabase/tests/dataset_lineage.sql) |
| `Parts catalog` | [Number lookup](../src/services/partCatalog.ts) reads the [public release](../datasets/verified/parts-v1/index.json). The [private table](../supabase/migrations/20261229003605_part_catalog.sql) and [archive and review rules](../supabase/migrations/20261229015853_part_catalog_archive.sql) keep source listings separate from customer records. | [Permissions and number collisions](../supabase/tests/part_catalog.sql) |
| `Service outcome evaluation` | [Separate consent](../src/services/serviceOutcomeConsent.ts) requires a non-guest owner of the follow-up. The [outcome migration](../supabase/migrations/20261227035950_service_outcome_evaluation_consent.sql) adds `service_outcome_consents`, `private.stamp_service_outcome_consent` and the service-only `dataset_outcome_reviews` and `dataset_outcome_export_queue`. | [Evaluation only](../supabase/tests/service_outcome_evaluation.sql) |

For an existing project, start with [the inventory query](../supabase/diagnostics/backend_inventory.sql). It lists missing objects and unexpected visibility first. Compare the project's applied history and definitions with [the migration files](../supabase/migrations) before planning changes. Different timestamps alone cannot establish drift. The query checks expected objects only. It cannot certify column definitions, grants, policies, trigger bindings or access between accounts. Run SQL regression tests only in an isolated test database.

## Development and local checks

| Command | Effect | Entry point and purpose |
| --- | --- | --- |
| `npm run tools` | Local read | [Directory search](../scripts/tools.mjs). Pass words after `--` to include matching migration names. |
| `npm run dev` | Network listener | [Vite development server](../vite.config.ts) on all interfaces. Its API middleware can use configured services. |
| `npm run preview` | Network listener | [Vite preview](../vite.config.ts) on all interfaces. Serves a built client with method guards. |
| `npm run lint` | Local | [ESLint](../eslint.config.js) checks the repository. |
| `npm run test` | Local | [Vitest settings](../package.json). Pass file filters after `--`. |
| `npm run test:backend` | Local | [Focused suite](../package.json) for server, scripts, emitted handlers and schema assertions. It defaults to Node. The [scan access tests](../scripts/qa/scan-access.test.mjs) use jsdom for browser storage. No hosted SQL or provider acceptance. |
| `npm run check:server` | Local | [NodeNext type checks](../tsconfig.server.json) for `api/` and `server/` in both compiler modes. |
| `npm run build` | Local writes | [Package the intro](../scripts/package-intro.mjs), type-check, build `dist/` and verify assets. Inspect `public/intro/` for regenerated files. |
| `npm run verify:public` | Local | Check [public files](../scripts/verify-public-assets.mjs) and [brand assets](../scripts/verify-brand-assets.mjs). |
| `npm run check` | Local writes | [Quality gate](../package.json) runs lint, tests and build, including intro packaging. |

## Supabase tools

[Continue as guest](../src/screens/Auth.tsx) calls Supabase anonymous sign-in. The Auth, sync and website verifiers [check the same settings](../scripts/qa/confirmed-session.mjs) for signup, email and guest access. Testing cross-account privacy requires two distinct confirmed accounts. A settings check alone does not exercise sign-in.

| Command | Effect | Entry point and purpose |
| --- | --- | --- |
| `Migration history` | Reference | [Compare applied versions](../docs/PHASE_8_SUPABASE_VALIDATION.md) and check [tester roles](../supabase/migrations/20261001232646_expand_founding_tester_roles.sql) and [unsure scan ratings](../supabase/migrations/20261002013148_add_unsure_scan_rating.sql). |
| `npm run supabase:print-migration` | Prints SQL | [All migrations](../scripts/print-supabase-migration.mjs) in filename order. Never replay the whole output on an existing database. |
| `npm run supabase:print-auth-diagnostics` | Prints SQL | [Auth diagnostics](../scripts/print-supabase-auth-diagnostics.mjs) for setup and schema investigations. Inspect the output before use. |
| `npm run verify:auth` | Network and sign-in | [Auth checks](../scripts/verify-auth-flows.mjs) require signup, email and guest access. Configured credentials can start sessions and `--send-code` or `DEEPSPEC_AUTH_SEND_CODE=true` can send email. |
| `npm run verify:supabase` | Cloud writes | [Two-account sync](../scripts/verify-supabase-sync.mjs) uploads private fixtures, writes records, checks isolation and attempts cleanup. Use dedicated confirmed QA accounts. |

## Datasets, AI evaluation and diagnostics

Use approved inputs. Check source terms before downloading or redistributing data. An access check, one provider response and a reviewed accuracy comparison answer different questions. See [verified sources](../docs/VERIFIED_SOURCE_POLICY.md) and [selected-part comparison](../docs/SELECTED_PART_COMPARISON.md).

| Command | Effect | Entry point and purpose |
| --- | --- | --- |
| `npm run dataset:sort` | Local writes | [DrBimmer sorter](../scripts/sort-drbimmer-dataset.mjs) builds the index under `datasets/derived/` from local data. |
| `npm run dataset:source-manifest` | Network and files | [Source manifest](../scripts/build-source-manifest.mjs) fetches source metadata. |
| `npm run dataset:hf-auto-sources` | Network and files | [Automotive sources](../scripts/build-hf-automotive-sources.mjs) builds the Hugging Face reference index bundled with identification. |
| `npm run dataset:verified-sources` | Network and files | [Vehicle reference builder](../scripts/build-verified-vehicle-reference.mjs) validates upstream vehicle metadata. |
| `Parts index` | Local files | [Build](../scripts/catalog/build.py) and [test](../scripts/catalog/test_build.py) the [reviewed release](../docs/PART_CATALOG.md). [Seed generator](../scripts/catalog/seed.py) writes SQL only. Run the [two-million-number benchmark](../scripts/catalog/benchmark.sql) in a disposable local database. |
| `npm run identify:access` | Network | [Provider access](../scripts/verify-identify-provider-access.mjs) probes model metadata. No image quality score. |
| `npm run identify:evidence` | Local | [Print evidence](../scripts/print-identify-provider-evidence.mjs) from saved provider results. |
| `npm run eval:identify` | Provider quota | [Identification evaluation](../scripts/eval-identify.mjs) sends images to a provider. The default evaluator requires `GEMINI_API_KEY` even if scans work with Groq. The `--provider hf` mode uses Hugging Face. |
| `npm run eval:identify:hf-health` | Provider quota | [One Hugging Face sample](../scripts/eval-identify.mjs) with a bounded failure count. |
| `npm run eval:identify:provider-health` | Provider quota | [One provider sample](../scripts/eval-identify.mjs) with output under `artifacts/release-gates/`. |
| `npm run eval:identify:release` | Provider quota | [50-sample evaluation](../scripts/eval-identify.mjs) and [summary check](../scripts/verify-identify-eval-summary.mjs). |
| `npm run eval:identify:public` | Provider quota | [300 public samples](../scripts/eval-identify.mjs) from the local index and [summary check](../scripts/verify-identify-eval-summary.mjs). |
| `npm run verify:identify-eval` | Local | [Validate a saved summary](../scripts/verify-identify-eval-summary.mjs) without rerunning inference. |
| `npm run eval:selected-part-comparison` | Local | [Score reviewed paired cases](../scripts/eval-selected-part-comparison.mjs) with `-- reviewed-cases.json`. With no eligible cases, accuracy is unmeasured. |
| `node scripts/export-reviewed-dataset.mjs` | Privileged data export | [Export](../scripts/export-reviewed-dataset.mjs) requires a dataset version, a new private output directory and server credentials. `--with-reviewed-outcomes` needs separate consent and review. |
| `node scripts/summarize-diagnostics.mjs` | Local read | [Summarize](../scripts/summarize-diagnostics.mjs) a private log export supplied as the first argument. |
| `node scripts/pilot/summarize-intake-pilot.mjs` | Local read | [Summarize](../scripts/pilot/summarize-intake-pilot.mjs) an observations JSON file supplied as the first argument. |

## Browser and device QA

Set `QA_BASE_URL` to the intended server. The website wrapper defaults to `http://localhost:3000`. The built-client server defaults to `http://127.0.0.1:5175`. Use dedicated test accounts and keep reports under `artifacts/qa/` private. [Website QA guide](../docs/REPEATABLE_WEBSITE_QA.md).

| Command | Effect | Entry point and purpose |
| --- | --- | --- |
| `npm run qa:serve-production` | Local listener | [Serve the build](../scripts/qa/serve-production.mjs) on loopback with real handlers and configured services. This adapter parses JSON before dispatch, so it cannot verify the original bytes of a signed JSON webhook. |
| `npm run qa:doctor` | Network and sign-in | [Preflight](../scripts/qa/qa-doctor.mjs) can sign in and probe database access when configured. |
| `npm run qa:walkthroughs` | Local fixtures | The [runner](../scripts/qa/daily-cloud.mjs) executes 920 [browser cases](../scripts/qa/daily-cloud-walkthrough.mjs) in Chromium, Firefox and WebKit using [local services](../scripts/qa/daily-cloud-fixtures.mjs). See the [daily QA guide](../docs/DAILY_CLOUD_WORK.md) for setup and coverage. |
| `npm run test:website` | Live QA | [Wrapper](../scripts/qa/test-website.mjs) runs the doctor first and starts headed website QA only if it passes. Can save scans and spend quota. |
| `npm run qa:real` | Live QA | [Website tester](../scripts/qa/real-website-tester.mjs) runs scenarios directly. Can write fixtures, take screenshots and call AI. |
| `npm run qa:web-ar` | Live QA | [Browser image tests](../scripts/qa/web-ar-tester.mjs) fetch public image fixtures and may call providers and use scan credits. |
| `npm run qa:external-ar` | Live QA | [External fixtures](../scripts/qa/external-ar-tester.mjs) require local images and can use scan credits. |
| `npm run qa:phone-card` | Local writes | [Phone checklist](../scripts/qa/phone-test-card.mjs) includes a third-party QR link. Keep tokens out of the URL. |
| `npm run qa:phone-audit` | Network and devices | [Probe URL and device connections](../scripts/qa/phone-device-audit.mjs). Device detection does not verify a scan. |
| `node scripts/qa/intro-auth-browser.mjs` | Local fixture | [Intro and sign-in](../scripts/qa/intro-auth-browser.mjs) uses synthetic identities and a loopback server. Follow its fixture setup first. |
| `npm run qa:impact` | Local | [Impact planner](../scripts/qa/user-impact-plan.mjs) reads Git changes. Review the scenarios before use. |
| `npm run qa:run` | Legacy browser QA | [Impact runner](../scripts/qa/run-user-impact-qa.mjs) can sign in and defaults to quote, tracking and driver routes. Use `test:website` for the scanner. |

## Billing and release evidence

Check the target account and sandbox before any external test. Keep provider credentials server-side. Review the saved evidence in `artifacts/release-gates/` against the exact build under consideration.

| Command | Effect | Entry point and purpose |
| --- | --- | --- |
| `npm run billing:setup-runbook` | Local | [Print setup guidance](../scripts/print-billing-provider-runbook.mjs) for the chosen provider. |
| `npm run verify:polar-testing-only` | Local | [Check Polar sandbox settings](../scripts/verify-polar-testing-only.mjs) and live-billing flags. |
| `npm run verify:billing-provider` | Optional network | [Validate configuration](../scripts/verify-billing-provider.mjs). Adding `--network` reads provider products or prices. |
| `npm run verify:billing-checkout` | External writes | [Checkout test](../scripts/verify-billing-checkout.mjs) can sign in and create a provider session. |
| `npm run verify:billing-webhook-replay` | External writes | [Replay test](../scripts/verify-billing-webhook-replay.mjs) sends signed events and can create or remove test users, entitlements and provider customers. |
| `npm run billing:evidence` | Local | [Print billing evidence](../scripts/print-billing-provider-evidence.mjs) from saved results. |
| `npm run verify:billing-sandbox-readiness` | Local files | [Review sandbox settings and evidence](../scripts/verify-billing-sandbox-readiness.mjs) for checkout and webhook replay. |
| `npm run verify:dad-phone-paid-beta` | Local files | [Assess phone beta evidence](../scripts/verify-dad-phone-paid-beta.mjs). This command cannot perform a physical phone test. |
| `npm run verify:paid-launch-readiness` | Local files | [Assess paid launch evidence](../scripts/verify-paid-launch-readiness.mjs) from saved summaries. |

## Workflows and supporting modules

| Component | Source | Responsibility |
| --- | --- | --- |
| `CI` | [Quality workflow](../.github/workflows/ci.yml) · [setup](../docs/CI_SETUP.md) | Node 22 install and `npm run check`. Inspect conditional auth and cloud steps separately. |
| `Daily cloud QA` | [Daily workflow](../.github/workflows/daily-cloud.yml) · [browser runner](../scripts/qa/daily-cloud.mjs) · [local fixtures](../scripts/qa/daily-synthetic.mjs) · [issue queue](../scripts/qa/daily-cloud-queue.mjs) | Synthetic browser checks use a local server. The separate CI workflow verifies real Supabase accounts. The queue can publish a branch and PR. |
| `Preview environment repair` | [Repair workflow](../.github/workflows/repair-preview-env.yml) | Can change preview server settings. Review the target branch before use. |
| `Admin and webhook helpers` | [Supabase admin environment](../scripts/supabase-admin-env.mjs) · [Polar signing](../scripts/polar-webhook-signing.mjs) | Server-only helpers used by scripts. |
| `QA access and fixtures` | [Confirmed session](../scripts/qa/confirmed-session.mjs) · [scan access](../scripts/qa/scan-access.mjs) · [storage](../scripts/qa/storage-access-check.mjs) · [cloud fixtures](../scripts/qa/cloud-fixture-checks.mjs) | Session handling, scan eligibility, cross-user checks and fixture cleanup. |
| `QA utilities` | [Scenario utilities](../scripts/qa/qa-utils.mjs) · [shared helpers](../scripts/qa/qa-shared.mjs) · [library](../scripts/qa/qa-lib.mjs) | Environment loading, report paths, fixtures and Git helpers. |

## Maintaining this directory

Add each tool or route to its table with a code-formatted first cell. Link to its implementation and name any external effects. Include new database objects in the inventory query. Run `npm test -- scripts/tools.test.mjs` to compare the directory with [package scripts](../package.json), the filesystem, deployment config and migration declarations.
