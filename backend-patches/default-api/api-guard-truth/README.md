# API guard truth — deploy, rollback, and how to prove it

**Status: TESTED. Not deployed, not restarted, not CONFIRMED.**
Everything here was measured on **181** (`104.194.8.181`, hostname `reliablesite`),
`/var/www/prod/default-api`, read-only, 21 September 2026.
Running process at the time: `default-api` pid **3205044**, started 20 Sep 07:46:18 UTC.

The evidence and the decision table are in
`docs/PERMISSION-ENFORCEMENT-STATUS-2026-09-21.md`. Read that first — it explains
why enforcement should **not** simply be switched on yet.

---

---

## THE RULE: these are dist patchers ONLY. Do not rebuild default-api from source.

**Two independent lanes have now proved the same thing: the live compiled
JavaScript on 181 is AHEAD of every committed branch.** `dist/` has been
hand-patched repeatedly and those changes were never absorbed back into source.

Measured on 181: **52 compiled files carry an `MCM_*` hand-patch marker**, across
**31 distinct markers** (51 excluding `.candidate`/`.orig`; 39 counting only the
`/*MCM_…*/` comment form). For this lane's files the drift includes **authentication
that exists only in the compiled bytes**.

> **A `npm run build` followed by a deploy would silently revert all of it.**
> For this lane that means `POST /api/didw/order` — which places a **real carrier
> order** — plus `/reservation/general` and `/reservation/quantity` would go back
> to answering the open internet with no login, and the B-NEW-4 fail-closed
> permission gate would disappear.

So, until the rescued live changes are committed to source and verified:

1. **Apply these packages as dist patchers only.** Never as a rebuild.
2. **Do not run `npm run build` and deploy `default-api`** from any branch.
3. The live bytes this lane depends on are copied, read-only and md5-verified,
   into `backend-patches/default-api/rescued-dist-only-source/` — see
   `MANIFEST-api-guard-truth.md` there for the file list, the md5s, and the
   proof of what each one has that no branch has.
4. The bundle in this folder is the **source twin** of the dist patches: it
   exists so the fix is reviewable and so a future rebuild does not lose it. It
   is **not** a licence to rebuild today.

The source commit in the bundle deliberately re-adds the `auth` that live has
and source lost, so that whenever the rebuild does finally happen it cannot
regress those three routes. That is a mitigation, not a green light.

---

## What is in this folder

| File | What it is |
|---|---|
| `api-guard-truth.bundle` | The default-api source commit. Base `97553ab`, tip `531af18`. |
| `api-guard-truth.patch` | The same commit as a `git format-patch`, for review. |
| `src-twin/` | Byte copies of the eight changed/added source files. The test in `tests/api-guard-truth-test.cjs` compiles these, so the test runs against the real code. |
| `patch_api_guard_truth.py` | The dist patcher for the live compiled JavaScript. `--check` is the default. |
| `rollback-api-guard-truth.sh` | Restores the backups the patcher wrote and proves the undo by md5. |

The backend repos are on Bitbucket and cannot be pushed from 215, which is why
the source arrives as a bundle rather than a branch.

```bash
# to review the source commit
git clone /path/to/default-api tmp && cd tmp
git fetch ../api-guard-truth.bundle security/api-guard-truth-20260921
git log -p FETCH_HEAD
```

---

## What changes, in one line each

**Source (the bundle) — five things:**

1. `src/helpers/routeGuardMode.ts` — new. One env switch, `ROUTE_PERMISSION_ENFORCE`, replacing the hard-coded `{ mode: "report" }` in four routers. **Default is report, so nothing changes until someone sets it.**
2. `didRoute` / `contactRoute` / `siteRoute` / `callQueueRoute` — use that switch.
3. `didWRoute` — `POST /list` gains `auth`.
4. `didWRoute` — `POST /order`, `/reservation/general`, `/reservation/quantity` gain `auth` **to match what is already live on 181**. See the warning below.
5. `planRoute` + `src/middlewares/PublicPlanFields.ts` — new. `GET /plan/list` and `/info/:plan_uuid` stay public but hide 12 internal fields from callers without a valid token.

**Dist (the patcher) — two things, each named and independently applicable:**

| Fix name | File | Change |
|---|---|---|
| `didw-list` | `dist/routers/didWRoute.js` | `POST /api/didw/list` requires a signed-in caller |
| `settings-admin` | `dist/routers/TenantRouter/tenantCompanySettings.js` | `POST /api/tenant/user/company-settings/save` requires an administrator **or** the section's own permission key |
| `didroute-keys` | `dist/routers/didRoute.js` | 11 Numbers guard keys corrected to the shape the seeded trees store |
| `callqueue-keys` | `dist/routers/callQueueRoute.js` | Call-queue guard keys corrected (2 live call sites; 3 more in dead commented wiring) |

The two `*-keys` fixes **change no refusal**: every guard involved is in report
mode. They stop the guard asking for a key that could never match, which today
makes 113 of the 915 report-mode log lines on 181 pure noise.

The dist patcher deliberately does **not** carry the `ROUTE_PERMISSION_ENFORCE`
switch or the plan-list narrowing. Those are source changes for the next real
build; patching 86 call sites in compiled JavaScript by hand would be far riskier
than the problem it solves.

