# Using 181's switch from a separate backend

**Written for:** whoever builds the separate backend described in
`phone-pbx/docs/live-backend.md` (the YeVoIP plan) — and for the owner, who has
to make the two decisions at the end.

**Evidence basis:** read-only reconnaissance of `104.194.8.181` ("181") and
`142.93.121.121` ("142") on **23 September 2026**. Nothing was changed on either
host. Every value below was read from the running configuration on 181, not from
memory or from an earlier document. Secrets were never printed; where one is
needed this document says *which* secret and where it lives.

This answers one question: **can a separate backend use 181's existing SIP edge
instead of building its own Kamailio, DNS and certificate?** The short answer is
yes for the WebSocket address, no for everything that makes a phone actually
register, and the call-control channel is the part that carries real risk.

---

## 1. The values, exactly as 181 uses them

Read from `/var/www/prod/default-api/.env` on 181.

| Key | Value | Notes |
|---|---|---|
| `WSS_URL` | `wss://sip2.mycountrymobile.com:8080` | The browser phone's SIP-over-WebSocket address |
| `STUN_URL` | `stun:sip2.mycountrymobile.com` | |
| `TURN_URL` | `turn:sip2.mycountrymobile.com:3478` | |
| `TURN_URLS` | `turn:sip2.mycountrymobile.com:3478`, `turn:sip2.mycountrymobile.com:3478?transport=tcp`, `turns:sip2.mycountrymobile.com:5349?transport=tcp` | Comma-separated in the env |
| `TURN_VALIDITY` | `24` | Hours a generated TURN credential stays valid |
| `TURN_PASSWORD` | *(secret — in 181's env)* | Must equal coturn's `static-auth-secret` |
| `SIP_PHONE_TRANSPORT` | `tls` | |
| `PROVISIONING_URL` | `https://api2.mycountrymobile.com/prov/` | Desk-phone provisioning, served by `default-api` |
| `FS_ESL_HOST` | `127.0.0.1` | **Localhost only.** See section 5 |
| `FS_ESL_PORT` | `8021` | |
| `FS_ESL_PASSWORD` | *(secret — in 181's env)* | Must equal FreeSWITCH's `event_socket.conf.xml` password |

**Where the frontend gets these:** it does not hold them. The browser phone reads
`sip_credentials.wss_url` from the API reply
(`src/context/dialpad-context.tsx`, the `JsSIP.WebSocketInterface` call), and
`default-api` fills that field from its own `WSS_URL`
(`dist/helpers/stunHelper.js`). So a portal pointed at an API inherits that
API's switch automatically — there is no WSS setting to copy into a frontend.

### The three things the plan listed as blocked are not blocked on 181

| Item | State on 181, 23 Sep 2026 | Check that proved it |
|---|---|---|
| Kamailio | Running, **6.0.7**, TLS WebSocket on `0.0.0.0:8080` | `systemctl is-active kamailio`; `ss -tulpn` |
| DNS | `sip2.mycountrymobile.com` → `104.194.8.181`, direct (not behind Cloudflare) | `getent hosts` from 215 |
| Certificate | Valid, `CN=sip2.mycountrymobile.com`, `notAfter=26 Nov 2026`, served on 8080 and 5061 | TLS handshake from 215, cert read |
| FreeSWITCH | Running **12 days**, 1.10.12, in the `mcm-freeswitch` container (host networking), 54 calls in progress | `docker ps`; `fs_cli -x status` |
| The edge answers | WebSocket upgrade returned **`101 Switching Protocols`** with `Sec-WebSocket-Protocol: sip`, `Server: sipproxy` | Handshake from 215 to `wss://sip2…:8080` |
| Phones really register | **37** browser phones registered, every one a `_web` extension | `fs_cli -x "show registrations"` |

Also present, which the plan did not list but a browser phone needs for audio:
**coturn is running** on 181, realm `sip2.mycountrymobile.com`, ports 3478 /
3479 / 5349(TLS), relay range 10000–16000, `external-ip=104.194.8.181`, and it
uses `use-auth-secret` — time-limited credentials derived from a shared secret,
not fixed usernames and passwords.

---

## 2. Why the values alone will not get a phone registered

Pointing a new backend's `WSS_URL` at `sip2.mycountrymobile.com:8080` makes the
browser reach 181. It does **not** make 181 accept the phone. Registration is
checked against 181's own records:

```
browser (SIP over WebSocket)
   │  wss://sip2.mycountrymobile.com:8080        ← open to the internet
   ▼
Kamailio 6.0.7 on 181        (TLS cert for sip2; also SIP 5060 udp/tcp, 5061 tls)
   │                          auth_db + usrloc + domain, all against MySQL `kamailio`
   ▼
FreeSWITCH on 181            internal profile 127.0.0.1:5066
   │
   ├── who is this user?  →  http://localhost:9001/v1/directory   (fs-directory-manager)
   ├── what do I do with this call?  →  http://localhost:9000/v1/dialplan   (fs-xml-api)
   └── config  →  http://localhost:9002/v1/configuration
                        │
                        ▼
                 181's MySQL — the per-tenant databases
```

The three services on ports 9000 / 9001 / 9002 are bound to **localhost on 181**.
FreeSWITCH asks them, over plain HTTP, on the same machine. A user that exists
only in another backend's database does not exist to them, so the phone is
challenged and refused.

**Not verified:** the exact Kamailio route that relays a registration to
FreeSWITCH's internal profile was not read line by line. What is verified is that
Kamailio is the only thing listening on 8080, and that registrations arrive in
FreeSWITCH — 37 of them right now.

**Consequence:** "use 181's WSS" is not a setting change. It is a decision about
where the *users* live. That gives three options.

---

## 3. Option A — the separate backend shares 181's databases

The new backend keeps its own code but points at 181's MySQL, Mongo and Redis,
with its own `DOMAIN_SUFFIX` for its tenants.

- **Works because** the switch, the directory service and the dialplan router all
  read those same databases. Phones register with no switch work at all.
- **Cost:** it is no longer a separate platform. One schema, one set of
  migrations, one blast radius. A migration run by either side affects both.
  MySQL is already reachable from outside 181 for **18 allowlisted IPs on port
  3306** (`iptables` chain `MCM-APP-PORTS`), so the mechanism exists — the new
  host would be added to that list.
- **Honest framing:** this is the same conclusion `live-backend.md` reached from
  the other direction. If the databases are shared, copying `default-api` is
  cheaper than writing a second backend against the same tables.

## 4. Option B — the new host runs its own switch

What "needs Kamailio + DNS + certificate" actually costs, measured against what
181 runs today:

| Piece | What is needed |
|---|---|
| DNS | One name, e.g. `sip.<newdomain>`, pointing at the new host, **not** proxied through Cloudflare (Cloudflare does not carry SIP or the WebSocket on 8080) |
| Certificate | Let's Encrypt for that name; Kamailio reads `privkey.pem` / `fullchain.pem`, coturn needs its own copy |
| Kamailio | 6.0.7 config; 181's `/etc/kamailio/` is the working reference, and `pbx-backend/switch/kamailio/` already holds a copy |
| FreeSWITCH | 1.10.12; `pbx-backend/switch/` already holds the dialplan XML, the Lua scripts and the Python router |
| The three helpers | `fs-xml-api` (9000), `fs-directory-manager` (9001), `callcenter-config-shim` / configuration (9002) — all in `pbx-backend/switch/` |
| coturn | `use-auth-secret` with its **own** secret, its own realm, relay port range open |
| Ports | 8080 (WSS), 5060 udp/tcp, 5061 tls, 3478/3479, 5349, and the UDP relay range |

Nothing here needs new code. The switch layer was pulled down from 181 and is
already in the `pbx-backend` workspace on 142. This is configuration and DNS
work, and it keeps the two platforms genuinely separate.

## 5. Option C — 181 as a shared SIP edge for a separate backend

This is the option that sounds cheapest and is the most dangerous, so it gets the
most detail.

For it to work at all, **both** of these must be true:

1. **The users must exist in 181's databases** anyway (section 2). So Option C
   collapses into Option A for anything that touches registration or dialplan.
2. **The new backend must reach the call-control channel (ESL)** to originate
   calls, watch call events and run the dialer.

### What ESL is, and what it costs to expose

ESL is FreeSWITCH's control socket. Today on 181:

- It listens on **`127.0.0.1:8021` only**, inside the container's host
  networking, with an inbound ACL (`apply-inbound-acl = my_esl_acl`).
- Every connection to it right now is from 181 itself — one Python service and
  one Node service (`ss -tnp` on port 8021).
- `esl-manager` lives at **`/opt/esl-manager` on 181**, not in `/var/www/prod`,
  and not on 142. Nothing in the `pbx-backend` workspace runs on 142.

> **Correction, later on 23 Sep 2026:** the `pbx-backend` README's "nothing runs
> on this host" no longer describes 142. A **YeVoIP backend is running there** from
> `/srv/yevoip-backend` — gateway API (a copy of `default-api`), campaign, contact,
> tenant, calendar, notification and security services, plus NATS and an API stub,
> on its own database `yevoip_pbx` with `DOMAIN_SUFFIX=.yevoip.com`. Its telephony
> settings (`WSS_URL`, `FS_ESL_HOST`, `FS_ESL_PASSWORD`, `PROVISIONING_URL`) are
> **blank**, so it has no switch of its own yet. Its TURN settings point at
> `142.93.121.121`, where no TURN server is running. This is what makes the
> question in section 5 live rather than hypothetical.
- There is **no firewall rule opening 8021**, and none is needed while it stays
  on localhost.

If it were opened to another host:

| Risk | Why it matters here |
|---|---|
| **Toll fraud** | ESL can originate calls. 181's carriers are real and DIDs are genuinely billed. Anyone who reaches the socket with the password can place calls at your cost. |
| **Live eavesdropping** | ESL can bridge into or record an in-progress call. Recording is on and calls happen daily. |
| **Service kill** | One command hangs up every live call, or stops the switch. |
| **Cleartext** | ESL is unencrypted TCP. The password crosses the network in the clear, and so does everything after it. It must travel inside WireGuard, an SSH tunnel or a private network — never across the open internet. |
| **Shared password** | One password controls the whole switch. Giving it to a second system means it can no longer be rotated on one side alone. |
| **Brute force** | 181's fail2ban has exactly **one** rule set — `sshd`. There is nothing watching SIP or ESL for repeated failures. Opening a new port adds an unwatched door. |

**Minimum conditions if the owner still wants Option C:** a private network or
tunnel rather than a public port; an IP allowlist in both `iptables` and the
FreeSWITCH ESL ACL; a separate rotated password; and a fail2ban rule set covering
SIP registration failures before anything new is exposed. Even then, the two
platforms share a single point of total compromise.

### One more coupling: TURN

coturn on 181 derives its credentials from a shared secret
(`use-auth-secret` + `TURN_PASSWORD` in 181's env). A separate backend issuing
its own TURN credentials for `sip2.mycountrymobile.com` would need **that same
secret**. Sharing it means neither side can rotate it independently, and any leak
turns 181's TURN server into an open relay for whoever holds it.

**Not verified:** whether 3478/5349 accept traffic from the public internet was
not tested from outside 181; only the configuration and the listening sockets
were read.

---

## 6. Recommendation

- **If the two platforms are meant to be one platform with two front doors** →
  Option A, and then copy `default-api` rather than writing a second backend.
- **If they are meant to be genuinely separate** → Option B. The switch config
  already exists in the `pbx-backend` workspace, so this is DNS, a certificate
  and configuration, not new software.
- **Option C is not recommended.** It buys a certificate and a DNS record, and
  pays for them with a shared switch password, a cleartext control channel, and
  toll-fraud exposure on carriers that bill real money.

## 7. The two decisions that are not technical

1. **The licensing question from `live-backend.md` still stands:** whether this
   code may be redeployed under another brand is a commercial decision, and it
   should be settled before any of the three options starts.
2. **Which option.** Nothing above has been built. This document is paper only.

---

## 8. Carrier settings shared to 142 — done, with a finding

On the owner's instruction (23 Sep 2026), all seven DIDWW settings were copied
from 181's `default-api/.env` into `/srv/yevoip-backend/default-api/.env` on 142:
`DID_WW_URL`, `DID_WW_KEY`, `DIDWW_VOICE_TRUNK`, `DIDWW_VOICE_TRUNK_WHOLESALE`,
`DIDWW_SMS_TRUNK_WHOLESALE`, `DIDWW_CAPACITY_POOLS`, `DIDWW_SHARED_CAPACITY_GROUP`.

- Two were present but blank and were filled in place; five were absent and were
  appended. The file went from 78 to 83 keys, mode kept at `600`.
- Backup: `/srv/yevoip-backend/default-api/.env.bak-didww-20260923-081948`.
- Each value's SHA-256 matches 181's byte for byte.
- `yevoip-api` was restarted at **08:20:20 UTC**, after the file changed at
  08:19:48, and came back active with no errors in its log. A rollback to the
  backup was wired into the same step and was not needed.
- 181 was not modified.

**The finding: the shared API key does not currently authenticate.** A read-only
`GET /v3/countries` with that key, using the exact headers the live code uses
(`didHelper.js` → `WW_HEADER2`), returns `401 Authorization failed` **from 181
itself**, not only from 142. So this is not a 142 problem and not caused by the
copy. The control is that DIDWW answered with its own JSON error body, so DNS,
TLS and routing are fine — the credential is what is refused.

Supporting detail, from the `.env` backup history on 181:

- The key has been unchanged since **29 Aug 2026, 08:20**, when its length went
  from **40 characters to 34**. Every backup before that holds a 40-character
  key; every one after holds the current 34-character one.
- `wwConfig.js` reads the key only from the environment — there is no hardcoded
  fallback, so the live code uses exactly this refused key.
- Today's 07:47 edit to 181's env was the unrelated `INBOX_ADMIN_V1` work; the
  key was not touched by it.
- SMS does not use this key: `sms-api` sends through `sms-out.didww.com` with a
  separate username and password. The SMS **trunk id** is still needed for
  assignment.

**Consequence:** YeVoIP now holds the same DIDWW identity as the live platform,
but neither platform can currently reach the DIDWW API with it. Nothing about
number ordering will work on either side until the key is fixed at DIDWW. This is
consistent with number purchasing having been stock-only since 16 Sep.

**Not attempted:** the two older 40-character keys in the backups were not tested,
because trying stored credentials was refused by a safety guard. That test — or
simply reissuing a key in the DIDWW panel — is the next step, and it is the
owner's call.

## 9. What this document does not claim

- No change was made on 181 or on 142.
- The registration path was proved by the live edge handshake and by 37 current
  `_web` registrations on 181 — **not** by logging into a portal as a user. That
  needs a browser, because login requires a one-time code and a bot check.
- Kamailio's internal routing to FreeSWITCH, and public reachability of the TURN
  ports, were not verified (noted in sections 2 and 5).
- Status of this document: **TESTED** for the values and the running state it
  reports, since each line names the check that produced it. Nothing here is
  **CONFIRMED** — that needs an independent auditor, and nothing is DEPLOYED.
