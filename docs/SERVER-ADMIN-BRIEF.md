# Server administrator — your brief

Written 19 September 2026, after a full read-only inspection of 215 and 181.

This says what you own, what the development side owns, what you do each day, and
what you send us. It is not a criticism of anything you have built — the
inspection found real care in places (the deploy script defends itself properly,
and every recent database migration has an undo written). It found gaps in
*backup and recoverability*, which is what this brief is about.

---

## 1. Who owns what

Clean lines, so nobody works over anybody.

| | **You (servers)** | **Owner + development side (application)** |
|---|---|---|
| Servers, OS, packages | ✅ | ❌ never |
| Backups and restores | ✅ | ❌ |
| Database administration | ✅ | asks you, never acts |
| FreeSWITCH / Kamailio config | ✅ | proposes, you apply |
| Secrets, credentials, certificates | ✅ | ❌ never handles |
| Access and permissions | ✅ | ❌ |
| Monitoring and alerts | ✅ | ❌ |
| Application code | ❌ | ✅ |
| The contact-centre build | ❌ | ✅ |
| Deploying the website | jointly — **neither side deploys alone** | jointly |

**The one rule that matters:** nobody deploys, restarts a service, or changes
server config without telling the other side first. On 18 September the live
website silently went **backwards** — three deploys put older code back and
nobody noticed for hours. That is what this rule prevents.

---

## 2. URGENT — the ten one-off jobs

In priority order. 1 to 3 are genuinely urgent.

### 🔴 1. Back up the databases. There is currently no backup at all.
Found on 181: **MySQL with 87 databases — one per tenant, 82 tenants** — plus
MongoDB (557 MB), Postgres and Redis. All on `127.0.0.1`. No managed database.

`crontab -l` returns nothing. 15 systemd timers, **zero backup jobs**. The dumps
that exist are **7 days stale**, cover **23 of 82 tenants**, and sit on the same
disk as the database they would replace.

What is needed:
- **All 87 databases**, not a subset.
- **Off 181.** A backup on the same disk is not a backup.
- **Encrypted**, and the key stored somewhere that is not 181.
- **Daily**, automated, with an alert if it does not run.
- **Restore-tested.** A backup nobody has restored from is a hope, not a backup.

Outbound calling resolves carrier routing from the database *during every call*.
Without it, nothing dials out. This is the whole business.

### 🔴 2. Get a snapshot of 181 from the hosting provider.
Until item 3 is done, a provider-level image is the only realistic recovery path.
If they already take snapshots, tell us — that changes our risk picture
immediately.

### 🔴 3. Make 181 safe to restart.
**It has not rebooted since 5 September — five days before the migration that
installed everything now running on it.** Nobody has ever seen this
configuration start from cold.

Specifically:
- `nats-server` is **disabled** while running — it will not come back after a reboot.
- `pm2-root` is **inactive** while ~30 apps run outside it.
- `fs-module-swap.timer` is transient.

Please work out what would fail on a restart and fix it **without restarting**.
Then tell us, and the owner will choose when to test it properly, in a window.

### 4. Put the secrets in a secret store. 127 `.env` files.
Start with `media-api/.env`. It holds the **Wasabi credentials** — the keys to
the recordings object store, which is the only off-box copy of anything
operational. Right now the key to the backup is stored on the box the backup
insures against.

### 5. Back up the switch configuration — with secrets removed.
`/etc/freeswitch` (9.5 MB, 160 files), `/etc/kamailio` (388 KB),
`callcenter-queue.lua` (104 KB, with 27 `.bak` versions on the same disk), and
`dialplan_service.py` (280 KB, 6,389 lines). **The dialplan is generated per
call — it is not a file**, so that generator is critical.

### ⚠️ 6. Before you push anything to GitHub as a backup — scrub it.
**Four of the six `/opt` repos have committed their `.env` files**, and
`fs-xml-api` has no `.gitignore`. Pushing them as-is would publish live
credentials. Also: those six repos have **1 commit and 0 remotes** — they look
versioned and are backed up nowhere.

### 7. Re-issue `/etc/kamailio/privkey.pem`.
It is a **world-readable TLS private key**. Treat it as compromised. Re-issue it;
do not simply restore it.

### 8. Fix the ownership on 215.
```bash
sudo chown -R ucaas:ucaas /home/ucaas/mycountrymobile-web
```
Agents have been running as **root** in the project directory. `ucaas` is not in
sudoers, so ordinary `git commit` and `git merge` fail partway through. Also
decide: either agents stop running as root there, or `ucaas` gets sudo —
otherwise this recurs.

### 9. Lock `main` on GitHub.
Settings → Branches → require a pull request, require 1 approval, require status
checks, and do not allow bypassing. Details in `docs/FOR-THE-DEVELOPERS.md`.

### 10. Give the Codex agent read access to 215.
It is the independent checker for work the development side builds. Read-only is
enough. No root, no deploy rights.

---

## 3. What we need from you — access

We are not asking for more than the job needs. Here is what we already have, what
is blocked, and why each one matters.

### Already working — no action needed
| | |
|---|---|
| `ucaas` login on 215 | ✅ |
| The project directory `/home/ucaas/mycountrymobile-web` | ✅ |
| `/var/log/mcm-web-deploys.log` | ✅ readable |
| Some read access to 181 | ✅ — our inspection reached it |

### Blocked today — please fix

