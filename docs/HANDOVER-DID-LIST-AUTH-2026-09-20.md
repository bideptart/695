# Handover to the developer — put a login in front of two phone-number routes

**Owner approved on 20 September 2026.** Approval covers applying the patch and
restarting `default-api` on 181. It covers nothing else.

Prepared by Claude (Lane U, security). Status **CLAIMED and TESTED** — an
auditor has not confirmed it yet.

---

## 1. The Change Card

| | |
|---|---|
| **What** | Two web addresses hand out our phone-number list to anyone who asks. We are putting a login in front of them. |
| **Why** | `GET /api/did/list` and `GET /api/did/owned-list` answer **200** with real data to a stranger on the internet, while their neighbours on the same prefix correctly answer **401**. |
| **Where** | Server `104.194.8.181` (`reliablesite`), file `/var/www/prod/default-api/dist/routers/didRoute.js`, service `default-api` (pm2 id 23). |
| **Customer effect** | **None expected.** Nothing in the live website calls these two addresses — measured, see §3. Signing up is not affected. |
| **Risk** | **Low.** Two lines. A tested rollback that proves its own undo. The one real risk is the restart in step 5, which briefly bounces the API. |
| **Testing** | `backend-patches/default-api/tests/verify-did-list-auth.sh` — 8 checks without a token, 10 with one; controls included. Recorded before, must be re-run after. |
| **Saving** | Branch `security/lane-u-did-list-auth-20260920`, already pushed to GitHub. |
| **Release** | **Ready to deploy**, approved. Not merged to `main` yet. |

---

## 2. What is actually wrong

Inside one file, four routes sit side by side. Two are locked, two are not.

```
dist/routers/didRoute.js
  :25  get /list             no middleware    <-- WRONG, anyone can read
  :32  get /owned-list       no middleware    <-- WRONG, anyone can read
  :52  get /pending-release  AuthMiddleware   <-- correct
  :59  get /numbers          AuthMiddleware   <-- correct
```

Measured from server 215 over the open internet on 20 Sep 2026:

| Request | Answer |
|---|---|
| `https://api2.mycountrymobile.com/api/did/list` | **200 — hands over the data** |
| `https://api2.mycountrymobile.com/api/did/owned-list` | **200 — hands over the data** |
| `https://api2.mycountrymobile.com/api/did/numbers` | 401 — refuses |
| `https://api2.mycountrymobile.com/api/did/pending-release` | 401 — refuses |
| a made-up address | 404 |

The bottom three matter as much as the top two. They prove the plumbing is fine
and the lock is simply missing.

### What it gives away — precisely, not inflated

Both addresses return the **same** body: 50 phone-number records with billing
state. Checked across the whole response, not just the first record: **no
company identifier, no user identifier, nothing naming a tenant.**

Both handlers pass straight through to our **upstream supplier** using our
supplier account key.

So, said honestly:

- It **is** a real disclosure of our **supplier account's** number list and
  billing state to anyone on the internet.
- It is **not** a leak of one customer's data to another customer. Please do
  not let it get written up as one.
- Separately: it is an open pipe onto a **paid** supplier API on our key, so a
  stranger can burn our supplier quota through us.

**Note on urgency:** 181 is the staging system, so no real customers are
affected. The supplier inventory it exposes is real, which is why it is still
worth fixing — but this is not a customer emergency.

---

## 3. Why this is safe to land

The concern was that signup might call `/list` before a user has logged in, so
adding a login would break signing up. **It does not.** Measured four ways, each
with a control, because a zero from a search proves nothing on its own:

1. Website source code — **0 callers** (a control was found, so the search works)
2. All 28 backend repositories on 215 — **0**
3. Every service running on 181 — **0**
4. **The live website's own JavaScript** — the real site, its main file and all
   425 add-on pieces, 17 MB. **Seven controls found, both target addresses: zero.**

Signup uses different addresses (`/api/did/inventory/available`,
`/api/didw/available`, `/api/did/city-list`, `/api/did/country-list-V2`). **None
of them is touched by this change.**

---

## 4. The change itself

Two lines:

```diff
- didRoute.get("/list", (0, responseHelper_1.catchErrors)(list));
+ didRoute.get("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(list));

- didRoute.get("/owned-list", (0, responseHelper_1.catchErrors)(owned));
+ didRoute.get("/owned-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(owned));
```

No role is added. No permission is changed. No guard's mode is changed. Who may
do what once logged in stays exactly as it is.

Because neither handler looks at who is logged in, a logged-in user sees
**exactly the same data as before**. Only the anonymous case changes, from 200
to 401.

---

## 5. Steps to run

Everything is on branch `security/lane-u-did-list-auth-20260920` under
`backend-patches/default-api/`.

### Step 1 — get the files onto 181

```bash
scp backend-patches/default-api/patch_did_list_auth.py \
    backend-patches/default-api/rollback-did-list-auth.sh \
    root@104.194.8.181:/root/
```

### Step 2 — look before touching anything

`--check` is the **default**. Running it bare writes nothing.

```bash
ssh root@104.194.8.181 'python3 /root/patch_did_list_auth.py'
```

