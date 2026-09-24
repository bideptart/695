# In-call audit contract — recording pause/resume and every other in-call verb
**24 September 2026 · Section 6 (governance) → Section 7 (media) · status: CONTRACT, agreed shape for both halves; nothing deployed.**

## 1 · Why a contract before either half is built
Recording pause does not exist today (`/opt/recording-control/recording_control.py` has start and stop only; a stop+restart leaves two files and a gap, which fails a PCI-style pause). Section 7 builds the media verb; Section 6 builds the audit write. If the two are built apart, the pause ships without a reason and never gains one. So: **the reason is a required field on the event, validated at the relay before the verb is dispatched, and written to the audit table before the switch is told.**

## 2 · The event, browser → socket-api
Event name `record-control`. Payload:

| field | type | required | rule |
|---|---|---|---|
| `call_uuid` | string | yes | the leg the browser is on; socket-api proves tenant + ownership (e14/e16 identity, Step A) |
| `action` | `"pause"` \| `"resume"` \| `"start"` \| `"stop"` | yes | closed set; anything else refused |
| `reason_code` | string, closed set | **yes for `pause` and `stop`** | `PCI_CARD_ENTRY`, `CUSTOMER_REQUEST`, `PII_DISCLOSURE`, `LEGAL_PRIVILEGE`, `INTERNAL_CONSULT`, `OTHER` |
| `reason_text` | string ≤ 240 | **yes when `reason_code = OTHER`** | free text, stored verbatim |
| `client_ts` | ISO-8601 | yes | the browser's clock, stored beside the server's |

socket-api stamps `tenant_proof`, `domain`, `requested_extension`, `requested_by` from the verified token (same fields e14 uses), never from the payload.

> **Dependency (24 Sep):** the required `reason_code` on `pause`/`stop` (§2) and the audit row written before resume (§3a) are what make the policy default `recording_pause_allowed = true` (CA-B6b) defensible — an allowed pause is never an *unaudited* gap. If the reason is ever made optional, or the row no longer precedes resume, that default must change to `false`. Both files name each other.

## 3 · Refusals, in order, at socket-api (before anything reaches esl-manager)
1. identity not stamped / tenant mismatch → `record-control-refused {code:"identity"}` (the e14 shape);
2. `action` outside the set, or `reason_code` missing on pause/stop, or `OTHER` without `reason_text` → `record-control-refused {code:"reason-required"}`;
3. role lacks `recording.control` (a new workday key, P2 on the board — until it exists the relay allows any owner of the leg and logs `permission:"not-modelled"`);
4. **audit write failed → `record-control-refused {code:"audit-unavailable"}`** when `INCALL_AUDIT_FAILCLOSED=enforce`; in report mode (the shipped default, per the standing report-first rule) the verb proceeds and the failure is logged with `would_have_refused:true`.

Only after all four passes does socket-api publish to esl-manager. The switch never sees a pause without a recorded reason.

## 3a · Ordering and latency — the answer for `pause`, measured
The audit-before-dispatch order in §3 is right for every verb whose lateness is harmless (a transfer 800 ms late is still a transfer). It is wrong for **`pause`**, whose whole value is landing before the next digit. So `pause` is the one verb that is **dispatched first and audited in parallel**:

1. shape + identity checks (§3 steps 1–2) run first — they are local and take microseconds — so a pause without a reason still never reaches the switch;
2. socket-api generates the `audit_id` itself (UUID v4), publishes the pause to esl-manager **immediately**, and starts the audit write with the same `audit_id` at the same moment;
3. the fail-closed rule moves to the **other end of the window**: `resume`, `stop` and the call's own hang-up are refused (`audit-unavailable`) while the pause row is not yet confirmed, in enforce mode — recording cannot restart over an unrecorded pause; in report mode they proceed and the failure is logged `would_have_refused`. A pause row that never confirms is retried by the relay until the call ends, then raised as `incall-audit: unreconciled pause` (an alert line, not a silent gap).

