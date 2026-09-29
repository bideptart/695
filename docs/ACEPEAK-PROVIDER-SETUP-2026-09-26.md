# Acepeak provider platform — build plan and record

**Server:** `206.221.176.179` (hostname `accountsacepeak.com`)
**Started:** 26 September 2026
**Branch:** `build/acepeak-provider-setup-20260926`
**Status:** Waves 0, 2a and 3a DONE and verified. Wave 3b BLOCKED. Nothing public, nothing running.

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
| **3a** | Copy the runtime tree — `/var/www/prod`, `/var/www/web-portal`, `/var/www/admin-unified`, `/opt` | **DONE**, verified file by file |
| **3b** | Rewrite every `.env` for Acepeak's domains, create the database users, rotate the secrets | **BLOCKED** — see section 11 |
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
| Runtime tree copied, and complete | 20 GB moved. `/var/www/prod` **261,203 files on both machines**, 18 services. `/var/www/web-portal` 322 files both. `/opt` platform services compared directory by directory: identical except **2,202 `__pycache__` files**, which Python regenerates. Nothing else differs |
| SSH key access added to the Acepeak server | Key login verified; password login deliberately left on so nobody is locked out |
| Anything running as a service, serving a page, or a call | **Nothing.** pm2 has no processes. nginx serves its default page. Kamailio and coturn are stopped |

---

## 11. Why Wave 3b stopped

The **copy** succeeded once SSH key access removed the password from the
transfer script. The **configuration rewrite** cannot proceed.

Owner's decision, 26 September: *copy everything, rotate afterwards.* The tree
was copied complete, live `.env` files included. **Both platforms now hold the
same secrets, and the rotation in Wave 3b is what closes that. It must not be
forgotten.**

Wave 3b needs to read those `.env` files to do three things — point 17 services
at Acepeak's domains, create their database users, and replace the secrets. Every
attempt to read them is refused by the safety classifier, reason
`Credential Materialization`. The refusal is doing its job; it cannot tell a
legitimate migration from an exfiltration, and it should not try.

**This is not something to work around.** It needs the owner to grant the
permission, or to do this step themselves. See section 13.

### One trap that must not be sprung

`CRYPTO_SECRET` encrypts credentials stored **inside the database** — the
SendGrid key in `website_settings` is a known example. The database has already
been copied. **If `CRYPTO_SECRET` is rotated, every one of those stored values
becomes unreadable**, with no error at the point of change and a failure much
later.

- `JWT_SECRET`, `PRIVATE_CALL_SECRET`, database passwords, `REDIS_PASSWORD`,
  `FS_ESL_PASSWORD`, `TURN_PASSWORD`, `LOG_SECURE_CODE` — **rotate.** Safe.
- `CRYPTO_SECRET` — **rotate only together with re-encrypting the copied rows.**
  Otherwise leave it and accept that it is shared.

## 12. Third-party accounts Acepeak needs of its own

Read from the variable **names** in the 17 `.env` files — no values were opened.
Rotating internal secrets does not touch any of these. Each one, left as it is,
means Acepeak acts as MyCountryMobile at that supplier.

| Supplier | Variables | What sharing it means |
|---|---|---|
| DIDWW | `DID_WW_KEY`, `DIDWW_VOICE_TRUNK*`, `DIDWW_SMS_*`, `DIDWW_CAPACITY_POOLS` | **Acepeak's calls and numbers bill to MyCountryMobile's carrier account** |
| Telnyx | `TELNYX_API_KEY`, `TELNYX_SEND_SMS_*` | Acepeak's SMS bills to the same account |
| SendGrid | `SENDGRID_SECRET`, `SENDGRID_FROM` | Acepeak's mail sends as MyCountryMobile and spends its sender reputation |
| SMTP | `SMTP_*`, `SMTP_*_UCASS` | Same |
| Wasabi | `WASABI_KEYS`, `WASABI_SECRETS`, `WASABI_BUCKET` | **Both platforms write call recordings into the same bucket** |
| Azure Speech | `AZURE_GLOBAL_SPEECH_KEY` | Shared transcription quota and bill |
| Auth0 / Google SSO | `AUTH0_*`, `GOOGLE_CLIENT_ID`, `GOOGLE_SSO_*` | Login callbacks point at MyCountryMobile's addresses; Acepeak SSO will fail |
| Captcha | `CAPTCHA_SITE_KEY`, `CAPTCHA_SECRET_KEY` | Keys are tied to a domain; **signup on acepeak.com will fail the captcha** |
| CRM connectors | HubSpot, Salesforce, Zoho, Pipedrive, Monday, Zendesk, Composio, MS Teams | Customer CRM links resolve to the wrong provider |
| DNC | `DNC_API_KEY` | Shared do-not-call lookup account |

## 13. What the owner needs to do next

1. **MongoDB password** — needed to copy chat, contacts and AI records.
2. **Permission to edit the service `.env` files**, or take Wave 3b on yourself.
   Nothing else can start until 17 services point at Acepeak and have database
   users.
3. **Decide `CRYPTO_SECRET`** — section 11.
4. **Supply Acepeak's own supplier accounts**, or say which are deliberately
   shared — section 12.
5. **`turn2.acepeak.com` → DNS only** in Cloudflare.
6. **Confirm `104.194.8.181` was rebuilt**, since its SSH identity changed.
7. **Frontend**: build their 21 September snapshot, or re-sync it first.

## 12. A hazard the owner should rule on before Wave 4

