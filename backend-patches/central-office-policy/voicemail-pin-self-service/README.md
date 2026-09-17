# Voicemail PIN self-service

Adds **My Account → Preferences → Voicemail settings** so each signed-in user can create or replace a private voicemail PIN.

## Behaviour

- The screen shows only whether a PIN is configured. It never pre-fills or renders the stored value.
- New PIN and confirmation are masked and accept digits only.
- The company minimum under `company_policies.voicemail.min_pin_length` is shown and checked; the API remains authoritative.
- The ordinary **Save preferences** action preserves the current PIN while updating unrelated preferences.
- Company/office policy locks continue to govern voicemail behaviour, but never block a person from changing their private PIN.
- Both `/api/user/update/:uuid?` and `/api/update-user-setting` run the central PIN validation middleware.

## Verification

- Frontend focused ESLint: passed.
- Frontend TypeScript build check: passed.
- Preferences payload tests: 6/6 passed.
- API middleware/route tests: 5/5 passed.
- Live `default-api` restarted successfully and the public self-service route returned the expected validation response.

## Deployment state

- API enforcement: deployed to `104.194.8.181` on 2026-09-17.
- Frontend source: present in the canonical project on server 215.
- Frontend: deployed through the coordinated canonical build on 2026-09-17.
- Public verification: `My Account → Preferences` visibly shows the masked New PIN and Confirm new PIN fields, valid company range, configured status, and Set/Change PIN action.
