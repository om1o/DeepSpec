# Enable DeepSpec's cloud CI checks

No purchased domain is required. These checks connect to the existing Supabase project. The September 27 CI run passed code checks but failed before auth verification because public configuration was missing; cloud sync was skipped.

In [repository Actions variables](https://github.com/om1o/DeepSpec/settings/variables/actions), add:

| Name | Value source |
| --- | --- |
| `VITE_SUPABASE_URL` | The URL already used by the working local app in `.env.local`. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | That project's public publishable/anon key from `.env.local` or Supabase API settings. Never a service-role/secret key. |

Existing repository secrets with those names are also supported and take precedence. This follows [GitHub's variables context](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#vars-context). Keep private auth test passwords in repository **secrets**, not variables.

For cloud isolation checks, configure these repository **secrets** for two distinct, pre-confirmed dedicated QA accounts: `DEEPSPEC_AUTH_TEST_EMAIL`, `DEEPSPEC_AUTH_TEST_PASSWORD`, `DEEPSPEC_AUTH_TEST_OTHER_EMAIL`, and `DEEPSPEC_AUTH_TEST_OTHER_PASSWORD`. Both accounts must belong to the configured Supabase project. The verifier signs in normally with the public key; it never creates anonymous users or uses an admin key for the RLS probes. It removes only its unique synthetic scan fixtures and signs out its own sessions.

After saving these values, open the newest [CI run](https://github.com/om1o/DeepSpec/actions/workflows/ci.yml) and rerun it. Confirm **both** auth-provider and cloud-sync steps run successfully; a successful lint/build step alone is insufficient. Main-bound pull requests continue to fail when the public settings or cloud-test credentials are absent. Do not weaken that gate to get a green badge.

`npm run verify:auth` without credentials checks provider configuration but does not prove email/password login, delivery or recovery. To test real password login, use a dedicated test account via `DEEPSPEC_AUTH_TEST_EMAIL` and `DEEPSPEC_AUTH_TEST_PASSWORD`, and run `npm run verify:auth -- --require-credentials` (this strict mode also requires a received email code). Do not commit these values. Verification-code sending is separately opt-in.

The [credentialed CI run for PR #195](https://github.com/om1o/DeepSpec/actions/runs/52068945960) verified a password session, owner access, cross-account isolation and fixture cleanup. Keep those credentials in Actions secrets. The [synthetic browser job](../scripts/qa/daily-cloud.mjs) uses a loopback server, fixture accounts and simulated identification. It checks browser behavior without sending credentials to a hosted project. Only the separate cloud verifier proves live sync.

A hosting preview URL can be tested before a custom domain is purchased. A local server is not a deployed app. Once hosting exists, verify its server environment, private storage access, auth redirects and cost controls separately, then set SEO canonical/sitemap/social URLs to the chosen public domain before public promotion.
