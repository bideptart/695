# Part 2 — Backup, redundancy and disaster recovery

**Team profile:** Infrastructure / SRE, 2 people
**Starts:** Day 1. **Must be finished:** Day 7 (restore rehearsal).
**This part gates launch sign-off.** The owner should not launch without it.

Read `docs/PLATFORM-MAP.md`, `docs/RECOVERY-PLAN-181.md` and
`docs/BACKUP-AND-RECOVERY.md` first. The nine ground rules in section 6 of
`docs/LAUNCH-PLAN-2026-10-01.md` apply to every item.

---

## The goal in one sentence

If server 181 is lost at 3am on 2 October, we can rebuild the platform on a new
machine from things stored somewhere else, and we know how long it takes because
we have already done it once.

---

## What exists today — measured, not assumed

**Everything runs on one machine.** `104.194.8.181`, hostname `reliablesite`.
On that single box:

- All 15 backend APIs, in `/var/www/prod/`
- **FreeSWITCH**, in Docker as `mcm-freeswitch`
- **Kamailio**, native package, the public SIP edge on `0.0.0.0:5060/5061`.
  FreeSWITCH itself listens only on `127.0.0.1`. **A rebuild that restores
  FreeSWITCH without Kamailio produces a switch no phone can reach.** This was
  proven with six separate checks, each with a control.
- **MySQL 8.4.11** on `127.0.0.1:3306` — 2.5 GB, **87 databases, one per tenant,
  82 tenants**
- **MongoDB 8.0.30** on `127.0.0.1:27017` — 557 MB. The contact-centre queue
  structure lives here, not in MySQL
- Postgres and Redis
- Recordings in `/opt/call-recordings`, uploaded to Wasabi by
  `/opt/recording-upload.sh` on a 60-second timer

Proven by reading the **running** `default-api` process's own established
connections, not a config file. Control: 1,216 established connections on the
box and **not one** database connection leaves it. There is no managed or
external database anywhere.

**Disk is not a problem:** 935 GB total, 826 GB free (8% used), inodes 1%.

**What is missing:**

| Problem | Evidence |
|---|---|
| **There is no database backup of any kind.** `crontab -l` → nothing. 15 systemd timers, **zero** backup jobs. Control: 2 units match "recording", so the search works. | Board P0-12 |
| **The switch configuration is not in git at all.** If 181 is lost, the dialplan, Kamailio config and FreeSWITCH config are lost with it. | `docs/FOR-THE-DEVELOPERS.md` §4 |
| **The Wasabi credentials live only on the box they protect against.** `media-api/.env` on 181 holds the keys to the recordings object store — the only off-box copy of anything. Lose 181 and you lose access to the backups you do have. | Board P0-13 |
| **181 has never been seen to start from cold.** It has not rebooted since 5 September — five days *before* the migration that installed this stack. Nobody knows whether it comes back up. | Board P0-11 |
| **No tenant database tracks its migrations.** `SequelizeMeta` exists in **0 of 83** databases. Control: `call_history` exists in **83**. The drift is already measurable: `company_settings` in 82, `coaching_teams` in 50, `screen_recordings` in 42, `report_schedules` in 25, `voicemail_actions` in 23. | Board PS-4 |
| A retired machine (`142.93.121.121`) has held an **established root SSH session into 181 for five days**, `root@notty`, started 14 Sep 11:47. Control: 3 established sessions total, the other 2 from 215. | Board Q-5 |

P0-11, P0-12 and P0-13 were marked **WONTFIX by the owner** while this was a
staging platform with no real customers. **Launching reverses that decision.**
Confirm this with the owner on Day 1 before starting — it is the one thing in
this brief that is a judgement call, not a task.

---

## Items to build