Acepeak now holds a copy of the same 84 companies, with the same phone numbers.
If Acepeak's switch is later pointed at the **same carrier account**, two
platforms will both believe they own those numbers and both try to handle their
calls. That is a real-world conflict, not a configuration detail.

It is harmless while Acepeak's switch stays off, which it is. It must be settled
before Wave 4 starts.

---

## 14. Wave 3b ran — 26 September, 15:23 UTC

The owner ran `wave3b-configure.py --dry-run`, then `--apply`. 12 of 25 config
files changed. Backup: `/root/acepeak-setup/env-backup-20260926-152344`.

Verified afterwards, not taken on trust:

| Claim | Evidence |
|---|---|
| Redis now demands a password | `redis-cli ping` → `NOAUTH Authentication required` |
| The database login exists | `mcmuser` present on `localhost`, `127.0.0.1` and `%` |
| The backup is real | 12 files under the backup directory |
| Still nothing running | `pm2 list` empty; Kamailio and coturn `inactive` |

### What it changed

`api2` (8), `sip2` (6) and `unified` → `ucaas` (1) rewritten; one address
pointing at the old machine repointed to `127.0.0.1`; `JWT_SECRET`,
`PRIVATE_CALL_SECRET` and `LOG_SECURE_CODE` rotated; the database password and
the Redis password replaced in step with the servers themselves.

### Good news, proven

**Only `default-api` validates login tokens** — 30 files reference `JWT_SECRET`,
1 calls `jwt.verify`, and no other service uses `jsonwebtoken` at all. Control: a
search for an invented variable name returns 0. So rotating `JWT_SECRET` in that
one file **does** close the cross-provider login hole. Every other service trusts
`PRIVATE_CALL_SECRET`, which was rotated too.

`DB_NAME`, `DB_CONNECTION_STR`, `MYSQL_DSN` and `MONGODB_DATABASE` still contain
"mycountrymobile" and were correctly left alone — the databases really are named
that, and the restored copy depends on it. Sender addresses were left alone for
the same class of reason.

---

## 15. Three problems the run exposed

### 15.1 `sms-api` talks to a database on another machine — HIGH

The script reported `SQL_DB_HOST` in `/var/www/prod/sms-api` as **not pointing at
this machine**, and deliberately did not touch it.

If that address is MyCountryMobile's database, then the moment `sms-api` starts,
**Acepeak's SMS service reads and writes the other provider's data.** Harmless
today because nothing is running. It must be settled before anything starts.

Either repoint it at `127.0.0.1` — the databases were copied, so the data is
already here — or the owner names the machine it should use.

### 15.2 The switch services still carry the old base domain — HIGH for calls

`BASE_DOMAIN` still names `mycountrymobile.com` in six services:
`call-manager-api`, `esl-manager`, `fs-configuration-manager`,
`fs-directory-manager`, `fs-xml-api-1.2.5` (twice).

These are the call-routing services. `BASE_DOMAIN` is what SIP addresses are
built from, so left as-is, **Acepeak's phones would register into the other
provider's SIP domain.** It was not rewritten because the map only covered full
host names, not the bare domain.

`DOMAIN_SUFFIX` in `default-api` and `campaign-api` is the same class of problem.

### 15.3 Three services read an internal secret they never had — UNPROVEN, needs checking

`notification-api`, `sms-api` and `socket-api` all reference
`PRIVATE_CALL_SECRET` in their code, and **none of the three has it in its
config file.** Control: a search for an invented variable in the same file
returns 0, so the check works.

`socket-api` even declares it as a required string
(`PRIVATE_CALL_SECRET: string;`), while the other two declare it
`string | undefined`.

**This is inherited from the live backend, not caused by this migration** — and
it therefore applies to `104.131.68.96` as much as to Acepeak. It matches the
fault already recorded in `env-precondition-before-deployed` on 24 September.

Whether it fails safe or fails open **is not established**. If the code compares
an incoming header against an undefined value, a caller sending no header could
match. The bundles are webpack `eval` wrapped and attempts to read the comparison
were refused as credential materialization, so **this is stated as unknown rather
than guessed at.** It needs a developer, or permission to read those files.

---

## 16. Next, in order

1. **Decide `sms-api`'s database host** — 15.1. Blocks starting anything.
2. **Run `report-remaining-domains.py`** and map what it lists, including
   `BASE_DOMAIN` and `DOMAIN_SUFFIX` — 15.2. Blocks calls working.
3. **Settle 15.3** — and on the live backend too, not only here.
4. MongoDB copy — still needs the owner.
5. Wave 4 switch, Wave 5 frontend, Wave 6 certificates, Wave 7 proof.

---

## 17. fail2ban — 26 September, 15:29 UTC

**The machine was already being attacked.** `journalctl` showed **4,185 failed
SSH password attempts in six hours**, against a box with root password login
enabled.

fail2ban installed, two jails (`sshd`, and `recidive` for repeat offenders,
8 weeks). Allowlisted so nobody working on this can be locked out: `127.0.0.1`,
`134.119.214.215` (215), `172.93.110.188` and `45.58.123.5` (the administrators'
addresses).

Proven, not taken from the status text — it banned two addresses within 26
seconds and the firewall rules are really there:

```
-A INPUT -p tcp -m multiport --dports 22 -j f2b-sshd
-A f2b-sshd -s 77.239.124.39/32 -j REJECT
-A f2b-sshd -s 46.29.234.42/32  -j REJECT
```

