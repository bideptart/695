# Security and testing checklist

Agreed 18 Sep 2026. Work through this before anything is called CONFIRMED.

---

## 1. The one rule that catches most mistakes

**Every check needs a control.**

- Proving something **fails**? Show the same thing **succeeding** where it should.
  Otherwise a 403 might just mean you broke the endpoint.
- Proving something is **absent**? Run the same search for something you **know
  is there**. A wrong path, a compiled binary or a bad pattern all return zero and
  look identical to a real discovery. *This produced three false "absent"
  findings in a single day on this project.*
- Proving a patch is **live**? File mtime vs process start time. The process must
  be newer.
- Proving a deploy **landed**? Confirm behaviourally. A deploy to the wrong host
  reports success and changes nothing.
- **Name the host.** `142.93.121.121` is retired.

---

## 2. Security checks, by what the change touches

### Access control (who may see or do what)
- [ ] The **attack**: a real token from a user who should NOT have access → must 403
- [ ] The **control**: the same request from a user who SHOULD → must 200
- [ ] Cross-tenant: company A cannot reach company B's data
- [ ] Enforced **server-side**, not in the browser
- [ ] Disposable test accounts only. Delete them after. Never touch a real
      customer's credentials, PIN, role or policy value

### Known open doors — state, 18 Sep 2026
| # | Item | State |
|---|---|---|
| P0-5 | Recording playback enforced in the browser only | **OPEN.** Owner-designated urgent |
| B-NEW-4 | The recording permission gate holds **only** because `PERMISSION_ENFORCE=enforce` is in the loaded `.env` — `RequirePermission` defaults to *report* mode, which logs and lets requests through. **The token attack-plus-control proof has never been run.** | **OPEN** |
| B-NEW-3 | `/api/media/direct/` accepts the switch's shared secret for **any** type including `recording`, and that secret is world-readable in the container | **OPEN** |
| Q-1 | Billing has no server-side permission check at all | **OPEN**, deferred by owner |
| Q-2 | Five `default-api` holes, incl. any signed-in user ending a colleague's sessions. Patch written, never applied | **OPEN**, deferred by owner |
| P1-6 | MFA, IP allowlist, SAML SSO written to a JSON blob nothing reads. Only idle sign-out is live | **HONEST** — the screen says so |

### Secrets
- [ ] No private key, `.env`, or credential in the commit (CI enforces this)
- [ ] No secret in a log line
- [ ] A secret readable by anyone inside a container is not a secret

---

## 3. Testing gates — what exists, honestly

| Gate | State, 18 Sep 2026 |
|---|---|
| Core regression (`npm run test:core`) | ✅ Exists. **9 pass, 0 fail** |
| TypeScript (`tsc -b`) | ✅ Passes. Slow — 3m46s |
| Lint (`eslint .`) | ⚠️ **88 errors — but 82 are a config gap** (test/config files outside every tsconfig project). **6 real violations.** Report-only in CI until it reaches zero. Board CI-1 |
| Secrets scan | ✅ Exists in CI. Clean |
| Unit tests | 125 files. **No single complete gate** |
| **Browser / end-to-end** | ❌ **NONE.** No Playwright, no Cypress, nothing |
| **Automatic GitHub checks** | ✅ **First one added 18 Sep.** There were none before |

### Browser tests we owe — none of these exist yet
Login · making a call · messaging · billing and payment · administration ·
**sign-up end to end** (the money path, and it has a known failure at the final
step from a stale one-use captcha token)

---

## 4. Before ticking CONFIRMED

- [ ] Verified by someone who did **not** write it
- [ ] Every claim names the command or the read, and the host
- [ ] Every absence claim has a passing control
- [ ] If it touches a running service: process start newer than file mtime
- [ ] The host is not `142.93.121.121`
- [ ] A partial fix is **OPEN**, not "mostly confirmed" — there is no such state

---

## 5. Things that are inert — a screen that lies is a defect

Roughly 25 files carry "coming soon" / "not in effect" labels. That labelling is
**correct and deliberate**, and it is load-bearing.

**Only remove an honesty label after the Auditor CONFIRMS the behaviour**, and in
a separate change from the fix. Removing a label ahead of the behaviour turns an
honest product into a dishonest one.
