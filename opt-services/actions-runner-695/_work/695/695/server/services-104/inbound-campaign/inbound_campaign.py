"""MCM_INBOUND_CAMPAIGN_V1 - a customer who calls in reaches the campaign that
owns them, and the agent's phone is told which campaign and which lead.

Installed next to dialplan_service.py (/opt/fs-xml-api-1.2.5) and called from
three small hooks the patcher adds there (patch_dialplan_inbound_campaign.py).
Everything in this file is plain logic over whatever the hooks hand it, so it
is tested without a switch, a database or a queue service
(inbound_campaign_test.py).

Where a call goes, most specific first (decided 15 Oct 2026):

  1. NUMBER  The dialled number's rule, as it stands right now, points at a
             campaign's queue: a running campaign holding the number ("send all
             calls to this team while it runs"), or a number pointed at a
             campaign queue by hand. The number's own rule already sends the
             call there; this only adds the campaign's identity to the call.
  2. LEAD    The caller is a lead (a campaign_numbers row) of a RUNNING
             campaign of the same company, and that campaign's queue has
             somebody on duty. The call goes to that queue, whatever company
             number was dialled. Among several such campaigns: one whose
             caller ID is the dialled number first, then the most recently
             touched lead.
  3. The number's ordinary rule, exactly as before.

Every call that lands in a campaign queue from outside carries, on the
caller's channel, the headers FreeSWITCH copies onto the INVITE it sends each
agent (sip_h_* is copied to the B-leg; see header_actions):

  X-CampaignUuid, X-CampaignName (URL-encoded), X-CampaignType (dialMethod),
  X-CampaignInbound: 1, X-CampaignRoute: NUMBER | LEAD,
  X-CampaignNumberUuid (the lead row, when the caller is one of THIS
  campaign's leads), X-ContactUuid, X-ContactName (URL-encoded),
  X-ContactType: LEAD | CONTACT | UNKNOWN, X-ContactVip: 1 (when the contact
  is marked VIP), X-ContactNumber / X-DisplayNumber (the caller, E.164),
  X-QueueEnteredAt (epoch seconds, for the "waited 0:41" on the offer),
  X-AutoAnswer: false (offered to the agent, never picked up unseen).

When the queue gives up with nobody connected, the caller is never dropped in
silence: the dialplan sends the call to FALLBACK_DEST and fallback_plan()
decides - a NUMBER call to the campaign's voicemail box, a LEAD call back to
the dialled number's ordinary rule (rule 3), anybody already connected to
somebody: hang up as before.

Nothing in this file writes anything.
"""
import re
import time
from urllib.parse import quote

MARK = "MCM_INBOUND_CAMPAIGN_V1"

# The destination the dialplan transfers a queue caller to once the queue
# script returns. Not a number anybody can dial into anything: the handler
# only acts on channel variables this dialplan set itself.
FALLBACK_DEST = "mcm-inbound-fallback"

ROUTE_NUMBER = "NUMBER"
ROUTE_LEAD = "LEAD"

# Every header this feature may put on a call, so the LEAD fallback can take
# them all off again before the call goes back to the number's own rule (a
# person rung by that rule must not see somebody else's campaign).
HEADERS = (
    "X-CampaignCallback", "X-CampaignUuid", "X-CampaignName", "X-CampaignType",
    "X-CampaignNumberUuid", "X-CampaignInbound", "X-CampaignRoute",
    "X-ContactUuid", "X-ContactName", "X-ContactType", "X-ContactVip",
    "X-ContactNumber", "X-DisplayNumber", "X-QueueEnteredAt", "X-AutoAnswer",
)

# How long a caller's lead rows are remembered. Short: a lead uploaded a
# minute ago must be recognised on their next call.
LEAD_CACHE_SECONDS = 15
# How many lead rows / candidate campaigns are looked at for one caller.
LEAD_SCAN_LIMIT = 20
CANDIDATE_LIMIT = 3
# How far a number's "rule before the campaign" chain is followed.
PREVIOUS_RULE_DEPTH = 4

# Queue-service duty states (queue_agent_service.py) that mean "joined this
# campaign and working": somebody who will take the call now or shortly.
ON_DUTY_STATES = ("available", "busy", "on-a-call", "wrapping-up", "offered", "reserved")
# Reasons the queue service gives for a person it will not ring that mean the
# person cannot be rung at all, whatever their state.
UNREACHABLE_REASONS = ("no-contact", "suspended")

