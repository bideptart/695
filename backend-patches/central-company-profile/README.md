# Central company profile

The `companies` row is the single owner of company display name and postal
address. A real update to `/api/company/self/update` now locks that row,
increments `company_profile_version`, writes immutable history and stages one
`company.profile.updated.v1` event in `domain_outbox` in the same transaction.

The event deliberately excludes Stripe IDs, tax evidence, plan fields,
licenses and payment data. Those remain separately governed billing data.
No-change saves create no version, history or event. Clients may send the
version returned by `/api/company/self` to receive a 409 instead of silently
overwriting a newer admin save.

`bootstrap-company-settings-tables.js` standardizes every active tenant on the
same section/version/history schema. It is dry-run by default and creates only
missing empty tables with `--apply`; existing sections and legacy fallback rows
are not edited.
