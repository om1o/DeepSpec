# DeepSpec iPad scan repair — December 6, 2026

Status: local repair verified; hosted candidate unchanged; live scan/chat blocked.

Baseline: PR #192, `codex/scanner-qa-preview-20261129`, commit `7c3204a75659ff8ce992ac8a6418ccf7e01d7df4`.

## Evidence and fixes

The supplied 221.7-second physical iPad recording shows browser `NotAllowedError`, a three-photo upload draft, and a saved scan whose message reads “AI setup needs attention.” The three selected pictures included screenshots and a RAM photo; the first picture was a screenshot. The code identifies Photo 1, so choosing the intended main photo matters.

- Camera: resume a paused live preview on page return; preserve ended-track restart and request-generation guards; show recovery after playback rejection. Explicit muted/inline playback and clearer denied-permission guidance. Website code cannot grant denied OS/browser permission.
- Photos: explicitly say one photo is enough and extra views are optional. Label the main photo and allow another original to become first without losing photo identities or changing their labels. Saved-link recovery keeps original ordering fixed. Existing draft conflict checks and relationship reset apply when sources are reordered.
- Results: bounded 1×–3× zoom and native scrolling/panning share the photo/overlay coordinate space. Correction editing fits the photo at 1× with zoom disabled, then restores prior zoom. Named component cards select the matching existing crop/detail/chat path and are disabled during retry/pending save.
- Errors: `not_configured` now describes incomplete server setup without incorrectly attributing every occurrence to the AI provider. More photos do not resolve it. A validated UUID correlation reference survives in the saved error; raw server details are not surfaced by the scanner.

Existing identification cards, text/OCR tab, component crops, mask retry, whole-scan chat and separate part chat were preserved. No generated mask or completed identification is fabricated if AI or local segmentation fails. There is no claim that every desired productivity feature is complete.

## Current hosted blocker

Target: https://deepspec-git-codex-scanner-qa-preview-20261129-deep-spec-team.vercel.app

Empty, image-free POST preflights returned:

| Endpoint | No bearer | Deliberately invalid synthetic bearer |
| --- | --- | --- |
| `/api/identify` | 401 `missing_session` | 500 `not_configured`: “DeepSpec session enforcement is not configured.” |
| `/api/chat` | 401 `missing_session` | 500 `not_configured`: “DeepSpec session enforcement is not configured.” |

These requests stop before provider work. No real token, account, image or paid provider request was used. The response establishes an incomplete session-enforcement configuration, not an unavailable Gemini service or identification-quality result.

`server/requireSession.shared.ts` requires a usable `SUPABASE_URL` (or `VITE_SUPABASE_URL`) and the existing approved server secret (`SUPABASE_SECRET_KEY`, or legacy `SUPABASE_SERVICE_ROLE_KEY`). The preflight does not identify which binding is missing. Secret values must remain server-only. Provider configuration and authenticated operation remain unverified after this earlier gate.

## Verification

- Combined six-file regression run: **435 tests passed**.
- After the final editor-zoom repair: **139 result/viewer tests passed**, including two additional editor regressions. The other four suites were unchanged from their successful combined run.
- Full ESLint, server strict and compatibility TypeScript checks, client TypeScript, production build, public asset integrity and brand checks passed.
- Four new camera regressions reproduced failures before the camera repair. Independent combined-diff review identified and repaired the zoom/editor issue and found no further blocking code defect.
- Environment: Node 24.22.3; project declares Node 22.x. Dependencies installed with lifecycle scripts disabled. No dependency/version changes were made.
- QA doctor confirmed hosted HTTP 200. Local QA Supabase bindings and confirmed test-account credentials are absent. These local absences are distinct from the hosted preflight evidence above.
- The original local browser smoke was blocked by an unavailable Chromium binary. The December 7 [synthetic rerun](../../scripts/qa/ipad-scan-repair-smoke.mjs) passed at 1024×768 and 390×844 with Chromium using scripted auth, a saved result fixture and a mocked identify error.
- Physical iPad camera recovery, panning, actual segmentation masks, authenticated save/reopen and a live AI reply remain pending.

## Permission boundary and next step

No push, merge, deployment, production change, credential configuration, account creation, purchase, external message or automation was performed.

The December 6 source repair is available as [commit 1081171](https://github.com/om1o/DeepSpec/commit/1081171d20a8e65cbd439b16c5415005362e35f7). To reproduce it on the documented baseline in a clean isolated checkout, fetch the exact commit and cherry-pick it.

```sh
git fetch origin 1081171d20a8e65cbd439b16c5415005362e35f7
git cherry-pick FETCH_HEAD
```

### Rerun the synthetic browser smoke

From the checkout containing this runner, use Node 22 and run `npm ci` and `npx playwright install chromium`. Start the development server with the fixture-only configuration below.

```sh
VITE_SUPABASE_URL=https://deepspec-qa.invalid VITE_SUPABASE_PUBLISHABLE_KEY=synthetic-qa-key npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

In a second terminal, run `node scripts/qa/ipad-scan-repair-smoke.mjs`. With an existing Chromium binary, set `REPAIR_QA_CHROMIUM` to its executable path. Screenshots and the results JSON go to `artifacts/qa/ipad-scan-repair-smoke/`. The runner exercises single-photo upload, photo zoom and part selection at two emulated viewport sizes.

Next decision: authorize pushing this patch to the existing QA branch and deploying that preview, and authorize repair of the approved Supabase server bindings on that preview only. Inspect binding names/scopes and the approved project target before applying any credential change. Do not weaken authentication or copy a server secret into a VITE-prefixed variable. Production and paid provider testing require separate specific approval.

After an approved preview repair, require no bearer → 401 missing_session; invalid synthetic bearer → 401 invalid_session; authorized signed-in empty request → 400 invalid_input. Only then run an approved capped live test: one intended original photo, result/isolation review, save/reopen, one reply and one follow-up, followed by physical iPad acceptance. Do not report live AI fixed until that test passes.