_EXT = re.compile(r"^\d{2,10}$")
_HEX24 = re.compile(r"^[0-9a-fA-F]{24}$")

_lead_cache = {}
_lead_cache_at = {}


def _noop_log(*_a, **_k):
    return None


def as_object(value):
    return value if isinstance(value, dict) else {}


def number_variants(value):
    """The spellings one number is stored under ('+1415...', '1415...',
    '415...'). Same rule as the switch's campaign callback lookup."""
    digits = "".join(c for c in str(value or "") if c.isdigit())
    if len(digits) < 6:
        return []
    out = {digits, "+" + digits}
    if len(digits) == 10:
        out.add("1" + digits)
        out.add("+1" + digits)
    if len(digits) == 11 and digits.startswith("1"):
        out.add(digits[1:])
        out.add("+" + digits[1:])
    return sorted(out)


def e164(value):
    """The caller's number as one safe token: '+' and digits only."""
    digits = "".join(c for c in str(value or "") if c.isdigit())
    if not digits:
        return ""
    return "+" + digits


def _id(value):
    return str(value or "").strip()


def _object_id(value):
    """A bson ObjectId for a 24-hex id, else None (never raises)."""
    text = _id(value)
    if not _HEX24.match(text):
        return None
    try:
        from bson import ObjectId
        return ObjectId(text)
    except Exception:
        return None


def _ts(value):
    """Sortable time of a document field (datetime, number or missing)."""
    if value is None:
        return 0.0
    if hasattr(value, "timestamp"):
        try:
            return float(value.timestamp())
        except Exception:
            return 0.0
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


# --------------------------------------------------------------------------
# Rule 1: does the number belong to a campaign?
# --------------------------------------------------------------------------

def rule_queue_id(rule):
    """The queue id a number's rule points at, or '' for any other rule."""
    rule = as_object(rule)
    if str(rule.get("type") or "").strip().upper() != "QUEUE":
        return ""
    return _id(rule.get("value"))


def campaign_of_queue(queues, queue_id):
    """(queue document, campaign document) for a campaign queue, else
    (queue or None, None). The queue record names its campaign."""
    oid = _object_id(queue_id)
    if oid is None:
        return None, None
    queue = queues.find_one({"_id": oid}, {
        "name": 1, "extension": 1, "campaign_uuid": 1, "company_uuid": 1, "domain": 1, "type": 1})
    if not queue:
        return None, None
    campaign_oid = _object_id(queue.get("campaign_uuid"))
    if campaign_oid is None:
        return queue, None
    campaign = queues.database["campaigns"].find_one({"_id": campaign_oid}, {
        "name": 1, "dialMethod": 1, "campaignStatus": 1, "callerId": 1, "company_uuid": 1,
        "domain": 1, "createdById": 1, "members": 1, "queue_uuid": 1,
        "settings.inbound": 1, "settings.operational_hours.closed_hour_action": 1,
    })
    return queue, campaign


# --------------------------------------------------------------------------
# Rule 2: is the caller a lead of a running campaign with people on duty?
# --------------------------------------------------------------------------

def queue_has_agents(view):
    """True when the queue service's /deliverable answer names at least one
    person who is joined and working (free now, or on a call / wrap-up and
    free shortly). None, an error or an unknown answer is False: with no
    reliable answer the caller keeps the number's own rule."""
    view = as_object(view)
    if not view.get("found"):
        return False
    for agent in view.get("agents") or ():
        agent = as_object(agent)
        if agent.get("deliverable") is True:
            return True
        state = str(agent.get("state") or "").strip().lower()
        why = str(agent.get("why") or "").strip().lower()
        if state in ON_DUTY_STATES and why not in UNREACHABLE_REASONS:
            return True
    return False


def _caller_leads(tenant, company_uuid, caller_variants, campaign_ids, now):
    key = (company_uuid, caller_variants[0], tuple(sorted(str(i) for i in campaign_ids)))
    if key in _lead_cache and (now - _lead_cache_at.get(key, 0)) < LEAD_CACHE_SECONDS:
        return _lead_cache[key]
    query = {"contactNumber": {"$in": caller_variants}, "campaignId": {"$in": list(campaign_ids)}}
    if company_uuid:
        query["company_uuid"] = company_uuid
    rows = list(tenant["campaign_numbers"].find(query, {
        "campaignId": 1, "contactId": 1, "contactName": 1, "contactNumber": 1, "updatedAt": 1,
    }).sort("updatedAt", -1).limit(LEAD_SCAN_LIMIT))
    _lead_cache[key] = rows
    _lead_cache_at[key] = now
    return rows


