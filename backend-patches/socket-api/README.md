# IDENTITY_STAMP_V1 — caller identity on all seven in-call events, `socket-api`, 104.131.68.96

**Status: PREPARED. NOT APPLIED.** Written 28 Sep 2026 by the Section 7 (Cloud
PBX / WebRTC) session, at the orchestrator's instruction. Proven against
copies only — the live file on `104.131.68.96`
(`/opt/mcm-repos/socket-api/dist/src/index.js`) is untouched, and `socket-api`
was not restarted (it holds live socket connections; the orchestrator asked
that it not be touched while this is only prepared).

## Why this exists

Section 6 built a tenant-scoping gate for `esl-manager` (board row **CA-B10**)
and found it unusable before applying it: `esl-manager` can only check a
caller's identity against a call if that identity arrived with the event.
`socket-api`'s dispatcher — the loop that relays every in-call action from a
browser socket onto NATS for `esl-manager` to act on — only stamps
`requested_by` and `domain` (both read from the verified token, never the
browser) onto **two of seven** in-call event types: `call-transfer` always,
and `call-hangup` only when it carries a rescue flag. The other five —
`park-call`, `add-call-conf`, `remove-call-conf`, `call-seperate`,
`merge-call` — arrive at `esl-manager` with no caller identity at all, from
anyone. A gate that checks identity has nothing to compare for those five,
so enabling it would refuse them for every caller, permanently, which is why
Section 6 held **CA-B10** back rather than turn it on.

This patch stamps the same two fields, from the same source, onto all seven
event types. It does not touch `esl-manager` — Section 6 owns that file and
has a patch pending on it.

## Where the code actually lives, and why the diff looks the way it does

`/opt/mcm-repos/socket-api/dist/src/index.js` is a **webpack "eval" devtool
bundle** — a leftover of a development build config, not something specific
to this patch. Each module's real source sits inside its own `eval("...")`
call as a JSON-escaped string; `grep` for a literal like `"add-call-conf"`
finds nothing because the file on disk actually contains `\"add-call-conf\"`.
`patch_identity_stamp.py` locates the right module by searching *decoded*
content for `add-call-conf`, edits the decoded source, re-encodes it with the
same escaping (`json.dumps`, which matches JS string-literal escaping for
this content), and splices it back — verified byte-for-byte identical
**outside** that one module's span, both before and after.

## What it does

In the dispatcher's `for (let event of [...])` loop, right after
`data.type = event;` and before the two existing blocks:

```diff
--- socket-api SocketController.ts (decoded from the live bundle)
+++ patched
@@ -546,6 +546,20 @@
                 let data = _event === null || _event === void 0 ? void 0 : _event.data;
                 if (data) {
                     data.type = event;
+                    /* MCM_IDENTITY_STAMP: every in-call verb needs the caller's
+                       verified identity so a tenant gate downstream (esl-manager, CA-B10)
+                       has something to compare - before this, five of seven arrived with
+                       no requested_by/domain at all. Same source of truth as the two that
+                       already had it (the verified token on this socket), not a second
+                       path. Additive only: the two blocks below still run afterwards and
+                       may refine these same fields for their own purposes (call-transfer's
+                       extension check, the rescue supervisor fields) - this only
+                       guarantees every non-presence event carries them first. */
+                    if (event !== "presence") {
+                        const identityUser = (socket === null || socket === void 0 ? void 0 : socket.user) || {};
+                        data.domain = String(identityUser.domain || "").trim();
+                        data.requested_by = identityUser.uuid || identityUser.user_uuid || identityUser.userUuid || "";
+                    }
                     /* MCM_RESCUE_PIN: a supervisor ending a stuck call from the board; tenant and
                        requester come from the token and the line is written down. */
                     if (event === "call-hangup" && data.rescue) {
```

**Same source of truth, not a second path:** `identityUser.uuid || identityUser.user_uuid || identityUser.userUuid`
is the exact expression the two existing blocks already use, read from
`socket.user` — the value Section 6/whoever authenticates the socket has
already verified, never anything the browser sends in the event payload
itself.

**Additive, and the existing two blocks are provably unaffected** — proof
below shows their output is byte-identical before and after this patch.
`presence` is deliberately excluded: the orchestrator asked for seven event
types, and presence is not an in-call verb.

