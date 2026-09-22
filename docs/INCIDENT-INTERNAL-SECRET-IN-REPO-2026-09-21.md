# INCIDENT — the platform's internal service secret is committed in this repository

**Found:** 21 September 2026, by the internal-secret rotation lane.
**Status:** OPEN. Nothing has been rotated. Nothing has been deployed.
**Severity:** high — a live credential, published in a shared history, not yet rotated.

---

## In one paragraph, for the owner

Our services talk to each other using one shared password. That password is
written inside two copies of a program file that we saved into our code
repository on GitHub, so it can be read by anyone who can read the repository —
and it stays readable in the history even after the files are cleaned up. The
repository is **private**, so this is not open to the public, but it is open to
every person, machine and automated agent that has access to it. The fix is to
**change the password everywhere**, not to tidy the history. Cleaning the
history is optional and comes second.

---

## Exactly what is where

The credential is the internal service secret `PRIVATE_CALL_SECRET`
(md5 `4ba642f1fd8a9066e8650db4b23436e9`, 259 bytes). The value itself is not in
this document, was never printed by this lane, and is only ever compared by hash.

### The scan

Every blob in this repository's object database was read and searched for the
exact byte string, which was held in memory only.

| | |
|---|---|
| blobs searched | **10,101** (the whole object database, not just branch tips) |
| blobs containing the secret | **2** |
| positive control (`ensureVerifiedUser`, same scan) | **43** blobs — the scan can find things |
| host the secret was read from | 104.194.8.181 (`mcm-api-new`), `/var/www/prod/default-api/.env`, read-only |
| repository | `https://github.com/bideptart/mycountrymobile-web.git` |
| public? | **No.** Unauthenticated `api.github.com` returns **404**; the control `anthropics/claude-code` returns **200** |

### The files

| blob | path | introduced by |
|---|---|---|
| `71cbbd3ef549bdb3ad7be4130611d7e6218ddec6` | `backend-patches/c1-guard-dist/live-bytes/socket-api/dist/src/index.js` | `1147e3b1` — "D-8: dist patchers for the C1/C2/C3 guards, exercised on the real live bytes" |
| `f81a3bb21b4e496c97465f0156e6ce25ad072fe9` | `backend-patches/c1-guard-dist/live-bytes/20260921-1403/socket-api/dist/src/index.js` | `0b76737b` — "Hang-up authorization: the two dist edits, chained and md5-pinned" |
| `f81a3bb21b4e496c97465f0156e6ce25ad072fe9` (same blob) | `backend-patches/live-bytes-181/20260921T1806Z/var/www/prod/socket-api/dist/src/index.js` | `e75eab76` — "Restore the 41 live-byte files the `dist` gitignore rule had hidden" |

Both are byte-identical copies of socket-api's compiled bundle, which carries
the secret as a **string literal** — the fallback for the environment variable:

```js
PRIVATE_CALL_SECRET: process.env.PRIVATE_CALL_SECRET || "<the live value>"
```

Nobody pasted the secret in by hand. It was copied in as part of an honest
byte-for-byte replica of the live bundle, which is why no review caught it.

### The branches these are pushed to

All of the following are **pushed to GitHub** (they are `origin/*` refs):

- `origin/release/customer-account-rc1-20260921`, `origin/release/customer-account-rc2-20260921`
- `origin/audit/final-release-rc2-20260921`, `origin/audit/final-security-20260921`, `origin/audit/reaudit-security-20260921`
- `origin/build/c10-audit-fixes-20260921`, `origin/build/c12-audit-fixes-20260921`, `origin/build/c5-reaudit-fixes-20260921`, `origin/build/rc-ui-fixes-20260921`, `origin/build/telephony-reaudit-fixes-20260921`
- `origin/security/c1-c2-c3-audit-fixes-20260921`, `origin/security/call-control-tenant-proof-20260921`, `origin/security/esl-monitor-reconcile-20260921`, `origin/security/governed-writers-final-20260921`, `origin/security/hangup-tenant-proof-20260921`, `origin/security/reaudit-fixes-20260921`, `origin/security/transcript-loop-tenant-proof-20260921`, `origin/security/unauth-write-routes-20260921`

