# U-34 — `/api/did/list` and `/api/did/owned-list` answer the open internet

**Status: CLAIMED and TESTED. Not confirmed, not merged, not deployed.**
Nothing on 181 was written. The live router is byte-for-byte as it was.

| | |
|---|---|
| Defect | Missing **authentication** on two routes |
| Not this | Not tenant scoping — that is Lane K's, see below |
| Host all evidence came from | `104.194.8.181` (`reliablesite`), and the public API from `134.119.214.215` |
| File | `/var/www/prod/default-api/dist/routers/didRoute.js`, md5 `b6e56b547b736310cc0a9a8dc78c53cf`, 8616 bytes, mtime 14 Sep 14:10:45 |
| Process | `default-api` pm2 id 23, **pid 3205044**, started **Sun 20 Sep 07:46:18 UTC**, listening on `:3000` |
| Disk == running? | Yes. The file's mtime is earlier than the process start, so the running process loaded this exact file |

---

## What is wrong

Two routes on the `/api/did` prefix carry no middleware at all.

```
dist/routers/didRoute.js
  :25  get /list             catchErrors(list)     <- no middleware
  :32  get /owned-list       catchErrors(owned)    <- no middleware
  :52  get /pending-release  AuthMiddleware        <- protected
  :59  get /numbers          AuthMiddleware        <- protected
```

Measured unauthenticated from 215 against the public API on 20 Sep 2026:

| Request | Result |
|---|---|
| `GET /api/did/list` | **200**, 100703 bytes |
| `GET /api/did/owned-list` | **200**, 100703 bytes |
| `GET /api/did/numbers` | 401 `Authorization header missing` |
| `GET /api/did/pending-release` | 401 `Authorization header missing` |
| `GET /api/did/country-list` | 200 (catalogue, open on purpose) |
| `GET /api/did/<invented>` | 404 |

The 401 siblings and the 404 are the controls: they sit on the *identical*
prefix and refuse correctly, so the 200 is a missing middleware and not an
artefact of how the router is mounted. `app.js:184` mounts `didRoute` at
`/api/did` exactly once. `/api/didw` is a **different** router (`didWRoute`,
`app.js:186`) and nothing here touches it.

## What it discloses — precisely, and not one word more

Both routes return a **byte-identical** body (md5 `9fddee932dfdd3806e3e82df05b109fc`):
50 rows of `type: "dids"`, attributes exactly —

`number`, `description`, `awaiting_registration`, `billing_cycles_count`,
`channels_included_count`, `dedicated_channels_count`, `capacity_limit`,
`blocked`, `terminated`, `expires_at`, `created_at`.

Searched across the whole JSON, not just the first row: **no `company_uuid`, no
`user_uuid`, no `company_id`, no `user_id`, no `tenant`.**

`DidwwController.list` (`:246`) and `.owned` (`:183`) both proxy straight to the
upstream provider at `DID_WW_URL + "dids"` with `WW_HEADER`, our own provider
account credential. Neither reads `req.auth`.

So, stated honestly:

- It **is** a real disclosure of the **upstream provider account's** DID
  inventory and billing state to anyone on the internet.
- It is **not** a cross-tenant customer-data leak. No customer's own numbers
  appear in this response. It must not be written up as one.
- Worth naming separately: these routes are an open, unmetered proxy onto a
  **paid** upstream API using our credential, so a stranger can spend our
  provider quota and rate limit through us.

Because neither handler reads `req.auth`, requiring a login **cannot change
what a logged-in caller receives**. Only the anonymous case changes, 200 → 401.

## Not a duplicate of Lane K

`security/lane-k-tenant-isolation-20260920` commit `11ad2592` covers
`DidController.release` and four siblings — *company scoping* on `did_numbers`.
Those routes already require a login and fail to check *which company* owns the
row. These two require **no login at all**. Different defect, different file.
`DidController.js` is not touched here and Lane K's patch is not rebuilt.

---

## The preflight — this is what makes the fix safe to land

The brief's warning was that sign-up may call `/list` before a token exists, so
a 401 would break sign-up. **It does not.** Measured four ways, each with a
control, because a zero from a search proves nothing on its own:

1. **`mycountrymobile-web/src/`** — 0 callers of either route.
   Control `api/did/numbers` → 1 hit, so the search reaches the files.
2. **All 28 repos in `/home/ucaas/UCAAS/mcm-repos`** — 0 callers. The only
   near-miss is admin-portal's `admin/did/list`, a different prefix on a
   different router.
3. **Every service under `/var/www/prod` and `/opt` on 181** — 0 callers.
   Control: `grep -rl owned-list /var/www/prod` finds `didRoute.js` and its
   backups, so that zero is real and not a broken search.
4. **The live website's own JavaScript** — the strongest evidence. Downloaded
   `https://unified.mycountrymobile.com/`, its entry bundle and **all 425**
   lazy-loaded chunks (17 MB, none empty), and counted literal occurrences:

   | Pattern | Occurrences | |
   |---|---|---|
   | `api/did/numbers` | 1 | control |
   | `api/did/city-list` | 1 | control |
   | `api/did/country-list-V2` | 1 | control |
   | `api/did/inventory/available` | 1 | control — sign-up number picker |
   | `api/didw/available` | 1 | control — sign-up number picker |
   | `api/did/pending-release` | 1 | control |
   | `api/numbers/list` | 1 | control — replaced the old `didw/list` |
   | **`api/did/list`** | **0** | **target** |
   | **`api/did/owned-list`** | **0** | **target** |

   Seven controls found, both targets absent.

