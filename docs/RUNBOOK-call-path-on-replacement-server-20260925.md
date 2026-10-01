# The call path on the replacement server — 25 September 2026

`104.131.68.96` (hostname `Unified-Backend`) replaced `104.194.8.181` after 181
was lost. This records how the voice path was brought up, what proved it, and
the four wrong conclusions reached along the way, so nobody spends the same
hours twice.

## What the config was actually wearing

The FreeSWITCH and Kamailio configuration restored onto this box came from the
**121 backup**, not from 181. 181's switch configuration was never backed up and
is gone. The string `104.194.8.181` appears **nowhere** in what we recovered;
`142.93.121.121` — the retired box — appeared throughout:

| File | Setting | Was | Now |
|---|---|---|---|
| `autoload_configs/sofia.conf.xml` | `rtp-ip`, `ext-rtp-ip` (3 profiles) | `142.93.121.121` | `104.131.68.96` |
| `kamailio/main.cfg` | `advertise` on all 3 external sockets | `142.93.121.121` | `104.131.68.96` |
| `/etc/turnserver.conf` | `external-ip` | `142.93.121.121` | `104.131.68.96` |

Backups sit beside each file (`*.bak-rtpip-*`, `*.bak-advertise-*`).

## How an outbound call is really dialled

FreeSWITCH never dials the carrier directly. It sends to Kamailio on
`127.0.0.1:5060`, and Kamailio relays out. Any test that skips this lies:

```
originate {sip_h_X-Outbound=Y,absolute_codec_string=PCMA\,PCMU,rtcp_mux=false,\
sip_route_uri=sip:127.0.0.1:5060}sofia/external-carrier/<number>@<host_ip_outbound>
```

- Carriers come from the `providers` table (`host_ip_outbound`), **not** from
  FreeSWITCH gateways. `sofia status gateway` being empty is normal.
- `sip_h_X-Outbound=Y` is what makes Kamailio treat the call as outbound rather
  than as an inbound call from a provider. Without it the call loops back and
  dies `INCOMPATIBLE_DESTINATION`.

A deliberately invalid number is a safe test: it cannot connect, so it cannot be
charged. A healthy trunk answers:

```
Out  104.131.68.96 -> carrier   INVITE
In   carrier -> 104.131.68.96   100 Trying
In   carrier -> 104.131.68.96   503 No Vendor Available
Out  104.131.68.96 -> carrier   ACK
```

`503` for a fake number means the carrier **accepted the trunk**. A `403` would
mean our IP is not on their allowlist — the carrier authenticates this trunk by
source IP, so a new server needs adding to the trunk group before anything works.

## Browser calls need the TURN server

Every browser call failed `488` / `INCOMPATIBLE_DESTINATION` until `coturn` was
installed. The chain is not obvious:

1. `default-api` hands the web phone `TURN_URL` / `TURN_URLS` / `TURN_PASSWORD`.
2. Given TURN urls **and** a credential, the frontend sets
   `iceTransportPolicy: "relay"` — Chrome then gathers **only** relay candidates.
3. With no TURN server running, it gathers **none**, and sends an offer with
   `c=IN IP4 0.0.0.0`, `m=audio 9`, `a=ice-options:trickle` and no
   `a=candidate:` lines.
4. FreeSWITCH does not do trickle ICE. It logs `no suitable candidates found.`
   and answers 488.

Codec negotiation succeeds before this happens, so the codec lines in the log are
a red herring.

**One-grep diagnosis:** count `a=candidate:` in the FreeSWITCH log. If the only
ones present carry the server's own IP, those are its *answer* — no browser has
ever sent candidates, so look at TURN, not at the dialplan.

coturn's config survived in the 121 backup. Its `static-auth-secret` still
matches `default-api`'s `TURN_PASSWORD`, so nothing had to be re-issued.
Certificates come from `/etc/letsencrypt/live/sip2.mycountrymobile.com` copied
into `/etc/coturn/certs/`, and `/etc/default/coturn` needs `TURNSERVER_ENABLED=1`.
Prove it from another host with a STUN Binding Request to 3478 — a `0x0101`
success naming your own public IP is the proof.

## Reading the logs

**The FreeSWITCH log is not in `docker logs`.** It is
`/var/log/freeswitch/freeswitch.log` *inside* the container, and it carries full
SIP traces. `docker logs` stays nearly empty, so an empty `docker logs` proves
nothing. `fs_cli -x "console loglevel 0"` silences logging entirely — absence of
log lines after that is not evidence of absence of calls.

## Four wrong conclusions

Each of these was reached, stated, and then disproved. Check them before
repeating:

1. **"`external-carrier` is broken, it binds to 127.0.0.1."** It is meant to.
   Loopback plus `sip_route_uri` is the design.
2. **"rtpengine is missing."** It is not used. Its 21 references live in
   `kamailio.cfg`, the stock file nobody runs; the live config is `main.cfg`
   (`ps` shows `-f /etc/kamailio/main.cfg`) and contains none. Media is
   `nathelper` and `fix_nated_sdp`.
3. **"The router sends `X-Outbound` but Kamailio wants `SIPXOUTBOUND`."**
   `main.cfg` has `#!substdef "!SIPXOUTBOUND!X-Outbound!g"` — the same header.
   `/opt/sip-probe/README.md` says otherwise and is out of date.
4. **"The `queue/agent/duty` routes were lost with 181."** They were in git the
   whole time, on `fix/dialer-work-order`.

Every one came from testing without reproducing how the system really dials, or
from grepping a tree that held unused copies. Find the file the running process
actually reads, and always run a positive control.

## Still open

- `status.mycountrymobile.com` points at the dead 181. `/opt/status-monitor` ran
  only there and is in no repository.
- A real two-way call — signalling is proven in both directions, audio is not.
- `sofia profile <name> restart` can leave a profile gone (`Invalid Profile!`)
  while its socket lingers. `docker restart mcm-freeswitch` brings all three back.
