# Five platform-wide predefined roles

Canonical source is this project on server 215. Runtime target: default-api on
104.194.8.181. Do not apply old source mirrors over the live controller.

Defaults: Full access, People admin, Reports and monitoring, Call flow builder,
Contact centre agent. Group supervisor remains an optional template.

- Company-scoped stable IDs; creation only, never overwrite existing roles.
- Existing people, assignments, defaults, and legacy roles remain unchanged.
- Permissions use the existing template builder, clamped to the actual company's
  plan. No owner parent; no fallback to another company's/default plan.
- Admin role-list requests ensure defaults for future companies. Other callers
  do not trigger provisioning. Existing companies are backfilled explicitly.
- Predefined definitions are read-only; duplicate one to customise it.
- Backfill is dry-run unless --apply is explicitly passed. It reports aggregate
  counts and checks a fingerprint of all user role assignments before/after.
- Runtime patcher requires unique anchors and backs up the current controller;
  it must pass --check against the current deployed file before --apply.
- Build catalogue from canonical source using esbuild. Ship the catalogue and
  service together. Never ship a catalogue built from a stale checkout.
- Rollback: restore the specific controller backup only if it still matches this
  release, then reload only default-api. Do not delete generated roles that have
  since been assigned. New role rows are harmless without the provisioning hook.

Validation and deployment status are recorded in docs/platform-roles-worklog-2026-09-16.md.