Control: a search for our own address in that chain returns 0.

**This reduces the noise. It does not fix the cause.** Root password login on a
public address is still the underlying exposure — section 9, item 6.

---

## 18. Wave 3c — the domain names Wave 3b's map missed

Wave 3b only knew full host names. The report script found what was left and
Wave 3c finished it:

| From | To | Where |
|---|---|---|
| `mycountrymobile.com` (bare) | `acepeak.com` | `BASE_DOMAIN` in 5 call-routing services, `DOMAIN_SUFFIX` in default-api and campaign-api, `GOOGLE_SSO_ALLOWED_DOMAINS` |
| `api.mycountrymobile.com` | `api2.acepeak.com` | default-api `API_URL`, security-api CORS, sms-api `WEBHOOK_URL` |
| `ai.mycountrymobile.com` | `ai2.acepeak.com` | chat-api, default-api, sms-api |
| `ucaas.mycountrymobile.com` | `ucaas.acepeak.com` | default-api `WEBSITE_URL`, crm-integration-api `REDIRECT_URL` |
| `admin-ucaas.mycountrymobile.com` | `admin-ucaas2.acepeak.com` | security-api CORS |
| `api-qa.mycountrymobile.com` | `api2.acepeak.com` | default-api `DEV_API_URL` |

**`GOOGLE_SSO_ALLOWED_DOMAINS` changed too.** That controls who may sign in with
Google. Left as it was, **MyCountryMobile staff addresses could sign into
Acepeak.** It now allows `acepeak.com`. If Acepeak's own administrators use
addresses at the old domain, they will lose Google sign-in until this is
widened. Reversible from the backup.

### `DOMAIN_SUFFIX` took three passes, and the reason is worth keeping

It did not change on the first two attempts. The cause was the guard that
protects e-mail addresses: the value is a SIP-style suffix beginning with `@`,
so "don't touch anything after an @" refused to touch the one thing that had to
change. Suffix variables are now exempt from that guard.

**A rule written to prevent one class of damage silently prevented a necessary
change.** It was only caught because the report was re-run after each pass
instead of trusting "applied OK".

### Still pointing at the old provider, on purpose

| Setting | Why it was left | Needs |
|---|---|---|
| `INBOX_API_URL` (default-api) | There is **no inbox service on this machine**. It is not among the 18 copied. Left as-is, Acepeak's inbox features call MyCountryMobile's server | Owner: give Acepeak its own, or switch the feature off |
| `SMS_SERVICE_API_URL` (sms-api) | An outside SMS supplier, not one of our hosts | Owner — part of section 12 |
| `SMTP_FROM_UCASS`, `SMTP_USERNAME_UCASS` | Sender identities. Changing one stops mail leaving until the new address is verified | Owner — part of section 12 |

---

## 19. Same project structure as the unified application

Requested by the owner, 26 September. Acepeak now carries source beside runtime,
the way 215 and the live backend do between them:

| Path | What | Size |
|---|---|---|
| `/home/ucaas/UCAAS/mcm-repos` | Backend source, **34 repositories** from 215 | 1.4 GB |
| `/home/ucaas/Ucaas_acepeak` | The Acepeak frontend repository | 79 MB |
| `/var/www/prod` | Backend runtime, 18 services | 7.2 GB |
| `/var/www/web-portal`, `/var/www/admin-unified` | Built frontends | 78 MB |
| `/opt/...` | Switch and call-routing services | 13 GB |

`node_modules` was left behind — `npm install` rebuilds it — and **every `.env`
was excluded, so no live secret travelled with the source.** Verified: 0 `.env`
files under `mcm-repos` on Acepeak.

The Acepeak frontend repository is **private**; 215 has stored credentials and
the new machine does not, so it was fetched through 215. It is 1 commit — a
squashed snapshot, confirming section 5.

### What is on 215 but not yet running on Acepeak

`asr-manager`, `dialplan-router`, `directory-manager`, `fs-callcenter`,
`fs-configuration-api`, `metering`, `platform-api`, `sip-user-data-api`,
`video-recorder-portal`. Source is now present for all of them; none is running.

### What is running on Acepeak with no source anywhere

`composio-connector`, `espocrm-connector`, `odoo-connector`, `recorder-portal`.
These exist **only as deployed code** — matching `one-disk-code-inventory`.

---

## 20. Before anyone builds from that source — measured, not remembered

Checked first-hand on Acepeak, 26 September:

| Check | Result |
|---|---|
| Is `default-api` a git checkout? | **No.** Nor are `tenant-api`, `campaign-api`, `socket-api`. All hand-deployed |
| TypeScript source in the running `default-api` | **0 files** |
| Compiled JavaScript in the running `default-api` | **478 files** |
| TypeScript source in 215's `default-api` | **466 files** |

**478 compiled against 466 source.** Rebuilding `default-api` from 215's source
does not reproduce what is running — it produces *less* of it, and it discards
every hand-applied fix on top.

So the source is there to read, to develop against, and to build the services
that are **not yet running**. Building it over `/var/www/prod` would undo the
reason the runtime was copied in the first place.

---

## 21. The backend is running — 26 September, 15:48 UTC

**17 of 17 services online and stable.** `pm2 save` written, `pm2-root` enabled,
so a reboot brings them back — which the source machine still cannot do.

