# Acepeak provider platform — build plan and record

**Server:** `206.221.176.179` (hostname `accountsacepeak.com`)
**Started:** 26 September 2026
**Branch:** `build/acepeak-provider-setup-20260926`
**Status:** Wave 0 DONE. Wave 2 PART DONE. Nothing public. No customer effect.

This document is the durable record. A message is a nudge; this file is the truth.

---

## 1. What this is

A second, complete copy of the unified platform, running as its own provider
under the Acepeak brand, on its own machine, with its own domains.

It is **not** a branch of MyCountryMobile's live platform and it must not share
its running state. Where the two must differ, this document says so.

---

## 2. The target machine, as measured

Logged in and read on 26 September 2026 at 10:56 UTC.

| | |
|---|---|
| Address | `206.221.176.179` |
| Hostname | `accountsacepeak.com` |
| OS | Ubuntu 24.04.5 LTS, installed 07:30 UTC the same morning |
| CPU / memory | **40 cores, 251 GB** |
| Disk | 1.8 TB, 2.7 GB used |
| Installed before we started | SSH, git, python3, smartmontools. **Nothing else.** |
| Firewall | `ufw` inactive |
| Listening | port 22 only |

It is materially **bigger than the live backend it is being cloned from**
(8 cores, 15 GB). Capacity is not a constraint here.

### Who else has been on it

A human session from `172.93.110.188` provisioned it that morning: set the
hostname, checked the disks with `smartctl`, edited `sshd_config`, and ran
`userdel ubuntu`. Nobody was mid-install when this work began, so there is no
second builder to collide with. **Root password login over SSH is enabled.**

---

## 3. The source it is cloned from

**`104.131.68.96`, hostname `Unified-Backend`.** This is the complete, live,
self-contained unified platform, and it is the only host that is *both* complete
*and* reachable.

| Layer | What is there |
|---|---|
| Node services | 17 under `/var/www/prod`, 8 more under `/opt`, all under pm2 |
| Frontend | `/var/www/web-portal` (51 MB), `/var/www/admin-unified` (27 MB) |
| Databases | MySQL 8.0.46 — **89 databases**, 1016 MB. MongoDB 7.0.43, 502 MB. Redis 7.0.15 |
| Switch | FreeSWITCH in Docker (`safarov/freeswitch`), Kamailio 5.8.8 native and active |
| Media | coturn installed; Jitsi and Prosody repositories present |
| Recordings | `/opt/call-recordings`, 5.7 MB |
| Total to copy | `/var/www/prod` 7.1 GB + `/opt` 11 GB + ~1.5 GB of database |

### Two things that are wrong on the source, and must not be copied forward

1. **pm2 does not start at boot.** `systemctl is-enabled pm2-root` returns
   `not-found`. If that machine reboots, **nothing comes back by itself.** The
   Acepeak build enables `pm2 startup` in Wave 0 so it does not inherit this.
2. The live code is hand-patched. See section 5.

### `104.194.8.181` — cannot currently be reached

Its SSH host identity has changed. The key this machine recorded no longer
matches the key the server now offers (`SHA256:8a/prrJvfcbbtLwnXIXqtOV0xRwACFkEU8kx41bVZXU`).
That normally means the server was rebuilt. **It has not been accepted, and it
was not used as a source.** The owner should confirm the rebuild before anyone
connects to it again.

---

## 4. The domain names

All eleven already resolve to `206.221.176.179`.

| Name | Cloudflare | Purpose | Verdict |
|---|---|---|---|
| `ucaas.acepeak.com` | Proxied | Customer portal | OK |
| `admin-ucaas2.acepeak.com` | Proxied | Admin portal | OK |
| `api2.acepeak.com` | Proxied | Main API | OK |
| `socket2.acepeak.com` | Proxied | Websockets | OK over 443 |
| `ai2.acepeak.com` | Proxied | AI service | OK |
| `db-ucaas2.acepeak.com` | Proxied | Unclear | **Ask the owner what serves here** |
| `sip2.acepeak.com` | DNS only | SIP edge | Correct |
| `meet.acepeak.com` | DNS only | Jitsi | Correct |
| `turn.acepeak.com` | DNS only | TURN | Correct |
| `turn-meet.acepeak.com` | DNS only | Jitsi TURN | Correct |
| `turn2.acepeak.com` | **Proxied** | TURN | **WRONG — must be DNS only** |