**Expect to see:**

```
STATE: UNPATCHED - both routes answer without a login.
md5    : b6e56b547b736310cc0a9a8dc78c53cf
```

- If it says **already patched**, someone got there first. **Stop** and ask.
- If it says **REFUSING**, the file is not the one we measured. **Stop** and ask.
- If the md5 differs from `b6e56b54…`, the file changed since 20 Sep. It may
  still be fine — the anchors are the real gate — but **say so before going on**.

### Step 3 — record how it behaves now

```bash
backend-patches/default-api/tests/verify-did-list-auth.sh
```

Expect **passed 6, failed 2**. The two failures are the defect. Keep this output.

### Step 4 — apply the patch

It backs the file up in the same action that writes it, then checks the result
parses. If the check fails it puts the backup straight back.

```bash
ssh root@104.194.8.181 'python3 /root/patch_did_list_auth.py --apply'
```

**Expect:** a `backup :` line, a `written:` line, and `node --check: OK`.
**Write the backup filename down** — you need it for the rollback.

Nothing has changed for anyone yet. The running service still has the old file.

### Step 5 — restart (this is the part the owner approved)

```bash
ssh root@104.194.8.181 'pm2 restart default-api'
```

Give it a few seconds, then confirm it actually came back:

```bash
ssh root@104.194.8.181 'pm2 list | grep default-api'
```

It must say **online**, and the process id must be **different** from before —
a new id is how you know it really restarted and picked up the new file.

### Step 6 — prove it worked, from off the box

Run this from 215 or your own machine, **not** from 181:

```bash
backend-patches/default-api/tests/verify-did-list-auth.sh
```

**Expect passed 8, failed 0.** In particular:

- `did/list` → **401** (was 200)
- `did/owned-list` → **401** (was 200)
- `did/country-list`, `did/city-list`, `did/inventory/available` → **still 200**
  — this is the check that signup is not broken

Then, with a real login token, prove a logged-in user still gets their data:

```bash
TOKEN=<a real token> backend-patches/default-api/tests/verify-did-list-auth.sh
```

**This last one matters.** Until somebody runs it with a real token, the claim
that logged-in users are unaffected is reasoning, not a measurement.

---

## 6. If anything looks wrong

```bash
ssh root@104.194.8.181 '/root/rollback-did-list-auth.sh'
ssh root@104.194.8.181 'pm2 restart default-api'
```

The rollback proves its own undo — it checks the file matches the backup
exactly, that both locks are gone, that the original lines are back, and that
the file still parses. If it cannot prove all of that, it says
`ROLLBACK COULD NOT BE PROVEN` and exits non-zero. **Do not walk away from that
message.**

---

## 7. Please do NOT do these

- **Do not touch the nine other unlocked routes** in the same file
  (`/group-types`, `/country-list`, `/country-list-V2`, `/region-list`,
  `/city-list`, `/area-list`, `/prefixes`, `/available`, `/available-did`).
  They are the country and city lists signup reads **before** anyone has logged
  in, and the source code says they are open on purpose. Locking them would
  break signing up. They are a separate question, still open with the owner.
- **Do not edit the source copy** at
  `/home/ucaas/UCAAS/mcm-repos/default-api`. It is sitting on someone else's
  branch with 157 unfinished files. The source change is carried as a reviewable
  patch at `backend-patches/default-api/src-twin/didRoute.ts.patch` and is still
  waiting on the owner (question 3).
- **Do not merge to `main`** as part of this. Deploying and merging are separate
  steps and the merge has not been approved.

---

## 8. What was already proven, so you do not have to redo it

Exercised on a **copy** in `/tmp` on 181, using the service's own Node
(`v22.23.2`). The live file was never written to.

| Gate | Result |
|---|---|
| Bare run writes nothing | fingerprint unchanged |
| Refuses unless both anchors match exactly once | enforced, plus 3 sentinel checks |
| Backup written in the same action as the edit | yes |
| `node --check` after writing | OK, restores the backup on failure |
| Run twice, changes nothing the second time | proven, no second backup |
| Rollback proves its own undo | proven |
| Full circle | back to the original fingerprint |
| Live file afterwards | untouched, `b6e56b54…`, still dated 14 Sep 14:10 |

The source patch was checked against the real source copy with
`git apply --check` — it applies cleanly, and nothing was written there.

---

## 9. Still open with the owner

These were asked and are **not** answered yet. They are not part of this handover.

- **Question 2** — should the nine catalogue routes be looked at as their own
  piece of work?
- **Question 3** — should the source-copy patch be applied on its own clean
  branch, so it is not lost among the 157 unfinished files?

---

## 10. After it is done

This is **not CONFIRMED** until an independent auditor retests it — from the
real public address, with a real token, naming the host the evidence came from.
The builder does not confirm their own work.

When it is live and proven, record it on `docs/PROGRAM-BOARD.md` and in the
release log. Remember that a row with no evidence is OPEN no matter what anyone
said, and that the board's DEPLOYED column has been unreliable — so write down
what was actually observed, not just that the step was run.