Every other verb keeps §3 as written: write, then dispatch, **timeout 1500 ms**, slow-beyond-timeout treated as failed (report: warn + proceed; enforce: refuse).

**Measured on 181, 24 Sep ~15:40 UTC (load 0.4):** the socket-api→default-api localhost round-trip through the full middleware stack is **p50 1 ms, p90 1 ms, max 1 ms** over 20 requests; a single-row `company_audit_logs` insert from the CLI (including client start-up) is **5 6 6 6 6 ms** over 5 samples (probe rows deleted, 0 left). So the write-then-dispatch cost for the ordinary verbs is single-digit milliseconds today; the 1500 ms timeout is a ceiling for a sick database, not a budget. The exposure statement for the compliance write-up: **under a slow or failed audit path, an ordinary verb waits up to 1.5 s and then follows the mode; a pause never waits — its protection does not depend on the audit path at all, and the audit path's failure is caught at resume.**

**Prevention versus detection, stated for the auditor.** The refusal in step 3 can only reach endings that pass through socket-api: an API resume, an API stop, an API hang-up. A call also ends when the agent's device hangs up, when the far party hangs up, or when the network drops the leg — none of those pass through the relay and none can be refused by it. Those endings are covered by **detection**: the pending-pause retry runs until the call ends and, if the row never confirmed, raises `incall-audit: unreconciled pause` with the call uuid, actor and reason. So: **API-mediated endings — prevented; device, far-party and network endings — detected and alerted, not prevented.** A compliance statement must say both halves.

**`audit_id` is minted by socket-api before the first write attempt and never changes**: every retry of the write carries the same id, the NATS publish to esl-manager carries it, and esl-manager's `record-control-done {audit_id}` therefore correlates with the row even when the row lands after the switch has finished. A late row is a late row, not a second identity.

## 4 · The audit row (`company_audit_logs`, via default-api's C9 audit-outcome path)
| column | value |
|---|---|
| `action` | `call.record.pause` / `.resume` / `.start` / `.stop`; for the other verbs `call.transfer`, `call.park`, `call.unpark`, `call.hold`, `call.unhold`, `call.conference.add`, `call.conference.remove`, `call.conference.member` (mute/unmute/hold/drop), `call.hangup.other` |
| `outcome` | `succeeded` \| `rejected` (C9's own values) |
| `entity_type` / `entity_uuid` | `call` / the call uuid (column already widened to 255 on 22 Sep) |
| `actor_uuid`, `actor_extension`, `company_uuid`, `domain` | from the stamp |
| `meta` (JSON) | `{reason_code, reason_text, client_ts, target_uuid?, action_detail?, permission, enforce_mode}` |
| `refusal_code` | the code above when `outcome = rejected` |

Written **synchronously** by socket-api over its internal HTTP path to default-api (`axios`, `PRIVATE_CALL_SECRET` in `Authorization`, the same channel e21 governs), which inserts through the C9 writer so refusals and successes share one table and one retention rule. socket-api has no database of its own; NATS is fire-and-forget and cannot fail closed, so it is not the audit channel.

## 5 · What esl-manager (Section 7) receives
The existing NATS shape plus the stamped identity plus `audit_id` (the row id default-api returned). esl-manager performs the media action and, on completion, publishes `record-control-done {audit_id, result, fs_ts}`; socket-api patches the row's `meta.result`. A pause that the switch could not perform is therefore visible as `succeeded` at the relay and `result:"failed"` on the row — not silently absent.

## 6 · What the recording itself must carry (Section 7)
One file per call with pause segments marked in metadata (`pause_from`, `pause_to`, `reason_code`) — not two files. If the media layer can only stop/start, the two segments must be joined at the end with the pause window blanked and the metadata kept; the audit row is the source of truth for the window either way.

## 7 · Not in this contract
Announcing a resumed recording to the far party (policy field, C5, P2); who may pause (the `recording.control` key, P2); retention of `reason_text` (follows the audit table's rule).
