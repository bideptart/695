# Central office policy and effective-settings resolver

This phase adds the missing office layer between existing company rules and a
person's settings.

The explicit precedence is:

1. company policy provides a default;
2. office policy overrides it when the company has not locked the field;
3. user settings override the office when neither higher scope has locked it.

A lock with `apply: false` preserves the person's current material value but
makes it read-only. Company locks outrank office locks. Non-admin user saves are
checked against both the company and the target user's office. New-user seeding
uses company, then office, then explicit administrator choices.

Office locks enforce by default (`OFFICE_POLICY_LOCK=enforce`) because the
office store is new and uses the material-value comparator from its first save.
The older company lock retains its existing report/enforce rollout switch.

Office policy is intentionally restricted to voicemail, recording,
transcription, AI call monitoring, display number and operating hours. Company
security, permissions, roles and billing settings are rejected at office scope.

Every office section has an independent UUID and version. A save requires the
version the administrator read; conflicting saves return 409. A real change,
immutable history row and `office.policy.updated.v1` outbox event commit in one
transaction. A no-change save creates no history or event.

Endpoints are mounted under `/api/site/policy`:

- `POST effective` for the signed-in user's resolved fields;
- `POST effective/user/:uuid` for an administrator;
- `POST list/:site_uuid`;
- `POST get/:site_uuid`;
- `POST save/:site_uuid`;
- `POST history/:site_uuid`.
