# Office policy admin UI deployment — 17 September 2026

## Outcome

The office level of the company → office → person hierarchy now has an admin
screen at:

`/admin-settings/company/locations/:locationId/policies`

It is linked from every location card and from Location management.

## Controls and safeguards

- Six backend-approved office sections are exposed: opening hours, recording,
  voicemail-to-text, transcription, AI call monitoring and displayed number.
- Every section shows whether the company, office, or person level currently
  decides it.
- Company locks visibly disable the office control because company always wins.
- Apply and lock are separate decisions.
- Each section saves with the version the admin read; a 409 reloads the latest
  version instead of overwriting it.
- Materially unchanged sections are not sent and create no audit event.
- A new office draft may display the company value as a starting point, but it
  creates no office rule until an admin applies or locks it.
- The location record remains the sole owner of timezone. Office operational
  hours store the schedule without duplicating regional/timezone data.
- Voicemail PINs are neither shown nor edited by this screen.

## Files

- `src/lib/site-policy-api.ts`
- `src/pages/admin-settings/company/office-policy.tsx`
- `src/pages/admin-settings/company/index.tsx`
- `src/pages/admin-settings/company/location-management.tsx`
- `src/router/index.tsx`
- `src/router/route-prefetch.ts`

## Verification

- `tsc -b`: passed.
- Vite production build: 5,737 modules transformed; passed in an isolated output
  directory. Existing CSS import-order and large-chunk warnings remain.
- Public index serves `assets/index-DuqnCDOl.js`; its lazy route map references
  `office-policy-B7JOrjWX.js`.
- Referenced office policy chunk `office-policy-B7JOrjWX.js`: HTTP 200, 14,764
  bytes.
- Direct SPA policy route: HTTP 200 and the application root was present.
- Actual API host rejected an unauthenticated office policy list call with 401
  `Authorization header missing`.
- Browser console showed no runtime errors on the deployed Company route. The
  existing missing AI socket URL warning remains.
- Read-only API smoke after deployment:

  - assigned and unassigned users resolved;
  - explicit precedence is company → office → user;
  - eight governed fields returned;
  - cross-company site lookup returned 404;
  - current office policy rows: 0;
  - office history rows: 0;
  - office policy outbox events: 0.

The UI deployment therefore did not invent or modify any customer policy.

## Deployment isolation

The canonical working tree contained unrelated work. The bundle was checked
against the live build. A post-live onboarding animation that entered the first
test bundle was excluded: its referenced JS and CSS chunks were restored
byte-for-byte from the pre-deployment live copy. The two temporary unreferenced
chunks were removed.

## Rollback

Complete live web-root backup:

`/home/mycountrymobile-web/dist.bak-office-policy-20260917-0954`

Source-file backup in the canonical project:

`/home/ucaas/mycountrymobile-web/.bak-central-office-policy-ui-20260917-frontend`