**Event shape:** the only change to any payload is that `domain` and
`requested_by` now exist (as empty strings, same as today, if the socket
genuinely carries no user) on five event types that previously omitted them
entirely. `esl-manager`'s dispatcher already switches purely on `n.type` and
reads whatever fields each handler needs — nothing about `n.type` or any
existing field's meaning changes.

## Files

| File | Purpose |
|---|---|
| `patch_identity_stamp.py` | Run on the target host. `--apply [path]` backs up the live file by name, applies the transform, verifies with `node --check` twice (the edited module alone, then the whole rebuilt bundle) before writing, and refuses if the marker is already present or the anchor doesn't match exactly once (drift protection). `--rollback <backup> [path]` restores it and re-checks syntax. Default path is the real one on `104.131.68.96`. |
| `test_dispatcher_isolated.js` | The proof harness — loads just the dispatcher's `for` loop (extracted, not paraphrased) with a fake `socket`/`NatsController_1`, fires all eight registered events, and prints what actually got published. Run as `node test_dispatcher_isolated.js original` / `... patched` against files this script itself produces. |

## Proof — run 28 Sep 2026 against copies, on 215, nothing live touched

**Step 1 — decode/re-encode round-trip, no edit, to prove the encoding is
lossless before trusting it with a real edit:**

```
module length (decoded): 57746
round-trip OK: decode -> re-encode reproduces the original byte-for-byte
```

**Step 2 — the isolated dispatcher, unpatched, fired for all 8 registered
events** (`socket.user` = a fake verified token with a domain and uuid):

```
=== original ===
add-call-conf    -> domain=undefined requested_by=undefined  [NO IDENTITY]
remove-call-conf -> domain=undefined requested_by=undefined  [NO IDENTITY]
call-seperate    -> domain=undefined requested_by=undefined  [NO IDENTITY]
merge-call       -> domain=undefined requested_by=undefined  [NO IDENTITY]
presence         -> domain=undefined requested_by=undefined  [NO IDENTITY]
call-hangup      -> domain=undefined requested_by=undefined  [NO IDENTITY]     (fired WITHOUT rescue:true)
park-call        -> domain=undefined requested_by=undefined  [NO IDENTITY]
call-transfer    -> domain="acme.mycountrymobile.com" requested_by="user-abc-123"  [HAS IDENTITY]
```

Matches the reported shape exactly: only `call-transfer` carries identity
before this patch.

**Step 3 — the same harness, patched:**

```
=== patched ===
add-call-conf    -> domain="acme.mycountrymobile.com" requested_by="user-abc-123"  [HAS IDENTITY]
remove-call-conf -> domain="acme.mycountrymobile.com" requested_by="user-abc-123"  [HAS IDENTITY]
call-seperate    -> domain="acme.mycountrymobile.com" requested_by="user-abc-123"  [HAS IDENTITY]
merge-call       -> domain="acme.mycountrymobile.com" requested_by="user-abc-123"  [HAS IDENTITY]
presence         -> domain=undefined requested_by=undefined  [NO IDENTITY]      (unchanged, out of scope on purpose)
call-hangup      -> domain="acme.mycountrymobile.com" requested_by="user-abc-123"  [HAS IDENTITY]
park-call        -> domain="acme.mycountrymobile.com" requested_by="user-abc-123"  [HAS IDENTITY]
call-transfer    -> domain="acme.mycountrymobile.com" requested_by="user-abc-123"  [HAS IDENTITY]
```

All seven in-call verbs now carry identity; `presence` is untouched, proving
the exclusion actually holds rather than being stamped anyway.

**Step 4 — the two pre-existing behaviours, proven unchanged, not just
assumed:**

- `call-transfer`'s own console line, present before and after, character for
  character: `[take-call] acme.mycountrymobile.com ext 2001 takes call-transfer-call-uuid`.
- `call-hangup` fired **with** `rescue:true` produces the identical captured
  payload before and after:
  `{"uuid":"rescue-uuid","rescue":true,"type":"call-hangup","domain":"acme.mycountrymobile.com","requested_by":"user-abc-123","supervisor_extension":"2001"}`
  — same fields, same values, same order.

**Step 5 — the whole edit, applied by the real tool (not hand-built) to a
copy of the real live file, matches the hand-built version exactly:**

```
$ cp <live-file-copy> /tmp/test-apply-target.js
$ python3 patch_identity_stamp.py --apply /tmp/test-apply-target.js
backed up: ... -> ....bak-identity-stamp-20260928-141026
installed: patched ...
$ diff /tmp/test-apply-target.js <independently-hand-built-patched-file>
(no output - identical)
```

