# Where each service actually runs (17 Sep 2026)

Every patch script in this tree used to default to `mcm-new` (142.93.121.121). That box is
**the PBX deployment** — a separate product, with its own backend and its own scoped developer
access — and it has no part in unified. The unified backend is 104.194.8.181. A unified patch
script that still defaulted to 121 was aimed at the wrong product.

| Host | Alias | What runs there | How this was established |
|---|---|---|---|
| 134.119.214.215 | *this box* | Unified frontend source (`/home/ucaas/mycountrymobile-web`) and the deployed SPA (`/home/mycountrymobile-web/dist`, nginx vhost `unified.mycountrymobile.com`) | Read directly |
| 104.194.8.181 | `mcm-api-new` | **The whole Unified backend and live call switch**: default-api (`/var/www/prod/default-api`), tenant-api on `localhost:3001`, FreeSWITCH, Kamailio, fs-xml-api (`/opt/fs-xml-api-1.2.5`) and related call services. This is what `api2.mycountrymobile.com` fronts | Authenticated service/process/filesystem inspection, 17 Sep 2026 |
| 142.93.121.121 | `mcm-new` | **PBX only.** Separate product, shared code access for the PBX developer. Not a unified target | Owner-stated, 17 Sep 2026; a probe from here shows a static site and `405` on POST, i.e. no unified API |
| 167.99.4.91 | `mcm-switch` (stale alias) | `Ucaas-backend2`: Floatchat Rails/Sidekiq with Redis and PostgreSQL in Docker. **It is not the Unified switch.** | Authenticated service/process/container inspection, 17 Sep 2026 |

## The convention these scripts now follow

* Scripts that deploy **default-api or tenant-api** default to `mcm-api-new`. That is the
  unified backend and the only box they should ever reach.
* FreeSWITCH, Kamailio and fs-xml-api changes for Unified target `104.194.8.181`. Existing
  scripts still intentionally require an explicit host unless their own documentation says
  otherwise. For example:

      MCM_TARGET_HOST=104.194.8.181 bash backend-patches/fs-xml-api/apply-ivr-route.sh

  This is deliberate: explicit targets prevent an old alias from sending a patch to the wrong
  product. The locations of campaign-api, queue-agent-service, person-states and any other
  service not listed in the table above must still be inspected before changing them.

## Live switch verification

`backend-patches/switch-live/` is a read-only mirror of the production switch as copied from
142.93.121.121 on 3 Sep 2026, back when the switch and the unified API shared that box. It has
**not** been edited, because it is a record of what was running, not a thing to deploy. But it
records 121 in places that decide live SIP and audio, and those values were written for a
layout that no longer holds:

* `etc/kamailio/main.cfg` lines 14-16 — `advertise 142.93.121.121` on the UDP/TCP/TLS sockets.
* `etc/freeswitch/autoload_configs/sofia.conf.xml` lines 31/33/85/87 — `rtp-ip` / `ext-rtp-ip`.
* `opt/fs-xml-api-1.2.5/dialplan_service.py:25` — `SERVER_IP = os.environ.get("SERVER_IP", "142.93.121.121")`,
  which lands in the `sip_from_uri` of every outbound bridge (lines 2192, 2553).

The live switch was verified on `104.194.8.181` on 17 Sep 2026. Treat the old mirror only as a
historical snapshot; do not infer current signalling, media or dialplan settings from it. Inspect
the live files on 104 before preparing a change, preserve concurrent production changes, and
store the resulting patch or exact deployed source in this canonical project.
