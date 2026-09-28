# Server config — 104.131.68.96 (the replacement backend)

These files run the platform and existed in **no repository** until 25 September
2026. That is the same gap that turned the loss of server 181 from an outage
into a data loss: the code was backed up, the things that *ran* it were not.

Copies only — the server is authoritative. If you change one here, apply it
there too, and the reverse.

## systemd/

| Unit | What it does |
|---|---|
| `cdr-ingest.service` / `.timer` | Loads FreeSWITCH call records into each tenant's `call_history`, every 60s. **Written from scratch** — the original was never restored, so call history froze on 24 Sep and 49 records piled up unread. |
| `recording-upload.service` / `.timer` | Sweeps recordings whose in-call upload hook failed, every 5 min. Depends on `cdr-ingest` having run, because it resolves the company from the processed record. |
| `nats.service` | The message bus `campaign-api` needs. Bound to `127.0.0.1` — it was briefly listening to the internet with no password. |

`pm2-root.service` was **missing entirely** until 26 September. Nothing started
pm2 at boot, so a reboot of this box would have left all 26 services down until
someone logged in and ran `pm2 resurrect` by hand. Added with
`pm2 startup systemd -u root --hp /root`, then `pm2 save`.

**`pm2 save` after adding or removing any app**, or the change is lost at the
next boot. `pm2 save` alone is not persistence — it only writes
`/root/.pm2/dump.pm2`, which helps only because this unit calls `pm2 resurrect`.
Not yet proven by a real reboot.

`usage-meter.timer` is deliberately **left disabled**. Its unit runs the meter
with `--apply`, which moves real money; the owner said no on 25 Sep.

## nginx/

- `00-cloudflare-realip.conf` — makes `$remote_addr` the visitor address
  Cloudflare verified. **Required** by the admin allowlist: without it
  `$remote_addr` is Cloudflare and the `geo` list matches nobody, locking
  everyone out.
- `iptables-rules.v4` — chain `MCM_CF443` restricts `:443` to Cloudflare's
  ranges, so nobody can bypass the proxy and forge a header. **Port 80 stays
  open**: it only redirects, and certificate renewal needs it for DNS-only
  names like `sip2`.

The admin IP allowlist itself is not here — it holds customer addresses and is
managed from the admin portal (Security → Master OTP → Admin portal access),
which writes `/var/lib/mcm-admin-access/desired.json`.

## sbin/mcm-db-backup.sh

Nightly at 21:30 UTC. Two faults fixed on 25 Sep, both of which made it useless:

1. It read the Mongo address with a pattern matching `mongodb://` from a file
   holding `mongodb+srv://`, so the variable came back empty and **Mongo was
   never dumped** — and the address it aimed at was a retired managed cluster,
   not the local database the services use.
2. Everything went to `/home` on the **same disk as the databases**. It now
   copies offsite to server 215 over a dedicated key.

Proven by restoring, not by existing: companies 84=84, users 4198=4198,
tables 97=97, and one Mongo collection 50=50.

## opt/call-manager-api-run.sh

The binary reads real environment variables, and its `.env` holds a Go-style
DSN containing `( )` — so `source .env` aborts mid-file, leaving the listen
address unset and the service trying to bind port 80. This wrapper reads the
file line by line instead. Its DSN also still pointed at the retired managed
cluster and was repointed locally.

## opt/status-monitor-run.sh and nginx/status-monitor.conf

`status.mycountrymobile.com`, port 4610. The app is in the backend repository on
`status-monitor/recovered-20260926`; these are the two pieces that live on this
box. Start it through the wrapper: the app reads real environment variables and
loads no `.env`, and pm2 does not load one either, so `node server.js` exits
*"STATUS_MONITOR_PASSWORD is not set"* and pm2 restarts it forever.

## freeswitch/callcenter-queue.lua

One line changed (121): `default_ivr_media_dir` pointed at
`/usr/share/freeswitch/sounds/...`, which is **not mounted into the container**,
so queue callers heard silence and hung up. The files are under
`/etc/freeswitch/sounds/en/us/callie/ivr/8000/` — note the sample-rate folder:
FreeSWITCH does **not** resolve it for absolute paths. Verified by asking
FreeSWITCH itself with `file_exists`, against a control.

A second bug in the same loop is still open: the wait-media re-arm retries the
same file every 3 seconds and errors `Only 1 of the same file per channel`.