| # | What we need | Why it is blocked, and what it costs |
|---|---|---|
| **A1** | **`sudo` for `ucaas` on 215** — or run item 8 above | `ucaas` is not in sudoers, and root owns part of `.git`. **Ordinary `git commit` and `git merge` fail partway through.** We are working around it with a script that builds commits elsewhere; that works for commits and **not** for merges |
| **A2** | **Read access to `/home/mycountrymobile-web/dist`** | Root-owned, unreadable. **We cannot see what is actually deployed.** This is exactly how the live site went backwards on 18 Sep without anyone noticing |
| **A3** | **Write access to `backend-patches/`** | The directory itself is root-owned, so a **new** backend module cannot be created. Existing ones are fine |
| **A4** | **A documented read-only login to 181** | Our inspection reached it, but there is no entry for `104.194.8.181` in the SSH config — only for hosts including the **retired** `142.93.121.121`. Access that works by accident is access that breaks by accident |
| **A5** | **Read-only database access** | To answer questions about real data without asking you each time. **Read-only** — we will never write to the database |
| **A6** | **GitHub: either give the owner admin, or set the protection yourself** | `main` can currently be changed directly by anyone. See item 9 |
| **A7** | **Read access on 215 for the Codex agent** | It independently checks our work. Without it, nothing we build can be verified by a second party. No root, no deploy rights |

### Information we need — no access required

| # | Question |
|---|---|
| ~~**A8**~~ | **Answered — out of scope.** The owner has confirmed the application is two servers: **215** holds all source, **181** runs everything. Other hosts in the SSH config are not part of this application. |
| **A9** | Who is the hosting provider for 181 and 215, and do they take snapshots? |
| **A10** | Who else has root on each box? |

### What we will never ask for
Production write access. The ability to deploy alone. Credentials or private keys
— those stay with you, and we will never store one in GitHub.

---

## 4. Your daily checklist — about 10 minutes

| # | Check | Good answer |
|---|---|---|
| 1 | **Did last night's database backup run?** | Yes, all 87, and it landed **off** 181 |
| 2 | **Disk space on 181 and 215** | 181 was 8% used (826 G free) on 18 Sep. Tell us if it moves more than a few points |
| 3 | **Any failed services?** `systemctl --failed` and `pm2 list` | Nothing failed. `cdr-ingest.path` was failing on 18 Sep — confirm it is clean |
| 4 | **Did anyone deploy?** `/var/log/mcm-web-deploys.log` | No unexpected entries. Every entry matches something we agreed |
| 5 | **Are calls flowing?** live channels, registrations | Normal for the time of day |
| 6 | **Stranded recordings** in `/opt/call-recordings/tmp` | ~16 on 18 Sep, growing ~3/day. Tell us if it accelerates |

---

## 5. What you send us each day

One short message. Copy this and fill it in:

```
DATE:
1. DB backup:      ran / FAILED   — all 87? yes/no   — stored where?
2. Disk 181:       __% used        Disk 215: __% used
3. Failed services: none / list them
4. Deploys:        none / list them
5. Calls:          normal / problem
6. Stranded recordings: __
ANYTHING UNUSUAL:
NEEDS A DECISION:
```

If everything is fine, that is a thirty-second message. **Send it even when
everything is fine** — a quiet day recorded is how we spot the noisy one.

---

## 6. Weekly and monthly

**Weekly**
- Restore **one** database from backup into a scratch location and confirm it
  opens. Rotate which one.
- Review `systemctl --failed` properly, not just the daily glance.
- Check certificate expiry dates.

**Monthly**
- A full restore rehearsal: rebuild enough of 181 somewhere else to prove the
  plan works. Time it. Write down what was missing.
- Review who has access to what, and remove anyone who has left.
- Check the backup encryption key is still retrievable by someone other than you.

---

## 7. What we will and will not do

**We will:**
- Build the contact-centre application on 215 and in the backend code.
- Tell you before anything is deployed, every time.
- Give you a written Change Card before any meaningful change: what, why, where,
  customer effect, risk, testing, and the undo.
- Never mark our own work as verified — a second party checks it.

**We will not:**
- Change server configuration, restart services, or touch the database directly.
- Handle credentials or certificates.
- Deploy without the owner's explicit approval.
- Push anything to GitHub containing a secret.

---

## 8. Questions, when you have a moment

**The old question 3 — "does the API source exist?" — is ANSWERED.** It does. The
owner confirmed it and it was verified on 19 Sep: `/home/ucaas/UCAAS/mcm-repos/`
on 215 holds **29 service repositories, 27 with Bitbucket remotes**
(`bitbucket.org:mycountry/*`), actively maintained. `default-api` has 465
TypeScript files and a commit dated 18 September. Earlier notes saying the source
was lost were looking at the *deployed* path and at GitHub. Please disregard them.

That answer creates better questions:

1. **Who has access to the Bitbucket account `mycountry`, and is Bitbucket backed
   up?** It now holds the source for the entire backend. It has become as
   important as the servers.
2. **`unified3-ai-service` has no git remote at all** — 27 source files existing
   on one disk. Where should it be pushed?
3. **Production has drifted ahead of the source.** Two functions running live
   (`validateOfficePolicySettings`, `recordInitialProfile`) appear nowhere in the
   `default-api` repo across 24 branches and 200 commits — control:
   `writeSelfProfile` is found instantly by the same search. Last week's work was
   patched into the compiled output and never merged back. **Anyone rebuilding
   `default-api` from its own repo would silently lose it.** How do you want
   patches merged back in future?
4. Does the hosting provider take **snapshots** of 181? Any existing backup at all?
5. Who else has root on 181 and 215?

**Out of scope, settled by the owner:** this application is **two servers** — 215
for all source, 181 for everything that runs. Other hosts in the SSH config are
not part of it.

---

## 9. Context, if you want it

The development side now runs on written procedures — start at `docs/README.md`.
The short version: commit, push, pull request, merge, deploy and live-verified
are six different things, only *deploy* reaches customers, and nobody marks their
own work confirmed.

Everything in this brief came from a **read-only** inspection. Nothing on 181 was
changed, restarted, or deleted, and no customer recording was opened.