| ID | What is wrong today | What to build | Where | Data / shape | The test that proves it |
|---|---|---|---|---|---|
| **B1** | No database backup exists | Nightly dump of **all 87 MySQL databases** and MongoDB, compressed, encrypted, shipped **off 181** — to Wasabi in a different bucket, or another provider. 14-day retention | 181, new systemd timer | `mysql-YYYYMMDD.sql.gz.enc`, `mongo-YYYYMMDD.tar.gz.enc` | `systemctl list-timers` shows it. Control: it currently shows **zero** backup units. After one night, the file exists off-box and its size is non-trivial. |
| **B2** | Backup credentials live on the machine being backed up | The off-box backup target uses **separate credentials** from `media-api/.env`, stored with the owner outside both servers, and **write-only** if the provider supports it | 181, owner's password store | — | Reading `media-api/.env` does **not** give access to the backup bucket. Proven by attempting it with those keys and getting refused. |
| **B3** | A backup nobody has restored is not a backup | **Restore rehearsal on Day 7.** On a scratch machine or a scratch MySQL instance, restore one tenant database from the previous night's dump and read a known row back. Time it. Write the timing down | — | — | A named row from a named tenant database, read back from the restored copy, matching the original. Control: a row deliberately changed after the dump is **absent** from the restore. |
| **B4** | The switch config is not in version control | Put FreeSWITCH config, Kamailio config, the dialplan templates and the systemd units into a git repository with a remote. `fs-configuration-api` on 215 holds the templates — `templates/callcenter.conf.xml` and `ivr.conf.xml` | 215 and 181 | a new repo, or a directory in an existing one | A fresh clone contains every file that differs from the vendor default. Control: `diff -r` between the clone and the live config directory reports only files deliberately excluded, and the exclusion list is written down. |
| **B5** | Nobody knows if 181 restarts | **Plan and schedule a controlled reboot of 181 with the owner** before launch. Record what fails to come back and fix it. If the owner refuses, write down that this risk is accepted and unmeasured | 181 | — | After reboot: FreeSWITCH container up, Kamailio answering (`kamcmd core.uptime`), all 15 APIs responding, a real test call completes. |
| **B6** | 87 databases have silently drifted apart | A schema-version table in every tenant database and a migration runner that records what it applied. **Do not build migrations for data that will be discarded** — build the mechanism, then a single baseline migration | `default-api` on 215 | `SequelizeMeta` or equivalent, one row per applied migration | `SequelizeMeta` present in **83 of 83**. Control: the same query today returns 0. Then a trivial no-op migration applies to all 83 and records itself once. |
| **B7** | One machine is a single point of failure | **Do not attempt real high availability in ten days.** Instead: document the rebuild. A written runbook that takes a bare server to a working platform, naming every package, container, config file and secret, in order. Kamailio is in that list or the rebuild is useless | `docs/RECOVERY-PLAN-181.md` | — | Someone who has never seen this platform can follow it without asking a question. Test that by having a person from **another team** read it and list what they could not do. |
| **B8** | Nothing tells you the platform is down | Basic monitoring and alerting — **five alerts only**, and the monitoring **must not run on 181**. See the section below, which the owner asked for and which settles who receives what | **An external service, off-box** | — | Stop one API deliberately on a scratch port and confirm an alert arrives **on a phone**. Control: with everything healthy, no alert fires for an hour. |
| **B9** | A retired machine holds root into production | **Ask the developer first** — it may be their own tooling, and cutting a live tunnel breaks whatever depends on it. If unclaimed, close it and firewall 181's SSH to known sources | 181 | — | `ss`/`who` shows the session gone, and the thing it was serving still works. Control: record the 3 established sessions before, 2 after. |

---

## Who receives the alerts, and how — answering the owner's question

The owner asked for a recommendation. This is it.

### The rule that decides everything else: the monitor cannot live on the box it watches

**If monitoring runs on 181 and 181 dies, the monitoring dies with it and nobody
is told.** That is the exact failure it exists to prevent. Use an external
service — several cost a few dollars a month and at this size a free tier is
usually enough. **Do not build this yourself.** It is the one part of the
platform where buying is obviously right: you need it working on the day 181 is
not.

### Five alerts, and only five

More alerts do not mean more safety. They mean people stop reading them.

| # | Alert | How it is checked | Wakes someone up? |
|---|---|---|---|
| 1 | **The public SIP port is not answering** | check on 5060 **from outside** | **Yes** — customers cannot make calls |
| 2 | **The API is not returning 200** | HTTP check on `api2.mycountrymobile.com` **from outside** | **Yes** |
| 3 | **The website is not loading** | HTTP check on `unified.mycountrymobile.com` | **Yes** |
| 4 | **Last night's backup did not run** | a heartbeat — the backup job pings a URL when it finishes; no ping by 06:00 raises it | **No** — email, morning |
| 5 | **Disk above 80%, or MySQL not answering** | from the box, reported outward | **No** — email, morning |

Alerts 1, 2 and 3 are checked **from outside**, which is what makes them honest:
they test what a customer experiences, not what the server believes about itself.

### Who gets them

**Two people, never one.** One person is a single point of failure in exactly
the same way one server is.

| | Who | Gets |
|---|---|---|
| **Primary** | **The owner's developer** — the only person who performs deploys and has root | Alerts 1–3 as a **phone call or SMS**, day or night. Alerts 4–5 by email |
| **Secondary** | **The owner** | Alerts 1–3 by SMS **only if the primary has not acknowledged within 15 minutes**. Alerts 4–5 by email, every day |

**For the first two weeks that is the whole rota.** Do not build a shift pattern
for a platform with a handful of customers — the developer is primary, the owner
is the escalation, and the volume will be near zero. Revisit it when there are
enough customers that being woken twice in a week becomes likely.

### One page per alert, written before launch

For each of the five: what it means in plain English, the first three things to
check, and who to call if those three do not fix it. **Write them while calm.**
Nobody composes a good diagnosis at 3am.

### What "acknowledged" must mean

A person pressing a button in the alerting tool — not an alert going quiet by
itself. **An alert that resolves on its own is the most dangerous kind:** it
looks like the problem went away, when often it means the check stopped running.

---

## Must land by Day 7

B1, B2, B3, B4, B8. A launch without a tested restore is a launch with no
safety net at all.

## Nice to have by Day 9

B5, B6, B7, B9. B9 needs the owner to ask their developer, so it may move fast
or not at all.

---

## What this team must NOT do

- **Do not delete anything to prove a point.** A destructive proof is permitted
  only against a disposable account named in advance, with the owner's
  agreement, cleaned up afterwards. If in doubt, prove it from a read and say
  what a destructive proof would have added.
- Do not touch `142.93.121.121` other than to report on it. It is retired and
  out of scope.
- Do not rebuild the recording upload pipeline. It works: 666 recordings
  uploaded and linked in 14 days, 124 on 18 September alone.
- Do not change application code.

## What I did not verify

I have not logged into 181 for this brief. Every measurement above is quoted
from `docs/PLATFORM-MAP.md` and `docs/PROGRAM-BOARD.md`, which record who ran
each check and when. The oldest of those checks is 18 September — **three days
before this brief** — so re-run anything you are about to depend on, with a
control, before you build on it.
