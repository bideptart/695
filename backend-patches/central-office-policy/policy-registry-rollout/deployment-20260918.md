# Central policy registry v1 — production deployment

Date: 18 September 2026 (Asia/Kolkata)

## Result

Registry version 1 is live in `default-api` on `104.194.8.181`.

- Eight governed settings now come from one registry.
- The registry declares key, user path, allowed scopes, office section, value
  kind, consumers and deferred consumers.
- The effective-settings resolver iterates the registry and returns registry
  metadata with every field.
- Office-section validation uses the registry's section list.
- `POST /api/site/policy/catalog` exposes the authenticated administrator
  catalogue.
- AI is only marked as deferred; no AI integration was connected or enabled.

The deployment retained the existing voicemail-PIN rollout controller methods
and all four `/policy/voicemail-pin/*` routes.

## Verification

- Focused source suite: 13 of 13 tests passed.
- Production-compatible TypeScript bundle emitted and all JavaScript artifacts
  passed `node --check`.
- The compiled services loaded against the live `companyRuleFlags` helper.
- Live pure resolver check returned registry version 1, eight keys, company
  precedence and company locking for the test fixture.
- Unauthenticated registry POST returned HTTP 401, proving the new route is
  mounted and protected.
- Existing voicemail adoption POST also returned HTTP 401 after deployment.
- `default-api` returned online with zero unstable restarts after the planned
  restart.

No company, office, user, role, billing or policy data was changed.

## Recovery

The installer backup is:

`/var/backups/unified-policy-registry-20260918-095606`

Restore those five files, remove `dist/services/policyRegistry.js`, restart
`default-api`, and save PM2 state to roll back.
