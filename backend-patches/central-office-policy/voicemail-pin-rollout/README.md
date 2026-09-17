# Voicemail PIN rollout

Central, company-scoped rollout for voicemail PIN adoption and scheduled enforcement.

## Safety rules

- No policy row means optional access; deployment alone changes no customer.
- Existing compliant PINs are challenged before and after rollout.
- Mandatory enforcement cannot be scheduled until every active extension has a compliant PIN.
- Enforcement must be scheduled at least 24 hours in the future.
- The switch reads the central policy during `*97` access and caches it for at most 60 seconds.
- A missing/weak PIN is denied only after the scheduled policy is active.
- Reminder delivery is preview-first, requires `confirm: true`, is capped at 100 recipients per request, and has a seven-day per-user cooldown.
- Adoption APIs return status only; PIN values are never returned.
- Policy changes have optimistic versions and immutable history.

## Admin API

All routes require authentication and an administrator role.

- `POST /api/site/policy/voicemail-pin/adoption`
- `POST /api/site/policy/voicemail-pin/remind`
- `POST /api/site/policy/voicemail-pin/save`
- `POST /api/site/policy/voicemail-pin/history`

The existing Account → Preferences → Voicemail Settings path remains the self-service setup/reset path. Existing administrator user-update behavior remains the controlled reset path.

## Deployment state

Deploying these files creates empty policy, history and reminder tables. It does not send reminders, create rollout rows, or enable enforcement for any company.

The API, migration and FreeSWITCH integration were deployed on 17 September 2026. The dashboard source passes ESLint and a no-emit TypeScript check. A newer concurrent frontend release at 13:18 UTC included the dashboard; its public chunk, route, navigation and authenticated rendering were verified without performing a second deployment over that release.
