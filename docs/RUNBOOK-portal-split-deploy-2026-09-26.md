# Runbook — pbx / campaigns / performance as three isolated sites on 104.194.8.181

Built and verified 26 September 2026. Status: **DEPLOYED and LIVE VERIFIED**
for the three websites. The per-portal *backend* is **OPEN** — see "Not done".

---

## What this is, in one paragraph

Three separate websites now run on `104.194.8.181`, one per Linux user. Each
user owns only its own files and cannot read the other two. All three websites
talk to the **one shared unified backend** at `api2.mycountrymobile.com`, which
runs on a different machine (`104.131.68.96`). Nothing new was installed on the
backend and the backend was not modified.

| Site | Linux user | Files live in | Source + build in |
|---|---|---|---|
| https://pbx.mycountrymobile.com | `pbx` | `/var/www/pbx/dist` | `/home/pbx/src` |
| https://campaigns.mycountrymobile.com | `campaigns` | `/var/www/campaigns/dist` | `/home/campaigns/src` |
| https://performance.mycountrymobile.com | `performance` | `/var/www/performance/dist` | `/home/performance/src` |

---

## The state 181 was found in

`104.194.8.181` was **wiped**. Fresh Ubuntu 24.04.4, hostname `ubuntu`, booted
that morning, all three SSH host keys changed, no nginx, no node, no pm2, no
Docker, no `/var/www`, 2.7 GB used of 931 GB. The old 181 — FreeSWITCH,
Kamailio, 87 tenant databases, every API — is **gone from this box**. The three
portal hostnames were returning Cloudflare **521** because nothing was listening.

This matches `695-server-rebuild-26sep`: 181 was already known wiped, and the
live backend had already moved to `104.131.68.96`.

---

## How a portal is rebuilt and republished

Each user does this **without root**, and can only affect its own site:

```bash
ssh root@104.194.8.181
su - pbx          # or campaigns, or performance
./publish.sh      # build, check, publish
./publish.sh --check   # build and check only; the live site is not touched
```

`publish.sh` refuses to publish if the build does not carry
`https://api2.mycountrymobile.com` or does not carry its own scope name. That
check exists because a build made with the wrong settings file silently points
at the QA API and the page then spins forever.

Build settings for each portal live in **that user's own home**, readable by
nobody else:

- `/home/pbx/env/.env.production`          → `VITE_APP_VARIANT=phone-pbx`
- `/home/campaigns/env/.env.production`    → `VITE_APP_VARIANT=campaigns`
- `/home/performance/env/.env.production`  → `VITE_APP_VARIANT=performance`

Those three files are otherwise identical. `vite.config.ts` in each user's
`src/` was changed to read `process.env.PORTAL_ENV_DIR || '/home/<user>/env'`
instead of a shared `/etc` folder.

**Vite bakes these values in at build time.** Changing a `.env.production`
does nothing until the portal is rebuilt and republished.

---

## How the isolation is enforced

- Each home directory is `0700`, owned by its user.
- Each webroot `/var/www/<user>` is `0750`, owned by `<user>:<user>`. The
  `0750` on the **parent** is the gate — another user cannot traverse into it
  whatever the files inside are set to.
- `www-data` (nginx) is a member of all three groups, so the web server can
  read all three sites. That is its job.
- The three users have no `sudo` and were removed from the shared `users` group.
- TLS private keys stay root-only; no portal user can read even its own.

**28 checks were run, each paired with a positive control**, and all passed:
every user can read and write its own files, no user can read, list or write
another's, no user can escalate, and nginx can still read all three.

Re-run it any time:

```bash
bash /root/isolation-test.sh     # copy of the script used on 26 Sep
```

---

## nginx

Config per site in `/etc/nginx/sites-available/<user>.conf`:

- port 80 keeps `/.well-known/acme-challenge/` open — **this is how the
  certificate renews** — and redirects everything else to HTTPS;
- port 443 serves `/var/www/<user>/dist` with single-page-app fallback
  (`try_files $uri $uri/ /index.html`), long cache on hashed assets,
  `no-store` on `index.html`;
- `/etc/nginx/conf.d/00-cloudflare-realip.conf` restores the true visitor IP
  from `CF-Connecting-IP`, so access logs are not all Cloudflare.

