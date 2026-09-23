# Manifest — files rescued by the API guard truth lane

Deliberately a **separate file** from `MANIFEST.md`, which
`build/c4-c13-hours-routing-20260921` owns. Same directory, same
`default-api-dist/` layout, no overlapping filenames, so merging the two
branches is a no-op.

Read read-only from **181** (`104.194.8.181`, hostname `reliablesite`) on
**21 September 2026**. Every md5 was re-computed after the copy landed on 215
and matched — all 10 say MATCH. **No file was written on 181 and nothing was
restarted.**

## Why these are here, and how that differs from the other lane's files

`c4-c13` rescued files that have **no TypeScript source anywhere**. These are a
different fault: every one of them *does* have committed source, but the **live
compiled bytes are ahead of every branch**. They were hand-patched in `dist/`
and never absorbed back.

Proof of the general case (control included): probing 15 of this lane's files
across all 32 branches found committed source for every one, while an invented
path returned "NO COMMITTED SOURCE" — so the probe works and the fault is drift,
not absence.

## The files

| md5 on 181 | mtime on 181 | bytes | live path (under `/var/www/prod/default-api/dist/`) |
|---|---|---|---|
| `ad7734faa4d653f00c0c49e30d3b0f13` | 2026-09-19 10:59:37 | 12132 | `middlewares/PermissionGuard.js` |
| `2e017f013b293dc1c1be5f2bdc4b57fc` | 2026-09-10 10:41:42 | — | `middlewares/CompanySettingsSectionGuard.js` |
| `a0da268b55075944c5b134a7b1d4bd13` | 2026-09-03 11:51:22 | 9316 | `helpers/permissionTree.js` |
| `a6abd6de3db828d4736b3e1c794bb8f7` | 2026-09-07 10:45:47 | 3988 | `routers/didWRoute.js` |
| `b6e56b547b736310cc0a9a8dc78c53cf` | 2026-09-14 14:10:45 | 8616 | `routers/didRoute.js` |
| `e409dee03a3ed6bf5bbe3fd772c090f4` | 2026-09-19 13:50:19 | 7111 | `routers/callQueueRoute.js` |
| `cfab70f66a38b9f5d351fc1d939d3123` | — | — | `routers/contactRoute.js` |
| `628695f002cbc64388e27a6b0134f9f0` | 2026-09-18 13:27 | — | `routers/siteRoute.js` |
| `5f7c90840131d2c2fe689ada194299c0` | — | — | `routers/planRoute.js` |
| `f4e1d0f0608908409aad6fab15b8f291` | 2026-09-10 10:41:42 | 1882 | `routers/TenantRouter/tenantCompanySettings.js` |

`siteRoute.js` at `628695f0…` is the same file `MANIFEST.md` lists under "Files
in scope that DO have source — not rescued, but check them", where the drift was
suspected but not established. **It is established now** (see below), so the file
is rescued here rather than left as a question.

## The live-only change in each file, and how it was proved

| File | What live has that no branch has | Proof |
|---|---|---|
| `routers/didWRoute.js` | `auth` on `POST /order`, `/reservation/general`, `/reservation/quantity` | probed all 32 branches: 0 have it. **Control:** the same probe found `/entitlement` on every recent branch, so the search works |
| `middlewares/PermissionGuard.js` | the B-NEW-4 fail-closed block, marker `MCM_PERMISSION_FAILCLOSED_V1` | marker present once in the live file, **0** in its own `.bak-failclosed-20260919-105937`; control `RequirePermission` 5 in both. Marker present in committed `src/` on **0** branches |
| `routers/callQueueRoute.js` | `mcmShadow` + `mcmAddOrEdit` wiring on `/save` and `/remove` | in source these `RequirePermission` lines are inside a `/* … */` block — the live file runs them, the source does not |
| `routers/didRoute.js`, `contactRoute.js`, `siteRoute.js`, `planRoute.js` | `MCM_PERM_SHADOW_V1` / `V2` shadow-guard wiring | `MCM_PERM_SHADOW_V1` present in committed `src/` on **0** branches; `V2` on **1**. **Control:** `RequirePermission` is present in `src/` on **18** branches |
| `middlewares/CompanySettingsSectionGuard.js`, `routers/TenantRouter/tenantCompanySettings.js` | the whole company-settings section guard | committed source exists only on 2–3 old branches, none of them the checked-out one; on `97553ab` the files are absent from the tree entirely |
| `helpers/permissionTree.js` | the tree reader the guard depends on | committed on **3** branches only (`lane/roles`, two snapshots); **not** in the tree of the branch the shared checkout has open, where it shows as untracked |

## The wider picture, which is bigger than this lane

Scanning the whole live `dist/` for hand-patch markers:

- **52 compiled files** carry an `MCM_*` marker (51 excluding `.candidate`/`.orig`;
  39 if only the `/*MCM_…*/` comment form is counted).
  An earlier draft said 44. That was wrong: I counted a truncated listing rather
  than the `wc -l`.
- **31 distinct markers**, e.g. `MCM_AUDIT_TRAIL_V1` (9 files),
  `MCM_PERM_SHADOW_V2` (11), `MCM_TRUST_SECRET_V1` (5),
  `MCM_PERSON_NOTIFY_V1` (7), `MCM_SUPPLIED_BY_V1` (4).

This lane rescued only the 10 files it touches or depends on. **The other ~42
are not rescued by anyone yet.** Reproducing the command:

```
ssh mcm-api-new 'cd /var/www/prod/default-api/dist; \
  grep -rlE "MCM_[A-Z_0-9]+" --include="*.js" . | grep -v "\.bak" | sort'
```

## How this was taken

`cat` over ssh into this directory, then `md5sum` on both sides and compared.
Re-verify any row at any time:

```
ssh mcm-api-new 'md5sum /var/www/prod/default-api/dist/middlewares/PermissionGuard.js'
```