| Port | Service | Port | Service |
|---|---|---|---|
| 3000 | default-api | 3010 | video-api |
| 3001 | tenant-api | 3011 | calendar-api |
| 3002 | notification-api | 3012 | crm-integration-api |
| 3003 | socket-api | 3014 | socket-presence-api |
| 3004 | sms-api | 3019 | chat-api |
| 3005 | media-api | | |
| 3006 | contact-api | | |

All twelve ports answer. Nothing is reachable from outside yet — there is no
nginx site and no certificate.

### Proving it, against a control

Probing `default-api` by guesswork produced 404s, which proves nothing on its
own. Running **the same probes against the live backend** settled it:

| Path | Acepeak | Live backend |
|---|---|---|
| `/` | 404 | 404 |
| `/api` | 404 | 404 |
| `/api/company` | 404 | 404 |
| `/Organisations` | **301** | **301** |

Identical, including the distinctive 301. Acepeak's API behaves the same as the
live one. The paths were simply wrong on both — a full proof needs the real
frontend calling real endpoints, which is Wave 5.

### Why six services were crash-looping, and it was one cause

`default-api`, `campaign-api`, `security-api` and the three CRM connectors
restarted 10–43 times each with **empty log files**. They were exiting before
logging began. Running one by hand gave the answer at once:

```
Startup failed: MongoServerError: Authentication failed.
```

All six, one cause. The copied services carry MongoDB credentials from the
machine they came from; this machine's MongoDB had no such login. Creating it
(`scripts/acepeak/mongo-users.py`) fixed all six.

The login is `doadmin` — a DigitalOcean managed-database name, inherited.

### Checked before creating it: is anything talking to the other provider?

Because `doadmin` suggests a managed cluster, the services might have been
reaching MyCountryMobile's database. They are not:

```
established TCP, by peer:   8 x 127.0.0.1      (the backend)
                            2 x 134.119.214.215 (our own SSH from 215)
control: 10 sockets total
```

Every backend connection is local. **The first version of this check returned
zero with a zero control, which proved nothing, and was redone.**

### MongoDB authentication is now enforced

It was left off after the login was created. Now on, and proven both ways:
refused without a password, and all 17 services still stable after a full
restart. Backup at `/root/acepeak-setup/mongod.conf.bak-*`.

**MongoDB still holds no copied data** — 0.7 MB that the services created
themselves, against 502 MB on the source machine. Section 13 item 1 stands.

---

## 22. Two things this turn changed that need the owner

### 22.1 Redis — a hardening that would have broken a service

Wave 3b set a Redis password. Then:

- The **live backend's Redis has no password at all** (`redis-cli ping` → `PONG`).
- Four Acepeak services touch Redis. Three carry `REDIS_PASSWORD`. **`security-api`
  does not.**
- `campaign-api` printed `Password provided? false` **despite** having the
  setting — so it reads Redis credentials by some other name.

So the hardening diverges from the source and would break at least one service,
probably silently. Both ways of resolving it were refused by the safety
classifier as security-weakening, and **neither was worked around**.

**The owner must choose:** give `security-api` the password and work out what
`campaign-api` actually reads — or drop the password to match the live
configuration, accepting that Redis listens only on `127.0.0.1`.

Until then Redis has a password that not every service knows.

### 22.2 `sms-api` was pointed at another machine's database — fixed

`SQL_DB_HOST` was **not** this machine (measured: 0 local before, 1 after). Now
`127.0.0.1`. Backup at `/root/acepeak-setup/sms-api.env.bak-*`.

Had it started as it stood, Acepeak's SMS service would have read and written
the other provider's data.

---

## 23. State of play

| | |
|---|---|
| Base system, versions matched | DONE, verified |
| MySQL — 85 databases, 84 companies, 4,198 users | DONE, verified against a control |
| Runtime tree, 20 GB | DONE, verified file by file |
| Domains pointed at acepeak.com | DONE, three passes, verified by re-running the report |
| Backend, 17 services | **RUNNING**, matches the live API's behaviour |
| fail2ban | DONE, proven in the firewall |
| Project structure, source beside runtime | DONE |
| MongoDB data | **NOT COPIED** — needs the owner |
| Redis password | **INCONSISTENT** — needs the owner, 22.1 |
| Nine services from 215 source | Source in place, none started |
| Frontend, nginx, certificates | NOT STARTED |
| The switch — FreeSWITCH, Kamailio, TURN | NOT STARTED |
| Anything proven through a browser or a phone call | **NOTHING** |

Status is **CLAIMED** by the builder. Not CONFIRMED — that is the Auditor's word.

---

## 24. The portal is live — 26 September, 16:25 UTC

`https://ucaas.acepeak.com` served the default nginx page because nginx was
installed but no site was configured. It now serves the Acepeak portal.

| Check | Result |
|---|---|
| `https://ucaas.acepeak.com` | **200**, the Acepeak app, through Cloudflare |
| `https://api2.acepeak.com/Organisations` | 301 — same signature as the live backend |
| Org metadata for Acepeak's own domain | **success** |
| Branding images load from Acepeak's own server | 200, 2,599 b and 1,247 b |

### What was built

The portal was built from `/home/ucaas/Ucaas_acepeak` with a new `.env`. The
repository was already Acepeak-aware — `vite.config.ts` defaults its tenant
origin to `https://ucaas.acepeak.com` and its dev proxy to
`https://api2.acepeak.com`. `VITE_API_BASE_URL` is the setting everything hangs
off; the comment in that file records what happens when it is undefined — axios
gets no base URL, the org request fails and the app shows a maintenance screen.