def order_candidates(leads, campaigns_by_id, did_variants):
    """(lead, campaign) pairs, best first: a campaign whose caller ID is the
    dialled number, then the most recently touched lead. One pair per
    campaign."""
    did_set = set(did_variants)
    pairs = []
    seen = set()
    for lead in leads:
        cid = _id(lead.get("campaignId"))
        campaign = campaigns_by_id.get(cid)
        if campaign is None or cid in seen:
            continue
        seen.add(cid)
        caller_ids = campaign.get("callerId") or []
        if isinstance(caller_ids, str):
            caller_ids = [caller_ids]
        owns_did = any(v in did_set for c in caller_ids for v in number_variants(c))
        pairs.append((0 if owns_did else 1, -_ts(lead.get("updatedAt")), lead, campaign))
    pairs.sort(key=lambda p: (p[0], p[1]))
    return [(p[2], p[3]) for p in pairs]


def lead_route(dest, caller, did_row, queues, number_rule, deliverable, log=_noop_log, now=None):
    """Rule 2. The campaign queue this caller should be sent to, as the dict the
    dialplan's campaign-callback block already understands, or None for "keep
    the number's own rule".

    number_rule  the dialled number's rule as it stands now (after a stopped
                 campaign has given the number back)
    deliverable  callable(queue_id) -> the queue service's /deliverable answer
                 or None
    """
    now = time.time() if now is None else now
    caller_variants = number_variants(caller)
    did_variants = number_variants(dest)
    if not caller_variants:
        return None
    did_row = as_object(did_row)
    company_uuid = _id(did_row.get("company_uuid"))
    db_name = _id(did_row.get("db_name"))
    if not company_uuid or not db_name:
        return None

    # Rule 1 first: a number that already belongs to a campaign keeps it.
    owned_queue = rule_queue_id(number_rule)
    if owned_queue:
        _queue, owner = campaign_of_queue(queues, owned_queue)
        if owner is not None:
            return None

    main_db = queues.database
    running = list(main_db["campaigns"].find(
        {"company_uuid": company_uuid, "campaignStatus": "PROCESSING"},
        {"name": 1, "dialMethod": 1, "callerId": 1, "queue_uuid": 1, "domain": 1},
    ).limit(200))
    if not running:
        return None
    by_id = {_id(c.get("_id")): c for c in running}
    tenant = main_db.client[db_name]
    leads = _caller_leads(tenant, company_uuid, caller_variants, [c["_id"] for c in running], now)
    if not leads:
        return None

    for lead, campaign in order_candidates(leads, by_id, did_variants)[:CANDIDATE_LIMIT]:
        cid = _id(campaign.get("_id"))
        queue = queues.find_one({"campaign_uuid": cid}, {"name": 1, "extension": 1})
        if not queue:
            log("warn", "inbound campaign: lead recognised but the campaign has no queue",
                campaign=cid, caller=caller_variants[0], did=dest)
            continue
        queue_id = _id(queue.get("_id"))
        if not queue_has_agents(deliverable(queue_id)):
            log("info", "inbound campaign: lead's campaign has nobody on duty, keeping the number's rule",
                campaign=cid, queue=queue_id, caller=caller_variants[0], did=dest)
            continue
        return {
            "route": ROUTE_LEAD,
            "campaign_uuid": cid,
            "campaign_name": str(campaign.get("name") or ""),
            "campaign_type": str(campaign.get("dialMethod") or "").upper(),
            "campaign_number_uuid": _id(lead.get("_id")),
            "contact_uuid": _id(lead.get("contactId")),
            "contact_name": str(lead.get("contactName") or ""),
            "queue_uuid": queue_id,
            "queue_name": str(queue.get("name") or ""),
            "queue_exten": str(queue.get("extension") or ""),
        }
    return None


# --------------------------------------------------------------------------
# Who is calling (for the agent's card) and where the campaign's caller goes
# when nobody answers.
# --------------------------------------------------------------------------

def _contact_name(contact):
    name = as_object(contact.get("name"))
    parts = [str(name.get(k) or "").strip() for k in ("first", "middle", "last")]
    return " ".join(p for p in parts if p)


