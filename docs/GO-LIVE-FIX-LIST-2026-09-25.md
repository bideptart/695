# Go-live fix list for the live backend 104.131.68.96

Written 25 Sep 2026 from the audit and the 13:55 UTC re-check. Companion to
`docs/GO-LIVE-READINESS-AUDIT-2026-09-25.html`.

**Status of every item: OPEN.** Nothing in this list has been applied by Claude.
Every item changes the live server, so each one needs **the owner's yes**, is done by
**the owner's developer**, and never runs while another agent is deploying.

**Rules for every item**
- Before: back up every file you touch as `<file>.bak-<what>-<yyyymmdd-hhmm>`.
- After: prove the fix works **and** prove a control still works, both on 96. Write down
  the time and what you saw.
- If a service reads a changed file only at start-up, check that the process start time
  is **newer** than the file.
- A patched JavaScript module must load from a copy of the live tree before any
  `pm2 reload`. See `scripts/module-load-gate.cjs`. On 22 Sep, skipping this took
  default-api down for 70 seconds.
- Undo steps are written in words on purpose. Read them; don't paste them.

Order: A, then B, then C, then D. Inside each group, top to bottom.

---

## A. Stop the damage: data and open doors (P0)

### A1. Switch on call history (cdr-ingest). Unblocks history, reports, dashboard and pricing
- **Wrong now:** there is no job on 96 that reads `/opt/call-recordings/cdr`. 43 call
  files are waiting. Call history is frozen at 24 Sep 20:25.
- **Fix:**
  1. Dry run: `python3 /opt/cdr-ingest.py`. Read what it would write.
  2. Small real run: `python3 /opt/cdr-ingest.py --apply --limit 5`.
  3. Create `cdr-ingest.service` (a oneshot running `/usr/bin/python3 /opt/cdr-ingest.py --apply`)
     and `cdr-ingest.timer` (every 60 seconds, like `usage-meter.timer`). Enable the timer.
- **Prove:** the newest `call_history.start_stamp` across the tenant databases is dated
  today, and one of today's test calls shows up in the web app's call log.
- **Undo:** disable the timer. Rows already written stay, and they are correct data.

### A2. Switch on recording upload, which also handles voicemail and transcripts
- **Wrong now:** there is no job for `/opt/recording-upload.sh`. It also calls
  `voicemail-process.py` and `call-transcribe.py`, so voicemail processing, transcripts
  and AI call summaries have all stopped too.
- **Fix:**
  1. Dry run: `bash /opt/recording-upload.sh`.
  2. Upload one file: `bash /opt/recording-upload.sh --apply --one <call_uuid>`.
  3. Then add a 60-second timer running `bash /opt/recording-upload.sh --apply`.
- **Prove:** a recording from a new test call plays in the web app, and a new voicemail
  appears.
- **Undo:** disable the timer. Files that were not uploaded stay on disk.

### A3. Database backup on 96, and a copy on 215
- **Wrong now:** `/etc/cron.d/mcm-db-backup` (21:30 UTC) is installed but has never
  produced anything: there is no `/home/mysql` and no log. On 215,
  `/usr/local/sbin/mcm-backup-pull.sh` still pulls from `mcm-api-new` (181, dead).
  The last good copy is from 24 Sep 21:30.
- **Fix:**
  1. On 96, run `/usr/local/sbin/mcm-db-backup.sh` once by hand now. Check that it wrote
     today's folder in `/home/mysql`, `/home/mongo` and `/home/redis`.
  2. On 215, back up `mcm-backup-pull.sh`, then change `mcm-api-new` to `mcm-backend-new`
     on line 10 and edit the header comment to match. Run it once by hand.
- **Prove:** `/var/log/mcm-backup-pull.log` on 215 ends in `status=OK` with today's date.
  Then restore one tenant database onto a spare machine and count its rows.
- **Undo:** put the old script back. Nothing on 96 is changed by the pull.

### A4. Close the message bus (NATS) to the internet
- **Wrong now:** `nats-server -p 4222 -m 8222` listens on every address with no password.
  From 215 you can reach port 4222 (it returns the server INFO) and port 8222 `/varz`
  (it returns 200). Every client on 96 connects through `127.0.0.1:4222`.