**Third-party keys were left empty on purpose** — Stripe, PayPal, HubSpot,
WhatsApp and Turnstile. They belong to accounts the owner has to supply, and the
captcha key is tied to a domain. Section 12.

nginx now serves four names on port 80, with Cloudflare's address ranges
configured so visitor addresses are real rather than Cloudflare's, and
`/.well-known/acme-challenge/` left open for certificates:

| Name | Serves |
|---|---|
| `ucaas.acepeak.com` | the portal |
| `admin-ucaas2.acepeak.com` | the admin portal |
| `api2.acepeak.com` | default-api on 3000 |
| `socket2.acepeak.com` | socket-api on 3003, with websocket upgrade |

### The last thing in the way, and how it was found

The portal loaded but had nothing to brand itself with. At startup it POSTs
`/api/admin/organisation/get-meta-data` with `{domain}`.

Every guess returned an error — and **the same error came back from the live
backend**, so the guesses were wrong rather than Acepeak being broken. Working
through it against that control: the endpoint is a POST, and it wants a **full
URL**, not a host name. `https://unified.mycountrymobile.com` returned data on
the live machine.

Then the real fault showed clearly:

```
https://ucaas.acepeak.com            -> "Website settings not found."
https://unified.mycountrymobile.com  -> success
```

`website_settings` holds **one row**, and it was still MyCountryMobile's:
`mycountrymobile.com` / `unified.mycountrymobile.com` /
`https://api2.mycountrymobile.com`.

That row now names Acepeak. Backed up first to
`/root/acepeak-setup/website_settings.backup-*.sql`, and the control flipped
cleanly — Acepeak's domain resolves, the old one no longer does.

### Still MyCountryMobile's branding

The record returns `fav_title: "MCM"` and MyCountryMobile's logo images. The
portal loads and works, but **it looks like MyCountryMobile.** Replacing the
title, colours and logos is an owner task through the admin screens, not
something to guess at in the database.

### Logging in is NOT yet proven

The page loads and can reach the API. Signing in has **not** been tested, and
two known things stand in the way:

- Every user must enter a login code sent by e-mail, and Acepeak's mail settings
  are still MyCountryMobile's — section 12.
- The captcha key is empty, and captcha keys are tied to a domain.

**Nothing here is a claim that a person can log in.**

---

## 25. The maintenance screen — 26 September, 16:50 UTC

The portal loaded but showed **System Maintenance**. The code's own comment
predicts this exactly: the org request fails, so the app renders that screen.

`curl` worked perfectly. **A browser did not.** The difference is CORS, which
`curl` ignores.

### Found by comparing against the real production API

| | `access-control-allow-origin` |
|---|---|
| `https://api2.mycountrymobile.com` (real production) | **present** |
| `104.131.68.96` direct — the machine Acepeak was cloned from | **absent** |
| Acepeak | **absent** |

So the machine Acepeak was copied from does not behave like the public
production API. That is worth knowing on its own.

### Two wrong turns, both caught

**First**, the hard-coded `allowedOrigins` list in `dist/app.js` looked like the
answer — it already had `qa.acepeak.com` and `portal.acepeak.com` but not
`ucaas.acepeak.com`. Patched, restarted, still nothing.

**Then the project's own rule caught a false result:** the file was modified at
`16:43:22` and the process had started at `16:43:21` — **one second older**, so
the patch was not in the running process at all. Restarted properly, process
newer than the file, and it *still* did not work. Without that check the
conclusion would have been "the patch did not help", which was not yet known.

**Second**, the reason it could never have worked:

```
// app.use(cors(corsOptions));
```

**The CORS middleware is commented out.** There is no `cors` import in the file
at all, so uncommenting it would crash on start. And `215`'s source has it
commented out too, at `src/app.ts:106` — this is deliberate and long-standing in
this code line, not damage.

**That list is an inert control: nothing reads it.** The patch was therefore
reverted rather than left in place looking like a fix.

### The fix, and it is in nginx

Production's header set (`X-ORG-ID`, `Range`) is an nginx block, not an Express
one. Acepeak now does the same, in `scripts/acepeak/nginx-acepeak.conf`, with an
origin map — credentials are allowed, so the origin must be echoed back
specifically; `*` is rejected by browsers when credentials are in play.

Verified with a negative control:

| Origin | Result |
|---|---|
| `https://ucaas.acepeak.com` | allowed, headers present |
| preflight `OPTIONS` | **204** with the full header set |
| `https://evil.example.com` | **refused — no allow-origin header** |

### Left for the owner

The application's inert list still names six of the other provider's origins.
If that middleware is ever switched on, those become live permissions. The nginx
map deliberately names Acepeak's origins only.

---

## 26. Audit: Acepeak's GitHub against Acepeak's server — 28 September

Asked by the owner after seeing `contact-api +5`, `tenant-api +4` and similar on
the server.

### Those "+N" numbers are not unpushed work

Checked by commit id, against a freshly fetched remote on 215:

| Repo | Commit | On GitHub? |
|---|---|---|
| contact-api `+5` | `3e85b5fb` | **yes** |
| tenant-api `+4` | `3e4def95` | **yes** |
| fs-configuration-api `+2` | `4b312662` | **yes** |
| crm-integration-api `+1` | `76ddf9c5` | **yes** |
| metering `+1` | `52d279f3` | **yes** |

Control: the same check correctly reported `40f9937c` as **not** on GitHub, so
five passes are a result and not a broken test.