### Warning that matters more than the rest

`POST /api/didw/order` places a **real carrier order**. It has `auth` on 181
today, but **no branch in the default-api repo has it** — checked across eight
branches, with `/entitlement` as a positive control proving the search works.

**A rebuild-and-deploy from source, without this bundle, would silently remove
authentication from that route.** The same is true of
`/reservation/general` and `/reservation/quantity`.

---

## Expected md5s

| File | Before the patch | After the patch |
|---|---|---|
| `dist/routers/didWRoute.js` | `a6abd6de3db828d4736b3e1c794bb8f7` | `cf85185886a83799e53abb35bbe64350` |
| `dist/routers/TenantRouter/tenantCompanySettings.js` | `f4e1d0f0608908409aad6fab15b8f291` | `2536996bfc8965de3e468897d294a20f` |
| `dist/routers/didRoute.js` | `b6e56b547b736310cc0a9a8dc78c53cf` | `bb4c980d5106644712ba5c4250a8d7ee` |
| `dist/routers/callQueueRoute.js` | `e409dee03a3ed6bf5bbe3fd772c090f4` | `15865394a855dbfe43b3081d83a0fe78` |

The patcher pins the "before" values and **refuses** a file that does not match.
If it refuses, the live file has drifted since 21 Sep — re-read it and rebuild
the patch; do not force it.

---

## Deploy

Nothing below has been run against 181. **The owner's developer performs the
deploy, and only with the owner's explicit approval.**

```bash
# 1. dry run - reads, writes nothing. This is the DEFAULT action.
scp patch_api_guard_truth.py root@104.194.8.181:/tmp/
ssh root@104.194.8.181 'python3 /tmp/patch_api_guard_truth.py'

# expect, for each fix:  sentinels 3/3 present, anchor matched exactly once,
#                        imports ok, "DRY RUN - nothing written"

# 2. apply. Backup is written in the same operation; node --check runs after.
ssh root@104.194.8.181 'python3 /tmp/patch_api_guard_truth.py --apply'

# 3. the process is NOT reloaded by the patcher. Reload deliberately:
ssh root@104.194.8.181 'pm2 restart default-api && sleep 4 && pm2 describe default-api | grep -iE "status|uptime"'

# 4. the process must now be NEWER than the files it runs
ssh root@104.194.8.181 'stat -c "%n %y" /var/www/prod/default-api/dist/routers/didWRoute.js; ps -o lstart= -p $(pgrep -f "default-api/dist/app.js" | head -1)'

# 5. tidy up
ssh root@104.194.8.181 'rm -f /tmp/patch_api_guard_truth.py'
```

To apply only one fix: `--only didw-list` or `--only settings-admin`.

---

## Proving it afterwards — every check is a PAIR

A 403 on its own proves nothing; it could mean the endpoint is simply broken.
Each check below has an **attack** that must now fail and a **control** that must
still succeed.

Use a **disposable test account** for the attack half, and delete it afterwards.
Never change a real customer's role, PIN or password to run a proof.

### A. `POST /api/didw/list`

```bash
# ATTACK - no token. Must be 401 AFTER the patch.
# BEFORE the patch it returns 422, not 200: the request reaches the body
# validator, which is itself the proof that no auth gate fires first.
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://api2.mycountrymobile.com/api/didw/list

# CONTROL 1 - a sibling that already required auth. Must still be 401.
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://api2.mycountrymobile.com/api/didw/create-order

# CONTROL 2 - a catalogue route sign-up reads before it has a token.
# Must still be 200. If this turns 401, the patch hit the wrong line.
curl -s -o /dev/null -w '%{http_code}\n' https://api2.mycountrymobile.com/api/didw/country-list

# CONTROL 3 - the same call WITH a valid token. Must be 200, not 401.
curl -s -o /dev/null -w '%{http_code}\n' -X POST \
     -H "Authorization: Bearer $TOKEN" \
     https://api2.mycountrymobile.com/api/didw/list
```

Control 3 is the one that matters most. Without it, a 401 might just mean the
route is dead.

### B. `POST /api/tenant/user/company-settings/save`

```bash
# ATTACK - a signed-in NON-admin (disposable account) saving a section.
# Must be 403 AFTER the patch.
curl -s -o /dev/null -w '%{http_code}\n' -X POST \
     -H "Authorization: Bearer $NON_ADMIN_TOKEN" -H 'Content-Type: application/json' \
     -d '{"section":"company_ring_time","settings":{}}' \
     https://api2.mycountrymobile.com/api/tenant/user/company-settings/save

# CONTROL 1 - the SAME request as an admin of the same company. Must be 200.
curl -s -o /dev/null -w '%{http_code}\n' -X POST \
     -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' \
     -d '{"section":"company_ring_time","settings":{}}' \
     https://api2.mycountrymobile.com/api/tenant/user/company-settings/save

# CONTROL 2 - reading is unaffected for the non-admin. Must still be 200.
curl -s -o /dev/null -w '%{http_code}\n' -X POST \
     -H "Authorization: Bearer $NON_ADMIN_TOKEN" -H 'Content-Type: application/json' \
     -d '{}' https://api2.mycountrymobile.com/api/tenant/user/company-settings/list
```

