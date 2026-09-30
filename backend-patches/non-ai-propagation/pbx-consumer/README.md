# PBX central identity and office-policy receipt consumer

PBX identity surfaces already read the central `users` owner directly:

- FreeSWITCH XML directory queries the current user for every auth/call lookup.
- Desk-phone provisioning derives display name from the current user row.
- The browser softphone derives SIP `From` display name from central profile.
- Call-history presentation resolves extensions against current users.

This localhost-only consumer therefore stores no copied name. It records the
last acknowledged `profile_version` and verifies that assigned SIP devices stay
inside the same company and use the owner's extension (bare or `_pN`). This
provides delivery evidence and drift detection without creating another owner.

It also receives `office.policy.updated.v1`. The consumer validates the event
against the authoritative `site_policy_sections` row, records only the version
and integrity result, and never creates a second copy of the rule. Call-routing
readers can therefore use the central row directly while operations still have
proof that PBX received each change.

Endpoints bind to `127.0.0.1:3032` and require exact-body HMAC-SHA256:

- `POST /events/identity-profile`
- `POST /reconcile/identity-profile`
- `POST /events/office-policy`
- `POST /reconcile/office-policy`
- `GET /health`
