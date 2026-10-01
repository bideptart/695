# CA-B9 report mode — first real cross-tenant event, read-only investigation

**101 real gate decisions, report mode, 28 Sep.** 97 allow/own-call, 3 would-refuse/channel-tenant-unknown, 1 would-refuse/cross-tenant. This is the one measurement that decides whether enforce can ever be considered. Investigated read-only, per the orchestrator's four questions; nothing changed, nothing restarted, the patch is untouched.

Identifiers below are real (this is the branch copy, not a message to a peer session).

## The cross-tenant event

```
action=status  sip_call_id=eig4vdak10vg9jb7sh3i  channel=d6328fda-95cc-4cd5-9f02-968c4ceaa7ab
caller_uuid=09c307ca-2805-4971-8609-9d95984af5f5  caller_company=e63b3249-f060-4984-aa9c-1fb1096cc088
channel_company=33e9281b-27eb-46f7-ba8d-90c361063803  channel_user=40ffb513-af97-4f71-b4e8-830497e337e0
```

### Q1 — who acted, on what, what kind of account

- **Caller**: `AGENT` role, "User two", extension 2000, company **"UCaaS 2"** (`e63b3249…`).
- **Channel's actual owner**: `MANAGER` role, "samir shaikh", extension 5607, company **"Unified Testing 21"** (`33e9281b…`) — a different company entirely.

**Reading:** this is an ordinary `AGENT`, not an admin or superadmin. There is no role-based cross-company workflow visible here — nothing in the caller's account marks them as a support/superadmin identity. On the face of the data this looks like exactly the case the gate exists to catch, not a legitimate cross-tenant pattern the gate is missing a rule for.

### Q2 — what `action=status` actually does

Read directly from the live (patched) file, `call_status()` (line 140):
```python
out = fs_script(
    "printf 'RFT='; fs_cli -x 'uuid_getvar {u} recording_follow_transfer'; "
    "printf 'OD='; fs_cli -x 'uuid_getvar {u} ondemand_recording'"...)
```
**Pure read.** Two `uuid_getvar` calls, nothing else — no `uuid_record`, `uuid_broadcast`, or `uuid_setvar`. It returns `{"recording": bool, "locked": bool}` — whether the call is being recorded and whether that state is agent-changeable. It does not reveal audio, transcript, or any content; it reveals a boolean about someone else's call.

**Reading:** a cross-tenant `status` read is real — it leaks whether another company's call is being recorded, to someone with no business knowing — but it is the smallest of the three actions this gate covers. A cross-tenant `start`/`stop` would have begun or ended a recording on a call that isn't the caller's; this did not happen, in this event or anywhere in the 101. Worth stating plainly: the gate treats a `status` read and a `start`/`stop` write identically today (same rule, same refuse), and that is a design question independent of this one event — should a read-only leak be judged the same as a write, when deciding whether to enforce.

### Q3 — does this caller/channel pair, or pattern, recur

- Caller `09c307ca…` appears **11 times total** in the 101: **10 are `allow/own-call` against their own company** (`e63b3249…`, "UCaaS 2") and **exactly 1 is the cross-tenant line**.
- Channel `d6328fda…` appears **only once**, in this line.
- No log line before this gate existed can show identity (the gate is what adds `caller_uuid`/`channel`/company fields to the log at all); the pm2 error log itself only covers today (rotated `2026-09-28 13:58`), so "before the gate" is not answerable from logs that exist. Said plainly rather than inferred.

**Reading:** this reads as a **one-off, not a workflow**. The same caller checked status on their own calls ten other times normally; this one event does not repeat, and the channel it targeted was never touched by anyone else either. The shape (one stray check against a call that happens to belong to a different, similarly-named test-style company — "UCaaS 2" checking "Unified Testing 21") is consistent with a stale or mistaken `sip_call_id` reference in the caller's own client session — e.g. a leftover reference from a prior call, or a UI race — rather than deliberate probing. That is a reading, not a fact; I have not traced the calling client's own state to confirm it.

## The 3 channel-tenant-unknown events

Two distinct callers, both `ADMIN` role, extension `1000` on their own companies (`96104007…` → `b785cfda…`; `c56baf9d…` → `d3e6c538…` — the latter is company `sushil`, id 82, the same company CA-Q33's backfill note already flagged as real/verified/paying).

All three targeted channels resolve in `call_history` (matched on `sipcall_id`, not the FreeSWITCH channel uuid) to the **A-leg of a fresh Outbound call** — `direction=Outbound`, `is_voicemail=0`, `context=public`, `call_flow=NULL`. Each of the three companies' `call_history` also shows a *second*, related row for the same window: an **Inbound** leg with a populated `call_flow` JSON describing an agent-distribution round ("Trying one at a time, in this order: `1000@<domain>`") — i.e. the outbound-dial leg the status check targeted is the A-leg of a call still in its very first moments, being originated toward an agent, before it has bridged.

**Reading, matching the orchestrator's own hypothesis in point 4:** this looks like a **timing gap in the rule, not uncertainty about a real event, and it will recur.** The dialplan stamps `company_uuid`/`user_uuid` onto a channel as one of its early actions, but if an agent's client checks recording status in the same instant the call is originated — before those `set` actions have executed and propagated — `uuid_getvar` on that channel returns empty for both variables, and the gate correctly cannot tell whose channel it is. All three admins were checking status on their **own** freshly-originated outbound calls (the caller's own extension is `1000`, matching the agent the distribution round is trying) — this is not a cross-tenant attempt at all, it is an **own-call check that arrived too early to be recognised as one**. If this reading is right, these three are a false-negative class (refuses a call that IS the caller's own), not a false-permissive one — the opposite direction of risk from the cross-tenant event above, and worth the design's attention for a different reason: report mode is correctly conservative here, but enforce mode would block an agent from checking their own brand-new call's recording status for the first moment or two of its life, every time, for every agent, platform-wide.

## Summary for the decision

| | count | what it means for enforce |
|---|---|---|
| own-call, allow | 97 | the gate is right almost all the time |
| channel-tenant-unknown | 3 | one caller pattern (own outbound leg, too early to be tagged) — likely a **timing false-negative**, not real uncertainty, and it recurs by design, not by chance |
| cross-tenant | 1 | ordinary agent, read-only action, does not recur for this caller or this channel, no visible legitimate cross-tenant workflow behind it |

Nothing here answers *should enforce be turned on* — that stays the owner's. It does answer, precisely, what today's report-mode data actually shows, which is what was asked for.