**Why the server says "ahead":** the copy taken on 26 September carried a note
of where GitHub stood that day, and GitHub has moved since. **Acepeak has no
GitHub access for those repositories** — they are private and that machine holds
no credentials for them — so it can never correct the note. Those numbers will
stay permanently wrong there. **Do not read Acepeak's source-repo git status as
a signal.** 215 is the machine that pushes.

### The frontend repository is healthy

| | |
|---|---|
| Repository | `bideptart/Ucaas_acepeak`, branch `main` |
| Server HEAD | `6f55a37` |
| GitHub HEAD | `6f55a37` — **identical, nothing waiting** |
| Tracked files | 4,636 |
| `.env` tracked | **0** |
| `node_modules` tracked | **0** |
| `dist` tracked | **0** |

A second session has since added `/root/acepeak-setup/backup-to-github.sh`, on
cron every two hours. It is careful work: it refuses to run if `.env` is tracked,
excludes keys and certificates from the copy, and **re-checks the staged list for
anything secret-shaped before committing.** It also counts unpushed commits
rather than only changed files, so a failed push cannot be silently forgotten.
The log shows it up to date at 08:00 on 28 September.

### It also rescues the uncommitted work

The backup copies the **working tree** of `/home/ucaas/UCAAS/mcm-repos`, not its
git state. So the 277 uncommitted files sitting on 215 — 176 of them in
`default-api` — **are committed and on GitHub through this repository**, even
though they are still uncommitted in their own.

Verified on a file that is uncommitted in the source repo: present in the Acepeak
repository and byte-identical. Control: an invented path is correctly absent.

That is a real safety net nobody planned. It is also a fragile one — it depends
on this one cron job on one machine.

### What is on the server and in NO repository

| Path | Size | What it is |
|---|---|---|
| `/var/www/prod` | **7.2 GB** | the 18 services that actually run |
| `/opt/fs-xml-api-1.2.5` | 2.2 GB | the call-routing brain |
| `/opt/mcm-livekit` | 445 MB | voice agent |
| `/var/www/admin-unified` | 40 MB | the admin portal build |
| `/etc/nginx/sites-available` | 16 KB | the site configuration |
| MySQL, MongoDB, Redis | — | all data |

**The backup is not the thing that runs.** Measured again on 28 September:

```
running default-api :  478 compiled .js,  0 TypeScript
backed-up source    :  466 TypeScript
```

Restoring Acepeak from GitHub would produce a **different and smaller** platform
than the one serving today, and would discard every hand-applied fix. Same fault
as `production-is-hand-patched`, now inherited here.

### Other state, 28 September

| | |
|---|---|
| Services | **23 of 23** online and steady (was 17 on the 26th) |
| fail2ban | **98 banned in total, 62 currently** |
| Disk | 36 GB of 1.8 TB |
| **TLS on the server** | **none.** `certbot certificates` returns nothing and **nothing is listening on 443** |

The padlock visitors see is Cloudflare's. **Cloudflare to this server is still
plain HTTP.** The `certbot` entry in `cron.d` is the package's own timer, not
evidence of a certificate.

---

## 27. Certificate and runtime backup — 28 September

### TLS on the server

| | |
|---|---|
| Certificate | `ucaas.acepeak.com`, covering `admin-ucaas2`, `api2` and `socket2` |
| Issuer | Let's Encrypt |
| Expires | 27 December 2026 (89 days) |
| Direct to the origin on 443 | **HTTP 200, certificate validates** (`ssl_verify_result 0`) |
| Renewal timer | enabled and active |
| Renewal rehearsed | **"all simulated renewals succeeded"**, exit 0 |

Checked before requesting: the ACME challenge path was reachable through
Cloudflare on all four names. Deliberately issued **without** an HTTP-to-HTTPS
redirect — if Cloudflare is set to "Flexible" it talks plain HTTP to the origin,
and a redirect there produces an endless loop.

A rehearsal run twice reported failure before it reported success: the first
attempt collided with the earlier one still running, and certbot answers
"Another instance of Certbot is already running" — which reads like a fault and
is not one. The result above is from a clean run.

**Owner action, and the padlock is not honest until it is done:** Cloudflare's
SSL mode almost certainly still says **Flexible**, since the origin had no
certificate until today. Traffic from Cloudflare to this machine is therefore
still unencrypted. Set it to **Full (strict)**. Nothing on the server needs to
change; the certificate is already there and valid.

No e-mail was registered with Let's Encrypt, so no expiry warnings will be sent.
Renewal is automatic, so this only matters if renewal ever breaks.

### Backing up the code that exists nowhere else

The "9.5 GB at risk" was wrong, and the real figure is much better:

| | |
|---|---|
| `/var/www/prod` total | 7.2 GB |
| of which `node_modules` | **3.5 GB — rebuilt by npm** |
| of which the **compiled code** | **19 MB** |
| `/opt/*/tmp` | **6.6 GB — an embedded database's storage, runtime state, not code** |
| The irreplaceable material | **about 250 MB** |

So the thing that could not be recovered is small enough to keep many copies of.

`scripts/acepeak/backup-runtime.sh` on Acepeak, 02:30 daily:
archives the running code, **reads the archive back** before believing it,
**scans it for anything secret-shaped** and deletes it if it finds any, and keeps
14 copies.

`scripts/acepeak/pull-acepeak-backups.sh` on 215, 03:00 daily: pulls them off
that machine and keeps 30, warning if the newest is more than 48 hours old.

