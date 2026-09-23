"""socket-api dist/src/index.js - stamp identity on EVERY event that can move,
merge, park, separate or transfer a channel, not only the two that kill one.

Chained AFTER e14 (MCM_HANGUP_TENANT_V2), which is chained after e09. Live on
104.194.8.181 (`mcm-api-new`, hostname `reliablesite`) at
/var/www/prod/socket-api/dist/src/index.js. Re-hashed at the start of this
revision: md5 93518945669af4363c6c261adae54400, 100,560 bytes, mtime
2026-09-21 14:03:35 - unchanged. Byte copy in live-bytes/20260921-1403/.

WHY THIS EXISTS. e14 stamped `call-hangup` and `remove-call-conf`, the two
events that reach `uuid_kill`. The sweep in ../RESCUE-HANGUP-EVIDENCE.md found
that SIX more events in the same nine-event loop reach a channel-affecting ESL
command with a browser-supplied identifier:

  call-transfer        uuid_setvar x7, uuid_transfer
  call-seperate        uuid_setvar, uuid_transfer
  merge-call           uuid_transfer x2, conference ... dial
  add-call-conf        uuid_transfer, conference ... dial
  park-call            valet_info, valet_park
  conf-member-control  conference mute/deaf  (another lane's guard, see the WARNING)

e15's guard can only compare a channel's tenant with a tenant it can TRUST, and
`tenant_proof === "socket-api"` is the only thing that counts. e14 deletes that
field on all nine events and writes it back on two, so the other six arrive
with nothing to compare against. This edit writes it back on all eight that can
act. `presence` has no `case` in esl-manager's dispatch and is left alone.

WHAT IT DOES, in three edits.

  1  The condition on e14's stamp block widens from two events to the eight
     that can act. Everything inside the block is e14's and is unchanged: the
     same `ensureVerifiedUser`, the same overwrite of `domain`, `requested_by`,
     `requested_extension`, `supervisor_extension` and `extension` from the
     verified token, the same minted reach, the same `tenant_proof`, and the
     same report-default refusal under HANGUP_IDENTITY_ENFORCE.

     `conf-member-control` and `call-transfer` each keep their OWN later block
     (MCM_CONF_MEMBER_CTL and MCM_TAKE_CALL). Those blocks re-stamp the same
     three fields from the same token and refuse a blank one, so running after
     this stamp is idempotent and their behaviour is untouched.

  2  More browser-named aliases are deleted beside e14's `b_leg_uuid` /
     `bLegUuid`: `forward_value`, `forwardValue`, `forward_name`, `forwardName`
     and `name`. In `transferUuid` these feed
     `a = e.value||e.forward_value||e.forwardValue||e.extension` and
     `r = V(String(e.name||e.forward_name||e.forwardName||a))`, and `r` is
     written to the channel by SEVEN `uuid_setvar` calls, one of which is
     `sip_h_X-ForwardName`. `V()` decodes percent-escapes, so `%0A` in that
     field would put a newline into an ESL command line. Nothing in this
     repository sends any of the five - measured, with `call_uuid` (6 senders)
     and `confId` (4) as the positive controls - so deleting them changes no
     legitimate caller. e17 refuses the same shapes at the switch, so either
     half alone is safe.

  3  A refusal now also emits `call-control-refused`. The documented
     `call-hangup-refused` contract (../README.md section 4) is UNCHANGED and
     still emitted for `call-hangup` and `remove-call-conf`, so nothing that
     listens for it breaks; the new name is additive and covers the six other
     events. When the client supplied an acknowledgement callback the answer
     still goes through it and no event is emitted at all.

THE STAMP IS UNCONDITIONAL. THE REFUSAL IS NOT. `HANGUP_IDENTITY_ENFORCE`
ships unset and is BLOCKED (README section 4, precondition 1): anything but the
exact word `enforce` writes one would-refuse line and lets the request through.

WHAT THIS FILE IS. A webpack bundle whose modules are eval()-wrapped string
literals: newlines are the two characters backslash-n and quotes are
backslash-quote. Every inserted line contains NO double quote and NO newline.
"""

MARKER = "MCM_CALLCTL_IDENTITY_V1"

# The eight events in the nine-event loop that reach a channel-affecting ESL
# command. `presence` is the ninth and has no `case` in esl-manager's dispatch.
ACTING = [
    "call-hangup",
    "remove-call-conf",
    "call-transfer",
    "call-seperate",
    "merge-call",
    "add-call-conf",
    "park-call",
    "conf-member-control",
]

