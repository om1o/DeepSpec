# Deep Spec

Mobile-first PWA scanner for identifying car parts. The current build covers scanning, AI identification, trust checks, saved scan records, and follow-up chat through server-side AI endpoints.

See `docs/PROJECT_GOAL.md` for the Deep Spec engineering, UI, UX, framework, and definition-of-done standard.

Open **Parts** in the scanner or saved scans to [look up or compare part numbers](docs/PART_CATALOG.md). The catalog covers selected heavy-duty engine references and Tesla Model 3 and Y parts. A number match leaves vehicle fitment unverified.

## Backend and tools

Start with the [backend and tools directory](docs/BACKEND_AND_TOOLS.md) for API routes, Supabase data, developer commands and their side effects. Use Node 22 from the repository root.

```bash
npm run tools -- identify
npm run tools -- billing
npm run tools -- supabase sync
npm run test:backend
```

The first three commands search locally without running the listed tools. The last runs the focused local test suite. Run `npm run tools` to see the full directory.

## Run locally

```bash
npm install
npm run dev
```

Open the URL from Vite. For real iPhone camera and motion testing, use an HTTPS URL. A Vercel preview is the preferred path; a temporary HTTPS tunnel can work for quick testing.

For AI identification, create `.env` or `.env.local` with:

```bash
GEMINI_API_KEY=your_server_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_FALLBACK_MODELS=
GEMINI_CHAT_MODEL=gemini-3.5-flash-lite
GEMINI_CHAT_FALLBACK_MODELS=
```

Keep provider keys on the server. For Groq identification, configure both `GROQ_API_KEY` and `DEEPSPEC_ENABLE_GROQ_IDENTIFY_FALLBACK=true`. Despite the flag name, [identification](server/identify.shared.ts) tries enabled Groq before Gemini. [Chat](server/chat.shared.ts) uses Groq when `GEMINI_API_KEY` is absent.

The default model has no automatic Gemini fallback. Add comma-separated fallback models only when your project can use them. Explicit model overrides remain supported; selecting a Gemini 2.5 Flash primary retains the Gemini 2.5 Flash-Lite fallback for projects that still have access to those models.

For emergency local development when Gemini is rate-limited, `/api/identify` can fall back to a local Ollama vision model after all configured Gemini identify models fail with provider availability errors:

```bash
ollama pull llava
DEEPSPEC_ENABLE_OLLAMA_IDENTIFY_FALLBACK=true
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_IDENTIFY_MODEL=llava:latest
```

Keep this off for normal release checks unless the fallback host is intentionally available to the backend. A deployed Vercel function cannot reach Ollama on your laptop at `localhost`.

Supabase handles sign-in, server session checks and optional cloud sync. This needs parent-approved privacy terms before real users upload photos.

```bash
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your_publishable_or_anon_key
```

Keep `SUPABASE_SECRET_KEY` or the legacy `SUPABASE_SERVICE_ROLE_KEY` on the server. Never put either in a `VITE_` variable. For a fresh database, use [the migrations](supabase/migrations) in timestamp order. For an existing project, check [the read-only inventory](supabase/diagnostics/backend_inventory.sql) and reconcile applied migrations first. Keep the `scan-images` bucket private.

For email sign-in, the app requests a Supabase OTP email with a `/scan` redirect link. The default Supabase template sends a magic link; if you want typed code entry too, configure the email template to show the OTP token with `{{ .Token }}`. Users can also sign in with Supabase email/password credentials or create a password account. If Supabase requires email confirmation, the app waits for confirmation instead of opening the scanner immediately.

After a session is verified, Deep Spec opens the scanner at `/scan`.

### Vercel preview deployment

