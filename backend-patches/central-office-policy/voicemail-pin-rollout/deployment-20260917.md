# Voicemail PIN rollout deployment — 17 September 2026

## Outcome

The central rollout backend and FreeSWITCH enforcement path are live. Mandatory enforcement remains off everywhere. After the user continued the operational campaign, one previously tracked reminder was observed and the remaining eligible reminder was previewed and confirmed; two users are now tracked as reminded.

The administrator dashboard source is in the canonical server-215 project and passes lint/type checks. While an isolated release was being prepared, a newer concurrent frontend release appeared at 13:18 UTC and already contained the dashboard. It was verified in place; no second build or overwrite was performed.

## Live backend

- Three central tables: rollout policy, immutable history and reminder delivery tracking.
- Company-scoped adoption summary, office grouping and per-user readiness without returning PIN values.
- Preview-first email reminders, explicit confirmation, 100-recipient request cap and seven-day per-user cooldown.
- Optimistic version control for rollout changes.
- Mandatory scheduling rejected until adoption is 100% compliant.
- Mandatory start must be at least 24 hours in the future.
- Authenticated administrator and permission guards on all four endpoints.

## Live switch behavior

- A configured valid PIN continues to be challenged.
- No rollout row means optional access for a mailbox without a PIN.
- The switch reads the central company rollout policy with a 60-second cache.
- After an explicitly scheduled policy becomes active, a missing or below-minimum PIN is denied before playback.
- XML carries only the peppered digest; it never includes the PIN.
- A configured PIN whose digest cannot be verified fails closed.

## Verification

- Canonical Node service tests passed.
- Python compile and switch safety tests passed.
- Live API modules loaded before restart.
- `default-api` is online and `fs-xml-api` is active.
- Unauthenticated adoption request returned HTTP 401.
- Live adoption smoke report returned version 0, `required=false`, `active=false` and exposed no PIN/settings fields.
- Reminder preview returned one eligible target and left reminder count at zero.
- Mandatory scheduling against incomplete adoption returned HTTP-style status 409 and created no policy/history rows.
- Local live `*97` lookup returned the voicemail route, `vm_pin_policy_version=0`, `vm_pin_missing=N`, and no PIN value.
- Initial deployment verification left all three tables empty.
- Frontend files passed ESLint and `tsc --noEmit`.
- Public `index.html` references main asset `assets/index-DHAre3-s.js` and the dashboard chunk `voicemail-pin-rollout-Dp5oYIYU.js` returned HTTP 200.
- The public dashboard route returned HTTP 200 with no-store caching.
- Authenticated browser verification showed the Company navigation item, adoption cards, mandatory-access controls and the per-user readiness table.
- At 0% adoption the schedule button was disabled, confirming the frontend safety gate matches the backend gate.

## Campaign activation

- The live dashboard showed two missing PINs and one user still eligible for a reminder; the other user had already been reminded and was protected by the seven-day cooldown.
- `Select eligible` chose only the remaining user.
- Preview showed one email, zero skipped and explicitly stated that nothing would send until confirmation.
- Confirmation returned `1 voicemail PIN reminder sent`.
- Final tracking: two reminded users, two total reminder sends, zero rollout policies and zero history events.
- Mandatory enforcement remains off until both users privately set compliant PINs and adoption reaches 100%.

## Additional central-policy correction

The smoke audit found that the earlier office-policy tables had inherited `utf8mb4_0900_ai_ci`, while existing `users` and `sites` identifiers use `utf8mb4_unicode_ci`. The switch therefore logged failed office-policy joins and fell back to other scopes. Both empty office-policy tables were converted to `utf8mb4_unicode_ci`, their canonical/live migration was corrected for future installations, the join was rechecked, and no new switch collation errors appeared afterward.

## Recovery

Pre-change runtime files are in:

- `/var/www/prod/default-api/backups/voicemail-pin-rollout-20260917`
- `/opt/fs-xml-api-1.2.5/backups/voicemail-pin-rollout-20260917`

Rollback of the new tables is intentionally not automatic. They are empty, but the migration `down` should only be used after reverting API and switch consumers.
