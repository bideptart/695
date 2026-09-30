# PBX central-profile receipt consumer

PBX identity surfaces already read the central `users` owner directly:

- FreeSWITCH XML directory queries the current user for every auth/call lookup.
- Desk-phone provisioning derives display name from the current user row.
- The browser softphone derives SIP `From` display name from central profile.
- Call-history presentation resolves extensions against current users.

This localhost-only consumer therefore stores no copied name. It records the
last acknowledged `profile_version` and verifies that assigned SIP devices stay
inside the same company and use the owner's extension (bare or `_pN`). This
provides delivery evidence and drift detection without creating another owner.

Endpoints bind to `127.0.0.1:3032` and require exact-body HMAC-SHA256:

- `POST /events/identity-profile`
- `POST /reconcile/identity-profile`
- `GET /health`
