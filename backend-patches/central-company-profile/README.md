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

The legacy platform-admin `/api/admin/company/upsert` route is bridged by
`patch-company-profile-writer.cjs`. Its six profile fields are validated and
routed through `writeSelfCompany`, so admin edits produce the same version,
history, and outbox event as tenant self-service edits. `plan_features` and
`allow_country` remain separate operational fields and are deliberately not
included in company-profile events. The build script patches and packages the
compiled admin controller so a later deployment cannot silently restore the
old direct profile write.

Future tenants are covered at the model boundary. The build applies
`patch-company-profile-creation-hook.cjs` to the compiled `Company` model, and
its `afterCreate` hook calls `recordInitialCompanyProfile` using the caller's
SQL transaction. Version 1, immutable history, and the initial outbox snapshot
therefore commit or roll back with company creation regardless of which signup
or platform-admin controller created it.

`bootstrap-company-settings-tables.js` standardizes every active tenant on the
same section/version/history schema. It is dry-run by default and creates only
missing empty tables with `--apply`; existing sections and legacy fallback rows
are not edited.