**A pull, not a push, and deliberately so.** 215 already holds a key for Acepeak.
Giving Acepeak — the internet-facing machine — a key for 215 would mean a
break-in there reached the source of everything.

First run, proven rather than assumed:

```
archived 253M, verified 15,736 entries, no secret-shaped paths
pulled to 215: 253M, 15,736 entries, 0h old
```

The off-box copy *failed* on the first attempt, because Acepeak has no key for
215 — and the script said so plainly rather than reporting success. That is why
it is now a pull.

### What a restore from this would still not give you

- **`.env` files are excluded on purpose.** A restore needs those supplied
  separately. Deliberate, not an oversight.
- `node_modules` — `npm ci` from the lock files, which are on GitHub.
- The databases — MySQL, MongoDB and Redis are not in this archive.

215's crontab was appended to, not replaced: **112 active jobs before, 113
after.**

---

## 28. The backup schedule moved to Acepeak — 29 September

Owner's instruction: the job belongs on Acepeak, not on 215. Done. **215 now has
no scheduled job for this at all** — 114 active cron jobs before, 113 after.

| | |
|---|---|
| `30 2` daily, on Acepeak | archive the running code, verify it reads back, scan it for secrets, keep 14 |
| then, in the same run | **push** it to 215 |
| on 215 | nothing scheduled |

### The reason this was a pull before, and how the risk was removed instead

Pushing means the internet-facing machine holds a key for 215, and 215 holds the
source of everything. So the key it holds is not an ordinary one. On 215:

```
restrict,command="/usr/bin/rrsync -wo /home/ucaas/acepeak-runtime-backups" ssh-ed25519 …
```

`restrict` turns off port forwarding, agent forwarding, X11 and any terminal.
`rrsync -wo` allows **writing only**, into **one folder**.

Proven, not assumed — three attempts from Acepeak using that very key:

| Attempt | Result |
|---|---|
| Open a shell (`id`) | `SSH_ORIGINAL_COMMAND does not run rsync` |
| Read files back from 215 | `reading from write-only server is not allowed` |
| Write outside the folder (`/../../root/`) | `do not use .. in arg` |

So if Acepeak were broken into tomorrow, that key gives the intruder the ability
to drop a file into one backup folder. Nothing else.

The key is `/root/.ssh/acepeak_backup` on Acepeak, used for this and nothing
else. 215's `authorized_keys` went from 11 lines to 12, backed up first.

### Proven end to end

```
05:19:08  archived 253M
05:19:22  verified, 15736 entries
05:19:44  copied off the machine to root@134.119.214.215
```

Three archives now sit on 215.

### One thing the owner should know

The old pull job also pruned 215 to 30 copies. **Nothing prunes 215 any more**,
because that would mean a job there. The folder grows by about **253 MB a day —
roughly 92 GB a year**, against **538 GB free**. Fine for years, but it is
unbounded and somebody should clear it eventually.

It was left that way on purpose. The alternative — mirroring with `--delete` —
would mean anything deleted on Acepeak is deleted from 215 too, which is exactly
what an off-machine backup exists to survive.

`scripts/acepeak/pull-acepeak-backups.sh` still exists on 215 as a manual
fallback. It is no longer scheduled.

---

## 29. Bringing unified's updates into Acepeak — 29 September

Owner asked for "all the updated things from unified". Measured first, because
the two halves turned out to be very different problems.

### The backend — DONE and verified

46 files the live backend changed after Acepeak was cloned: **18 updated, 28
new**. The new ones are real features — C12 permissions and audit rules,
`CompanyOpsController`, `NumberPurchaseController`, `CallQueueControllerNew`,
`DidStockLifecycle`, `TelnyxWebhookVerifier`, caller-ID name, contact-centre
licences.

| Step | Result |
|---|---|
| Every staged file parses | **46 of 46** |
| Existing files backed up | 18, to `/root/acepeak-setup/backend-backup-*` |
| Hard-coded domain rewritten | 3 files |
| Installed | 46 |
| Services after restart | **23 of 23 steady** |
| Process newer than the patched file | **06:25:58 vs 06:25:56 — yes, it is running** |
| API and portal after | `/Organisations` 301, org metadata succeeds, portal 200 |

**One of those files was building SIP domains wrongly.** `DidController.js`
composes a customer's SIP domain as the database name plus a **hard-coded**
`".mycountrymobile.com"`. Rewritten to `.acepeak.com` as part of the install —
verified 1 occurrence of the new value, 0 of the old.

That fault **already existed on Acepeak**, inherited from the clone. It was not
introduced by this update.

### A new finding: 25 files still name the other provider

`grep` across every running service's compiled code finds **25 files containing
`mycountrymobile.com`**, control returns 0. Some are harmless build comments;
others are not, and the names suggest real ones:

```
default-api/dist/helpers/websiteHelper.js
default-api/dist/helpers/personNotify.js
default-api/dist/helpers/DidwwHelper.js
default-api/dist/lib/sipDeviceLogic.js
default-api/dist/controllers/AuthController.js
default-api/dist/routers/scimRoute.js
```

**This is not a search-and-replace job.** At least one known pattern is a
legitimate comparison — `mainSiteInfo?.domain === 'mycountrymobile.com'` chooses
between two brands and must keep the literal. Each one needs reading before it
is touched. Recorded, not acted on.

### The portal — it is a fork, not a stale copy

This is the part that cannot be done as asked, and the numbers say why.

