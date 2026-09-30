# Deployment procedure

How code reaches customers. **Deploy is the only step on this project that
affects real people.** Everything else is reversible and invisible.

Agreed 18 Sep 2026.

---

## 0. ⚠️ READ BEFORE RUNNING ANY `apply-*.sh`

**The deploy scripts in this repository do not agree on what happens when you
run them with no arguments. Check before you type.**

Measured 19 Sep 2026 across 50 scripts:

| Default behaviour | Count |
|---|---|
| **Safe** — `--check` dry run, writes nothing | **3** |
| **Everything else** — assume it applies on sight | **47** |

The three safe ones are `apply-logout-privilege-gate.sh`,
`apply-direct-media-secret-scope.sh` and `apply-permission-failclosed.sh`.

This is not theoretical. On 19 Sep the programme lead ran
`apply-ring-strategy-rotation.sh` with no flags **expecting a dry run**, because
the script used minutes earlier defaulted to one. It did not: it patched
`dialplan_service.py` and restarted `fs-xml-api` — **the service that routes every
inbound call** — several seconds before it was meant to. No harm resulted; the
backup was written in the same operation and calls kept flowing. That was luck.

**Until every script defaults to doing nothing (board P0-21):**

1. **Read the script's header before running it.** Every one states what it
   touches and whether it restarts anything.
2. `grep -n 'MODE=check' <script>` — if that finds nothing, assume it applies.
3. Prefer running with an explicit flag you have chosen, never bare.

Note that "NOT APPLIED" in a script header means *nobody has run it yet* — it is
a status note, **not** a promise that running it is safe.

---

## 1. The rules

1. **Nothing deploys without the owner's explicit approval**, for that change,
   that day. Approval of one deploy is never approval of the next.
2. **Only one deploy at a time.** Claude and Codex must never deploy
   simultaneously, and neither deploys while a human is deploying.
3. **Never deploy unconfirmed work.** CONFIRMED by an independent auditor comes
   before DEPLOYED. No exceptions for "it's only a one-line fix".
4. **Write the rollback down before you start**, and know it works.
5. **Record what commit is now live**, every time.

---

## 2. Frontend — what exists today

`scripts/deploy-frontend.sh`, 243 lines. It is better than most of this project's
tooling and it already defends itself:

```bash
bash scripts/deploy-frontend.sh              # REPORT ONLY — changes nothing
sudo bash scripts/deploy-frontend.sh --apply # actually publishes
```

What it does, verified by reading it:

| Safeguard | What it means |
|---|---|
| **Report-only by default** | You must pass `--apply`. Running it by accident changes nothing |
| **API interlock** | Asks production what it actually *answers*, not just its status code, and stops if the answer is wrong. It exists because sign-up dies at the first box if the API lead-gate is not live |
| **Assets land alongside, index.html flips by atomic rename** | Open browser tabs keep working instead of breaking mid-session |
| **Records live index.html's hash at preflight and refuses to publish if it moved** | **This is real concurrent-deploy protection.** A failed precondition beats silently overwriting someone else's deploy |
| **Backs up the previous dist before anything moves** | Prints the exact rollback command as its last line |
| **Refuses to build from a checkout behind `origin/main`** | Added in `e675c16`, after builds silently reverted each other |

**Rollback:** the old assets are never deleted, so restoring `index.html` alone
is enough. The script prints the command.

---

## 3. Backend — UNVERIFIED, do not improvise

The API runs from `/var/www/prod/default-api` on **181**. Much of it is patched
as compiled `dist` output using a Python patch script plus a source twin.

**There is no single verified backend deploy procedure written down.** Until
there is, a backend deploy is a bespoke, owner-approved operation. When you do
one:

- Back up what you touch, in the same command that touches it.
- `node --check` every file you patch, before reload.
- The patch must be idempotent — a second run is a no-op, and you must prove it.
- **Update the `src/` twin in the same change.** A dist patch with no source twin
  is how this project lost its source in the first place.
- After reload, confirm the process start time is newer than the file mtime.

Writing this procedure properly is an open item.

---

## 4. The lock — NOT YET BUILT

Board item P0-7. The frontend script's hash-precondition catches a collision
*after* the fact, which is good but is not a lock: two deploys can still start
together and one wastes its work.

Until a real lock exists, **the lock is human**: say in the shared channel that
you are deploying, and say when you are done.

---

## 5. After every deploy — LIVE VERIFIED

DEPLOYED is not the last state. Prove it through the real thing:

| Changed | Prove it by |
|---|---|
| Website | Loading the public site and doing the actual action |
| API permission | Two live requests: the one that must now **fail**, and a control that must still **succeed** |
| Calls, queues, recordings | **A real phone call on 181**, plus a control call that must behave differently |
| Billing | A real transaction path, in a test company, never a customer's |

Then record: what commit is live, when, who approved it, and the rollback command.

---

## 6. Owner approval is per-deploy

Ask separately, in plain English, every time. Include what customers may notice
and what happens if it goes wrong.
