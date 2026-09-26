# mcm-sip-probe — seeing a carrier's real final response

**Installed 8 September 2026 on UCaaS-Live (`142.93.121.121`).**
`/opt/sip-probe/` · logs in `/var/log/sip-probe/`

---

## Why this exists

When a carrier answers with an SDP FreeSWITCH cannot negotiate, **FreeSWITCH fails the
codec match on the 183 and sends `CANCEL` in the same millisecond.** The carrier's real
final response — the `200 OK`, or the `5xx` carrying the `X-Reason` header that names
the actual fault — is never observed through the switch.

No FreeSWITCH setting defers this. Verified by `strings` across every module in 1.10.12:
`sip_invite_late_negotiation`, `late_negotiation`, `delayed_negotiation` and
`sip_late_negotiation` **do not exist**. `ignore_early_media` lives in
`mod_callcenter`/libfreeswitch, **not `mod_sofia`**, so it governs bridge behaviour and
never touches SDP negotiation — tested 7 September 2026, changed nothing.

The only way to see the final response is to bypass FreeSWITCH: a raw SIPp UAC through
Kamailio that **deliberately does not CANCEL on the 183**.

## Install

```bash
apt-get install -y sip-tester     # sipp 3.7.2, ubuntu noble/universe
```

Already installed on UCaaS-Live. Nothing else is required — the scenario and runner are
self-contained.

## Use

```bash
/opt/sip-probe/sip-probe.sh -n 12135550123            # carrier probe — A REAL CALL
/opt/sip-probe/sip-probe.sh -n 919999999999 -r 10     # India, 10 attempts
/opt/sip-probe/sip-probe.sh -n 999999 -m internal     # safe self-test, no carrier
/opt/sip-probe/sip-probe.sh -n 12135550123 -N         # dry run, prints the command
```

| Flag | Meaning | Default |
|---|---|---|
| `-n` | destination, **digits only, no `+`** | required |
| `-c` | caller ID presented to the carrier | `12137651234` |
| `-g` | carrier IP | `38.147.130.91` (46 Labs node 2) |
| `-p` | access prefix | `77701` |
| `-x` | proxy to send through | `127.0.0.1:5060` (Kamailio) |
| `-r` | attempts — **10 or more for India** | 1 |
| `-m` | `carrier` or `internal` | `carrier` |
| `-P` | local SIP port | random free 5090–5099 |
| `-N` | dry run | off |

**Test numbers that ring nobody:** US `1213555xxxx` · UK `442079460xxx` ·
AU `61255501xxx` · India `919999999999`. The carrier probe **places a real call** —
use these, not a colleague's mobile.

## How it routes, and why it works

`route[CHECK_SOURCE_TYPE]` in `/etc/kamailio/include/routing.cfg` sets `FLAG_OUTBOUND`
when **both** hold:

```
$si == "127.0.0.1"   AND   is_present_hf("SIPXOUTBOUND")
```

Two details that decide whether your probe works:

1. **The header is `SIPXOUTBOUND`, not `X-Outbound`.** This Kamailio config is
   sipXcom-derived; `SIPXOUTBOUND` and `SIPXFROMPROVIDER` are its signature headers. A
   probe sent with the wrong header name is silently classified as *inbound* and
   dispatched to FreeSWITCH — you get a plausible-looking result that never touched the
   carrier.
2. **`127.0.0.1/32` sits in permissions address group 1 with `port = 0`** (row 17,
   "FreeSWITCH local"), so `allow_source_address("1")` matches from **any** local source
   port. That is why the probe can use any free port and does not have to impersonate
   FreeSWITCH's.

```
sipp (127.0.0.1:509x)                          -m carrier            -m internal
   │  INVITE  sip:77701<E164>@38.147.130.91         with              without
   │          SIPXOUTBOUND: Y                    SIPXOUTBOUND      SIPXOUTBOUND
   ▼
Kamailio 127.0.0.1:5060
   route[CHECK_SOURCE_TYPE] ──────────────► FLAG_OUTBOUND      FLAG_INBOUND
   route[INVITE]                                  │                  │
                                                  ▼                  ▼
                                      relay to the carrier   $du = 127.0.0.1:4066
                                      (46 Labs)              FreeSWITCH inbound
                                      REAL CALL, REAL MONEY  never leaves the box
```

`-m internal` is the safe rehearsal: it proves the scenario, the ports, the parsing and
the logging without spending anything. A validation run on 8 September returned
`100 trying`, then `404 Not here` from FreeSWITCH — exactly right for an unknown
number.