- **Fix:**
  1. In `/etc/systemd/system/nats.service`, change the start line to use a config file
     containing `listen: 127.0.0.1:4222` and `http: 127.0.0.1:8222`.
  2. Run `systemctl daemon-reload` and restart nats.
  3. Then reload the services that use NATS, one at a time: campaign-api, chat-api,
     socket-api, video-api. After a NATS restart at 12:07 today, campaign-api went
     into a restart loop, so watch each one reconnect.
  4. As a second lock, add iptables DROP rules for 4222 and 8222 from outside.
     Save them to `/etc/iptables/rules.v4`.
- **Prove:** from 215, port 4222 no longer connects and `/varz` gets no answer. On 96,
  chat-api and campaign-api logs show no "NATS connection not initialized".
- **Undo:** put back the old unit file, `daemon-reload`, restart nats.

### A5. Change the login-signing key (JWT_SECRET)
- **Wrong now:** the key in `/var/www/prod/default-api/.env` is identical to the copy
  from 9 Sep (`.env.bak-tls-20260909-115406`), which is from before the 19–20 Sep break-in.
  The 20 Sep rotation was made on 181 only. default-api is the only service on 96
  with `JWT_SECRET` in its `.env`.
- **Fix:**
  1. Make a new key with `openssl rand -hex 48`.
  2. Put it in that `.env` (back the file up first).
  3. Run `pm2 reload default-api --update-env`.
  4. Check whether socket-api or any other service checks tokens with the same key.
     If one does, it must get the new key in the same step.
- **Effect:** everyone is signed out once, including super admins.
- **Prove:** an old token gets 401. A fresh login works in the web app and in the admin
  console, and the phone connects.
- **Undo:** put the old `.env` back and reload. Don't, unless the new key breaks login.

### A6. Close the routes that need no login
Right now each of these answers without a login, from the public internet:

| Route on api2 | Answer at 13:55 | What it does |
|---|---|---|
| `POST /api/user/info/via/email` (PS-1) | 422 from inside the handler | gives out a company's details from an email address |
| `POST /api/admin/organisation/get-meta-data` | 422 | admin route with no login check |
| `GET /api/crm/logs` | **200** | reads CRM logs |
| `GET /api/crm/logs/delete` | not called | deletes CRM logs, and it's a GET |
| `POST /api/crm/create-call-log` | **200** | writes into a company's CRM, using ids taken from the request body |

- **Fast fix:** block these exact paths in nginx on 96 (`location = /api/... { return 404; }`).
  It can be undone in seconds. Before blocking, check that the web app, the Chrome
  extension and the CRM widget don't call them without a login. The board says PS-1
  has zero callers. Check `create-call-log` against the extension source in
  `/home/ucaas/mcm-dialer-extension`.
- **Proper fix:** add `AuthMiddleware` to those routes in default-api
  (`routers/userRoute.js`, `routers/crmRoute.js`, `routers/Admin/*`). Take company and
  user from the login, never from the request body.
- **Prove:** each route gets 401 or 404 with no login. Controls: a logged-in CRM screen
  still loads, and `/api/user/list` still gets 401 with no login.

### A7. Fix the super-admin allowlist
- **Wrong now:** `/etc/nginx/conf.d/00-mcm-xff-allowlist.conf` trusts `X-Forwarded-For`.
  From 215, `admin-unified` with no header gets **403**, but with the header
  `X-Forwarded-For: 134.119.214.215` it gets **200**. The same check guards phpMyAdmin.
- **Fix:** trust only Cloudflare's own address list:
  - `set_real_ip_from` for each Cloudflare range
  - `real_ip_header CF-Connecting-IP`

  Then check `$remote_addr` instead of `$http_x_forwarded_for`. The ready-made Part-2
  package is in `patches/mcm-patches-17sep/master-otp/portal-access`, and its unit
  `mcm-adminunified-allow.path` is currently disabled. Test with `nginx -t` before the reload.
- **Prove:** the fake header now gets 403, and an office IP still gets 200.

### A8. Protect root login
- **Wrong now:** `permitrootlogin yes`, `passwordauthentication yes`, fail2ban not
  installed. There were 2,956 failed password guesses in 24 hours.
  `/root/.ssh/authorized_keys` holds 1 key.