def caller_identity(tenant, campaign_oid, company_uuid, caller_variants):
    """(contact_type, campaign_number_uuid, contact_uuid, contact_name, vip)
    for a caller landing in this campaign's queue."""
    if not caller_variants:
        return ("UNKNOWN", "", "", "", False)
    lead = None
    if campaign_oid is not None:
        lead = tenant["campaign_numbers"].find_one(
            {"campaignId": campaign_oid, "contactNumber": {"$in": caller_variants}},
            {"contactId": 1, "contactName": 1}, sort=[("updatedAt", -1)])
    if lead:
        vip = False
        contact_oid = _object_id(lead.get("contactId"))
        if contact_oid is not None:
            contact = tenant["contacts"].find_one({"_id": contact_oid}, {"is_vip": 1})
            vip = bool(as_object(contact).get("is_vip"))
        return ("LEAD", _id(lead.get("_id")), _id(lead.get("contactId")),
                str(lead.get("contactName") or ""), vip)
    query = {"contact.phone": {"$in": caller_variants}, "deletedAt": None}
    if company_uuid:
        query["companyId"] = company_uuid
    contact = tenant["contacts"].find_one(query, {"name": 1, "is_vip": 1})
    if contact:
        return ("CONTACT", "", _id(contact.get("_id")), _contact_name(contact), bool(contact.get("is_vip")))
    return ("UNKNOWN", "", "", "", False)


def fallback_extension(campaign, previous_rule_of_queue=None):
    """The voicemail box a campaign's caller goes to when nobody answers.

    1. the campaign's own "outside the calling hours" voicemail
       (settings.operational_hours.closed_hour_action, Inbound step);
    2. what the number did before the campaign took it
       (settings.inbound.previous_business_hours), followed through earlier
       campaigns, when that was a person or a voicemail box;
    3. the person who created the campaign, when they are on its team;
    4. the team's first admin, then its first member.
    '' when none of these names an extension."""
    campaign = as_object(campaign)
    settings = as_object(campaign.get("settings"))
    closed = as_object(as_object(settings.get("operational_hours")).get("closed_hour_action"))
    if closed.get("enabled") and str(closed.get("type") or "").upper() == "VOICEMAIL":
        ext = _id(closed.get("value"))
        if _EXT.match(ext):
            return ext

    rule = as_object(as_object(settings.get("inbound")).get("previous_business_hours"))
    for _ in range(PREVIOUS_RULE_DEPTH):
        kind = str(rule.get("type") or "").upper()
        if kind in ("EXTENSION", "VOICEMAIL"):
            ext = _id(rule.get("value"))
            if _EXT.match(ext):
                return ext
            break
        if kind == "QUEUE" and rule.get("campaign_routed") and previous_rule_of_queue:
            rule = as_object(previous_rule_of_queue(_id(rule.get("value"))))
            continue
        break

    members = [as_object(m) for m in (campaign.get("members") or [])]
    creator = _id(campaign.get("createdById"))
    for m in members:
        if creator and _id(m.get("user_uuid")) == creator and _EXT.match(_id(m.get("extension"))):
            return _id(m.get("extension"))
    for wanted in ("ADMIN", None):
        for m in members:
            if wanted and str(m.get("role") or "").upper() != wanted:
                continue
            if _EXT.match(_id(m.get("extension"))):
                return _id(m.get("extension"))
    return ""


def campaign_identity(queue_id, caller, db_name, queues, previous_rule_of_queue=None):
    """What a call landing in this queue should say about itself, or None when
    the queue is not a campaign's."""
    queue, campaign = campaign_of_queue(queues, queue_id)
    if campaign is None:
        return None
    tenant_db = db_name
    if not tenant_db:
        return None
    tenant = queues.database.client[tenant_db]
    kind, number_uuid, contact_uuid, contact_name, vip = caller_identity(
        tenant, campaign.get("_id"), _id(campaign.get("company_uuid")), number_variants(caller))
    return {
        "campaign_uuid": _id(campaign.get("_id")),
        "campaign_name": str(campaign.get("name") or ""),
        "campaign_type": str(campaign.get("dialMethod") or "").upper(),
        "campaign_status": str(campaign.get("campaignStatus") or "").upper(),
        "campaign_number_uuid": number_uuid,
        "contact_uuid": contact_uuid,
        "contact_name": contact_name,
        "contact_type": kind,
        "vip": vip,
        "queue_uuid": _id(as_object(queue).get("_id")),
        "fallback_ext": fallback_extension(campaign, previous_rule_of_queue),
    }


# --------------------------------------------------------------------------
# Dialplan actions
# --------------------------------------------------------------------------

def _set(name, value):
    return {"application": "set", "data": "sip_h_%s=%s" % (name, value)}


def _token(value):
    """An id or a type word: letters, digits, '-' and '_' only."""
    return re.sub(r"[^A-Za-z0-9_-]", "", str(value or ""))[:64]