# ---------------------------------------------------------------- anchor C1
# e14's condition, exactly as e14 writes it into the eval string.
OLD_COND = "                    if (event === 'call-hangup' || event === 'remove-call-conf') {\\n"
NEW_COND = (
    "                    /*" + MARKER + " -- every event in this loop that can move, merge, park,"
    " separate, transfer or end a channel is stamped, not only the two that kill one."
    " See edits/e16_socket_callctl_identity.py.*/\\n"
    "                    if ([" + ", ".join("'" + e + "'" for e in ACTING) + "].indexOf(event) !== -1) {\\n"
)

# ---------------------------------------------------------------- anchor C2
OLD_DELETES = "                        delete data.bLegUuid;\\n"
NEW_DELETES = (
    OLD_DELETES
    + "                        delete data.forward_value;\\n"
    + "                        delete data.forwardValue;\\n"
    + "                        delete data.forward_name;\\n"
    + "                        delete data.forwardName;\\n"
    + "                        delete data.name;\\n"
)

# ---------------------------------------------------------------- anchor C3
OLD_EMIT = (
    "if (socket && typeof socket.emit === 'function') { socket.emit('call-hangup-refused', out); } "
)
NEW_EMIT = (
    "if (socket && typeof socket.emit === 'function') { "
    "if (event === 'call-hangup' || event === 'remove-call-conf') { socket.emit('call-hangup-refused', out); } "
    "socket.emit('call-control-refused', out); } "
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "socket-api (104.194.8.181, /var/www/prod/socket-api/dist)",
    "target": "src/index.js",
    # Informational. The live file moved on 21 Sep 14:03; require_md5 is what refuses.
    "expected_md5": "93518945669af4363c6c261adae54400",
    # THE CHAIN PIN. This edit stacks on e09 + e14 and on nothing else tested.
    "require_md5": [
        "a73ad0aafe814d92ba54312227e838d7",
        "bfaeb7a0b92eb7627156e7a4c1c3fb11",
        "0026139b633da82875f5dec02244e018",
        "1800581ffd4e0b7c3079ba125f4763a4",
        "197ea66c48dbadd34914363bff90ec79",
    ],
    "require_md5_notes": {
        "1800581ffd4e0b7c3079ba125f4763a4":
            "the 22 Sep 11:40 live bytes with e09 and e14 applied",
        "197ea66c48dbadd34914363bff90ec79":
            "the SAME bytes redacted, with e09 and e14 applied",
        "a73ad0aafe814d92ba54312227e838d7": "the 21 Sep 14:03 live bytes with e09 and e14 applied",
        "bfaeb7a0b92eb7627156e7a4c1c3fb11":
            "the SAME bytes with the 259-byte secret redacted - the replica in this repository. See docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md",
        "0026139b633da82875f5dec02244e018": "the 15 Sep pinned replica with e09 and e14 applied",
    },
    "anchors": [
        (OLD_COND, 1),
        (OLD_DELETES, 1),
        (OLD_EMIT, 1),
        # e14 must already be on the file: this edit widens e14's own block.
        ("MCM_HANGUP_TENANT_V2", 3),
        ("delete data.tenant_proof;", 1),
        ("mcmRefuseHangup", 2),
        # e09 must already be on the file: the block it widens calls this.
        ("mcmMonitorScopeNow", 4),
        # The six events this edit now stamps must really be in that loop.
        ('\\"call-transfer\\",', 1),
        ('\\"call-seperate\\",', 1),
        ('\\"merge-call\\",', 1),
        ('\\"add-call-conf\\",', 1),
        ('\\"park-call\\",', 1),
        ('\\"conf-member-control\\",', 1),
        # Positive controls, in the same file, that the search can see presence.
        ("ensureVerifiedUser", 5),
        ("MCM_VERIFIED_TENANT_V1", 4),
        ("eslPublishConfernceEvents", 3),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("stamp every acting event in the loop, not only the two kill paths", OLD_COND, NEW_COND, 1),
        ("delete the browser-named transfer aliases too", OLD_DELETES, NEW_DELETES, 1),
        ("a refusal also emits call-control-refused, additively", OLD_EMIT, NEW_EMIT, 1),
    ],
    "install": [],
    "guard_keys": [],
}
