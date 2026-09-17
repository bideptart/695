# Where each service actually runs (17 Sep 2026)

Every patch script in this tree used to default to `mcm-new` (142.93.121.121). That box is
**the PBX deployment** — a separate product, with its own backend and its own scoped developer
access — and it has no part in unified. The unified backend is 104.194.8.181. A unified patch
script that still defaulted to 121 was aimed at the wrong product.

| Host | Alias | What runs there | How this was established |
|---|---|---|---|
| 134.119.214.215 | *this box* | Unified frontend source (`/home/ucaas/mycountrymobile-web`) and the deployed SPA (`/home/mycountrymobile-web/dist`, nginx vhost `unified.mycountrymobile.com`) | Read directly |
| 104.194.8.181 | `mcm-api-new` | **The whole unified backend**: default-api (`/var/www/prod/default-api`) and tenant-api on `localhost:3001`. This is what `api2.mycountrymobile.com` fronts | `POST /api/tenant/coaching-team/list` → `401 Authorization header missing`; AGENTS.md verified 2026-09-16 |
| 142.93.121.121 | `mcm-new` | **PBX only.** Separate product, shared code access for the PBX developer. Not a unified target | Owner-stated, 17 Sep 2026; a probe from here shows a static site and `405` on POST, i.e. no unified API |
| 167.99.4.91 | `mcm-switch` | FreeSWITCH / Kamailio / fs-xml-api tier | ssh config |

## The convention these scripts now follow

* Scripts that deploy **default-api or tenant-api** default to `mcm-api-new`. That is the
  unified backend and the only box they should ever reach.
* Every other patch script has **no default host**. Pass it as the first argument, or set
  `MCM_TARGET_HOST`. With neither, the script aborts before it touches anything:

      MCM_TARGET_HOST=mcm-switch bash backend-patches/fs-xml-api/apply-ivr-route.sh

  This is deliberate. The service tier for fs-xml-api, freeswitch, esl-manager, campaign-api,
  queue-agent-service and person-states was **not** verified when this convention was
  introduced, and guessing a host is worse than refusing to run — particularly now that one of
  the plausible-looking guesses belongs to a different product.

## Still to check on the live switch

`backend-patches/switch-live/` is a read-only mirror of the production switch as copied from
142.93.121.121 on 3 Sep 2026, back when the switch and the unified API shared that box. It has
**not** been edited, because it is a record of what was running, not a thing to deploy. But it
records 121 in places that decide live SIP and audio, and those values were written for a
layout that no longer holds:

* `etc/kamailio/main.cfg` lines 14-16 — `advertise 142.93.121.121` on the UDP/TCP/TLS sockets.
* `etc/freeswitch/autoload_configs/sofia.conf.xml` lines 31/33/85/87 — `rtp-ip` / `ext-rtp-ip`.
* `opt/fs-xml-api-1.2.5/dialplan_service.py:25` — `SERVER_IP = os.environ.get("SERVER_IP", "142.93.121.121")`,
  which lands in the `sip_from_uri` of every outbound bridge (lines 2192, 2553).

Worth confirming against the switch as it stands today: if unified signalling or media still
advertises 121, it is pointing callers at the PBX box rather than at unified's own switch.
This was not verified from here — the switch was not reachable in that session.