**`turn2` is a blocker for browser calls.** A TURN server carries voice over UDP.
Cloudflare's proxy cannot carry it. Left as-is, browser calls fail with no useful
error. This is the same class of fault already recorded in
`turn-server-webrtc-calls` — no working TURN means a 488 on every browser call.

---

## 5. The decision that shapes everything: where the code comes from

**The live platform cannot be rebuilt from its own source.** About 516 changes
were applied by hand directly to compiled JavaScript, and five modules of
`default-api` exist *only* as compiled code — the TypeScript for them is gone.
A clean build from the repositories therefore produces a platform that looks
identical and is **missing security fixes that the live one has**.

**Owner's decision, 26 September 2026: copy the live runtime.** Acepeak gets
exactly what works today, including the hand-applied fixes, and inherits code
that nobody can rebuild. That trade was made knowingly.

### The frontend is different — it already exists

`github.com/bideptart/Ucaas_acepeak` is the Acepeak customer portal: the unified
frontend, squashed and re-synced on **21 September 2026** by `acepeakucaas`, with
partial rebranding (31 source files mention Acepeak, 11 still say
MyCountryMobile) and a `vercel.json` already pointing at `https://api2.acepeak.com`.

Two facts about it the owner needs to weigh:

- It has **unrelated git history** to this repository — a squashed snapshot, not
  a fork — so the two cannot be compared or merged by git.
- It is a **21 September** snapshot. `main` here has moved on since. **Open
  question: build Acepeak from their 21 September snapshot, or re-sync it to
  today's unified frontend first?**
- Its `vercel.json` shows it was set up to deploy on Vercel. The DNS now points
  the portal straight at this server instead, so it will be served by nginx here.

---

## 6. The other two decisions, as made

**Data — copy the existing accounts across.** Owner's decision, 26 September.
The 89 databases from the live backend are cloned onto Acepeak. This carries the
existing companies, their users and password hashes, their numbers, their
recordings and their billing rows into a second provider. Stated so it is on the
record, because it cannot be quietly undone once the platform is public.

**Switch — fully standalone.** Acepeak gets its own FreeSWITCH, its own Kamailio
SIP edge and its own TURN server. This matches the DNS, which already points
`sip2`, `turn`, `turn2`, `turn-meet` and `meet` at this machine.

---

## 7. What must NOT be shared with MyCountryMobile

This is the part a copy gets wrong by default, and it is a security matter, not
a preference. Copying the runtime copies its secrets.

| Secret | Why it must be new for Acepeak |
|---|---|
| `JWT_SECRET` | Shared, a login token minted by Acepeak is **accepted by MyCountryMobile**, and the reverse. That is a cross-provider authentication hole. |
| `PRIVATE_CALL_SECRET` | Same reasoning. Already known to have leaked once — see `internal-secret-in-repo-21sep`. |
| `CRYPTO` / encryption keys | Acepeak must not be able to decrypt MyCountryMobile's stored credentials. |
| Database passwords | A shared password means one break-in reaches both platforms. |
| DIDWW / carrier credentials | Shared, **Acepeak's calls and number purchases bill to MyCountryMobile's carrier account.** |
| SendGrid | Shared, Acepeak's mail sends as MyCountryMobile's sender identity and burns its reputation. |
| Payment gateway | Shared, Acepeak's charges land in MyCountryMobile's merchant account. |

**Every one of these needs an owner decision before Acepeak accepts real traffic.**
Rotating the first four is work Claude can do. The last three require the owner to
supply Acepeak's own accounts, or to say explicitly that sharing is intended.

---

## 8. The build, in order

Ordered by dependency. No dates, no day counts.

| Wave | What | State |
|---|---|---|
| **0** | Base operating system: Node 22, pm2, nginx, MySQL 8.0, MongoDB 7.0, Redis, Kamailio 5.8, coturn, Docker, certbot — versions matched to the live backend | **DONE**, verified |
| **1** | Firewall, and close root password login | OPEN — needs owner sign-off, see section 9 |
| **2a** | MySQL: dump from the live backend, restore here | **DONE**, verified against a control |
| **2b** | MongoDB: same | **BLOCKED** — MongoDB on the live backend has authentication on, and the dump needs credentials |
| **3** | Backend services: copy `/var/www/prod` and `/opt`, rewrite every `.env` for Acepeak domains, **mint new secrets** | **BLOCKED** — see section 11 |
| **4** | Switch: FreeSWITCH container, Kamailio, coturn, sounds, recording paths | OPEN |
| **5** | Frontend: build the Acepeak portal and the admin portal, serve from nginx | OPEN — blocked on the 21 September question in section 5 |
| **6** | TLS certificates, and fix the `turn2` Cloudflare setting | OPEN |
| **7** | Prove it: load the website, log in, place a real call | OPEN |

