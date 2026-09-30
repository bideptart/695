"""Route a transferred call instead of dropping it.

WHY. Press Transfer on a live call and both parties are cut off. Two separate
faults produce that one symptom, and this fixes both.

1. NOWHERE TO GO. When a REFER arrives, FreeSWITCH moves the OTHER leg - the
   person still on the line - into the context named by `force_transfer_context`
   in /etc/freeswitch/vars.xml, which on every box in this estate is `xfer`,
   and asks this service where the transfer target lives. Nothing here answered
   for that context, so the reply was NOT_FOUND; `dialplan/xfer.xml` is not
   included by freeswitch.xml and calls a `scripts/xfer.lua` that does not
   exist, so the static fallback found nothing either. The switch logs

       [WARNING] mod_dialplan_xml.c:669 Context xfer not found
       [NOTICE]  switch_core_state_machine.c:307 Hangup ... [NO_ROUTE_DESTINATION]

   and tears the call down the instant the button is pressed.

2. NOBODY HOME. Once the target IS resolved, the extension branch ends at
   `bridge` with nothing after it. On an ordinary internal call that is only
   rude - the leg being routed belongs to the person who dialled, so a failed
   bridge ends their own call. On a transfer the leg is the OUTSIDE CALLER, and
   the same empty tail hangs up on a customer who did nothing wrong. The
   ordinary case is a colleague who is not signed in:

       [NOTICE] Cannot create outgoing channel of type [user] cause: [USER_NOT_REGISTERED]
       [INFO]   Originate Failed.  Cause: NORMAL_UNSPECIFIED
       [NOTICE] Hangup ... [NORMAL_CLEARING]

WHAT IT DOES

  * `TRANSFER_CONTEXT` names the context, next to a note that vars.xml is where
    the name actually comes from and the two must agree.

  * `referring_party` reads the agent who pressed Transfer off the Referred-By
    header mod_sofia copies onto the leg it moves. On an outbound call the moved
    leg still carries the agent's own username, so this is belt and braces; on
    an inbound one the moved leg is the outside caller, whose username is a
    phone number matching no user in any tenant, and this header is the only
    thing on that channel naming the company.

  * The dispatch answers for the transfer context by taking the internal path
    with the agent as the caller and the transfer target as the destination -
    which is exactly what a transfer is. An extension target bridges, an
    external one goes out through the provider under the agent's own calling
    rules and caller ID, and a short number matching nobody is still refused
    rather than dialled on the public network.

  * `transfer_fallback_actions` gives the transferred caller somewhere to land
    when the person they were passed to does not pick up: that person's own
    after-ring rule, and their voicemail when they have no usable one - the
    same place a direct inbound call to them would end up. A rule of "hang up"
    does not count as usable here: choosing that for your own unanswered calls
    is not choosing it for a customer a colleague has just handed you.
    `hangup_after_bridge` is
    set alongside it, so a transfer that DOES connect still ends when the two
    of them hang up rather than falling through into voicemail.

Scoped to the transfer path. `build_user_dialplan` gains one keyword argument,
default False, and every existing caller passes nothing - an ordinary internal
call, an outbound call and the whole inbound dialplan come out byte for byte
as they do today. An external transfer target is left as it is: there is no
voicemail to fall back to on a number the company does not own.

Never raises: a fallback that cannot be built is left empty, which is exactly
today's behaviour.

Idempotent: a marker records that the change is present and a second run stops
before touching anything. Every anchor must match exactly once or the patch
refuses to write. The dispatch anchor accepts both the form that has never
been touched and the narrower `"xfer"`-in-the-tuple form already running on
mcm-new, and replaces either with the one path.
"""

import io
import os
import py_compile
import shutil
import sys
import time

PATH = sys.argv[1]
MARKER = "# transfer_context: a transferred call is routed, not dropped"

with io.open(PATH, encoding="utf-8") as handle:
    text = handle.read()