- **Fix:**
  1. Install fail2ban with the sshd jail now. This is safe and changes no logins.
  2. Then find who logs in by password. 317 password logins in 24 hours came from 215,
     so some tool on 215 uses a password. Give that tool and each person a key.
  3. Only then set `PasswordAuthentication no` and `PermitRootLogin prohibit-password`.
     Keep a second session open while you reload sshd.
- **Prove:** a key login works, and a password attempt is refused.

### A9. Freeze the live code into git before any more changes
- **Wrong now:** no service in `/var/www/prod` or `/opt` is a git checkout. default-api
  has 170 `.bak` files, and several people changed 96 today.
- **Fix:** copy `/var/www/prod/*/dist`, `/opt/*.py`, `/opt/*.sh`, `/opt/fs-xml-api-1.2.5`,
  `/etc/freeswitch`, `/etc/kamailio` and `/etc/nginx` into a private repo, byte for byte.
  **Leave out every `.env` and every secret.**
- **Prove:** a fresh clone matches the live file checksums.

---

## B. Finish the move to 96 (P0)

### B1. Usage meter, report mode only (prices calls, charges nobody)
- `usage-meter.timer` exists but is disabled. The script has `MODE = "report"` built in,
  so `--apply` only writes the report ledger and charges no one.
- **Fix:** after A1 works, run `systemctl enable --now usage-meter.timer`.
- **Prove:** new rows in `mycountrymobile_db.usage_meter`, all with `mode=report`.
- **Needs the owner's yes**, even though no money moves.

### B2. Transcript link timer
- `asr-transcript-link.timer` is disabled. Enable it after A2 works.

### B3. Live transcription module
- `module_exists mod_audio_stream` returns false. The module is on the host in
  `/opt/freeswitch-mods/`.
- **Fix:** `docker cp` the `.so` to `/usr/lib/freeswitch/mod/` and `libs/*` to
  `/usr/lib/x86_64-linux-gnu/` inside `mcm-freeswitch`. Then run
  `fs_cli -x "load mod_audio_stream"`.
- **Permanent fix:** mount `/opt/freeswitch-mods` into the container, so a container
  recreate doesn't lose it again.

### B4. Start esl-manager
- Needed by: the progressive and predictive dialler, machine detection, the wallboard,
  listen/whisper/barge, and live transcripts. It's on disk at `/opt/esl-manager`
  (`lib/index.js`) and not running.
- **Fix:**
  1. Check that `.env` `ESLHOST` / `ESLPORT` point at this box's FreeSWITCH
     (`127.0.0.1:8021`) and that NATS is local.
  2. Start it: `pm2 start /opt/esl-manager/lib/index.js --name esl-manager`, then `pm2 save`.
- **Before announcing listen/whisper:** the monitor access guard must be on (C4).
  Otherwise anyone could listen in.
- **Prove:** one progressive campaign call to a test number, and one supervised listen.

### B5. Start the menu-setup service on :9012
- `callcenter-config-shim` sends to `http://localhost:9012`, and nothing listens there.
- **Fix:** start `/opt/fs-configuration-manager/fs-configuration-manager` (a static binary
  with its own `.env`) under pm2 or a systemd unit.
- **Prove:** `curl localhost:9012` answers, and a test IVR plays its menu.

### B6. DIDWW (number supplier)
- DIDWW refuses 96's API key: 403 at 12:45, 401 at 13:55.
- **Fix:** in the DIDWW portal, allow 104.131.68.96 and check the key, or issue a new
  one. Then check where the inbound trunk sends calls and SMS: it must be 96 only.
- **Prove:** a read-only `GET /v3/countries` returns 200. A real call from an outside
  mobile phone to a company number rings on 96.

### B7. AI phone calls (LiveKit)
- The router sends AI numbers to `127.0.0.1:6060`, and nothing listens there.
  `/opt/mcm-livekit/deploy/docker-compose.yml` is not started.
- **Fix:** start it with `docker compose up -d`. Point the agent (pm2 `livekit-agent-104`
  on 215) at 96 instead of 181. Allow only 96 itself to reach 6060.
- **Prove:** one real call to the AI number is answered by the AI. ai2 no longer
  answers 502.

