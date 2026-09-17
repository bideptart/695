# Central office policy reader for the live switch

This package is the canonical copy of the `fs-xml-api` source deployed to the Unified switch on
`104.194.8.181` on 17 Sep 2026. It connects call setup to the versioned central company → office
→ user policy hierarchy for:

- outbound display number;
- inbound and outbound call recording; and
- operating-hours routing.

The resolver follows the same order as the Unified API: company defaults, then office overrides,
then user overrides. A company lock prevents office and user overrides, and an office lock prevents
user overrides. Queries verify that the office belongs to the same company.

Compatibility is deliberate. If an office has no central row for a section, the switch uses the
existing company/legacy location behavior. This made the deployment neutral for all existing
customers because there were no central office-policy rows at deployment time.

## Files

- `dialplan_service.py` — exact deployed source, including the pre-existing Captain AI SIP route.
- `test_central_office_policy.py` — focused static regression tests for precedence, locks, tenant
  isolation, call-path integration and legacy fallback.
- `install-on-switch.sh` — guarded, idempotent installer for the verified live switch only.
- `deployment-20260917.md` — observed deployment and verification record.
- `SHA256SUMS` — hashes of the deployed source and regression test.

This build does not make FreeSWITCH the consumer for transcription, AI call monitoring or voicemail
PIN. Those settings belong to their downstream services or voicemail access flow and remain a
separate integration phase.