**Step 6 — refusal and rollback, both proven:**

```
$ python3 patch_identity_stamp.py --apply /tmp/test-apply-target.js   # second time
REFUSING: ... already carries MCM_IDENTITY_STAMP - already applied?
exit code: 1

$ python3 patch_identity_stamp.py --rollback <backup> /tmp/test-apply-target.js
restored <backup> -> ..., syntax OK
$ diff <restored file> <original fresh fetch>
(no output - byte-for-byte identical)
```

**Step 7 — the whole rebuilt bundle, not just the edited module, passes
`node --check`** — both the module in isolation and the full spliced file.

## The in-flight-event question, answered rather than assumed moot

**This patch changes a file on disk. It does not, by itself, change anything
a running process does** — Node has already parsed and is executing the old
code; nothing here restarts `socket-api`, so as prepared, this patch has
**zero live effect** until someone restarts it, which is explicitly not
authorised yet.

**When it eventually is applied and `socket-api` restarts:** `socket-api` is
the *publisher* here, not the subscriber — `esl-manager` (the consumer of
`callfsevents`) is not touched or restarted by this change at all, and keeps
consuming the whole time. The only real question is what happens to an event
published in the last moment before `socket-api`'s own process exits for the
restart. **NATS core with JetStream disabled (confirmed on this host,
`/jsz` reports `"disabled": true`) means there is no persistence and
therefore no replay** — a message either reached NATS before the process
died or it did not; there is no backlog to misinterpret with new code later,
because there is no backlog at all. So the only real risk is the ordinary one
that already exists every time any live socket server restarts: an in-call
action a user takes in the exact instant of the restart may not be sent, the
same as today, unrelated to and not worsened by this patch. There is no
version-mismatch risk from a stale-shaped message being replayed into new
code, because nothing here is ever replayed.

## Applying it (not done — needs the orchestrator's or owner's go)

```bash
ssh mcm-backend-new
python3 /path/to/backend-patches/socket-api/patch_identity_stamp.py --apply
```

Prints the exact backup path. To roll back:

```bash
python3 patch_identity_stamp.py --rollback /opt/mcm-repos/socket-api/dist/src/index.js.bak-identity-stamp-<STAMP>
```

**This does not restart `socket-api`.** The running process keeps the old
code in memory until it is restarted separately, on its own authorization —
the same file-on-disk-versus-running-process distinction this project
already tracks everywhere else.

## What this does NOT do

- Does not touch `esl-manager` or its pending tenant gate (**CA-B10**) —
  Section 6's file, Section 6's patch.
- Does not restart `socket-api`.
- Does not itself enable any enforcement — it only gives a downstream gate
  something to compare. `CA-B10` is a separate, already-written change that
  is still Section 6's to apply.

## Independent audit — CONFIRMED

Re-run by Section 6, 28 Sep 2026, from a fresh fetch of the live file (not
this session's working copy), importing `patch_identity_stamp.py` and
`test_dispatcher_isolated.js` unmodified rather than retyping them. Every
claim above reproduced independently — full report:
`docs/audits/AUDIT-SOCKET-API-IDENTITY-STAMP-2026-09-28.md` (board row
**CA-B12**). Two things came out of that audit and are folded in here:

1. **The dispatcher for-loop is not the only one of its shape in this module.**
   There is a second, unrelated `for (let event of [...])` earlier in the same
   file, for chat/NATS events. A hand extraction that just finds the first
   `for (let event of` will grab the wrong one — the auditor did, once, and
   caught it with a syntax check before trusting it. `find_eval_string_span`
   already disambiguates correctly by searching *decoded* content for
   `"add-call-conf"` specifically, not by loop shape; this is now a comment in
   the script itself so nobody re-derives the mistake.
2. **`node_check()` used to check syntax at the literal destination path.**
   Node's `--check` refuses on a filename not ending in `.js` before it ever
   looks at syntax — never fires against the real deploy path, but the
   auditor's own test copy (`index.js.apply-target`) hit it. Fixed: `node_check`
   now verifies content through a guaranteed `.js`-suffixed temporary copy when
   the given path doesn't end in `.js`, so it checks the bytes, never the
   caller's filename. Re-verified after the fix: apply and rollback both still
   produce byte-identical output against a file named exactly that way.
