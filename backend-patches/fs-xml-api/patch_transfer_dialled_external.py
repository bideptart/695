"""The third transfer rule: handing a call WE dialled to an outside number.

Admin > Company > Calling permissions stores three switches under
`company_calling_permissions.transfers`:

    allow_external               hand a live call to a number outside the company
    allow_international          ...and let that number be abroad
    allow_outbound_call_external hand a call WE DIALLED OUT to an outside number

The first two are enforced on the switch already - `external_transfer_allowed`
and `international_transfer_allowed`, checked on the transfer path, refusing
with CALL_REJECTED. Verified in the live file from 104.194.8.181 on 21 Sep 2026.
The third is read by NOTHING on the switch: `allow_outbound_call_external`
appears 0 times in that file. The browser explains it; nothing enforces it.

Why it is its own rule: it is the classic toll-fraud shape. Somebody dials out on
the company's account, then transfers that call to a second outside number and
hangs up - two outside parties talking, the company paying for both legs, nobody
from the company on the line.

HOW THE SWITCH KNOWS THE CALL WAS DIALLED OUT. The transfer dispatch already
works it out and throws the answer away. FreeSWITCH moves the OTHER leg into the
transfer context. If that leg still carries the agent's own username, the agent
dialled the call; if the dispatch has to fall back on Referred-By, the leg is an
outside caller and the call came in. This keeps that answer and passes it on.

WHAT IS DELIBERATELY UNCHANGED
  * Setting absent, null or unreadable -> allowed. Same direction as the other
    two: a company that never opened the page keeps working transfers.
  * An inbound call handed outside -> this rule never applies; allow_external
    alone decides, exactly as today.
  * A transfer to an extension -> never reaches this branch at all.
  * `build_user_dialplan` gains one keyword, default False; every existing
    caller passes nothing and gets byte-for-byte today's behaviour.

IDEMPOTENT. A second run says "already applied" and exits 0. Every anchor must
match exactly once or nothing is written.

    python3 patch_transfer_dialled_external.py /path/to/dialplan_service.py
"""

import io
import sys

PATH = sys.argv[1]
with io.open(PATH, encoding="utf-8") as handle:
    text = handle.read()

if "def dialled_call_external_transfer_allowed(" in text:
    print("already applied - %s already enforces allow_outbound_call_external" % PATH)
    sys.exit(0)


def once(old, new, label):
    global text
    count = text.count(old)
    if count != 1:
        raise SystemExit("ABORT: anchor '%s' matched %d times, need exactly 1 - nothing written" % (label, count))
    text = text.replace(old, new, 1)


# 1. the reader, beside its two siblings
once(
    'def build_user_dialplan(params, user, domain, transfer=False):',
    '''def dialled_call_external_transfer_allowed(db_name):
    """Whether this company allows a call IT DIALLED to be handed to an outside
    number. Stored at company_calling_permissions.transfers.
    allow_outbound_call_external. Fail-open when unset or unreadable, like
    external_transfer_allowed - only an explicit false restricts."""
    try:
        transfers = _as_object(_as_object(company_section(db_name, "company_calling_permissions")).get("transfers"))
        if "allow_outbound_call_external" in transfers:
            return bool(transfers.get("allow_outbound_call_external"))
        return True
    except Exception:
        return True


def build_user_dialplan(params, user, domain, transfer=False, transfer_dialled=False):''',
    "build_user_dialplan signature",
)

# 2. the gate, straight after the external-transfer gate it belongs with
once(
    '''        return build_internal_xml(context, "xfer-blocked-%s" % dest, actions)
''',
    '''        return build_internal_xml(context, "xfer-blocked-%s" % dest, actions)

    # The third transfer rule: a call WE dialled, handed on to an outside number.
    # `transfer_dialled` comes from the dispatch, which knows because the moved
    # leg still carries the agent's own username. Fail-open, like its siblings.
    if transfer and transfer_dialled and not dialled_call_external_transfer_allowed(domain_to_dbname(domain)):
        log("warn", "external transfer of a dialled call refused by company policy",
            src=caller_ext, dst=dest, domain=domain)
        actions = [
            {"application": "set", "data": "call_blocked=dialled-call-external-transfer-not-allowed"},
            {"application": "hangup", "data": "CALL_REJECTED"},
        ]
        return build_internal_xml(context, "xfer-blocked-dialled-%s" % dest, actions)
''',
    "external transfer gate tail",
)

# 3. the dispatch keeps the answer it already worked out
once(
    '''            user = lookup_user(xfer_domain, username) if xfer_domain and username else None
            if not user and xfer_domain and username:
                user = room_phone_user(xfer_domain, username)
            if not user and ref_user and ref_domain:''',
    '''            user = lookup_user(xfer_domain, username) if xfer_domain and username else None
            if not user and xfer_domain and username:
                user = room_phone_user(xfer_domain, username)
            # The moved leg names one of OUR people, so that person dialled this
            # call. When it names nobody, the leg is an outside caller and the
            # Referred-By fallback below finds the agent instead.
            xfer_leg_is_ours = bool(user)
            if not user and ref_user and ref_domain:''',
    "transfer dispatch lookup",
)
once(
    "                response = build_user_dialplan(params, user, xfer_domain, transfer=True)",
    "                response = build_user_dialplan(params, user, xfer_domain, transfer=True,\n"
    "                                               transfer_dialled=xfer_leg_is_ours)",
    "transfer dispatch call",
)

with io.open(PATH, "w", encoding="utf-8") as handle:
    handle.write(text)
print("patched %s" % PATH)
