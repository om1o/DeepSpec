# Daily DeepSpec Cloud

The GitHub-hosted workflow starts at 6:00 a.m. America/New_York every day. It stops starting Codex fixes at 6:30 p.m. and stops QA and publication by 8:00 p.m. The workflow uses a fresh Node 22 checkout and prevents overlapping scheduled or manual runs. GitHub can delay scheduled jobs. The handoff records the actual start and source commit.

## Activate and verify

1. Review and merge the workflow through the normal GitHub process. GitHub starts its schedule only after the file reaches the default branch.
2. In **Actions → Daily DeepSpec Cloud**, run the workflow with optional work off during the Eastern work window. Check the lint/test/build step, the 320, 390, and 430 px browser reports, and the handoff. Review the first scheduled run the same way. Use **Disable workflow** to pause future runs.
3. Start with the default QA-only mode. It runs browser auth, identification, and chat against synthetic responses. It verifies the API method guards locally and captures screenshots, traces, and status counts. Physical phones are tracked separately.

## Optional staging and Codex work

Use repository Actions variables to enable only the functions approved for this repository. Each variable is off by default. Keep the optional environments restricted to the default branch. Use the approval variables for unattended runs and leave per-run environment reviewers off. Verify each optional path with a manually dispatched run with **allow optional work** selected before relying on the next scheduled run.

| Repository variable | Enables |
| --- | --- |
| `DAILY_CLOUD_STAGING=true` | Save and reopen a synthetic scan and its photo with one account, then verify isolation from a second account. |
| `DAILY_CLOUD_LIVE_PROVIDER=true` | After staging sync passes, send the repo's engine fixture once to the hosted Gemini provider from the tested checkout. Use a capped staging key. |
| `DAILY_CLOUD_AUTOFIX=true` | Select one approved, unassigned issue per run and generate a patch using the Codex API budget. |
| `DAILY_CLOUD_DRAFTS=true` | Publish an independently verified patch on an issue-specific `codex/` branch and open a draft. This also requires GitHub's **Allow GitHub Actions to create and approve pull requests** setting. |

In the `deepspec-daily-staging` environment, set the environment variable `DAILY_QA_PROJECT_REF` to the non-production project's ref. Add the environment secrets `DAILY_QA_SUPABASE_URL`, `DAILY_QA_SUPABASE_PUBLISHABLE_KEY`, `DAILY_QA_EMAIL`, `DAILY_QA_PASSWORD`, `DAILY_QA_OTHER_EMAIL`, and `DAILY_QA_OTHER_PASSWORD`. Use two distinct, pre-existing confirmed test accounts and a publishable key. If the provider smoke is approved, also set `DAILY_QA_GEMINI_KEY` to the key of a dedicated provider project with a quota that bounds the approved usage. The smoke proves one hosted response, while model accuracy needs a reviewed evaluation set.

In the `deepspec-daily-codex` environment, use the secret `DAILY_CLOUD_OPENAI_API_KEY` from an explicitly approved API project. Set its usage limits before enabling the job. Mark work with `daily-cloud-ready`; additionally mark issues tied to a failed baseline with `daily-cloud-regression`. Leave the issue unassigned. The workflow skips issues with existing draft work and records failed or unfinished patches in the Actions artifacts. Auth, billing, privacy policy, and production changes require human-owned work.

The draft job applies the verified patch without executing it. GitHub can require a maintainer to approve the PR-triggered CI for bot drafts. Review the draft and its exact commit's checks before merging. If a branch was pushed and draft creation failed, open a draft from the recorded branch after reviewing the run instead of creating another patch for the issue.

## Local checks

```sh
npm ci
npx playwright install chromium
npm run check
node scripts/qa/daily-cloud.mjs browser synthetic
```

The last command prints the report paths under `artifacts/qa/`. Use the handoff and the run artifacts to distinguish synthetic checks from the staging database and provider results.
