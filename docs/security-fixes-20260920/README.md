# Security fixes bundle — 20 September 2026

Security Engineer. **Nothing applied, nothing reloaded, nothing deployed.**
Read-only on 181 (`104.194.8.181`, hostname `reliablesite`) throughout.
`142.93.121.121` is RETIRED and was not contacted.

This bundle rewrites the last two of the five 19 Sep security fixes as **dist
patches**, so neither needs a rebuild of a service whose source tree carries
another builder's unfinished work.

| Item | What this bundle contains | Worth deploying? |
|---|---|---|
| **P0-5** | media-api's internal gate stops trusting the `Host` header and reads the real TCP peer. Dist patch against the webpack bundle on 181. | **Yes.** It is a no-credential hole open to anything running on 181, including two third-party containers. |
| **CC-5** | campaign-api's `RequireAdmin` header fallback. | **No — there is nothing to deploy.** The live bundle has had no fallback since 9 Sep 2026. What is here is a regression guard. |

## Where the files are

**P0-5 — in this directory**, because `backend-patches/` on 215 is root-owned and
`ucaas` cannot create `backend-patches/media-api` in it (`mkdir` → Permission
denied; `ucaas` is not in sudoers on 215). **These files belong at
`backend-patches/media-api/`.** Someone with root should
`mkdir -p backend-patches/media-api && chown -R ucaas:ucaas backend-patches/media-api`,
then `git mv` them across. Recorded rather than forced, per the standing rule.

```
media-api/patch_media_internal_peer_gate.py          the patcher (--check is the default)
media-api/apply-media-internal-peer-gate.sh          --check | --apply | --reload
media-api/rollback-media-internal-peer-gate.sh       --check | --apply | --reload
media-api/tests/media-internal-peer-gate.table.test.cjs   behavioural table, real sockets
media-api/tests/verify-media-internal-peer-gate.sh   post-deploy attack-plus-control
p05-media-api-InternalServerCall.diff                the source twin (loopback-only form)
```

**CC-5 — in `backend-patches/campaign-api/`**, which is writable and is its
correct home:

```
patch_require_admin_header_fallback.py               reports NOT NEEDED on today's bundle
apply-require-admin-header-fallback.sh               --check | --apply | --reload
rollback-require-admin-header-fallback.sh            --check | --apply | --reload
tests/require-admin.table.test.cjs                   behavioural table, real compiled bytes
tests/verify-require-admin-header-fallback.sh        regression guard + attack-plus-control
```

Plus `cc5-campaign-api-RequireAdmin.diff` in this directory — the corrected source
twin, superseding `docs/security-fixes-20260919/cc5-campaign-api-RequireAdmin.diff`
(that one upper-cased the role, which widens an authorisation check).

## The compiled shape, which is the part that changed both patches

Both services' `dist` is a **single webpack bundle** — `dist/src/index.js` — and
every module body sits inside a JavaScript string passed to `eval()`. That is a
different shape from `default-api`, whose `dist` is per-file `tsc` output. Two
consequences, handled explicitly in both patchers:

1. The bytes to match are **escaped**: a newline is `\n`, a quote is `\"`. Both
   patchers encode their anchors the way webpack did, and prove the encoder by
   requiring the encoded text to appear exactly once.
2. **`node --check` on the bundle does not parse inside `eval()`.** It says
   "syntax ok" on a module the patch has turned into garbage. Both patchers take
   `--emit-module <path>`, writing the decoded module out so the apply script can
   syntax-check the thing that actually runs. Checking only the bundle is a false
   pass.

Full evidence, with its controls: `docs/BUILD-SECURITY-FIXES.md`.
