# Prajoshanti Beneficiary & Ration Distribution Portal

Admin-only web application for [Prajoshanti](https://prajoshanti.org/) to register women
beneficiaries, run the monthly priority lottery, and record ration distribution.

**Phase 1:** project foundation, admin authentication, live dashboard, database schema with
Row Level Security, private Aadhaar image storage.

**Phase 2 (this release):** beneficiary registration with Aadhaar capture (camera or upload),
in-browser OCR, database-generated beneficiary IDs, optional keyed-HMAC duplicate detection,
searchable beneficiary list, profile and audited editing. Lottery, distribution and reports
remain placeholders.

## Tech stack

| Area | Choice |
| --- | --- |
| Frontend | React 18 + Vite 6 (JavaScript) |
| Styling | Tailwind CSS 3 |
| Routing | React Router 7 (declarative mode) |
| Backend | Supabase — PostgreSQL, Auth, Storage |
| Charts | Recharts 2 |
| Icons / toasts | Lucide React, React Hot Toast |
| OCR | Tesseract.js 7 (WebAssembly, runs in the browser, self-hosted model) |
| Tests | Vitest, Testing Library, PGlite (real migrations in WASM Postgres) |

Requires **Node.js 20.19+** (developed on Node 24).

## Quick start

```bash
npm install
cp .env.example .env      # then fill in the values (see below)
npm run dev               # http://localhost:5173
```

Without a valid `.env`, the app starts and shows a **"Supabase configuration required"**
screen instead of failing.

Other scripts: `npm run build` (production build to `dist/`), `npm run preview`, `npm test`.

`npm run dev` and `npm run build` first run `scripts/copy-ocr-assets.mjs`, which copies the
Tesseract worker, engine and English model from `node_modules` into `public/ocr/` (git-ignored),
so OCR never downloads code or models from a CDN.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Yes | Project URL — Supabase dashboard → Project Settings → API |
| `VITE_SUPABASE_ANON_KEY` | Yes | The **public anon** key from the same page |
| `VITE_AADHAAR_BUCKET` | No | Storage bucket name, default `aadhaar-images` |

> **Never** put the `service_role` key in `.env` or any `VITE_*` variable. Everything prefixed
> with `VITE_` is bundled into the browser. The app only needs the anon key — all access
> control is enforced in the database by RLS.

## Database setup

The migrations live in `supabase/migrations/` and must be applied **in order**:

| File | Contents |
| --- | --- |
| `20261207000001_initial_schema.sql` | Enums, the five core tables, constraints, indexes, `updated_at` triggers, delete-blocking triggers, automatic audit trail |
| `20261207000002_admin_access_and_rls.sql` | `admin_users`, `is_admin()`, privileges, RLS policies |
| `20261207000003_aadhaar_storage.sql` | Private `aadhaar-images` bucket + storage policies |
| `20261207000004_eligibility_and_dashboard.sql` | Priority-category helpers, `beneficiary_eligibility` view, `get_dashboard_summary()` RPC |
| `20261208000005_beneficiary_registration.sql` | Phase 2: new columns, `PRA-YYYY-NNNNN` IDs, `register_beneficiary()` / `check_aadhaar_duplicate()`, tightened column privileges, delete policy for unreferenced images |
| `20261208000006_aadhaar_image_masking.sql` | `aadhaar_image_masking` (`auto`/`manual`), required for every stored document; `register_beneficiary()` gains `p_image_masking` |
| `20261228000007_monthly_lottery.sql` | Phase 3: central `lottery_policy()`, updated priority rule, `conduct_monthly_lottery()`, `get_lottery_overview()`, `lottery_draw_summary` view, eligibility snapshots, final-results triggers, dashboard lottery figures |

After applying 006, run `supabase/setup/find_unmasked_documents.sql`. It lists any image
uploaded before masking existed and any orphaned files. The result should be empty before
real data is used.

### Option A — Supabase CLI

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

### Option B — SQL editor

Open each migration file in order, paste it into **SQL Editor** in the Supabase dashboard and run it.

### Create the administrator (one time)

1. **Authentication → Users → Add user**: enter the admin email and a strong password,
   tick *Auto Confirm User*.
2. Open `supabase/setup/register_admin.sql`, replace `admin@example.org` with that email,
   and run it in the SQL editor.
3. **Authentication → Providers / Sign In settings**: turn **off** *Allow new users to sign up*.
   The UI has no sign-up page, but disabling it server-side stops anyone from creating
   accounts through the API.

Only the account listed in `public.admin_users` can see any data. A unique index allows
exactly one admin row. Any other authenticated user receives zero rows from every table and
sees an "Access denied" screen.

### Optional: Aadhaar duplicate detection

Run `supabase/setup/enable_aadhaar_duplicate_check.sql` once, **after** your organisation has
confirmed that keeping a keyed HMAC of the Aadhaar number is appropriate. It generates a random
key inside the database and stores it in Supabase Vault. From then on a second registration
of the same Aadhaar number is rejected. Until it is run, the review step only warns when the
same name and date of birth already exist. Registrations made before enabling it are not
covered, and the key must never be rotated or deleted without a migration plan.

## Aadhaar image masking

No unmasked Aadhaar photograph is ever uploaded. All of this happens in the browser, in
`src/services/masking/`:

1. **Locate.** The captured photo is read with local OCR at 0°, 90°, 270° and 180°, using two
   Tesseract layout modes. It stops at the first reading with a checksum-valid 12-digit number
   whose digits run left to right. 16-digit VIDs are ignored.
2. **Mask.** Each occurrence's first 8 digits are filled solid black, using per-character
   boxes, padding, and a boundary that stops before the 9th digit. Any QR code is also covered
   (detected with `jsqr`), because older Aadhaar QR codes contain the full number. A pixel
   self-check confirms every masked area really is black.
3. **Verify.** The masked image is OCR'd again and scanned for QR codes. If any 12-digit
   Aadhaar number, any group of the first 8 digits, or any QR code is still readable,
   automatic masking is rejected.
4. **Fallback.** If the number can't be located confidently (not found, checksum failure,
   low confidence, two different numbers, sideways-only reading) or verification fails, the
   upload is **blocked**. An on-screen editor opens, with suggested boxes where available.
   The admin draws the boxes, the result is re-verified, and the admin must tick a
   confirmation before it can be used.

