# What the new backend host is missing — enumeration, 26 September 2026

**Host:** `104.131.68.96` (`mcm-backend-new`, hostname `Unified-Backend`), booted
2026-09-25 07:45:32 UTC. **Old host `104.194.8.181` answers on :22 but refuses our
key; 5060 and 3000 are silent. It is not recoverable by us.**

This page exists because the new host is **older than our oldest committed
snapshot** — 301,687 bytes of `dialplan_service.py` against 311,269 — so fixes are
missing from it and nobody knew which. Discovering them one defect at a time was
the alternative to this page.

## Method, and its limits

Union manifest built from every `backend-patches/live-bytes-181/` snapshot
(20260921T1806Z … 20260923T1330Z), newest snapshot winning per path: **67 distinct
files captured from 181, 57 of them real filesystem paths.** Each compared against
the running host.

```
  same        9
  DIFFERENT  45
  MISSING     3
```

**`DIFFERENT` is not a finding.** The new host runs `default-api` 1.2.9; byte
differences across a version bump are expected and say nothing about whether a fix
survived. So the enumeration below is by **fix marker**, not by checksum — the only
test that distinguishes "newer code" from "our work is gone".

## LOST — confirmed absent, with controls

| Fix | Marker | Where it lived | On new host |
|---|---|---|---|
| Step B — tenant gate on call control | `HANGUP_TENANT_ENFORCE` | `/opt/esl-manager/lib/index.js` | **0** |
| Step B — tenant proof on events | `tenant_proof` | same | **0** |
| CA-B1 — in-call audit relay | `MCM_INCALL_AUDIT_V1` | `socket-api/dist/src/index.js` | **0** |
| CA-B1 — audit endpoint | `audit/incall` | same | **0** |
| CA-B2 — caller-ID policy | `CALLER_ID_POLICY_ENFORCE` | `dialplan_service.py` | **0** |
| CA-B3 — audit write fail-close | `AUDIT_WRITE_FAILCLOSED` | `AuditLogService.js` | **0** |
| CA-B3 — write coverage wrapper | `auditWriteCoverage.js` | `default-api/dist/services/` | **file absent** |

Also absent as whole files, all three the site/office policy layer:

- `default-api/dist/controllers/SitePolicyController.js`
- `default-api/dist/services/SitePolicyService.js`
- `default-api/dist/services/policyRegistry.js`

## PRESENT — verified

| | Marker | Count |
|---|---|---|
| Recording notice, deployed 26 Sep 05:10 | `MCM_RECORDING_NOTICE_V2` | 2 |
| P1-9 person-fallback | `MCM_POLICY_PERSON_FALLBACK` | 1 |
| **CONTROL** (a string that must be there) | `company_licence_count` | 2 |
| **CONTROL** (invented, must be 0) | `MCM_ZZQQ_NOT_REAL` | 0 |
| **CONTROL** (common Python keyword) | `def` | 193 |

Both controls fire, so every **0** above is a real absence and not a broken search.

## Consequence

**P1-9 is present and CA-B2 is not.** So the recording arming gap diagnosed on 181
— an unchosen signup preference switching recording off, 315 of 391 decisions —
exists on this host too, while the caller-ID policy that shipped alongside it does
not. The new host is not a clean slate; it is a **partial** one.

## What is recoverable, and why

**All of it.** Every lost fix has a committed patcher under `backend-patches/`,
found by searching the repository that owns the *patches* rather than the one named
after the service:

```
  HANGUP_TENANT_ENFORCE     1,001 file-refs across refs
  MCM_INCALL_AUDIT_V1         264
  AUDIT_WRITE_FAILCLOSED      132
  CALLER_ID_POLICY_ENFORCE    107
  auditWriteCoverage           88
  MCM_ZZQQ_INVENTED             0   <- CONTROL
```

The exact final bytes from 181 are **not** preserved — the newest snapshot holds
`69b9ca1d` / 311,269, and the final state was `a4a70acb` / 351,806. A patcher
re-anchors; bytes do not. That is the better artefact to have survived.

## The rule this cost us

A dist patch is not a fix until the same change exists as a commit, and it goes in
the repository that owns the service, not merely one named after it. Every fix in
the LOST table was built, tested, deployed and in several cases independently
CONFIRMED. None of that made it durable.
