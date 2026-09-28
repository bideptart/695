# recording-control tenant gate — CA-Q29 (b) — host 104.131.68.96

**Status: TESTED. Not CONFIRMED. NOT APPLIED. NOT AUTHORIZED.** Built 26 Sep 2026 against the live
`/opt/recording-control/recording_control.py` (md5 `d40cf81ac3bdab7d868a7273becd7504`, 7,761 B, read
over ssh, read-only). Nothing on the host was written or restarted. The owner decides.

## The defect
`Handler.do_POST` verifies the caller's JWT as a boolean and throws the claims away; `find_call()`
reads the channel's `company_uuid` and records on it. Any valid login token from any tenant can
start/stop recording on any live call given its `sip_call_id`, and `action:"status"` reads state for
any id. Evidence: `docs/audits/CALL-CONTROL-PATH-104131-2026-09-26.md`, board CA-Q29.

## The gate (one patcher, five edits, marker `MCM_RECORDING_CONTROL_TENANT_GATE_V1`)
| rule | when | decision |
|---|---|---|
| own-call | JWT `uuid` == channel `user_uuid` (the dialplan sets it on user legs) | allow, no DB read |
| company | caller's `users.company_uuid` (pymysql, `DB_*` from the `.env` the file already reads `JWT_SECRET` from) == channel `company_uuid` | allow |
| cross-tenant | both known, different (or caller has no row) | refuse |
| channel-tenant-unknown | channel has neither `company_uuid` nor `user_uuid` | **refuse — chosen deliberately**: "uncertainty means do not" (the file's own rule); report mode measures how big this class is before anyone enforces |
| caller-company-lookup-failed | DB unreachable **and** the call is not the caller's own | unresolved → 503 in enforce, proceed in report. **The own-call rule is decided first and never touches the database** — an agent recording their own call is allowed with the DB down, in both modes; only the company rule becomes unavailable (default-api on this host has been crash-looping on lost DB connections since boot, so this is the observed state, not a hypothetical) |

All three actions (`start`, `stop`, `status`) are gated. **`RECORDING_CONTROL_TENANT_GATE` unset =
report**: one JSON line per decision on stderr (pm2 `recording-control` error log) naming decision,
rule, action, sip_call_id, both uuids, both companies — never the token — and the request proceeds
exactly as today. `enforce` answers 403 `{code:"tenant"}` / 503 `{code:"tenant-unresolved"}`.
Nothing on this host is authorized to enforce; the flip follows a full working day of clean
observation per the ORDER.

## Proof (scratch copy of the live bytes, 26 Sep)
* patcher: dry-run WOULD EDIT (5 edits) → apply `d40cf81a` → **`43463eb71500daa38777b58a485a68b7`**
  (compiles) → re-apply ALREADY APPLIED → rollback byte-exact `d40cf81a` → foreign hand-edit refused
  with the md5 to `--accept-md5` → accepted → byte-exact.
* `tests/gate.test.py <patched> <unpatched>`: the REAL `Handler` served on loopback, real HS256
  tokens, only FreeSWITCH (`fs_x`/`fs_script`) and `pymysql` stubbed — **21/21**: report mode
  proceeds + logs would-refuse for cross-tenant (start and status), own-call allows without DB,
  same-company allows, unknown channel would-refuse, DB-down would-unresolved, 401/404 unchanged;
  enforce: cross-tenant 403 with no FreeSWITCH write, own-call 200, unknown 403, DB-down 503.
  **Control: the unpatched file lets the cross-tenant start through (200, `uuid_record` issued) and
  writes no gate line.**

## Verifying the apply — mtime does NOT prove the process loaded the new file

The patcher calls `shutil.copystat(backup, path)` after writing, which **preserves the original
mtime** — the file will still read its pre-patch timestamp (e.g. `2026-09-02 08:05:04`) after being
rewritten. The usual "process started after the file's mtime" check therefore proves nothing here:
it would say "process newer" whether or not the new code ever loaded. **Prove loading instead by
comparing the process start time (`ps -o lstart=`) to the moment of the `--apply` run** (its own
stdout timestamp, or the backup filename's `-YYYYMMDD-HHMMSS` suffix) — if the process started after
that moment, the running code is the patched code; the file's own mtime is not evidence either way.
Found live on 104.131.68.96, 28 Sep 2026, applying this package.

## Deploy shape (whoever is authorized)
`python3 patch_recording_control_tenant_gate.py /opt/recording-control` (dry-run) → `--apply` →
`pm2 restart recording-control` (fork, restarts 0 as of 26 Sep) → a real record-button press must
produce one `recording-control-gate … "decision":"allow","rule":"own-call"` line; a cross-tenant
probe with a second tenant's token must log `would-refuse`. Rollback: `--rollback --apply`, restart.
Not verified on the host: that `user_uuid` is set on the web phone's own leg in practice (the dialplan
sets it in `build_user_dialplan`/`build_inbound_dialplan`; the report-mode line will show the rule
that fired, which is the measurement).
