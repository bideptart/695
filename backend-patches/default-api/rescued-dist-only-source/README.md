# Deployed-only code, with no source in any repository

**This is a backup, not a patch. Nothing here is meant to be applied.**

Fifteen files that customers depend on every day exist **only as the deployed
artefact on 181**. If that machine were lost, or if somebody overwrote one of
these files, there is no repository anywhere that could produce it again. This
directory is the first copy of them held under version control.

`MANIFEST.md` lists every file with the md5, mtime and byte count it had on 181
when it was taken, so any future copy can be checked against the real thing.

## The two cases, and the second one is worse

**`default-api-dist/` — compiled JavaScript, no TypeScript source.**
`policyRegistry.js`, `SitePolicyService.js`, `sitePolicyEvent.js`,
`SettingsHierarchyService.js` and `SitePolicyController.js` are the whole
office-policy feature. **None of their `.ts` sources is tracked in
`/home/ucaas/UCAAS/mcm-repos/default-api`** — not in its working tree, not
anywhere in its git history. VERIFIED: `git ls-files | grep -iE
'policyRegistry|SitePolicy|sitePolicyEvent|SettingsHierarchy'` returns nothing,
while the same command finds `src/helpers/companyRuleFlags.ts` and
`src/routers/siteRoute.ts`, which is the positive control proving the search
works. A partial source copy exists at
`backend-patches/central-office-policy/default-api/src/services/` — shipped into
*this* repo by an earlier lane — but it is a patch artefact, it covers only two
of the five files, and nothing builds from it.

**`fs-xml-api/` — the Python call router, and there is no source repo at all.**
`/opt/fs-xml-api-1.2.5/dialplan_service.py` is 6,755 lines and decides how every
inbound call on the platform is routed. `mcm-repos/fs-xml-api` is the **dead Go
repository** — a completely different program that is not what `ExecStart` runs
(`/usr/bin/python3 /opt/fs-xml-api-1.2.5/dialplan_service.py`). The only other
Python copy on 215 is a stale sync stage at
`/home/ucaas/UCAAS/.sync-stage-181/router/dialplan_service.py`, md5
`5a6c7e4f06c8ca4e15aa78b8a3423925`, 284,184 bytes, 19 Sep — **17,437 bytes
smaller and a day older than the file that is running.** It is not a source of
truth and must not be treated as one.

This is section 6 §10.9 ("the guard code production depends on is not
committed") at a much larger scale than that entry describes.

## What this directory is NOT

- It is **not** a source repository. Committing compiled JavaScript does not
  give anyone the TypeScript back.
- It is **not** deployable. Nobody should copy these files onto 181; they came
  *from* 181 and putting them back would be a no-op at best.
- It **does not** replace asking the owner's developer where the real source is.
  That question is the actual fix, and it should be asked before anyone tries to
  rebuild `default-api` or the router from source. Every `backend-patches/`
  package in this repo that edits a dist file exists because of this problem.

## Why these fifteen

They are the files the C4 and C13 work reads or patches, plus every module
`dialplan_service.py` imports at startup — because rescuing the router without
the modules it imports would rescue something that cannot run.

## Re-verifying a rescued file against the live one

```
ssh mcm-api-new 'md5sum /opt/fs-xml-api-1.2.5/dialplan_service.py'
md5sum fs-xml-api/dialplan_service.py
```

If the two differ, the live file has changed since 21 September and every patch
package in `backend-patches/switch/` that anchors on it must be re-checked with
its `--check` mode before it is applied.