`/etc/nginx/sites-available/000-default-deny.conf` returns **444** (connection
closed) for any hostname nginx does not recognise. Without it the
alphabetically-first vhost — campaigns — answered for the bare server IP and
for every other hostname. This was found and fixed on 26 Sep.

Certificates: one Let's Encrypt cert per hostname, expiring **25 Dec 2026**,
`certbot.timer` enabled and active, `certbot renew --dry-run` succeeded for all
three **after** the default-deny block was added.

---

## Evidence, 26 September 2026 — all from host 104.194.8.181 unless stated

| Check | Result |
|---|---|
| `https://pbx / campaigns / performance` | HTTP **200**, three **different** bundle hashes |
| Deep route `/login` on each | HTTP 200 (SPA fallback works) |
| Control: `/assets/nope.js` | HTTP 404 (no blanket catch-all) |
| Live `app-variant-*.js` per site | inlines `phone-pbx` / `campaigns` / `performance` |
| Control: pbx serving the campaigns chunk | HTTP **404** — correct |
| `http://` on each name | 301 to `https://` |
| Bare origin IP, and unknown Host | refused (no response) |
| TLS subject per name | `CN = <name>.mycountrymobile.com`, valid to 25 Dec 2026 |
| `certbot renew --dry-run` | all three simulated renewals succeeded |
| Cross-user isolation | 28 checks, 28 passed, each with a control |
| Each user ran its own `publish.sh` | all three exit 0, published without root |
| API CORS from each portal origin (on api2) | preflight 204, origin reflected |
| Control: `evil.example.com` origin | **no** allow-origin header returned |
| Org-by-domain lookup for each name (on api2) | HTTP 200, real settings returned |
| Control: unregistered domain | HTTP 422 "Website settings not found" |

---

## Not done — needs an owner decision

1. **No per-portal backend.** All three share `api2.mycountrymobile.com`. A
   separate backend per user was **not** built, because: the live backend code
   is on `104.131.68.96` and cannot be rebuilt from 215's source (58 compiled
   modules exist only on the live box — see `default-api-cannot-be-rebuilt` and
   `production-is-hand-patched`); and three backends against one database would
   give no extra separation while risking double-counted calls and billing.
2. **Passwords were set for the three users on 26 Sep** at the owner's
   request — 20 random alphanumeric characters each, delivered to the owner
   directly and **deliberately not recorded in this repository**. `passwd -S`
   reports `P` (usable password) for all three.
   **The logins themselves were NOT tested** — the attempt to SSH in as each
   user was blocked by the auto-mode classifier (`[Unauthorized Persistence]`),
   so "the password is set" is proven but "the user can log in" is not.
   Someone must confirm that by hand.
   Note this adds three password-reachable shell accounts to a box that has
   **no firewall and no fail2ban**, with `PasswordAuthentication yes` and
   `PermitRootLogin yes` already in effect. See item 3.
3. **`fail2ban` installed 26 Sep — DONE.** Config
   `/etc/fail2ban/jail.local`, backed up to
   `deploy/181-portal-split-20260926/fail2ban-jail.local`. Five wrong SSH
   passwords in 10 minutes = 1 hour ban, doubling on repeat up to a week.
   `134.119.214.215` (this build box) and localhost are exempt. Enabled at
   boot. **It banned three attacking IPs within seconds of starting**, and the
   journal showed **220 failed SSH auth attempts in the preceding 3 hours** —
   the box was being brute-forced. Verified by real `iptables -S f2b-sshd`
   REJECT rules, not just by the service being "active".

   Unban an address that got caught by mistake:
   `fail2ban-client set sshd unbanip <IP>`

   **Still open:** `ufw` is inactive, so 22/80/443 remain open to the world,
   and sshd still has `PermitRootLogin yes` + `PasswordAuthentication yes`.
   Limiting 80/443 to Cloudflare ranges and moving root to key-only are the
   remaining hardening steps.

4. **Page title still says `Acepeak`** in `index.html` before the app loads.
   The app replaces it with the organisation's `fav_title` ("MCM") once the
   settings call returns, so it flashes only briefly.
5. **Source on 215 is the master copy.** `/home/ucaas/portal-sync/{phone-pbx,
   campaigns-portal,performance-portal}` at commits `cc3ff7c`, `649ede2`,
   `e36382c`. The copies in each user's home on 181 are derived from those.
   A change made only on 181 will be lost the next time source is pushed.