Note: tenant-api already answers 403 *"Only an admin can change company
settings"* for a non-admin role string. So the attack may **already** return 403
before the patch. That is expected — this fix moves the refusal to the gateway
so the two layers agree, rather than relying on a downstream service that trusts
an `X-User-role` header. **Say which layer refused** when recording the result.

### C. `GET /api/plan/list` — must stay public and keep working

```bash
# CONTROL - anonymous must still be 200. A 401 here breaks the pricing page,
# both sign-up flows and get-started, in two frontends.
curl -s -o /dev/null -w '%{http_code}\n' https://api2.mycountrymobile.com/api/plan/list

# The narrowing (source change only, not in the dist patcher): anonymous must
# NOT contain the rate-card ids, and must still contain the pricing fields.
curl -s https://api2.mycountrymobile.com/api/plan/list \
  | python3 -c 'import json,sys; r=json.load(sys.stdin)["data"]["result"]["rows"][0]; \
print("hidden ok:", not any(k.endswith("ratecard_uuid") or k.endswith("rate_card_uuid") for k in r)); \
print("kept ok  :", all(k in r for k in ("uuid","plan_name","cost","tier")))'

# And the real proof: load https://unified.mycountrymobile.com/pricing in a
# logged-OUT browser and confirm the plan cards still render with prices.
```

### D. The key fix — prove it by the guard's own reason code

The key fix changes no refusal, so there is no 403 to look for. The proof is in
the log: the guard writes `"reason":"missing"` when the dotted path is not found
and `"reason":"refused"` when it is found and false.

```bash
L=/root/.pm2/logs/default-api-error-23.log

# BEFORE the patch (measured 21 Sep): 113 "missing", 801 "refused", 1 "scope"
ssh root@104.194.8.181 "grep 'permissionGuard: report mode' $L | grep -c '\"reason\":\"missing\"'"

# AFTER the patch and a restart, exercise the Numbers and Call-queue screens as a
# NON-admin, then count again. The count of NEW "missing" lines must be 0.
ssh root@104.194.8.181 "grep 'permissionGuard: report mode' $L | tail -200 | grep -c '\"reason\":\"missing\"'"

# CONTROL - the guard is still running and still logging at all.
# "refused" lines must keep appearing, or the absence of "missing" proves nothing.
ssh root@104.194.8.181 "grep 'permissionGuard: report mode' $L | tail -200 | grep -c '\"reason\":\"refused\"'"

# CONTROL - the old key shape must be gone from the running file, and the count
# of guards must be unchanged (the patch corrected keys, it did not remove guards).
ssh root@104.194.8.181 "grep -c 'virtual_numbers.access.VIRTUAL_NUMBER' /var/www/prod/default-api/dist/routers/didRoute.js"   # expect 0
ssh root@104.194.8.181 "grep -c 'RequirePermission' /var/www/prod/default-api/dist/routers/didRoute.js"                        # expect 11, same as before
```

That second control is the important one. A drop in `"missing"` to zero could
also mean the guard stopped running; only a continuing stream of `"refused"`
lines rules that out.

### E. The env switch must still be off

```bash
ssh root@104.194.8.181 'grep -c ROUTE_PERMISSION_ENFORCE /var/www/prod/default-api/.env'
# expect 0. If it is set, someone turned enforcement on - read section 7 of
# docs/PERMISSION-ENFORCEMENT-STATUS-2026-09-21.md before going further.
```

---

## Rollback

```bash
bash rollback-api-guard-truth.sh            # restore only, no reload
bash rollback-api-guard-truth.sh --reload   # restore and restart default-api
```

It restores the newest `.bak-apiguard-*` beside each file, re-runs `node --check`,
prints the marker count (must be 0) with a positive control symbol that must
still be present, and prints the md5s so you can compare them against the
"before" column above.

After a rollback the two doors are open again. Re-run only the **control** half
of each pair, never the attack half.

---

## What the patcher guarantees, and how that was proven

Exercised against byte-identical copies of the live files, on 215. **181 was
never written to** — its md5s were re-read afterwards and are unchanged, and no
`.bak-apiguard-*` file exists there.

| Behaviour | Proof |
|---|---|
| `--check` is the default | run with no flags: "DRY RUN — nothing written", md5s unchanged |
| backup written in the same operation as the write | `.bak-apiguard-<timestamp>` appears beside each patched file |
| idempotent | second `--apply` reports "already patched", md5 unchanged |
| refuses a file it was not written for | contents replaced → "REFUSED: expected unpatched md5 …", exit 1 |
| anchors must be unambiguous | anchor must match exactly once, else refuse |
| syntax checked, and restored on failure | `node --check` after write; backup restored if it fails |
| no un-imported module | every `X_1.` used must have a matching `require` — this caught a real bug during development, where `RoleGuard_1` was referenced but never imported |
| rollback proves its own undo | restored file md5 returns to `a6abd6de3db828d4736b3e1c794bb8f7` |
