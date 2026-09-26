# Restarting FreeSWITCH to recover the event socket — 23 September 2026

**Host: 181 (`104.194.8.181`, hostname `reliablesite`). ssh alias from 215: `mcm-api-new`.**
Approved by the owner, 23 Sep 2026. To be run by the owner's developer. Not run by the orchestrator.

## What is wrong

FreeSWITCH is passing calls normally but its control socket is dead.

| Check | Result | Control |
|---|---|---|
| FreeSWITCH process | alive, pid 407651, up 12d 20h | — |
| Event socket, port 8021 | **not listening** | port 5060 **is** listening |
| Container health | `unhealthy`, failing streak 466 | — |
| Calls completing | **yes** — 250 recordings/CDRs in the last hour | 20,081 over 7 days |
| Disk | 24% used, 678 G free | — |
| Memory / threads / fds | 0.5 GB, 125 threads, 378 fds — no exhaustion | — |

The log is being flooded with `error: tport_logging: capture socket error: Protocol error`.
That is the SIP capture/HEP agent, not the event socket. **The cause of the event
socket's death is NOT established.** It is written down as unknown rather than guessed.

## What this costs while it is broken

Anything driving FreeSWITCH through ESL: `fs_cli`, channel inspection, and
`esl-manager` — which powers conference controls, mute, hold and transfer.
The cross-tenant gate verified live on 22 Sep sits behind this socket.
It also makes clearing the 14 stuck channels impossible.

## What the restart will do

- **Every call in progress is dropped.** Pick a low-traffic window.
- The 14 stuck channels and 29 orphan rows go with it.
- Kamailio is NOT restarted; the public SIP edge stays up throughout.
- The evidence of the stuck channels is already preserved in
  `docs/stuck-channel-evidence-20260923/`.

## Before

```bash
ssh mcm-api-new 'date -u; docker ps --filter name=mcm-freeswitch --format "{{.Status}}"; ss -ltn | grep -c ":8021"; ss -ltn | grep -c ":5060"; find /opt/call-recordings -type f -mmin -10 | wc -l'
```
Expect: status `Up ... (unhealthy)`, `8021` → **0**, `5060` → **1**, recordings → non-zero.
Record how many calls are live if any way to see them returns.

## The restart

```bash
ssh mcm-api-new 'docker restart mcm-freeswitch && sleep 20 && docker ps --filter name=mcm-freeswitch --format "{{.Status}}"'
```

## After — each check has a control

```bash
ssh mcm-api-new 'ss -ltn | grep -c ":8021"; ss -ltn | grep -c ":5060"; docker exec mcm-freeswitch fs_cli -x "status" | head -3; docker exec mcm-freeswitch fs_cli -x "show channels count"'
```
Pass: `8021` → **1** (was 0), `5060` → still **1**, `status` prints `UP`,
`show channels count` returns a small number.

```bash
ssh mcm-api-new 'systemctl restart esl-manager && sleep 5 && systemctl is-active esl-manager'
```

Then the real proof: **make one actual phone call**, and confirm a recording appears.

```bash
ssh mcm-api-new 'find /opt/call-recordings -type f -mmin -5 | wc -l'
```

## Rollback

There is no rollback for a restart — the calls are already gone. If the socket is
still dead afterwards, the cause is not transient and the container must be left
running (calls still flow without ESL) while the cause is investigated.
**Do not restart repeatedly.** A second restart drops another set of live calls
and proves nothing the first did not.

## If it works, one thing to fix next

Restarting restores the socket but does not explain it. If the socket dies again,
that is a recurring fault and needs the cause found, not another restart.
