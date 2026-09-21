# The TypeScript source for this package

The audit's first declared gap:

> no source bundle / `.patch` for the backend package — `backend-patches/account-people-truth/`
> holds dist JS, the patcher, tests and fixtures, and no `.bundle`/`.patch`.
> Earlier lanes shipped both. Without a source commit these three files exist
> only as compiled output, and the next `default-api` rebuild drops them
> silently. **Medium.**

Closed here.

| file | what it is |
|---|---|
| `account-people-truth.bundle` | the whole branch, with complete history |
| `account-people-truth.patch` | the two commits as `git format-patch`, base `97553ab` |

| | |
|---|---|
| repository | `/home/ucaas/UCAAS/mcm-repos/default-api` (Bitbucket; **cannot be pushed from here**) |
| branch | `account-people-truth-20260921` |
| base | `97553ab` "Add-ons: super-admin catalogue control (foundation phase)" |
| tip | `1214f9bc023c6046ed674af7cb46ba29987e0d29` |
| bundle md5 | `cf93e9b771b8e181f88cbfbe9afa977b` |
| patch md5 | `4dca57126f79a88aa0d40a3ffb1f807e` |

## `git bundle verify`, run and quoted

```
$ git bundle verify account-people-truth.bundle
…/account-people-truth.bundle is okay
The bundle contains this ref:
1214f9bc023c6046ed674af7cb46ba29987e0d29 refs/heads/account-people-truth-20260921
The bundle records a complete history.
The bundle uses this hash algorithm: sha1
```

**And it was restored, which is the check that matters.** Cloned straight out
of the bundle with no access to the original repository:

```
$ git clone --branch account-people-truth-20260921 account-people-truth.bundle restored
$ git -C restored rev-parse HEAD
1214f9bc023c6046ed674af7cb46ba29987e0d29     # the expected tip
$ git -C restored rev-list --count HEAD
38                                            # complete history, not a shallow tip
$ git -C restored cat-file -t 97553ab
commit                                        # the base is in it too
```

and the three new files and all five edits are present in the restored tree.

## Two commits, and why the first one exists

**`50b84e5` — context only, NOT lane work.** Seventeen files copied
byte-for-byte from `fbfdb80` ("Rescue: the guard code production depends on"),
modified in no way: the invite flow, the company audit log, and the guards
`userRoute.ts` already imported.

This is the project's own lost-source problem, not a choice. The invite flow and
the audit log run in production on **104.194.8.181** as compiled dist, and their
TypeScript is **not committed at `97553ab`**. It exists only on three rescue
branches, none of them an ancestor of the base — `fbfdb80` (21 Sep),
`0e1bf3c` (15 Sep), `8c2d4d3` (9 Sep) — and as untracked files in the shared
working tree, which this lane does not touch. The newest was used.

The import graph was closed by following every `import` and re-running `tsc`
until nothing new appeared: three rounds.

**`1214f9b` — the lane's own work.** Three new files and five edits.

## The compile check, with its control

`tsc --noEmit -p tsconfig.json`, using the default-api repo's own `node_modules`:

| tree | errors |
|---|---|
| a pristine worktree of `97553ab` (**the control**) | **42** |
| this branch | **34** |

The base does not compile. That is the state of the repository, not something
this branch did — and it is why the control matters. Comparing the two sorted
error sets:

* errors present on this branch and **not** at base: **none**;
* base errors this branch closes: **8**, all by rescuing source production
  already runs.

None of the remaining 34 names a file this lane wrote or edited. The two in
`routers/userRoute.ts` (`listDeleted`, `restore`) are in the base list unchanged.

## What is NOT claimed

* **Not built.** No `tsc` emit was run, no `dist` was produced from this source,
  and nothing here was compared byte-for-byte with the dist files this package
  ships. The dist twins in `../default-api/dist/` were written against the real
  bytes read from 181 and are what the patcher installs; this source is the
  twin that stops them being lost at the next rebuild.
* **Not pushed.** This repository has no Bitbucket access from here. The bundle
  and the patch are the delivery.
* **Not deployed.** Nothing here has run on any host.

## Applying it

```
git clone --branch account-people-truth-20260921 account-people-truth.bundle default-api-lane
# or, onto an existing checkout at 97553ab:
git am account-people-truth.patch
```