The release candidate `customer-account-rc2-20260921` carries **both** blobs.

### THE EXACT REF LIST FOR THE OWNER'S HISTORY DECISION (re-audit D-R6)

The independent re-audit re-measured this on 21 Sep 2026 and the answer is
**two blobs, reachable from twenty-one refs on `origin`**. The tip of RC2 is
CLEAN — **0 of 4,384 tracked blobs** at `0f53e725` carry the live value, with
the control that **8 blobs carry the redaction placeholder**, so the reader
works. It is only the HISTORY.

The two blobs:

- `backend-patches/c1-guard-dist/live-bytes/socket-api/dist/src/index.js`
- `backend-patches/live-bytes-181/20260921T1806Z/var/www/prod/socket-api/dist/src/index.js`

The twenty-one refs, in full, so the decision can be made from a list and not
from a search:

```
audit/final-reaudit-security-rc2-20260921
audit/final-release-rc2-20260921
audit/final-security-20260921
audit/reaudit-security-20260921
build/c10-audit-fixes-20260921
build/c12-audit-fixes-20260921
build/c5-reaudit-fixes-20260921
build/call-control-refused-ui-20260921
build/rc-ui-fixes-20260921
build/telephony-reaudit-fixes-20260921
release/customer-account-rc1-20260921
release/customer-account-rc2-20260921
security/c1-c2-c3-audit-fixes-20260921
security/call-control-tenant-proof-20260921
security/esl-monitor-reconcile-20260921
security/governed-writers-final-20260921
security/hangup-tenant-proof-20260921
security/internal-secret-rotation-ready-20260921
security/reaudit-fixes-20260921
security/transcript-loop-tenant-proof-20260921
security/unauth-write-routes-20260921
```

`security/final-reaudit-fixes-20260921` — this round's branch — is cut from
RC2 and inherits that history too, like every other branch on the list.

**NOTHING HAS BEEN REWRITTEN, and nothing should be until the credential is
rotated.** Rotation makes these blobs worthless; rewriting twenty-one pushed
refs while other sessions are working on them is how a repository loses work.
The order is: **rotate, then decide about history, calmly.** This list exists
so that decision is the owner's and is made from facts.

**AND IT IS ALREADY LEAKED BY A SHORTER PATH.** The same credential is in
`/root/.pm2/logs/chat-api-out-2.log` **247 times**, mode 644, under a `/root`
that is mode 0755, readable by any local account on 181 — see
`backend-patches/c1-guard-dist/README.md` section 8.3. Treat the value as
public. The published history is the tidier problem, not the urgent one.

---

## Why this matters more than a leaked password usually does

This is not only an HTTP credential. On socket-api the same string is a **login**:

- `ensureVerifiedUser` **returns early** when a socket presents it, skipping the
  user verification that the whole call-control guard chain stands on;
- the connection handler sets `socket.user = { type: "transcribe" }` for it.

So the string is both "the internal service password" and "a way to open a
socket that is not any customer's user". The guards built in
`backend-patches/c1-guard-dist` degrade correctly against that identity — it has
no tenant, so every stamp fails closed — but it is a bypass of the verification
itself.

Mitigating, measured on 181 on 21 Sep: socket-api's port 3003 and esl-manager's
5555 are **dropped at the firewall** for anything but loopback, the host's own
address, `172.16.0.0/12` and `lo` (`iptables -S`, chain `MCM-APP-PORTS`), and
**no enabled nginx site on 181 proxies port 3003** (grep for `3003` under
`/etc/nginx/sites-enabled/` returns nothing). Those are network facts that hold
today; they are not authentication, and they were not tested by sending a
request. **Nobody sent a request to any host for this lane.**

---

## What the owner must do, in order