Keep `api/` for HTTP entry points only. Vercel discovers each file there as a
separate function. Shared implementation modules and their tests belong in
`server/`. The [route directory](docs/BACKEND_AND_TOOLS.md#request-paths)
maps each method to its handler and callers, including `/api/vehicle-reference`.
[vercel.json](vercel.json) defines function settings, asset inclusion, headers and rewrites.
Use the Vite project preset, repository root, `npm run build` and `dist` output.

Before pushing, run `npm run test:backend` and `npm run check`. The layout tests
load every handler and reject helpers or tests under `api/`. For a deployed
preview, check the exact commit's Vercel status and compare the Deployment
Summary with the functions in `vercel.json`.

See [Vercel's function-count rules](https://vercel.com/docs/functions/runtimes#functions-created-per-deployment).

### Test the isolation on a phone or iPad (debug overlay)

The scanner tries a few ways to cut the part out of the photo (SAM, then MVANet, then a plain
crop). To see **which one ran and why a cutout looks rough — with no computer and no F12** —
turn on the on-screen debug overlay. A kid can follow this:

1. In `.env.local`, add one line and restart the app:

   ```bash
   VITE_DEEPSPEC_DEBUG=on
   ```

2. Open the app's **HTTPS** URL on the phone or iPad (the camera only works over HTTPS — use the Vercel/preview link).
3. Scan something (a game controller in your hand is a good test).
4. A small **DEBUG · isolation** box shows up in the top-left corner with:
   - **WebGPU** — `yes` / `no` (does this device have the fast graphics path SAM needs?)
   - **Segmenter** — `SAM`, `MVANet`, `crop`, or `full frame` (which cutter actually ran)
   - **focusMode** — `mask`, `crop`, or `full_frame`
   - **SAM load** / **SAM inference** — milliseconds SAM took
   - **SAM ok** — `yes` if SAM made a cutout
   - **SAM error** — a message if SAM couldn't load
5. Tap **Copy diagnostics**.
6. Paste it into a message and send it back (a screenshot helps too).

What the readout means:
- **WebGPU: no** → optional SAM/MVANet isolation is skipped; the scanner uses a plain crop or full photo. It does not load the heavy WASM background-removal fallback. Visual preparation is time-limited so identification can continue.
- **WebGPU: yes · SAM ok: yes · small inference ms** → SAM is working. 🎉
- **WebGPU: yes · SAM error / SAM ok: no** → send the error line; we tweak the model or move SAM to the server.

Turn it off by deleting the `VITE_DEEPSPEC_DEBUG` line (or setting it to `off`).

### Local dataset matching

After downloading `DrBimmer/car-parts-and-damage-dataset` into `datasets/raw/drbimmer-car-parts-and-damage-dataset`, build the local labeled index with:

```bash
npm run dataset:sort
```

The command writes ignored local files under `datasets/derived/drbimmer-car-parts-and-damage-dataset`, including `records.jsonl`, per-label indexes, and sorted image links. `/api/identify` reads that index after Gemini responds, adds matching local dataset evidence, and surfaces direct Hugging Face source links on the result screen.

For release gating, run the fixed 50-case identify eval:

```bash
npm run eval:identify:release
```

The eval reads `DEEPSPEC_DATASET_ROOT` locally first, falls back to Hugging Face if a sample is missing, and records latency, invalid response rate, safety false-positive rate, and provider availability in `.deepspec-eval/identify-summary.json`.

If Gemini is rate-limited or unavailable, run `npm run eval:identify:provider-health` first and use `docs/AI_PROVIDER_FALLBACK_PLAN.md` before adding or enabling any backup provider.

For a broader benchmark built from the sorted local dataset index, run:

```bash
npm run eval:identify -- --sample-set public --sample-size 300
```

The public sample mode uses `DEEPSPEC_DATASET_INDEX_PATH` and will spend live provider quota for every attempted image.

Before release browser QA, use `docs/BROWSER_QA_MATRIX.md` for the route, viewport, console, network, and seeded-scan evidence checklist.

Google and GitHub sign-in are opt-in. Enable a provider in Supabase Auth first, then set the matching flag to `true` so the login page does not show a dead OAuth button:

```bash
VITE_ENABLE_GOOGLE_AUTH=true
VITE_ENABLE_GITHUB_AUTH=true
```

Keep signup, email and anonymous sign-ins enabled for [Continue as guest](src/services/auth.ts). The [shared Auth check](scripts/qa/confirmed-session.mjs) verifies these settings without creating accounts. [Cloud sync verification](scripts/verify-supabase-sync.mjs) separately requires two distinct confirmed QA accounts to test private rows and images.

## Current scope

- Fullscreen rear-camera scanner
- Motion permission prompt for iOS
- Fixed lens frame, automatic hold capture, and a low manual Scan shutter
- Capture and compress the current frame
- Server-side part identification through `/api/identify`
- Model-backed scan category saved on every AI result, with deterministic fallback for old scans and user corrections
- Saved scan database in localStorage with photo, AI result/error, category, training label, rating, correction, notes, and chat history
- Follow-up chat attached to each saved scan through `/api/chat`
- Early access page at `/early-access` for waitlist and feedback validation
- Scan report sharing/export from saved scan results
- Nearby repair options CTA for professional-verification cases
- Optional Supabase cloud sync for saved scans, waitlist entries, and feedback

Pricing and account screens call the [billing handlers](docs/BACKEND_AND_TOOLS.md#request-paths). Live billing requires separate configuration and verification.

Scans are private product records, not automatically approved training data. Future training requires explicit consent, privacy and quality checks, human verification, and dataset lineage. LocalStorage is the default storage layer, capped at 50 saved scans and validated on read. Supabase sync is optional and preserves the same dataset fields with auth ownership, row-level security, a private storage bucket, and explicit grants for browser-safe access. The current direction and launch gates are in [the V1 launch plan](docs/V1_LAUNCH_PLAN.md).

Waitlist and feedback entries save locally first, then sync to Supabase only when cloud config exists. A real public launch still needs parent-approved privacy terms.

## Supabase security shape

- `public.scan_lookups` uses owner-scoped row-level security. The unauthenticated `anon` role has no access.
- `scan-images` is a private bucket. Storage policies scope files to the user's folder.
- `public.waitlist_signups` and `public.feedback_submissions` allow [restricted inserts by signed-in, non-guest users](supabase/migrations/20261101121028_harden_public_write_surfaces.sql).
- [Scan sync](src/services/cloudSync.ts) checks the current owner. It accepts a Supabase guest session or an account with confirmed email or phone. [Cloud sync settings](src/services/cloudSyncPolicy.ts) are separate from sign-in.

To prove a real Supabase project is wired correctly, run:

```bash
npm run verify:supabase
```

That command uses two dedicated confirmed QA accounts (`DEEPSPEC_AUTH_TEST_EMAIL`/`PASSWORD` and `DEEPSPEC_AUTH_TEST_OTHER_EMAIL`/`PASSWORD`), uploads private test images, writes scan fixtures, checks cross-user RLS blocking, downloads the owner images, and cleans up only those generated fixtures. See `docs/PHASE_8_SUPABASE_VALIDATION.md` for the full Phase 8 checklist.

## Test before moving on

```bash
npm run check
```

This runs lint, automated tests, and the production build. Use it before starting the next phase.

Before opening or updating a PR into `main`, also run the browser environment doctor against the real local or preview URL:

```bash
$env:QA_BASE_URL="http://127.0.0.1:5174"; npm run qa:doctor
```

In bash/zsh shells, use `QA_BASE_URL=http://127.0.0.1:5174 npm run qa:doctor`.

If Vite chose another port, replace the URL with the one printed by `npm run dev`. Do not treat browser QA failures as product bugs until `qa:doctor` passes or classifies the blocker.

## SEO and AI discovery

The app includes search metadata, JSON-LD, `robots.txt`, `sitemap.xml`, `llms.txt`, and useful article pages:

- `/articles/ai-car-part-finding.html`
- `/articles/ai-car-parts-scanner.html`
- `/articles/car-damage-ai-scanner.html`
- `/articles/visual-ai-inspection-tools.html`

Each article also has a `.md` version for AI-readable discovery.

The SEO files use `https://deepspec.vercel.app`. Update the canonical URLs, public links, and sitemap together if Deep Spec moves to a custom domain.