> An earlier attempt to grep the deployed bundle at `/home/mycountrymobile-web/dist`
> returned zero for *everything* — including the controls — because the
> directory is not readable by `ucaas`. That zero was discarded, not reported.
> The measurement above went over HTTP instead.

**Conclusion:** the sign-up and number-purchase flows reach
`/api/did/inventory/available`, `/api/didw/available`, `/api/did/city-list` and
`/api/did/country-list-V2` — none of which this patch touches. Full `auth` is
correct, and the signup-token guard the brief offered as a fallback
(`signupPurchaseAuth`) is **not needed**. That conditional is closed by
measurement, not by judgement.

---

## Deliberately left alone — and why the owner should see it

The same router leaves **nine more** GETs unauthenticated:

```
/group-types  /country-list  /country-list-V2  /region-list  /city-list
/area-list    /prefixes      /available        /available-did
```

These are the country / city / prefix **catalogue** the sign-up picker must read
before a token exists, and the source says so itself at `didRoute.ts:108-110`:
*"`available` is deliberately open: sign-up has no token yet, and it only
reads."* Four of them are called by the live bundle.

They are **out of scope for this patch** and are recorded as a question for the
owner rather than changed under cover of a security fix. They leak a provider
catalogue, not account state, which is a materially weaker thing than `/list`.

---

## The change

Two lines, in both the compiled file and its source twin.

```diff
- didRoute.get("/list", (0, responseHelper_1.catchErrors)(list));
+ didRoute.get("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(list));

- didRoute.get("/owned-list", (0, responseHelper_1.catchErrors)(owned));
+ didRoute.get("/owned-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(owned));
```

It adds no role and no permission guard, and changes no guard's mode. Who may
do what once logged in is the owner's call, not this patch's.

### Files

| File | What it is |
|---|---|
| `patch_did_list_auth.py` | The dist patcher. `--check` is the **default** |
| `rollback-did-list-auth.sh` | Undo, which proves its own undo |
| `tests/verify-did-list-auth.sh` | Behavioural check, 9 rows, controls included |
| `src-twin/didRoute.ts.patch` | The source-twin change, as a reviewable diff |

### Why the source twin is a patch file and not an edit

`/home/ucaas/UCAAS/mcm-repos/default-api` is sitting on branch
`feat/campaign-calling-rules-passthrough` with **157 modified files** — another
party's unfinished work. `src/routers/didRoute.ts` itself is clean, but editing
it in place would make it the 158th dirty file in someone else's tree, where it
could be swept into an unrelated commit.

So the twin change is carried as `src-twin/didRoute.ts.patch`, verified with
`git apply --check` against the real twin (**applies cleanly; nothing was
written**). It should be applied on its own branch when the owner says so.

> Lane K's `SOURCE-TWIN-tenant-scope-did.md` records the larger problem behind
> this: no source checkout of `default-api` on 215 holds the live hot-patches,
> so a rebuild from source would revert them. This patch does not fix that, and
> does not pretend to.

---

## Evidence that the tooling works

Run on 181 against a **copy** in `/tmp/u34-proof`, never the live file, with
the same node the service uses (`v22.23.2`):

| Gate | Result |
|---|---|
| Bare run writes nothing | md5 unchanged, exit 1, `STATE: UNPATCHED` |
| Refuses unless both anchors match exactly once | enforced, plus 3 sentinels |
| Backup written in the same operation as the edit | `…bak-didlistauth-20260920-131207` |
| `node --check` after writing | OK (restores the backup on failure) |
| **Idempotent** | second `--apply` → no write, no second backup, md5 identical |
| **Rollback proves its own undo** | md5 matches the backup, both guards gone, both original lines restored, file parses |
| Rollback is itself idempotent | second run: "Nothing to undo" |
| Full circle | back to `b6e56b547b736310cc0a9a8dc78c53cf` |
| **Live file after all of it** | `b6e56b547b736310cc0a9a8dc78c53cf`, mtime still 14 Sep 14:10 |

Scratch directory removed afterwards.

### Pre-fix baseline, from 215 against the public API, 20 Sep 2026 13:12Z

```
TARGETS   FAIL  did/list                   got 200, want 401
          FAIL  did/owned-list             got 200, want 401
CONTROLS  PASS  did/numbers                401
          PASS  did/pending-release        401
          PASS  did/country-list           200
          PASS  did/city-list              200
          PASS  did/inventory/available    200
          PASS  did/definitely-not-a-route 404
passed 6, failed 2
```

The two failures **are** the defect. The six passes prove the probe
discriminates rather than simply reporting what we hoped.

---

## What has NOT been done

- The live file has **not** been patched.
- `default-api` has **not** been restarted, reloaded or deployed. `pm2` was
  never invoked.
- The source twin has **not** been edited.
- Nobody has verified the logged-in case with a real token. Neither handler
  reads `req.auth`, so it cannot change — but that is reasoning, not a
  measurement. `tests/verify-did-list-auth.sh` takes `TOKEN=` to turn it into
  one, and that should happen before this is called CONFIRMED.
- Nothing here is CONFIRMED. This lane does not promote its own rows.

## To land it, when the owner approves

```bash
# 1. look only — writes nothing
python3 patch_did_list_auth.py

# 2. patch the compiled file (backs it up first)
python3 patch_did_list_auth.py --apply

# 3. the guard is on disk but NOT in the running process until this
pm2 restart default-api

# 4. prove it behaviourally, from off the box
TOKEN=<a real token> ./tests/verify-did-list-auth.sh

# if anything looks wrong
./rollback-did-list-auth.sh && pm2 restart default-api
```

Step 3 is a restart of a live service and needs the owner's explicit approval.
Step 2 alone changes nothing that customers can see.
