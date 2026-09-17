# Central media policy and voicemail authentication

This package is the canonical source for the Unified runtime deployed on
`104.194.8.181` on 17 Sep 2026.

It completes the runtime connection for:

- recorded-call transcription;
- AI call recap and sentiment monitoring;
- voicemail-to-text at office scope; and
- voicemail PIN authentication for users who have configured a valid PIN.

Transcription and AI monitoring reuse the shared `SettingsHierarchyService`.
When a versioned office row exists, the effective decision is company → office
→ user with company and office locks. With no office row, the exact legacy
company/person decision is retained.

Office voicemail policy is deliberately limited to voicemail-to-text. The API
and canonical UI both strip `value` (PIN), `users` (shared mailbox recipients)
and unknown fields before an office row is stored. A person's PIN is never an
office setting.

For `*97`, fs-xml-api reads the user's configured PIN and sends FreeSWITCH only
a peppered digest. FreeSWITCH collects digits, compares the digest locally and
marks messages read through the existing private-call authentication boundary
only after successful authentication. The clear PIN is never placed in XML,
channel variables or logs.

## Safe rollout state

The production audit found 145 active users with extensions and zero configured
PINs. Therefore no current user was challenged or locked out by this deployment.
The challenge activates automatically after that individual saves a 4–10 digit
PIN. Moving to mandatory PINs requires a separate onboarding/reset workflow; a
shared default must never be assigned.

## Verification

- `tests/test-central-media-policy.cjs` — central toggles, voicemail precedence,
  office PIN stripping and mailbox-scoped mark-read validation.
- `tests/test_voicemail_pin_digest.py` — configured/missing/invalid PIN digest
  behavior.
- `tests/test_central_office_policy.py` — the original switch hierarchy tests
  against this package's current dialplan source.
- `audit/audit-pin-readiness.js` — aggregate-only readiness audit; it never
  prints PIN values.

See `deployment-20260917.md` for observed production results and rollback paths.
