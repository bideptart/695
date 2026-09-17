# Centralized office management deployment — 17 September 2026

## Scope

- Company-wide office-policy listing.
- One bulk command for automatic recording, transcription and AI monitoring.
- Per-office optimistic versions, history and outbox events are retained.
- Search, policy filters, select-all, inline policy/source columns and CSV export
  on Location management.

## Safety

- The backend artifacts are patched from the exact live production files.
- Existing voicemail PIN rollout methods/routes and office voicemail sanitation
  are asserted before deployment.
- The frontend build is isolated from the public web root.
- Source updates, backend deployment and frontend deployment are tracked
  separately.

## Deployment state

Backend deployed to `104.194.8.181`:

- Exact live `SitePolicyService`, `SitePolicyController` and `siteRoute` files
  were patched; later voicemail PIN functionality was preserved.
- Backup suffix: `.bak-20260917-2045-central-office-management`.
- `default-api` restarted and returned online.
- New company-list and bulk routes both returned the expected authenticated
  boundary (`401 Authorization header missing`) without a token.
- The existing voicemail PIN adoption route returned the same expected `401`,
  confirming it remains mounted.

Frontend publicly deployed to `unified.mycountrymobile.com` with a narrow
feature release:

- The public entry remained `assets/index-y1igkHHx.js`; it was not rebuilt or
  modified.
- Only the lazy Location management chunk was replaced, after mapping every
  shared import to the current public build:
  `assets/location-management-DS38YMQ5.js`.
- The new typed policy client was added as
  `assets/site-policy-api-office-v1.js`.
- The previous Location management chunk is retained as
  `assets/location-management-DS38YMQ5.js.bak-20260917-2105-central-office-management`.
- The first policy-client artifact is retained as
  `assets/site-policy-api-office-v1.js.bak-export-map`; live browser
  verification identified and corrected its build-specific export aliases
  before any policy mutation was attempted.
- No other public JavaScript, CSS or HTML artifact was changed. Public asset
  responses use `Cache-Control: no-store, must-revalidate`.

## Verification

- Focused office-policy suite: 11 passed.
- Frontend ESLint: passed.
- Frontend TypeScript: passed.
- Isolated Vite production build: passed (5,776 modules).
- Backend bundle TypeScript checks for the office-policy files: passed; existing
  unrelated default-api diagnostics remain documented by the build script.
- Merged live-artifact preservation test: passed.
- Public asset hashes matched the installed server files after deployment.
- The authenticated live Location management page rendered the search, filters,
  select-all, recording/transcription/AI source columns and bulk policy controls.
- The authenticated company-policy read completed; the bulk-save safety lockout
  disappeared and the page displayed the current company lock states.
- No `/site/policy` browser errors remained after the corrected client was
  loaded.
- No customer policy was changed during verification.