## Reading the result

**Read the message log, not the exit code.** SIPp treats any non-2xx final as an
"unexpected message" and exits non-zero. For a failing carrier route that is the
*expected* outcome, and the response is the answer you came for. The runner prints:

```
--- final responses seen (the point of the exercise) ---
      1 SIP/2.0 503 Service Unavailable
      1 SIP/2.0 183 Session Progress
--- X-Reason headers (what the carrier actually says) ---
      1 X-Reason: Routes Exhausted
```

Full exchange: `/var/log/sip-probe/<mode>-<number>-<UTC stamp>.msg.log`

### What the carrier's answers mean

| Response | Reading |
|---|---|
| `503` + `X-Reason: LERG not found` | **The route works.** The carrier reached its number-validity lookup and the number is bogus. This is the healthy NANP answer to a fake number |
| `503` + `X-Reason: Routes Exhausted` | Provisioned, but no vendor available *at that instant*. Always preceded by a `183` — the carrier engaged a vendor and it failed |
| `503` + `No Vendor Available`, **and no `183` at all** | Genuinely unprovisioned. The absence of the `183` is what separates this from the case above |
| `503` + `X-Reason: Ingress Trunk Group Not Found or Disabled` | Wrong or missing prefix. The legacy `77705` produces this — it was never a live trunk group and survives only in `esl-manager` string-stripping code |
| No response at all | 46 Labs node 1 (`54.229.21.111`) never answers. It is not a failover target |

## Discipline — this is where people go wrong

- **Never quote a completion rate from one batch.** This route has failed in at least
  four distinct ways in ten days — `MANDATORY_IE_MISSING`, `NORMAL_TEMPORARY_FAILURE`,
  `MEDIA_TIMEOUT`, `INCOMPATIBLE_DESTINATION` — and each was asserted as current while
  it lasted. 7 September was simultaneously the route's best day (30 completed calls)
  and the day it broke in a new way, with no change on our side.
- **Use `-r 10` or more for India, and sample again later.** One clean batch is not a
  fix; one failed batch is not "unprovisioned".
- **ACK then BYE promptly.** The scenario pauses 2 seconds and hangs up. A dangling
  dialog is a billable call.
- **Check FreeSWITCH logging is actually on** before drawing conclusions from any
  absence of log lines. A bare `fs_cli -x "fsctl loglevel"` **sets** the level to
  DISABLE. Verify by file growth: `stat -c %s /var/log/freeswitch/freeswitch.log`,
  wait, compare. Restore with `fs_cli -x "fsctl loglevel debug"`.

## Cross-check: what the switch saw

```bash
# current failure mode as FreeSWITCH recorded it (India example)
docker exec mcm-freeswitch sh -lc 'awk "
/New Channel sofia\/[a-z-]*\/7770191[0-9]*@38\.147\.130\.91/ { u=\$1; ind[u]=1 }
/hanging up, cause:/ { if (ind[\$1] && c[\$1]==\"\") { x=\$0; sub(/.*cause: /,\"\",x); sub(/ .*/,\"\",x); c[\$1]=x } }
END { for (u in ind) if (c[u]!=\"\") print c[u] }
" /var/log/freeswitch/freeswitch.log | sort | uniq -c | sort -rn'

# Kamailio's own classification of your probe
journalctl -u kamailio --since "-5min" | grep -E "outbound call from FreeSWITCH|carrier inbound|routing to user"
```

Seeing `outbound call from FreeSWITCH [sip:77701…@38.147.130.91]` in the Kamailio log
confirms the probe was classified outbound. Seeing `carrier inbound` instead means the
`SIPXOUTBOUND` header did not arrive — check it before believing the result.

## Files

| Path | What |
|---|---|
| `/opt/sip-probe/sip-probe.sh` | runner (750, root) |
| `/opt/sip-probe/carrier-probe.xml` | SIPp UAC scenario — the no-CANCEL-on-183 logic |
| `/opt/sip-probe/README.md` | this file |
| `/var/log/sip-probe/` | one message log per run, UTC-stamped |

## A related fact worth knowing

The Kamailio permissions table already carries **Telnyx** addresses in group 1
(`192.76.120.10`, `64.16.250.10`, `192.76.120.31`, `64.16.250.13` — North/Canada)
alongside the 46 Labs and DIDWW entries. Since a second carrier is the only thing that
restores India completion, whether those entries are live, stale or aspirational is
worth establishing before anyone plans a carrier migration. This probe is how you would
find out: point `-g` at a Telnyx address and read the final response.
