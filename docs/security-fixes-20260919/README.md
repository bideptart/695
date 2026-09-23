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
| `bnew4-default-api-PermissionGuard.diff` | **B-NEW-4** — permission default fails **closed**, via a reader local to the guard. **SOURCE TWIN ONLY**; the dist patch is the real fix | default-api / `feat/campaign-calling-rules-passthrough` | Applies cleanly. Fold in WITH that builder |
| `bnew3-default-api-mediaRoute.diff` | **B-NEW-3** — scope the switch secret to **`greeting`/`prompt`**; refuse `recording`, `voicemail` and every other type. **SOURCE TWIN ONLY**; the dist patch is the real fix | default-api / same | Applies cleanly. Fold in WITH that builder |
| `q2-default-api-AuthController-logout.diff` | **Q-2** — logout privilege + company gate. **SOURCE TWIN ONLY.** The fix that protects production is the dist patch `backend-patches/default-api/patch_logout_privilege_gate.py` | default-api / same | **Yes** — `AuthController.ts` is modified on that branch; fold the twin in WITH that builder, and prefer the resolver form the dist patch uses |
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

## Q-2, B-NEW-3 and B-NEW-4 are different from the rest

For these three the real fix is **not** the diff in this folder — a source fix that is
never built protects nobody, and the default-api source tree carries ~154 uncommitted
files of another builder's campaign work, so it cannot be built as it stands. All three
are therefore fixed as idempotent **dist patches** against the compiled output that
production actually runs. **Q-2 is now deployed and live verified; B-NEW-3 and B-NEW-4
are ready and not applied.**

Two of the twins here were CORRECTED after reading the compiled code, and the dist
patches are authoritative where they differ:
* **B-NEW-3** — the twin originally allowed `voicemail`. It must not: that type holds
  caller-left audio. The allowlist is `greeting` + `prompt`.
* **B-NEW-4** — the twin originally edited the shared `permissionMode`, which also
  serves `PLAN_ENFORCE` (not set in production). That would have made
  PlanEntitlementGuard refuse real traffic. The twin now patches the guard instead.

Q-2:

| File | Role |
|---|---|
| `backend-patches/default-api/patch_logout_privilege_gate.py` | the patcher |
| `backend-patches/default-api/apply-logout-privilege-gate.sh` | ship + run on 181 (dry run by default) |
| `backend-patches/default-api/rollback-logout-privilege-gate.sh` | restore the backup |
| `backend-patches/default-api/tests/verify-logout-privilege-gate.sh` | post-deploy attack-plus-control |
| `backend-patches/default-api/tests/logout-privilege-gate.logic.test.cjs` | 13-case decision table |
| `q2-default-api-AuthController-logout.diff` (here) | the **source twin**, for the builder to fold in |

None of it has been applied. See `../BUILD-SECURITY-FIXES.md` § Q-2.

B-NEW-3:

| File | Role |
|---|---|
| `backend-patches/default-api/patch_direct_media_secret_scope.py` | the patcher |
| `backend-patches/default-api/apply-direct-media-secret-scope.sh` | ship + run on 181 (dry run by default) |
| `backend-patches/default-api/rollback-direct-media-secret-scope.sh` | restore the backup |
| `backend-patches/default-api/tests/verify-direct-media-secret-scope.sh` | post-deploy attack-plus-control |
| `backend-patches/default-api/tests/direct-media-secret-scope.table.test.cjs` | 14-case table |

B-NEW-4:

| File | Role |
|---|---|
| `backend-patches/default-api/patch_permission_failclosed.py` | the patcher |
| `backend-patches/default-api/apply-permission-failclosed.sh` | ship + run on 181 (dry run by default) |
| `backend-patches/default-api/rollback-permission-failclosed.sh` | restore the backup |
| `backend-patches/default-api/tests/verify-permission-failclosed.sh` | post-deploy attack-plus-control |
| `backend-patches/default-api/tests/permission-failclosed.logic.test.cjs` | 12-case table |
