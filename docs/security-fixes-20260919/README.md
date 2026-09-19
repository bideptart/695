# Security fixes — 19 September 2026

Prepared by the Security Engineer. **None of these is deployed.** Full write-up,
proofs, rollbacks and deploy-time attack-plus-controls are in
`../BUILD-SECURITY-FIXES.md`.

Each diff is a `git apply`-able patch against the current **source** tree of the
named repo on 215 (`/home/ucaas/UCAAS/mcm-repos/<repo>`). All four pass
`git apply --check` as of 2026-09-19 08:30 UTC.

| File | Item | Repo / branch | In-flight builder? |
|---|---|---|---|
| `p05-media-api-InternalServerCall.diff` | **P0-5** — replace the spoofable Host-header gate with a real-socket internal-only check | media-api / `main` | No (clean). Also written into the source tree. |
| `bnew4-default-api-permissionTree.diff` | **B-NEW-4** — permission default fails **closed** (only literal `report` disables enforcement) | default-api / `feat/campaign-calling-rules-passthrough` | **Yes** — `permissionTree.ts` is an untracked new file on that branch; hand to that builder |
| `bnew3-default-api-mediaRoute.diff` | **B-NEW-3** — scope the switch secret to `greeting`/`prompt`/`voicemail`; refuse `recording` and every other type | default-api / same | `mediaRoute.ts` clean on that branch |
| `q2-default-api-AuthController-logout.diff` | **Q-2** — logout privilege + company gate (owner-deferred; prepared only) | default-api / same | **Yes** — `AuthController.ts` is modified on that branch; apply on/with it |
| `cc5-campaign-api-RequireAdmin.diff` | **CC-5** — drop the `x-user-role` header fallback | campaign-api / `feat/outbound-dialer` | Branch has 24 dirty files; `RequireAdmin.ts` not among them — prepare separately |

`p05-media-api-InternalServerCall.fixed.ts` is the full fixed file for reference.

## Apply (at deploy time, with owner approval — NOT now)
```
cd /home/ucaas/UCAAS/mcm-repos/<repo>
git apply --check docs/.../<file>.diff   # must pass
git apply         docs/.../<file>.diff
npx tsc --noEmit -p .                     # type-check
npx tsc && npx tsc-alias                  # build dist/ (deploy step)
# then on 181, with approval: sync dist + pm2 restart <service>
```
Do not fold the two default-api patches that touch in-flight files onto a clean
tree — coordinate with the `feat/campaign-calling-rules-passthrough` builder.