### B8. Video meetings
- `meet2` now points at 96 only, but 96 has no video server (it answers 404).
- **Fix:** install Jitsi on 96, or point `meet2` at a machine that has one. Then install
  the meeting recorder (`/var/www/prod/recorder-portal` is empty).
- **Prove:** two people join one meeting from the public website.

### B9. Status page
- `status.mycountrymobile.com` returns 502. The app `/opt/status-monitor` is present
  but not running.
- **Fix:** `pm2 start /opt/status-monitor/server.js --name status-monitor`, then check
  that `/etc/nginx/conf.d/status-monitor.conf` points at port 4610.

### B10. Email backup setting
- notification-api `.env` has no `EMAIL_PROVIDER` and an empty `SENDGRID_SECRET`.
  Login codes work only because the key is read from the database.
- **Fix:** add `EMAIL_PROVIDER=SENDGRID` and the key, then
  `pm2 reload notification-api --update-env`.

### B11. Robot check on sign-up
- `CAPTCHA_SIGNUP=on` is now in default-api's `.env`. It was not there at 12:50.
- **Check:** the default-api process start time must be newer than the `.env` change.
  If it isn't, reload default-api. Then confirm one real sign-up asks for the robot check.

---

## C. Put 181's fixes back on 96 (P0)

First, the owner decides: **96's code or 181's code is the real line.** Everything in
this group assumes 96 stays, with 181's fixes re-cut for it.

- **C1. Stage-1 security package:** D-1 self-escalation, the logout gate, and the
  company-settings read guard. Package: `backend-patches/stage1-security-104-131`
  (commit c677ff28, TESTED on a copy, not deployed).
  - Follow its README section 7 ("Deploy day").
  - Re-check the input checksums first: they matched 96 at 12:50 today, but default-api
    has been changed since.
- **C2. Billing permissions:** add the permission guard to `billingRoute`, `paymentRoute`,
  `cardRoute`, `companyAddonRoute` and `planRoute`. Close the filter hole in
  `BillingController.list()`, which copies `filter[].key` into the query, so
  `company_uuid` could be overwritten. Security should test it with two test companies.
- **C3. Campaign fixes on 96's campaign-api:**
  - the queue-save fix, so queue members accept `display_name` (266 of 268 queues
    carry it). The 181 patcher `backend-patches/campaign-api/apply-queue-member-identity-fields.sh`
    needs re-cutting for 96's bundle.
  - the attempt cap across campaigns
  - `endsLead` / `addsToDnc`
  - the disposition summary routes
  - CM-1 in the queue script
- **C4. Monitor access guard,** before B4's listen/whisper is used.
- **C5. Locations:** change `siteRoute.js` from `mode: "report"` to enforce. Add a
  permission check to `/api/call-queue/save`.
- **C6. Master OTP API:** `GET /api/admin/otp/master` answers 404 on 96. Port
  `MasterOtpSettingService` and its routes.
- **C7.** The location-policy and timeline routes are 404 on 96. Port them, or hide
  those screens.

## D. Launch gaps (P0 / P1)

- **P0. Emergency calling (911/112).** Its own package, its own audit, and a real-call
  proof. Never a side effect of other work.
- **P0. Super admin:**
  - separate staff logins with a 2-step code
  - an admin action log
  - "log in as customer" with a reason and a time limit

  platform-api is built on 215 but not installed. Re-check its hook points against 96
  before installing.
- **P0.** Suspending a company must stop its calls. Today the router never reads
  `plan_status`.
- **P1.** Invoices and automatic chasing of failed payments: 253 failed payments,
  $5,806.
- **P1.** Fraud protection: block costly destinations, spending caps.
- **P1.** Encrypt CRM tokens, record every AI minute and reply, certbot auto-renew, and
  a least-privilege database user instead of the superuser `mcmuser`.
- **P1.** Rotate the other leaked secrets: PRIVATE_CALL_SECRET (also committed in the
  repo), CRYPTO, DIDWW, Azure, and the 16 SSH keys.
- **P1.** Number porting, address verification, 10DLC campaigns.

## E. Prove each module
One real test per module on the live system, through the real website: a call, an SMS,
a meeting, a sign-up and a campaign. An independent auditor marks each one CONFIRMED.
Screens behind the robot check need a person in a browser.