1. **Rotate the secret. This is the fix.** Everything else is tidying.
   The rotation checklist — every service that holds it, sends it or accepts it —
   is in `backend-patches/c1-guard-dist/README.md` §8. Rotation can now be done
   **one holder at a time with no outage**, because the accepters take a second
   value, `PRIVATE_CALL_SECRET_NEXT`, while the switch-over happens.
2. **Deploy order matters and must not be reordered.** socket-api is running on
   the compiled-in literal today, so it must be *given* the current value in its
   environment **before** the patch that removes the literal is applied. The
   numbered order is in the README.
3. **Rewriting the git history is SECONDARY and OPTIONAL.** Do not do it in a
   hurry. Roughly twenty branches and a release candidate contain these blobs and
   several other sessions are working in this repository right now; a force-push
   would destroy their work. Once the secret is rotated, the published copy is
   worthless, and the history can be cleaned calmly, or left alone.
4. **Assume the old value is burned.** Anyone who has ever cloned or forked this
   repository, and any automation with a read token, has it. Do not reuse it
   anywhere, in any environment.

---

## What this lane changed, so that no NEW commit carries it

The literal has been replaced, on this branch only, with a **259-byte
placeholder of the same length**, so every byte offset and every text anchor in
the patch package still lines up:

| replica | bytes | REAL live md5 (still what the patchers pin) | redacted replica md5 |
|---|---|---|---|
| `backend-patches/c1-guard-dist/live-bytes/socket-api/dist/src/index.js` | 99,729 | `89a61bd6334946c2bb7cf56c67535df0` | `a68e821e0cd3fbb1d59f89392cef6abc` |
| `backend-patches/c1-guard-dist/live-bytes/20260921-1403/socket-api/dist/src/index.js` | 100,560 | `93518945669af4363c6c261adae54400` | `22228aaa304a379d0c84e226ac0d05fa` |

The placeholder is the token `MCM_REDACTED_INTERNAL_SECRET` followed by a
pointer to this document, padded to 259 characters.

~~`backend-patches/live-bytes-181/20260921T1806Z/var/www/prod/socket-api/dist/src/index.js`
is **not present on this branch** and was therefore not redacted here.~~

**STALE, corrected 22 Sep 2026 (re-audit I2).** That path IS present at the RC2
tip and IS redacted: the placeholder is in **all three** replica paths, and
`exercise/verify-redaction.sh` verifies all three against the live md5s. The
paragraph above described the position on one earlier branch and was never
updated. It is struck through rather than deleted, because a reader who acted
on it needs to see that it changed.

**The md5 pins were NOT changed.** They still name the real live bytes, because
that is what the patchers run against on 181. `edits/mcmsplice.py` now
recognises a file carrying the redaction token, reports the pin instead of
enforcing it, and says so loudly. The token cannot appear on a deployment tree.

To prove the redacted replica differs from the live bytes *only* by the
placeholder, run, on 181, read-only:

```
bash backend-patches/c1-guard-dist/exercise/verify-redaction.sh
```

It prints hashes and a yes/no. It never prints the value.

---

## Status

| Item | Status |
|---|---|
| The secret is in the repository | **CONFIRMED by scan** (2 blobs of 10,101, control 43) |
| The repository is private | **CONFIRMED** (404 unauthenticated, control 200) |
| No NEW commit on this branch carries it | **CLAIMED** — redacted, see the table above |
| The secret has been rotated | **OPEN. Not started. Nothing on any host was changed.** |
| It is also in two pm2 logs, readable by any local account on 181 | **CONFIRMED by the re-audit (D-R2), 247 + 2 occurrences, mode 644.** What writes it is now NAMED and patched — e28, e29 — **CLAIMED and TESTED, not deployed** |
| The 21 origin refs are listed in full for the owner | **DONE, 22 Sep 2026.** No ref was rewritten and none should be before rotation |
| History rewritten | **OPEN, and deliberately not attempted** |