if MARKER in text:
    print("already applied: %s" % PATH)
    raise SystemExit(0)

EDITS = []


# --- 1. the context name, next to the other module constants ----------------

ANCHOR_CONST = 'NOT_FOUND_TPL = """<?xml version="1.0" encoding="UTF-8" standalone="no"?>'

CONST = MARKER + '''
#
# The context FreeSWITCH moves a transferred leg into. This service does not
# choose the name: it is `force_transfer_context` in /etc/freeswitch/vars.xml,
# and the two must say the same thing. If that file is ever changed, change
# this with it - a transfer landing in a context nothing answers for is a
# dropped call, not a misrouted one.
TRANSFER_CONTEXT = "xfer"

''' + ANCHOR_CONST

EDITS.append((ANCHOR_CONST, CONST, "the TRANSFER_CONTEXT constant"))


# --- 2. where a transferred caller lands when nobody picks up ----------------

ANCHOR_FALLBACK = '''    if kind == "HANGUP":
        return [{"application": "hangup", "data": "NORMAL_CLEARING"}]
    return []
'''

FALLBACK = ANCHOR_FALLBACK + '''

def transfer_fallback_actions(company_uuid, domain, target_ext, ring_seconds):
    """Where a transferred caller goes when the person they were passed to
    does not answer, is busy, or is not signed in.

    The leg being routed on a transfer is the OUTSIDE caller. Ending the
    dialplan at the bridge hangs up on them - the ordinary case being a
    colleague who is not registered - so they fall through to the same place a
    direct inbound call to that person would land: the person's own after-ring
    rule, and their voicemail when they have saved no usable one - a "hang up"
    rule included, because a transfer must always land somewhere.

    Returns [] and logs rather than raising: a fallback that cannot be built
    leaves the call behaving exactly as it does today.
    """
    try:
        plan = person_call_plan(person_record(company_uuid, target_ext),
                               target_ext, ring_seconds)
        route = plan.get("after_ring")
        if not route or route["type"] == "HANGUP":
            # A person may set "hang up" for calls that ring them directly, and
            # that is their business. It is not a licence to drop somebody a
            # colleague has just handed over mid-conversation, which is the
            # complaint this whole change exists to answer. Voicemail can be
            # listened to; a dropped call cannot. So on the transfer path the
            # fallback always lands somewhere, never nowhere.
            route = _own_voicemail(target_ext)
        actions = person_after_ring_actions(route, target_ext, domain, company_uuid)
        if actions:
            log("info", "transfer fallback", extension=target_ext,
                to=route.get("type"), value=route.get("value"))
        else:
            log("warn", "no transfer fallback for this person, the caller is dropped "
                        "if they do not answer", extension=target_ext)
        return actions
    except Exception as e:
        log("error", "transfer fallback could not be built, leaving the call as today: %s" % e,
            extension=target_ext)
        return []
'''

EDITS.append((ANCHOR_FALLBACK, FALLBACK, "transfer_fallback_actions"))


# --- 3. who pressed Transfer ------------------------------------------------

ANCHOR_REFERRER = '''def extract_username(params):'''

REFERRER = '''def referring_party(params):
    """The agent who pressed Transfer, as (extension, domain).

    Read off the Referred-By header that mod_sofia copies onto the leg it
    moves. ("", "") when the header is absent or unreadable, which leaves the
    caller to fall back on the leg's own username.
    """
    raw = params.get("variable_sip_h_Referred-By", "")
    match = re.search(r"sips?:([^@>;\\s]+)@([^>;\\s]+)", raw)
    if not match:
        return "", ""
    return strip_suffix(match.group(1).strip()), match.group(2).strip()


''' + ANCHOR_REFERRER

EDITS.append((ANCHOR_REFERRER, REFERRER, "referring_party"))


# --- 4. the extension branch, given a tail on the transfer path -------------