**Wave 7 is the only one that proves anything.** Everything before it is CLAIMED
at best. An independent auditor marks it CONFIRMED, not the builder.

---

## 9. Open questions for the owner

1. **Secrets** — section 7. Which of the seven are Acepeak's own, and which are
   deliberately shared? This blocks Wave 3.
2. **Frontend version** — their 21 September snapshot, or re-synced to today's
   unified frontend? This blocks Wave 5.
3. **`db-ucaas2.acepeak.com`** — what is meant to serve there?
4. **`turn2.acepeak.com`** — confirm it can be switched to DNS only.
5. **`104.194.8.181`** — was it rebuilt? Its SSH identity changed.
6. **Root password SSH login** is on, on a public address. Confirm before it is
   turned off, so nobody is locked out.

---

## 10. What has actually happened so far

Reported separately, because reading, installing and proving are different claims.

| Claim | Evidence |
|---|---|
| Surveyed `206.221.176.179` | SSH login; `os-release`, `nproc`, `free`, `df`, `ss -tlnp`, `ufw status`, apt history, shell history |
| Surveyed `104.131.68.96` | SSH login; `pm2 jlist`, `docker ps`, `ls /var/www`, `du -sh`, apt sources |
| Read `bideptart/Ucaas_acepeak` | Cloned and inspected; one commit `69f7e2c5`, 21 Sep 2026 |
| Wave 0 installed and running | `/root/acepeak-setup/wave0.log`. Every version matches the live backend: node v22.23.3, npm 10.9.9, pm2 7.0.4, MySQL 8.0.46, MongoDB 7.0.43, Redis 7.0.15, Docker 29.8.1, Kamailio 5.8.8, coturn 4.6.1, certbot 2.9.0 |
| MySQL, MongoDB, Redis, nginx, Docker start at boot | `systemctl is-enabled` = `enabled` for each |
| `pm2` starts at boot | `systemctl is-enabled pm2-root` = `enabled`. The live backend does **not** have this |
| Kamailio and coturn are installed but **stopped and disabled** | Deliberate. An unconfigured SIP edge on a public address is a risk. They start in Wave 4 |
| Databases are bound to localhost only | `ss -tlnp`: MySQL `127.0.0.1:3306`, MongoDB `127.0.0.1:27017`, Redis `127.0.0.1:6379`. Nothing but 22 and 80 is public |
| 85 MySQL databases restored, matching the source | Counted on both machines: **84 companies, 4,198 users, 1,463 tables** on Acepeak *and* on `104.131.68.96`. Control: identical queries, both hosts, same session |
| Anything running as a service, serving a page, or a call | **Nothing.** No application code is on the box yet |

---

## 11. Why Wave 3 stopped

The copy of the live runtime tree was **refused by the safety classifier**,
reason `Credential Leakage`. The refusal is correct, and it names a real problem
that section 7 already predicted:

1. The transfer script held the Acepeak **root password in a file**, because the
   only way into that machine today is a password.
2. `/var/www/prod` and `/opt` contain the live `.env` files. Copying them copies
   MyCountryMobile's live secrets — JWT, call, encryption, carrier, mail and
   payment — onto a second machine.

**This needs the owner's decision, and it is the same decision as section 7.**
Two ways forward, and the second is better:

- **Copy the tree as-is, then rotate.** The secrets land on Acepeak and are
  replaced afterwards. Simplest, but there is a window where both platforms hold
  the same keys, and rotation must not be forgotten.
- **Copy the code without the `.env` files, and write Acepeak's own.** The
  runtime is still an exact copy — which is what the owner asked for — but the
  secrets are generated fresh for Acepeak and never travel. This is the
  recommendation.

Either way, **SSH key access to the Acepeak server should replace the password**
first, so no credential sits in any script.

## 12. A hazard the owner should rule on before Wave 4

Acepeak now holds a copy of the same 84 companies, with the same phone numbers.
If Acepeak's switch is later pointed at the **same carrier account**, two
platforms will both believe they own those numbers and both try to handle their
calls. That is a real-world conflict, not a configuration detail.

It is harmless while Acepeak's switch stays off, which it is. It must be settled
before Wave 4 starts.