def header_actions(identity, caller, route, entered_at, already_tagged=False):
    """The set actions that tag the caller's channel. `already_tagged` is the
    LEAD route, whose campaign/lead headers the callback block has set; only
    what it does not set is added then."""
    identity = as_object(identity)
    number = e164(caller)
    actions = []
    if not already_tagged:
        actions += [
            _set("X-CampaignUuid", _token(identity.get("campaign_uuid"))),
            _set("X-CampaignName", quote(str(identity.get("campaign_name") or ""), safe="")),
            _set("X-CampaignType", _token(identity.get("campaign_type"))),
        ]
        if identity.get("campaign_number_uuid"):
            actions.append(_set("X-CampaignNumberUuid", _token(identity.get("campaign_number_uuid"))))
        if identity.get("contact_uuid"):
            actions.append(_set("X-ContactUuid", _token(identity.get("contact_uuid"))))
        if identity.get("contact_name"):
            actions.append(_set("X-ContactName", quote(str(identity.get("contact_name")), safe="")))
        actions.append(_set("X-ContactType", _token(identity.get("contact_type") or "UNKNOWN")))
    if identity.get("vip"):
        actions.append(_set("X-ContactVip", "1"))
    actions += [
        _set("X-CampaignInbound", "1"),
        _set("X-CampaignRoute", _token(route)),
        _set("X-QueueEnteredAt", str(int(entered_at))),
        # The agent's browser answers a campaign leg by itself when the
        # campaign's automatic answer is on - right for a customer the dialler
        # reached, wrong for one who called in: they are OFFERED first (the
        # offer counts down and accepts itself). An explicit "false" on the
        # INVITE wins over the stored setting (portal autoAnswerPlan).
        _set("X-AutoAnswer", "false"),
    ]
    if number:
        actions += [_set("X-ContactNumber", number), _set("X-DisplayNumber", number)]
    return actions


def fallback_value(route, dest, fallback_ext):
    """What the fallback handler is told: 'VOICEMAIL:<ext>' for a NUMBER call,
    'NUMBER:<dialled digits>' for a LEAD call, '' when there is none."""
    if route == ROUTE_LEAD:
        digits = "".join(c for c in str(dest or "") if c.isdigit())
        return "NUMBER:" + digits if digits else ""
    ext = _id(fallback_ext)
    return "VOICEMAIL:" + ext if _EXT.match(ext) else ""


def tail_actions(fallback):
    """Run after the queue script returns: hand the call to the fallback
    handler. A caller who has hung up never gets here."""
    if not fallback:
        return []
    return [{"application": "transfer", "data": "%s XML public" % FALLBACK_DEST}]


def head_fallback_actions(fallback):
    if not fallback:
        return []
    return [{"application": "set", "data": "mcm_ic_fallback=%s" % fallback}]


def _truthy(value):
    return str(value or "").strip().lower() in ("1", "true", "yes", "y")


def fallback_plan(variables):
    """('hangup' | 'voicemail' | 'number', value, why) for a caller the queue
    script has let go of. `variables` are the channel variables FreeSWITCH
    sends with the dialplan request, without the 'variable_' prefix."""
    v = as_object(variables)
    if _truthy(v.get("mcm_ic_fallback_done")):
        return ("hangup", "", "fallback already taken")
    if _truthy(v.get("cc_agent_bridged")):
        return ("hangup", "", "an agent took the call")
    if str(v.get("last_bridge_to") or "").strip():
        return ("hangup", "", "the call was connected to somebody")
    if _truthy(v.get("is_voicemail")):
        return ("hangup", "", "a voicemail was already left")
    if str(v.get("cc_cause") or "").strip().lower() in ("answered", "callback"):
        return ("hangup", "", "the queue finished the call (%s)" % v.get("cc_cause"))
    fallback = str(v.get("mcm_ic_fallback") or "").strip()
    kind, _, value = fallback.partition(":")
    kind = kind.upper()
    if kind == "VOICEMAIL" and _EXT.match(value):
        if not str(v.get("company_uuid") or "").strip():
            return ("hangup", "", "no company on the channel")
        return ("voicemail", value, "nobody answered")
    if kind == "NUMBER" and value.isdigit():
        return ("number", value, "nobody answered; back to the number's own rule")
    return ("hangup", "", "no fallback on the channel")


def unset_header_actions():
    return [{"application": "unset", "data": "sip_h_%s" % h} for h in HEADERS]