ANCHOR_BRANCH = '''def build_user_dialplan(params, user, domain):
    dest = params.get("Hunt-Destination-Number", params.get("Caller-Destination-Number", ""))
    context = params.get("Caller-Context", params.get("Hunt-Context", "default"))'''

BRANCH = '''def build_user_dialplan(params, user, domain, transfer=False):
    """`transfer` says this destination was reached by transferring a live
    call, so the leg being routed is the other party rather than the person
    who dialled. Everything about the routing is the same; what changes is
    that a bridge which fails must not end the call. Default False: every
    existing caller comes out byte for byte as it does today."""
    dest = params.get("Hunt-Destination-Number", params.get("Caller-Destination-Number", ""))
    context = params.get("Caller-Context", params.get("Hunt-Context", "default"))'''

EDITS.append((ANCHOR_BRANCH, BRANCH, "the build_user_dialplan signature"))

ANCHOR_ACTIONS = '''            log("info", "internal call", src=caller_ext, dst=dest_clean, domain=domain)
            actions = [
                {"application": "set", "data": f"sip_h_X-Domain={domain}"},
                {"application": "set", "data": f"company_uuid={company_uuid}"},
                {"application": "set", "data": f"user_uuid={user_uuid}"},
                {"application": "set", "data": f"call_dialed=Y"},
                {"application": "set", "data": f"local_call_flag=Y"},
                {"application": "set", "data": f"effective_caller_id_name={caller_name}"},
                {"application": "set", "data": f"effective_caller_id_number={caller_ext}"},
                {"application": "set", "data": f"call_timeout={company_ring_seconds(domain_to_dbname(domain), company_uuid)}"},
                {"application": "set", "data": "continue_on_fail=true"},
                {"application": "bridge", "data": f"user/{dest_clean}_web@{domain},user/{dest_clean}@{domain}"},
            ]
            return build_internal_xml(context, f"user-{dest_clean}", actions)'''

ACTIONS = '''            log("info", "transfer" if transfer else "internal call",
                src=caller_ext, dst=dest_clean, domain=domain)
            ring_seconds = company_ring_seconds(domain_to_dbname(domain), company_uuid)
            actions = [
                {"application": "set", "data": f"sip_h_X-Domain={domain}"},
                {"application": "set", "data": f"company_uuid={company_uuid}"},
                {"application": "set", "data": f"user_uuid={user_uuid}"},
                {"application": "set", "data": f"call_dialed=Y"},
                {"application": "set", "data": f"local_call_flag=Y"},
                {"application": "set", "data": f"effective_caller_id_name={caller_name}"},
                {"application": "set", "data": f"effective_caller_id_number={caller_ext}"},
                {"application": "set", "data": f"call_timeout={ring_seconds}"},
                {"application": "set", "data": "continue_on_fail=true"},
            ] + ([
                # Without this a transfer that DOES connect falls through into
                # the fallback below the moment the two of them hang up, and
                # the caller who has just finished talking hears a voicemail
                # beep. `continue_on_fail` above is the other half: it is what
                # lets a bridge that never connected reach that fallback at all.
                {"application": "set", "data": "hangup_after_bridge=true"},
            ] if transfer else []) + [
                {"application": "bridge", "data": f"user/{dest_clean}_web@{domain},user/{dest_clean}@{domain}"},
            ] + (transfer_fallback_actions(company_uuid, domain, dest_clean, ring_seconds)
                 if transfer else [])
            return build_internal_xml(context, f"user-{dest_clean}", actions)'''

EDITS.append((ANCHOR_ACTIONS, ACTIONS, "the internal-extension actions"))


# --- 5. the dispatch --------------------------------------------------------

TAIL_DISPATCH = '''            user = lookup_user(domain, username)
            if user:
                response = build_user_dialplan(params, user, domain)
            else:
                log("warn", "user not found for dialplan", user=username, domain=domain)'''