---

## Rollback

Nothing was removed, so rollback means taking the three sites down again:

```bash
rm -f /etc/nginx/sites-enabled/{pbx,campaigns,performance}.conf
nginx -t && systemctl reload nginx
```

The files, users and certificates stay in place. To undo completely, also
`userdel -r pbx campaigns performance` and `rm -rf /var/www/{pbx,campaigns,performance}`.

---

# Addendum, 26 September 2026 — pbx read-only view of the live switch

The owner asked that the `pbx` person be able to **view the FreeSWITCH and
Kamailio setup** on the live backend `104.131.68.96`, read-only, tied to the
same `pbx` identity.

## What exists now

- `pbx@181` has an SSH key at `/home/pbx/.ssh/id_ed25519` (readable only by
  `pbx`). No other account on 181 can use it.
- `pbx@96` is a **UID 5001** account, **password locked**, key-only. Its
  `authorized_keys` line is
  `from="104.194.8.181",restrict,pty …` — so the key works **only from 181**,
  with no port, agent or X11 forwarding.
- **No permission on the live box was changed to make this work.**
  `/etc/kamailio` (33 files) and `/etc/freeswitch` (1,536 files) were already
  world-readable, so the account simply reads what was already readable.
- `/home/pbx/README.txt` on 96 tells whoever logs in what they may look at.

To use it: `ssh root@104.194.8.181` → `su - pbx` → `ssh pbx@104.131.68.96`.

### Proved, 26 Sep

| Check | Result |
|---|---|
| `pbx@181` → `pbx@96` login | works; lands as `pbx` on `Unified-Backend` |
| Kamailio config visible | yes |
| FreeSWITCH config visible | 1,536 files |
| Write to `/etc/kamailio/kamailio.cfg` | **denied** |
| Write to `/etc/kamailio`, `/etc/freeswitch` | **denied** |
| Read any of the 17 `.env` files | **0 of 17** |
| `sudo` | **denied** |
| Password login | **denied** (locked) |
| Control: same login attempted from 215 | **Permission denied** — the `from=` clause holds |
| Kamailio / FreeSWITCH after the work | `active` / `Up (healthy)`, never restarted |

## Incident during this work — read before creating any account on 96

**The first attempt created `pbx` with the default next UID, 1001. UID 1001 on
96 already owned about 26,400 production files with no matching account** —
1,608 under `/etc/freeswitch`, 35 under `/etc/kamailio`, 6,140 under
`/var/www/prod` (including `.env` secrets) and 18,655 under `/opt`. Creating
the user therefore handed it **ownership**, i.e. write access, over all of them
— the exact opposite of read-only.

It was caught immediately by the "can pbx WRITE this?" check built into the
setup script, and rolled back the same minute: ACLs removed, `/home/pbx`
deleted, `userdel pbx` **without** `-r` or `--remove-all-files`. Verified
afterwards that file counts were unchanged (1,536 FreeSWITCH files, 17 `.env`
files), that ownership reverted to the unnamed UID, and that Kamailio's uptime
was continuous — nothing was deleted and the phone system never restarted.

**The cause is still present.** 96 was restored from a backup that carried
UIDs with no matching accounts, so:

> **Never create an account on 96 without an explicit `--uid` that you have
> first proved owns nothing:** `find /etc /opt /var/www -uid <N> | wc -l`
> must return 0. The next person who runs a plain `adduser` there will inherit
> those ~26,400 files exactly as this did.

Fixing the orphaned ownership properly is a separate job and needs the owner.

## Two pre-existing findings on 96 (not caused by this work)

1. **~26,400 production files are owned by a user that does not exist** — the
   landmine described above.
2. **2 of the 17 `.env` files were world-readable** (mode 644):
   `odoo-connector/.env` and `composio-connector/.env`. Any logged-in account
   could read them. Rather than change a live file's mode, `pbx` was denied
   specifically with `setfacl -m u:pbx:--- <file>`; the mode, the owner and
   every service's access are untouched. **The underlying exposure remains**
   and should be fixed properly.

## Rollback

```bash
ssh root@104.131.68.96 'userdel -r pbx'        # safe: UID 5001 owns only its home
ssh root@104.194.8.181 'rm -rf /home/pbx/.ssh'
```
