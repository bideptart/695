# 695 server — source backup

Automatic snapshot of the 695 application server (45.58.113.194), pushed every
2 hours. **Code only.**

| folder | from |
|---|---|
| `backend/` | `/var/www/prod` — the Node services |
| `opt-services/` | `/opt` — call routing, switch helpers |
| `etc-config/` | nginx, Kamailio and FreeSWITCH configuration |
| `source/` | `/root/UCAAS/mcm-repos` — the source we build from on this server |
| `livekit/agent/` | the AI voice agent source |
| `livekit/sip-objects/` | SIP trunk and dispatch-rule definitions |
| `systemd/` | unit files — how each service is started |

## Deliberately NOT in here

`.env` files, private keys and certificates, `node_modules`, call recordings and
CDRs. The settings files hold live credentials **shared with the production
platform**, and a git history keeps them for ever — so they are backed up
separately, not here.

**This is not a complete rebuild on its own.** You also need the settings and the
databases, which live on the server.
