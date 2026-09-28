# Runbook — self-hosted LiveKit for AI voice on 104.131.68.96

Built 28 September 2026. Replaces the LiveKit that died with server 181.

## Why this exists

AI phone calls ran on a LiveKit installed on 104.194.8.181. That server was
wiped. The voice worker on 215 kept trying to reach `ws://104.194.8.181:7880`,
failed, and was restarted by pm2 **1,891 times**. Every AI call was dead.

Architecture is unchanged and deliberate: **LiveKit is self-hosted for media,
LiveKit Cloud is used only for speech models** (`LIVEKIT_INFERENCE_*`).

## The shape of it

```
caller → Kamailio 5060 → FreeSWITCH (docker, host network)
       → dialplan_service.py sees route_type == "AI"
       → sofia/internal/<did>@127.0.0.1:6060
       → mcm-livekit-sip (docker, host network)   [96]
       → livekit-server 7880                      [96]
       → dispatch rule names agent "captain-voice"
       → livekit-agent-104 (pm2)                  [215]
       → captain-api 127.0.0.1:4502 resolves the assistant for that number
```

## What is installed on 96

| Thing | Where | Notes |
|---|---|---|
| `livekit-server` 1.13.7 | `/usr/local/bin/livekit-server` | systemd `livekit-server` |
| `lk` CLI 2.18.8 | `/usr/local/bin/lk` | for trunks and dispatch rules |
| LiveKit SIP | docker `livekit/sip:latest` | systemd `mcm-livekit-sip` |
| Server config | `/etc/livekit/livekit.yaml` | |
| SIP config | `/etc/livekit/sip.yaml` | |
| API key + secret | `/etc/livekit/api.env` | mode 600 |
| Trunk + rule JSON | `/etc/livekit/sip-objects/` | |

Both units are `systemctl enable`d. **A real reboot has not been tested.**

## Ports, and why these numbers

| Port | Used by | Why not something else |
|---|---|---|
| 7880 TCP | LiveKit signalling | |
| 7881 TCP | LiveKit RTC fallback | |
| 50000–50200 UDP | LiveKit media | FreeSWITCH owns 16384–32768 |
| 6060 TCP+UDP | LiveKit SIP | **Kamailio owns 5060** |
| 40000–40200 UDP | LiveKit SIP RTP | clear of FreeSWITCH's range |
| Redis db **3** | both LiveKit services | db0 belongs to other services |

## Firewall

Two iptables chains, saved with `netfilter-persistent`. Previous rules backed up
to `/etc/iptables/rules.v4.bak-prelivekit-20260928`.

- `MCM_LIVEKIT` — 7880, 7881, 50000–50200 UDP: only `127.0.0.1`,
  `104.131.68.96` and `134.119.214.215` (the agent). Everyone else DROP.
- `MCM_LKSIP` — 6060 TCP+UDP, 40000–40200 UDP: only this host. Everyone else
  DROP. On the old server 181, junk SIP calls reached 6060 from the internet;
  this closes that.

## The agent on 215

`pm2` process `livekit-agent-104`, launcher
`/home/ucaas/UCAAS/services/livekit-service/run-agent-104.sh`, which `cd`s to
`/root/livekit-service` — so **that** copy of `.env.104` is the live one. Both
copies were updated together; the other is under `/home/ucaas/UCAAS/services/`.
Backups: `.env.104.bak-181-20260928-091836` beside each.

Changed: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
Untouched: `LIVEKIT_INFERENCE_API_KEY`, `LIVEKIT_INFERENCE_API_SECRET`.

The process was **deleted and started fresh**, not restarted, so the new
environment was actually read. `pm2 save` done.

## Proving it works

Positive control first, then the real thing — a zero proves nothing on its own.

1. From 215: `curl -s -o /dev/null -w "%{http_code}" http://104.131.68.96:7880/`
   must give `200`. Port 6060 from 215 must be **refused** — that pair is the
   control: if 7880 answers and 6060 does not, the firewall is real.
2. Agent log must say `registered worker` with
   `"url": "ws://104.131.68.96:7880"`.
3. Internal call test on 96, no carrier needed:
   ```
   docker exec mcm-freeswitch fs_cli -x \
     "bgapi originate {originate_timeout=20}sofia/internal/<did>@127.0.0.1:6060 &park()"
   lk room list      # a captain-call_* room must appear
   ```
   The agent log on 215 must show `received job request` and then
   `SIP participant: to=<did>`.

With a made-up number the agent correctly answers
`No assistant configured for this number`. That error is a **pass**: it proves
the agent reached captain-api. A real number needs a real assistant configured.

## Rollback

```
systemctl disable --now mcm-livekit-sip livekit-server
iptables-restore < /etc/iptables/rules.v4.bak-prelivekit-20260928
```
Then on 215, restore either `.env.104` from its `.bak-181-*` copy and
`pm2 delete livekit-agent-104` followed by a fresh `pm2 start`. Note this
returns AI calling to **broken**, because the old target no longer exists.