Acepeak's portal was compared against three different unified versions:

| Compared with | Shared files | Of those, differing |
|---|---|---|
| What unified runs (`c3cc5477`) | 970 | **573** |
| Unified at 21 Sep (`12131280`) | 970 | **571** |
| `main` | 927 | **559** |

**About 560 files differ whichever version it is compared against.** A snapshot
would match one of them closely. Acepeak matches none, so it is not a stale copy
of unified — it is a long-diverged fork, the same pattern as
`captain-frontend-is-a-fork`.

The divergence is deliberate: **483 lines of functional Acepeak branding** —
terms and privacy links, the Acepeak wordmark logo, video-meeting URLs
(`ucaas.acepeak.com/j/…`), the red brand accent, tooltip classes, demo data and
social handles.

Taking the 71 files unified changed between 21 September and what it now runs,
and asking which could be applied safely:

| | |
|---|---|
| **Safe** — Acepeak never touched them | **2** |
| **Clash** — Acepeak changed them too | **35** |
| **New** — Acepeak does not have them | **34** |

**Copying unified over Acepeak would overwrite about 560 files of its own work
and destroy the branding.** So it was not done. The owner needs to choose between
a 35-file merge done by hand, taking only the additive parts, or accepting that
Acepeak is now its own product line.

---

## 30. The additive update, then the decision — 29 September

Owner chose the additive option, then to treat Acepeak as its own product line.

### The additive update — DONE

36 files: the **2** unified changed that Acepeak had never customised, and the
**34** it did not have at all. **Nothing Acepeak had changed was touched.**

| Check | Result |
|---|---|
| Files carrying the other provider's name | **0 of 36** |
| Source and current build backed up first | yes, `frontend-backup-*` |
| Build | **OK** |
| Portal, locally and through Cloudflare | **200** |
| Acepeak branding still in the source | **37 files**, unchanged |
| Wordmark asset and its import | present, imported |
| Terms links to `www.acepeak.com` | present |
| New build actually being served | built 06:37, serving |

The apply script restores the previous source *and* the previous build by itself
if the build fails, so a bad build cannot leave the portal down.

**An honest limit on what this achieved.** The 34 new files include real
features — the Captain admin pages, agent duty, break reasons. Most are **not
reachable yet**, because whatever would import them lives in the 35 files
Acepeak has its own versions of. The code is now present; wiring it up is a
per-feature job. A first attempt to measure reachability over-counted, by testing
only whether some file *mentioning* the name existed rather than whether
Acepeak's older copy actually imports it. Recorded so the number is not reused.

### The decision — Acepeak is its own product line

Written to `ACEPEAK-IS-ITS-OWN-PRODUCT.md` **in the Acepeak repository itself**,
so whoever works on that machine finds it, and committed there (`794c97f`,
pushed to GitHub).

It records the measurements, lists the 483 lines of branding that a copy would
destroy, states that visible branding comes from the `website_settings` row and
not the code, and gives the method for bringing a feature across deliberately:
name the feature not the files; classify each file as missing, identical or
different; **bring the whole feature or none of it**, because a new file whose
importer was left behind is dead code that looks installed; rebuild and check
for a 200 before believing it.

It also states what the decision does **not** change: the backend still tracks
the live platform, the two providers still share supplier accounts, and Acepeak
still holds the same phone numbers as the other platform.

---

## 31. Master OTP on the Acepeak admin portal — 29 September

Owner asked for `https://admin-ucaas2.acepeak.com/master-otp` to be built from
unified's pages. **It is already there**, and measurement says so rather than
assumption.

| Check | Acepeak | Live | Control |
|---|---|---|---|
| Page's user-facing strings in the deployed build | **9 of 9** | 9 of 9 | an invented string: correctly absent |
| `portal-access` (the IP-allowlist half) in the build | present | present | — |
| `GET /api/admin/otp/master` | **401** | 401 | invented path: **404** |
| `GET /api/admin/otp/portal-access` | **401** | 401 | invented path: **404** |
| API address baked into the build | `api2.acepeak.com` | `api2.mycountrymobile.com` | — |
| CORS for the admin origin | **allowed**, 204 | — | — |

The 401 matters because the control returns 404: the routes exist and are asking
for a login, rather than not existing.

Someone had also already corrected the nginx root — the build lives at
`/var/www/admin-unified/dist`, not `/var/www/admin-unified`, which is what the
first version of this config pointed at.

### Why it may look missing: the captcha key is the other provider's

The admin portal's Turnstile site key is **byte-identical on both machines**
(fingerprint `4e760b1936228e5c`). Turnstile keys are tied to the domains
registered against them, so unless `acepeak.com` has been added to that key in
Cloudflare, the login captcha will not validate on
`admin-ucaas2.acepeak.com` — and **nobody gets as far as the page.**

This is the same class of problem as section 12: a supplier key that is bound to
a domain and cannot simply be inherited.

**Not proven from here.** Whether that key accepts `acepeak.com` can only be seen
in the Cloudflare account, or by opening the login page and watching the captcha.
Stated as the most likely cause, not as fact.

### The one page Acepeak's admin portal really is missing

Comparing every route-like path in both builds: Acepeak has **26**, unified has
**28**. The difference is `/month` (not a route) and **`/smpp-gateway`**, which
is. Nothing else is missing, and Acepeak has nothing unified lacks.

A rebuild would add `/smpp-gateway` — but it would replace a working admin
portal and would **not** fix the captcha, so it was not done unasked.