Only the masked JPEG, stored upright, is kept in page state and uploaded.
`uploadAadhaarImage()` refuses any Blob that did not come out of this pipeline. The OCR
result from the unmasked photo is used once to pre-fill the form, then dropped. Canvases,
bitmaps, object URLs and the OCR worker are released after use. JavaScript can't zero
memory, so the browser reclaims it through garbage collection. The database records the
method (`auto`/`manual`) and refuses registrations without one.

**Limits:** the database can't inspect pixels, so masking is enforced in the browser and
recorded in the database. OCR can miss a printed number. If it misses one occurrence while
reading another, the verification re-read is the safety net; an occurrence that neither read
detects would not be masked. QR codes that `jsqr` can't detect aren't covered automatically,
but the admin can add boxes with **Hide more areas**.

## Beneficiary registration (Phase 2)

1. **Aadhaar document.** Live camera (`getUserMedia`, rear camera on phones) or file upload.
   The image is resized to a maximum of 2000 px and re-encoded as JPEG. This strips EXIF
   metadata such as GPS location. It stays in the browser until the final confirmation.
2. **OCR.** `src/services/ocr/` runs Tesseract locally. `aadhaarParser.js` extracts name,
   date of birth, gender, Aadhaar number (Verhoeff-checked) and address where printed. Each
   field has its own confidence score. Low-confidence fields are highlighted, and every value
   stays editable. To swap in an authorised provider, replace `tesseractProvider.js`, which
   has a one-function contract.
3. **Household details.** Entered by the admin: mobile, disability (with details), household
   size, husband status (Married / Widowed / Divorced / Separated / Unmarried / Other),
   husband's name and remarks.
4. **Review & confirm.** All values, the document preview, duplicate checks and three consent
   statements. A final confirmation dialog follows.

On submit the image is uploaded to `aadhaar-images/beneficiaries/<year>/<submission-id>.jpg`.
`register_beneficiary()` then validates everything on the server, stores only
`XXXX XXXX 1234`, assigns the ID and writes the audit log. The submission ID makes retries
idempotent, so double clicks and network retries cannot create duplicates. If registration
fails, the upload is deleted. The storage policy only allows deleting images that no
beneficiary references.

## Security model

