# The impersonation ticket

**Agreed between lane PA-1 (platform-api, the issuer) and lane PA-2
(default-api, the redeemer), 21 September 2026.** This document is normative.
If it and either implementation disagree, this document is wrong and somebody
must fix all three together.

## What problem it solves

Today an administrator opens a customer account with a token and nothing records
why. The ticket replaces that with: one short-lived, single-use, signed
statement of *who* is impersonating *whom*, in *which* company, tied to one row
in `mcm_control.impersonation_session` that says *why*.

The ticket is not a customer token. It cannot be presented to any customer API.
It is exchanged, once, for a customer token that default-api mints.

## Who does what

| Step | Where | What |
|---|---|---|
| 1 | platform-api | `POST /api/platform/v1/impersonation` under `impersonate.start`, which needs fresh re-authentication. Writes the `impersonation_session` row, including `ticket_hash` and the reason, and audits the start |
| 2 | platform-api | Returns the ticket to the console, once. platform-api never stores the ticket itself, only its SHA-256 |
| 3 | default-api | Verifies the ticket offline (below), then claims it with one conditional `UPDATE` |
| 4 | default-api | Mints the customer token and returns it. The customer token is signed with `JWT_SECRET` and lives 30 minutes at most |
| 5 | either | The session is ended explicitly, or by its own clock. Every start and stop is audited |

## The format

A JSON Web Token.

```
alg  HS256
key  ADMIN_JWT_SECRET
aud  mcm-impersonation
iss  platform-api
```

### Why ADMIN_JWT_SECRET and not a key of its own

default-api must already hold `ADMIN_JWT_SECRET` to verify platform tokens at
all (contract 3.1), so reusing it adds no key to any host. A second shared
secret would have to be distributed to two machines and kept identical; when it
drifted, impersonation would fail silently and confusingly.

The two token kinds are kept apart by `aud`, which the JWT library enforces:

- a **platform session token** is `aud: mcm-platform` and carries `sub`;
- a **ticket** is `aud: mcm-impersonation` and carries no `sub`.

Presenting either one where the other is expected fails verification. There is
a test for both directions in `tests/unit/impersonation-ticket.test.ts`.

### Claims

| Claim | Type | Meaning |
|---|---|---|
| `jti` | uuid v4 | Unique per ticket |
| `sid` | uuid | `impersonation_session.uuid` — the row to claim |
| `admin_uuid` | uuid | `admin_user.uuid` of the administrator |
| `admin_session_uuid` | uuid | `admin_session.uuid` they are signed in on |
| `company_uuid` | uuid | The customer company |
| `user_uuid` | uuid | The person being impersonated |
| `iat` | seconds | Issued at |
| `exp` | seconds | Expires at. **`exp - iat` is 60 seconds at most** |

Every one of the six named claims is a required, non-empty string. A ticket
missing any of them is refused.

### Worked example

```json
{
  "jti": "1f0e5a2c-8b7a-4a61-9a1a-2b1b9f0f3c10",
  "sid": "b4a1c6d2-3e7f-4d9a-8c11-5a0e2f7b9d33",
  "admin_uuid": "0c8d1a44-9f2b-4c77-b0aa-77e1d3c4f5a6",
  "admin_session_uuid": "5e2b7c91-0a4d-4e88-9b3c-1d6f8a2e4b70",
  "company_uuid": "f19350a4-b7e9-4b30-a697-1a15be9ad07c",
  "user_uuid": "9a3c2b18-6d5e-4f70-8123-4c9e0a7b1d52",
  "iat": 1758448800,
  "exp": 1758448860,
  "aud": "mcm-impersonation",
  "iss": "platform-api"
}
```

## Verifying a ticket

In this order, refusing at every step:

1. `jwt.verify` with `ADMIN_JWT_SECRET`, `algorithms: ['HS256']`,
   `audience: 'mcm-impersonation'`, `issuer: 'platform-api'`.
2. The payload is an object.
3. All six named claims are present, are strings and are not empty.
4. `(exp - iat) * 1000` is not more than `60_000 + 1000`. The extra second is
   clock slack, not a licence to mint a longer ticket.
5. `exp * 1000` is in the future.

A refusal is never a pass. Nothing here consults the database; step 5 below does.

## Claiming a ticket — exactly once

Single use is enforced by the database, not by the verifier, because only the
database can settle a race. One statement, which matches no rows the second time:

```sql
UPDATE mcm_control.impersonation_session
   SET ticket_redeemed_at = ?, started_at = ?, expires_at = ?, ip = ?, user_agent = ?
 WHERE uuid = ?                    -- claims.sid
   AND ticket_hash = ?             -- sha256 hex of the whole ticket string
   AND ticket_redeemed_at IS NULL
   AND ticket_expires_at > ?
```

`affectedRows !== 1` means the ticket was already used, never existed, or has
expired. All three are one refusal to the caller; the audit row carries which.

`ticket_hash` is `sha256(ticket).hex()` over the **entire** compact JWT string,
all three parts, exactly as issued.

The 30-minute impersonation clock starts when the ticket is claimed, not when
it is issued, so a ticket left unused for 50 seconds does not eat the session.

## Two ways to claim it

Either is correct; both use the same conditional `UPDATE`, so they cannot both
win a race.

1. **default-api claims it directly** against `mcm_control` (lane PA-2's
   choice). Fewest moving parts at request time.
2. **`POST /api/platform/v1/impersonation/redeem`** on platform-api, body
   `{ "ticket": "..." }`. The ticket is the credential, so this route carries no
   permission key; it is declared `public: true` and is audited like any other.
   Useful when default-api has no direct route to `mcm_control`.

## Limits, stated plainly

| Thing | Value | Enforced where |
|---|---|---|
| Ticket lifetime | 60 seconds, hard maximum | Issuer clamps it; verifier refuses a longer one |
| Uses per ticket | 1 | Conditional `UPDATE` |
| Impersonation session | 30 minutes, hard maximum | platform-api refuses to start above it; default-api mints for 30 minutes |
| Reason | Required, 8 characters at least | `POST /impersonation` validation |
| Re-authentication | Within 10 minutes | The `impersonate.start` gate |

## Changing this format

Change this document, `src/modules/impersonation/ticket.ts`,
`tests/fixtures/pa2-verify-ticket.ts` and PA-2's `impersonation.ts` in one go.
The fixture is a copy of PA-2's verifier kept in this repository precisely so
that a one-sided change turns a test red instead of breaking impersonation in
production.