HEAD_UNTOUCHED = '''        response = NOT_FOUND_TPL

        if context in ("internal", "default") and domain and username:
'''

HEAD_MCM_NEW = '''        response = NOT_FOUND_TPL

        # "xfer" is the context FreeSWITCH routes a REFER target through when
        # someone transfers a live call. It was not listed here, so every
        # transfer got NOT_FOUND back, had nowhere to go, and the switch tore
        # down BOTH legs - the caller and the agent were cut off together.
        #
        # A transfer target is just a destination dialled by the same user in
        # the same tenant, so it takes exactly the internal path: the request
        # carries the same domain and username, and dest is the extension or
        # external number being transferred to.
        if context in ("internal", "default", "xfer") and domain and username:
'''

NEW_DISPATCH = '''        response = NOT_FOUND_TPL

        # A transfer. FreeSWITCH has moved the OTHER leg - the person still on
        # the line - into TRANSFER_CONTEXT and is asking where the transfer
        # target lives. Answer for it or the switch has no route, and no route
        # on an established leg means hang up: both parties cut off the instant
        # Transfer is pressed.
        #
        # A transfer target is an ordinary destination dialled by the agent who
        # pressed the button, so it takes the internal path unchanged. The moved
        # leg usually still carries that agent's username and X-Domain; when it
        # does not - an inbound caller's leg is named by their phone number -
        # Referred-By names them instead.
        if context == TRANSFER_CONTEXT:
            ref_user, ref_domain = referring_party(params)
            xfer_domain = domain or ref_domain
            user = lookup_user(xfer_domain, username) if xfer_domain and username else None
            if not user and ref_user and ref_domain:
                xfer_domain = ref_domain
                user = lookup_user(xfer_domain, ref_user)
            if user:
                response = build_user_dialplan(params, user, xfer_domain, transfer=True)
            else:
                log("warn", "transfer owner not found, the call cannot be routed",
                    user=strip_suffix(username), referred_by=ref_user, domain=xfer_domain)
        elif context in ("internal", "default") and domain and username:
''' + TAIL_DISPATCH

matched = [head for head in (HEAD_UNTOUCHED, HEAD_MCM_NEW) if text.count(head + TAIL_DISPATCH) == 1]
if len(matched) != 1:
    raise SystemExit("the dispatch is in neither shape this patch knows (matched %d) "
                     "- nothing written" % len(matched))
EDITS.append((matched[0] + TAIL_DISPATCH, NEW_DISPATCH, "the dispatch"))


# Every anchor exactly once, checked before a single one is applied, so a file
# that has drifted is left as it was rather than half-patched.
for old, _new, label in EDITS:
    count = text.count(old)
    if count != 1:
        raise SystemExit("no single match for %s (found %d) - nothing written" % (label, count))

for old, new, _label in EDITS:
    text = text.replace(old, new)

# The helpers must land above their first use, or the first transfer of the day
# raises NameError inside the request handler and the caller is dropped exactly
# as before, with a stack trace instead of a reason.
for helper, user_of_it in (("def transfer_fallback_actions(", "def build_user_dialplan("),
                           ("def referring_party(", "class DialplanHandler("),
                           ("TRANSFER_CONTEXT = ", "class DialplanHandler(")):
    if text.index(helper) > text.index(user_of_it):
        raise SystemExit("%s landed below %s - nothing written" % (helper, user_of_it))

backup = "%s.bak-transfer-context-%s" % (PATH, time.strftime("%Y%m%d-%H%M%S"))
shutil.copy2(PATH, backup)

with io.open(PATH, "w", encoding="utf-8") as handle:
    handle.write(text)

try:
    py_compile.compile(PATH, doraise=True)
except py_compile.PyCompileError as e:
    shutil.copy2(backup, PATH)
    raise SystemExit("patched file does not compile, original restored: %s" % e)

print("patched %s (backup %s)" % (PATH, os.path.basename(backup)))