- **Authorisation in the database.** Every table has RLS enabled; every policy calls
  `public.is_admin()`. The `anon` role has no table privileges at all.
- **No deletes.** No `DELETE` privilege is granted on any table, and triggers reject deletes
  on beneficiaries, lottery draws, selections, distributions and audit logs — even from the
  service role. Beneficiaries are archived via `registration_status = 'archived'`.
- **Aadhaar data minimisation.** Only a masked number (`XXXX XXXX 1234`, enforced by a CHECK
  constraint) and a storage path are stored. No raw Aadhaar numbers, no biometric data. The
  full number is sent over TLS only to `register_beneficiary()` / `check_aadhaar_duplicate()`
  and is discarded there; it is never logged or kept in browser storage. Free-text columns
  reject anything shaped like a 12-digit Aadhaar number.
- **Registration only through the database function.** Direct `INSERT` on `beneficiaries` is
  revoked. `UPDATE` is granted only on editable columns, so identity, consent, document and
  duplicate-detection columns cannot be changed through the API.
- **Beneficiary IDs** are assigned by a trigger from a row-locked per-year counter. The client
  cannot choose or change them.
- **Private image storage.** The `aadhaar-images` bucket is private (5 MB limit,
  JPEG/PNG/WebP only). Images must be viewed through short-lived signed URLs.
- **Audit trail.** Inserts and updates on data tables are logged automatically to
  `audit_logs` with the *names* of changed columns only — no personal values are copied.
  Admin logins and logouts are also logged. `audit_logs` is append-only.
- **Integrity rules enforced by constraints:**
  - a beneficiary cannot be selected twice in the same draw (`unique (lottery_draw_id, beneficiary_id)`);
  - only one non-cancelled draw per month;
  - a distribution's selection must belong to the same beneficiary (composite FK);
  - at most one completed distribution per selection;
  - a completed distribution must record who verified it.

## Monthly lottery (Phase 3)

The policy is provisional, and the details are in [docs/LOTTERY_POLICY.md](docs/LOTTERY_POLICY.md).
The values live in one database function, `public.lottery_policy()`.

- **Eligible:** `registration_status = 'active'` and in at least one priority. Each woman
  is counted once, at her highest priority: **1** disability → **2** aged 51 or older
  (completed years) on the lottery date → **3** widowed, divorced, separated or never
  married. `other` and the older `deserted` value are *not* counted as Priority 3.
- **Selection:** all eligible women are ranked by priority. Within a priority, the order is
  a 128-bit random key from PostgreSQL's cryptographic generator
  (`pgcrypto.gen_random_bytes`). The first 200 are selected. That fills Priority 1 first,
  then 2, then 3, and picks randomly within the last priority that only partly fits. If
  fewer than 200 women are eligible, all of them are selected and the shortfall is
  recorded. Previous winners remain eligible.
- **Server only:** `conduct_monthly_lottery(year, month, request_id)` runs inside one
  transaction. It checks for the admin, takes an advisory lock so concurrent runs wait,
  and allows only one lottery per month (and only for the current or next month). It
  refuses when nobody is eligible. A retry with the same `request_id` returns the same
  lottery instead of running a new one.
- **Final results:** the API cannot insert, edit or delete draws, selections or the
  eligibility snapshot. Triggers also block changes from the SQL editor. The only thing
  that can change later is a selection's `collection_status`, used for ration collection.
  Each lottery stores who was eligible, everyone's priority and age on the day, each
  winner's ID and name at that time, the policy used, and a SHA-256 checksum of the
  results. Later edits to beneficiaries therefore never change history. One
  `conduct_lottery` audit entry records the counts, without names.
- **Screens:** Lottery Management (`/lottery`), Lottery History (`/lottery/history`) and
  read-only results (`/lottery/draws/:id`). The results can be searched, filtered by
  category, paged and exported to Excel. Exports never include Aadhaar data, mobile
  numbers or addresses.

## Dashboard figures

All figures come from `get_dashboard_summary()`; nothing is hard-coded.

| Card | Definition |
| --- | --- |
| Total Registered Women | Beneficiaries not archived |
| Eligible Beneficiaries | `registration_status = 'active'` **and** in priority category 1, 2 or 3 |
| Selected This Month | Non-cancelled selections in the current month's (IST) non-cancelled draw |
| Pending Ration Collection | Those selections with `collection_status = 'pending'` |
| This month's lottery | Status, eligible and selected counts, priority breakdown, pending and collected rations for the current IST month |
| Completed Distributions | All-time distributions with status `completed` |

