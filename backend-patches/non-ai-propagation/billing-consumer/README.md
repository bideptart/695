# Billing central-profile receipt consumer

Billing transactions already reference immutable `user_uuid` and
`company_uuid` and do not store copied person names. Historical purchases are
immutable financial records and must not be rewritten after a profile rename.

This localhost-only consumer acknowledges central profile versions and checks
that every person-linked billing row belongs to the same company as its user.
It stores only version and integrity counts in `billing_identity_receipts`.

Company name, tax address, invoice email and Stripe customer identity are
company-level billing settings. They are intentionally outside the person
profile event and require a separate company-settings owner/event contract.