Priority categories come from `beneficiary_priority_category()`, which follows
`lottery_policy()` (see *Monthly lottery* above).

## Project structure

```
src/
  components/
    common/       Reusable UI: Card, EmptyState, ErrorState, ProtectedRoute, SetupRequired…
    dashboard/    StatCard, StatsGrid, MonthlyBarChart, recent tables, QuickActions
    layout/       AppLayout, Sidebar, Topbar, navigation config
  context/        AuthContext (session + admin verification)
  hooks/          useAuth, useDashboardData
  lib/            supabase.js (client + configuration check)
  components/beneficiaries/  Capture, camera, field groups, review, success, document viewer
  pages/          auth, dashboard, beneficiaries (register, list, profile, edit), lottery, …
  services/       authService, dashboardService, auditService, beneficiaryService
  services/ocr/   index (entry point), tesseractProvider, aadhaarParser
  utils/          constants, formatters, aadhaar, beneficiary, image
supabase/
  migrations/     Ordered SQL migrations
  setup/          register_admin.sql, enable_aadhaar_duplicate_check.sql
scripts/          copy-ocr-assets.mjs
tests/            unit/, components/, db/ (PGlite), ocr/ (real Tesseract), fixtures/ (fictitious specimens)
```

## Tests

`npm test` runs the following:

- **Unit tests**: Aadhaar checksum and masking, validation, age, search sanitising, service
  query building.
- **OCR parser tests**: synthetic OCR output.
- **Real Tesseract tests**: two fictitious specimen card images (`tests/fixtures`).
- **Masking logic**: number location, mask geometry and verification.
- **`npm run test:browser`**: runs the real masking pipeline in installed Chrome or Edge on
  14 fictitious specimens in `tests/fixtures/masking`. They cover 4 layouts (standard card,
  PVC card with QR code, e-Aadhaar letter with the number printed twice, old year-of-birth
  card); 0°, 90°, 180° and 270° orientations; tilted, blurred and low-contrast photos; and a
  glare case that must be blocked. Every masked output is checked pixel by pixel, and
  re-read by a separate Tesseract run in Node. The manual path and the upload guard are
  tested as well. Regenerate the fixtures with `python tests/fixtures/masking/generate.py`.
- **Component tests**: the whole registration flow, including validation, OCR correction,
  duplicate blocking, double-click protection and failure cleanup.
- **Database tests**: all migrations run in PGlite with RLS. They cover ID generation,
  idempotency, consent, the HMAC duplicate check, column privileges, storage policies and
  audit logging. Supabase's `auth`, `storage` and `vault` schemas are replaced by minimal
  stand-ins (`tests/db/supabase-stubs.sql`).
- **Lottery database tests** (`tests/db/lottery.test.js`, part of `npm test`): zero, fewer
  than, exactly and more than 200 eligible; more than 200 in Priority 1; women in several
  categories; the age 51 boundary; Priority 3 statuses; excluded statuses; randomness; one
  lottery per month; request-id replay; month window; non-admin and anonymous access;
  blocked edits, including by the database owner; audit; snapshots unchanged after
  beneficiary edits; and the results checksum.
- **`npm run test:db-concurrency`**: starts a throwaway local PostgreSQL with all migrations
  and fires 8 simultaneous lotteries for one month, then a double-submitted request. Exactly
  one lottery must exist. First run
  `npm install --no-save embedded-postgres@18.7.0-beta.19 pg@8.13.1`. This is optional and
  not part of `npm test`, because it downloads PostgreSQL binaries.
- **Lottery browser test** (part of `npm run test:browser`): dashboard, overview,
  confirmation, conducting, search, filter, pagination, Excel download (read back and
  checked), history, read-only results, and no horizontal scrolling at 375 px. It runs
  against a fake Supabase in memory, and any request to a real project fails the test.

## Deployment notes

This is a single-page app: configure the host to rewrite unknown paths to `index.html`
(e.g. Netlify `_redirects`, Vercel `rewrites`). Set the two `VITE_SUPABASE_*` variables in
the host's build environment.
