"""Checks for MCM_INBOUND_CAMPAIGN_V1.

    python3 inbound_campaign_test.py            # the rules (inbound_campaign.py)
    python3 inbound_campaign_test.py --plan     # also the PATCHED dialplan_service.py

Run from a folder holding inbound_campaign.py (and, for --plan, the patched
dialplan_service.py with its sibling modules). The apply script runs both
against a patched copy before anything live is touched. No database, switch
or queue service is used: the Mongo collections are small fakes below.
"""
import datetime
import os
import sys

sys.path.insert(0, os.getcwd())
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import inbound_campaign as ic  # noqa: E402
from bson import ObjectId  # noqa: E402

passed = 0


def check(what, ok):
    global passed
    if not ok:
        raise SystemExit("  FAIL " + what)
    passed += 1
    print("  ok  " + what)


# ---------------------------------------------------------------- fake mongo
def _get(doc, dotted):
    cur = doc
    for part in dotted.split("."):
        if not isinstance(cur, dict) or part not in cur:
            return None
        cur = cur[part]
    return cur


def _match(doc, query):
    for key, want in query.items():
        have = _get(doc, key)
        if isinstance(want, dict) and "$in" in want:
            if have not in want["$in"]:
                return False
        elif want is None:
            if have is not None:
                return False
        elif have != want:
            return False
    return True


class Cursor(list):
    def sort(self, key, direction=1):
        def k(d):
            v = d.get(key)
            return v.timestamp() if hasattr(v, "timestamp") else (v or 0)
        return Cursor(sorted(self, key=k, reverse=direction < 0))

    def limit(self, n):
        return Cursor(self[:n])


class Collection:
    def __init__(self, docs, database=None):
        self.docs = docs
        self.database = database

    def find(self, query, projection=None):
        return Cursor(d for d in self.docs if _match(d, query))

    def find_one(self, query, projection=None, sort=None):
        rows = self.find(query)
        if sort:
            key, direction = sort[0]
            rows = rows.sort(key, direction)
        return rows[0] if rows else None


class Database(dict):
    def __init__(self, client, collections):
        super().__init__({k: Collection(v, self) for k, v in collections.items()})
        self.client = client

    def __getitem__(self, name):
        if name not in self:
            dict.__setitem__(self, name, Collection([], self))
        return dict.__getitem__(self, name)


class Client(dict):
    def __getitem__(self, name):
        if name not in self:
            dict.__setitem__(self, name, Database(self, {}))
        return dict.__getitem__(self, name)


COMPANY = "dce7d7ea-d5d6-4c40-95e0-8cebd8d97081"
DB = "mcm_1788355756574"
DID = "+16592427181"
OTHER_DID = "+12135107512"
LEAD_PHONE = "+919004583988"
CONTACT_PHONE = "+919820360057"
STRANGER = "+15550001111"

INBOUND_C = ObjectId("6ad0852c7e1b8fc9021fbee0")
INBOUND_Q = ObjectId("6ad0852c7e1b8fc9021fbed5")
PROG_C = ObjectId("6ad0614a7e1b8fc902162b69")
PROG_Q = ObjectId("6ad0614a7e1b8fc902162b56")
PAUSED_C = ObjectId("6acf81c965cc48dbac6f0a79")
PAUSED_Q = ObjectId("6acf81c965cc48dbac6f0a63")
PLAIN_Q = ObjectId("6ab77769ee1418f8a9f39351")
CONTACT_ID = ObjectId("6aa3c70e23f9e1aa22c0078a")
LEAD_CONTACT_ID = ObjectId("6ac8b355685366d61f4bda6b")
LEAD_ROW = ObjectId("6ad0614a7e1b8fc902162b78")
LEAD_ROW_PAUSED = ObjectId("6acf81c965cc48dbac6f0a99")

MEMBERS = [
    {"user_uuid": "3be82736", "extension": "8706", "role": "AGENT"},
    {"user_uuid": "5ac58f2a", "extension": "1000", "role": "ADMIN"},
]


def world(prog_status="PROCESSING", inbound_closed=None, prog_callerid=(DID,)):
    client = Client()
    t0 = datetime.datetime(2026, 10, 15, 7, 0)
    main = Database(client, {
        "queues": [
            {"_id": INBOUND_Q, "name": "Test Inbound", "extension": "5624", "campaign_uuid": str(INBOUND_C)},
            {"_id": PROG_Q, "name": "Test Progressive Campaign 3", "extension": "4414", "campaign_uuid": str(PROG_C)},
            {"_id": PAUSED_Q, "name": "Test Progressive Campaign", "extension": "3078", "campaign_uuid": str(PAUSED_C)},
            {"_id": PLAIN_Q, "name": "Support", "extension": "1647"},
        ],
        "campaigns": [
            {"_id": INBOUND_C, "name": "Test Inbound", "dialMethod": "INBOUND", "campaignStatus": "PROCESSING",
             "callerId": [DID], "company_uuid": COMPANY, "queue_uuid": str(INBOUND_Q), "createdById": "5ac58f2a",
             "members": MEMBERS,
             "settings": {"inbound": {"route_number": True, "previous_business_hours": {
                 "type": "QUEUE", "value": str(PROG_Q), "campaign_routed": True}},
                 "operational_hours": {"closed_hour_action": inbound_closed or {"enabled": False}}}},
            {"_id": PROG_C, "name": "Test Progressive Campaign 3", "dialMethod": "PROGRESSIVE",
             "campaignStatus": prog_status, "callerId": list(prog_callerid), "company_uuid": COMPANY,
             "queue_uuid": str(PROG_Q), "members": MEMBERS,
             "settings": {"inbound": {"previous_business_hours": {"type": "EXTENSION", "value": "1000"}}}},
            {"_id": PAUSED_C, "name": "Test Progressive Campaign", "dialMethod": "PROGRESSIVE",
             "campaignStatus": "COMPLETED", "callerId": [DID], "company_uuid": COMPANY,
             "queue_uuid": str(PAUSED_Q), "members": MEMBERS},
        ],
    })
    client["mycountrymobile_db"] = main
    client[DB] = Database(client, {
        "campaign_numbers": [
            {"_id": LEAD_ROW, "campaignId": PROG_C, "company_uuid": COMPANY, "contactId": LEAD_CONTACT_ID,
             "contactName": "Umar Ansari", "contactNumber": LEAD_PHONE, "updatedAt": t0},
            {"_id": LEAD_ROW_PAUSED, "campaignId": PAUSED_C, "company_uuid": COMPANY, "contactId": LEAD_CONTACT_ID,
             "contactName": "Umar Ansari", "contactNumber": LEAD_PHONE,
             "updatedAt": t0 + datetime.timedelta(hours=1)},
        ],
        "contacts": [
            {"_id": CONTACT_ID, "companyId": COMPANY, "name": {"first": "karan", "last": "Mehta"},
             "contact": {"phone": CONTACT_PHONE}, "is_vip": True, "deletedAt": None},
            {"_id": LEAD_CONTACT_ID, "companyId": COMPANY, "name": {"first": "Umar"},
             "contact": {"phone": LEAD_PHONE}, "is_vip": False, "deletedAt": None},
        ],
    })
    return main["queues"]


DID_ROW = {"company_uuid": COMPANY, "db_name": DB}
ON_DUTY = {"found": True, "agents": [{"name": "8706@x", "deliverable": True, "state": "available"}]}
BUSY_ONLY = {"found": True, "agents": [{"name": "8706@x", "deliverable": False, "state": "on-a-call", "why": "on-a-call"}]}
NOBODY = {"found": True, "agents": [{"name": "8706@x", "deliverable": False, "state": "off-duty", "why": "off-duty"},
                                    {"name": "1000@x", "deliverable": False, "state": "available", "why": "no-contact"}]}
EXT_RULE = {"type": "EXTENSION", "value": "1000"}


def fresh():
    ic._lead_cache.clear()
    ic._lead_cache_at.clear()


# ---------------------------------------------------------------- numbers
check("number variants cover +1, 1 and 10-digit spellings",
      set(ic.number_variants("+16592427181")) == {"16592427181", "+16592427181", "6592427181", "+6592427181"})
check("an Indian mobile keeps its own spellings", "+919004583988" in ic.number_variants("919004583988"))
check("CONTROL an extension is not a number", ic.number_variants("1000") == [])
check("caller is reduced to + and digits", ic.e164("+1 (659) 242-7181") == "+16592427181")

# ---------------------------------------------------------------- deliverable
check("somebody deliverable means on duty", ic.queue_has_agents(ON_DUTY))
check("somebody on a call is still on duty (free shortly)", ic.queue_has_agents(BUSY_ONLY))
check("CONTROL off duty / no phone is nobody", not ic.queue_has_agents(NOBODY))
check("CONTROL no answer from the queue service is nobody", not ic.queue_has_agents(None))
check("CONTROL an unknown queue is nobody", not ic.queue_has_agents({"found": False, "agents": []}))

# ---------------------------------------------------------------- rule 2 (lead)
asked = []


def deliver(view):
    def f(queue_id):
        asked.append(queue_id)
        return view
    return f


fresh()
q = world()
r = ic.lead_route(OTHER_DID, LEAD_PHONE, DID_ROW, q, EXT_RULE, deliver(ON_DUTY))
check("a lead of a running campaign calling another company number goes to that campaign",
      r is not None and r["campaign_uuid"] == str(PROG_C) and r["queue_uuid"] == str(PROG_Q))
check("... tagged with the lead row and the contact",
      r["campaign_number_uuid"] == str(LEAD_ROW) and r["contact_uuid"] == str(LEAD_CONTACT_ID)
      and r["contact_name"] == "Umar Ansari" and r["route"] == "LEAD" and r["campaign_type"] == "PROGRESSIVE")
check("... the COMPLETED campaign's newer lead row is ignored", r["campaign_number_uuid"] != str(LEAD_ROW_PAUSED))

fresh()
check("CONTROL nobody on duty in the lead's campaign keeps the number's rule",
      ic.lead_route(OTHER_DID, LEAD_PHONE, DID_ROW, world(), EXT_RULE, deliver(NOBODY)) is None)
fresh()
check("CONTROL the queue service cannot be asked: the number's rule",
      ic.lead_route(OTHER_DID, LEAD_PHONE, DID_ROW, world(), EXT_RULE, deliver(None)) is None)
fresh()
check("CONTROL a paused campaign does not take its leads' calls",
      ic.lead_route(OTHER_DID, LEAD_PHONE, DID_ROW, world(prog_status="PAUSE"), EXT_RULE, deliver(ON_DUTY)) is None)
fresh()
check("CONTROL a stranger is nobody's lead",
      ic.lead_route(OTHER_DID, STRANGER, DID_ROW, world(), EXT_RULE, deliver(ON_DUTY)) is None)
fresh()
check("CONTROL no caller number: the number's rule",
      ic.lead_route(OTHER_DID, "", DID_ROW, world(), EXT_RULE, deliver(ON_DUTY)) is None)
fresh()
asked.clear()
owned = {"type": "QUEUE", "value": str(INBOUND_Q), "campaign_routed": True}
check("rule 1 wins: a lead calling a number an Inbound campaign holds stays with that campaign",
      ic.lead_route(DID, LEAD_PHONE, DID_ROW, world(), owned, deliver(ON_DUTY)) is None and asked == [])
fresh()
check("a number pointed at an ordinary queue does not stop rule 2",
      ic.lead_route(DID, LEAD_PHONE, DID_ROW, world(), {"type": "QUEUE", "value": str(PLAIN_Q)},
                    deliver(ON_DUTY)) is not None)
fresh()
check("CONTROL a DID row without a tenant is left alone",
      ic.lead_route(OTHER_DID, LEAD_PHONE, {"company_uuid": COMPANY}, world(), EXT_RULE, deliver(ON_DUTY)) is None)

# ordering: the campaign whose caller ID is the dialled number first
leads = [{"_id": 1, "campaignId": "a", "updatedAt": 5}, {"_id": 2, "campaignId": "b", "updatedAt": 1},
         {"_id": 3, "campaignId": "a", "updatedAt": 9}]
camps = {"a": {"_id": "a", "callerId": ["+12135107512"]}, "b": {"_id": "b", "callerId": ["+16592427181"]}}
order = ic.order_candidates(leads, camps, ic.number_variants("16592427181"))
check("the campaign that dials from the called number is tried first", [c["_id"] for _, c in order] == ["b", "a"])
order = ic.order_candidates(leads, camps, ic.number_variants("+19998887777"))
check("otherwise the most recently touched lead first, one row per campaign",
      [(lead["_id"], c["_id"]) for lead, c in order] == [(1, "a"), (2, "b")])

# ---------------------------------------------------------------- rule 1 identity
fresh()
q = world()
idt = ic.campaign_identity(str(INBOUND_Q), STRANGER, DB, q, lambda qid: {"type": "EXTENSION", "value": "1000"})
check("a call landing in an Inbound campaign's queue is named after the campaign",
      idt["campaign_uuid"] == str(INBOUND_C) and idt["campaign_type"] == "INBOUND" and idt["campaign_name"] == "Test Inbound")
check("... an unknown caller is UNKNOWN with no lead row", idt["contact_type"] == "UNKNOWN" and idt["campaign_number_uuid"] == "")
check("... and the fallback follows the number's earlier rule to a person (1000)", idt["fallback_ext"] == "1000")
idt = ic.campaign_identity(str(INBOUND_Q), CONTACT_PHONE, DB, q)
check("a caller in the contact book is a CONTACT with their name and VIP flag",
      idt["contact_type"] == "CONTACT" and idt["contact_uuid"] == str(CONTACT_ID)
      and idt["contact_name"] == "karan Mehta" and idt["vip"] is True)
idt = ic.campaign_identity(str(PROG_Q), LEAD_PHONE, DB, q)
check("a lead of THIS campaign carries their lead row",
      idt["contact_type"] == "LEAD" and idt["campaign_number_uuid"] == str(LEAD_ROW) and idt["contact_name"] == "Umar Ansari")
idt = ic.campaign_identity(str(INBOUND_Q), LEAD_PHONE, DB, q)
check("CONTROL another campaign's lead row is never put on this campaign's call",
      idt["campaign_number_uuid"] == "" and idt["contact_type"] == "CONTACT")
check("CONTROL an ordinary queue is not a campaign", ic.campaign_identity(str(PLAIN_Q), STRANGER, DB, q) is None)
check("CONTROL a queue id that is not an id", ic.campaign_identity("5624", STRANGER, DB, q) is None)

# fallback extension order
c = {"members": MEMBERS, "createdById": "5ac58f2a"}
check("the campaign's own closed-hours voicemail comes first",
      ic.fallback_extension(dict(c, settings={"operational_hours": {"closed_hour_action": {
          "enabled": True, "type": "VOICEMAIL", "value": "8706"}}})) == "8706")
check("then the number's earlier person", ic.fallback_extension(dict(c, settings={"inbound": {
    "previous_business_hours": {"type": "EXTENSION", "value": "7242"}}})) == "7242")
check("then the campaign's creator", ic.fallback_extension(c) == "1000")
check("then the first admin", ic.fallback_extension({"members": MEMBERS}) == "1000")
check("then the first member", ic.fallback_extension({"members": MEMBERS[:1]}) == "8706")
check("CONTROL no team, no fallback", ic.fallback_extension({}) == "")
check("CONTROL a chain of earlier campaigns is followed, but not for ever",
      ic.fallback_extension({"settings": {"inbound": {"previous_business_hours": {
          "type": "QUEUE", "value": "q", "campaign_routed": True}}}},
          lambda qid: {"type": "QUEUE", "value": "q", "campaign_routed": True}) == "")

# ---------------------------------------------------------------- headers
idt = {"campaign_uuid": str(INBOUND_C), "campaign_name": "Spring & Summer <sale>", "campaign_type": "INBOUND",
       "campaign_number_uuid": "", "contact_uuid": str(CONTACT_ID), "contact_name": "karan Mehta",
       "contact_type": "CONTACT", "vip": True}
acts = ic.header_actions(idt, "+91 98203 60057", "NUMBER", 1792051494)
data = [a["data"] for a in acts]
check("headers carry the campaign, the caller and the route",
      "sip_h_X-CampaignUuid=%s" % INBOUND_C in data and "sip_h_X-CampaignType=INBOUND" in data
      and "sip_h_X-ContactNumber=+919820360057" in data and "sip_h_X-CampaignRoute=NUMBER" in data
      and "sip_h_X-CampaignInbound=1" in data and "sip_h_X-QueueEnteredAt=1792051494" in data
      and "sip_h_X-ContactVip=1" in data and "sip_h_X-ContactType=CONTACT" in data)
check("an inbound caller is offered, never auto-answered unseen", "sip_h_X-AutoAnswer=false" in data)
check("names are URL-encoded so no header or XML can be broken",
      "sip_h_X-CampaignName=Spring%20%26%20Summer%20%3Csale%3E" in data
      and "sip_h_X-ContactName=karan%20Mehta" in data)
check("CONTROL no empty lead header", not any(d.startswith("sip_h_X-CampaignNumberUuid") for d in data))
acts = ic.header_actions({"vip": False}, LEAD_PHONE, "LEAD", 1, already_tagged=True)
data = [a["data"] for a in acts]
check("a LEAD call only adds what the callback block does not set",
      not any(d.startswith("sip_h_X-CampaignUuid") for d in data) and "sip_h_X-CampaignRoute=LEAD" in data)
check("every header set is one the LEAD fallback can unset",
      all(a["data"].split("=", 1)[0][len("sip_h_"):] in ic.HEADERS for a in
          ic.header_actions(dict(idt, campaign_number_uuid="x"), "+1", "NUMBER", 1)))

# ---------------------------------------------------------------- fallback
check("NUMBER fallback is the campaign's voicemail", ic.fallback_value("NUMBER", DID, "1000") == "VOICEMAIL:1000")
check("LEAD fallback is the dialled number's own rule", ic.fallback_value("LEAD", "+12135107512", "") == "NUMBER:12135107512")
check("CONTROL no extension, no fallback (today's behaviour)", ic.fallback_value("NUMBER", DID, "") == "")
check("tail hands the caller to the fallback handler",
      ic.tail_actions("VOICEMAIL:1000") == [{"application": "transfer", "data": "mcm-inbound-fallback XML public"}])
check("CONTROL nothing after the queue when there is no fallback", ic.tail_actions("") == [])

base = {"mcm_ic_fallback": "VOICEMAIL:1000", "company_uuid": COMPANY, "cc_agent_bridged": "false", "cc_cause": "abandoned"}
check("nobody answered: voicemail", ic.fallback_plan(base)[:2] == ("voicemail", "1000"))
check("an agent answered: hang up as before", ic.fallback_plan(dict(base, cc_agent_bridged="true"))[0] == "hangup")
check("connected through the queue's own exit: hang up", ic.fallback_plan(dict(base, last_bridge_to="abc"))[0] == "hangup")
check("a voicemail already left: hang up", ic.fallback_plan(dict(base, is_voicemail="Y"))[0] == "hangup")
check("a callback was taken: hang up", ic.fallback_plan(dict(base, cc_cause="callback"))[0] == "hangup")
check("the fallback runs once", ic.fallback_plan(dict(base, mcm_ic_fallback_done="1"))[0] == "hangup")
check("LEAD: back to the number", ic.fallback_plan(dict(base, mcm_ic_fallback="NUMBER:12135107512"))[:2] == ("number", "12135107512"))
check("CONTROL no fallback on the channel (somebody dialled the name): hang up",
      ic.fallback_plan({"company_uuid": COMPANY})[0] == "hangup")
check("CONTROL a forged extension is refused", ic.fallback_plan(dict(base, mcm_ic_fallback="VOICEMAIL:1000;x"))[0] == "hangup")
check("CONTROL no company on the channel: hang up", ic.fallback_plan(dict(base, company_uuid=""))[0] == "hangup")


# ---------------------------------------------------------------- patched dialplan
if "--plan" in sys.argv:
    import dialplan_service as d

    check("patched dialplan carries the marker", "MCM_INBOUND_CAMPAIGN_V1" in open(d.__file__).read())
    src = open(d.__file__).read()
    check("build_inbound_dialplan asks rule 2", "callback = None if transfer else _mcm_ic_lead_route(" in src)
    check("the QUEUE branch tags and falls back", "channel_guard + campaign_callback_headers + _mcm_ic_head + actions + _mcm_ic_tail" in src)
    check("the public dispatch answers the fallback", "dest == _MCM_IC_FALLBACK_DEST" in src)

    fresh()
    q = world()
    d._mcm_ic_queues = lambda: q
    d._mcm_ic_deliverable = deliver(ON_DUTY)
    d._mcm_ic_previous_rule = lambda qid: {"type": "EXTENSION", "value": "1000"}
    d.person_greeting_actions = lambda company, ext: []
    d.voicemail_limit_actions = lambda company: []

    params = {"Caller-Caller-ID-Number": STRANGER, "Caller-Destination-Number": DID}
    head, tail = d._mcm_ic_queue_actions(params, DID, str(INBOUND_Q), DB, None, [])
    hd = [a["data"] for a in head]
    check("glue: an Inbound campaign number call is tagged",
          "sip_h_X-CampaignUuid=%s" % INBOUND_C in hd and "sip_h_X-CampaignRoute=NUMBER" in hd
          and "mcm_ic_fallback=VOICEMAIL:1000" in hd)
    check("glue: and handed to the fallback afterwards", tail and tail[0]["data"] == "mcm-inbound-fallback XML public")
    head, tail = d._mcm_ic_queue_actions(params, DID, str(PLAIN_Q), DB, None, [])
    check("glue: CONTROL an ordinary queue is untouched", head == [] and tail == [])

    d._mcm_ic_number_rule = lambda row, dest: EXT_RULE
    found = d._mcm_ic_lead_route({}, OTHER_DID, LEAD_PHONE, DID_ROW)
    check("glue: rule 2 through the hook", found and found["campaign_uuid"] == str(PROG_C))
    check("glue: CONTROL the second pass after a LEAD fallback skips rule 2",
          d._mcm_ic_lead_route({"variable_mcm_ic_skip_lead": "1"}, OTHER_DID, LEAD_PHONE, DID_ROW) is None)

    def boom():
        raise RuntimeError("mongo down")
    d._mcm_ic_queues = boom
    check("glue: CONTROL a database failure keeps the number's rule",
          d._mcm_ic_lead_route({}, OTHER_DID, LEAD_PHONE, DID_ROW) is None)
    check("glue: CONTROL a database failure leaves the queue call untagged",
          d._mcm_ic_queue_actions(params, DID, str(INBOUND_Q), DB, None, []) == ([], []))

    xml = d._mcm_ic_fallback_dialplan({"variable_mcm_ic_fallback": "VOICEMAIL:1000",
                                       "variable_company_uuid": COMPANY,
                                       "variable_sip_h_X-Domain": "1788355756574.mycountrymobile.com",
                                       "variable_cc_agent_bridged": "false"})
    check("fallback XML: voicemail of 1000",
          'data="vm_target_extension=1000"' in xml and "save-voicemail.lua" in xml and 'data="accountcode=%s"' % COMPANY in xml)
    xml = d._mcm_ic_fallback_dialplan({"variable_mcm_ic_fallback": "NUMBER:12135107512",
                                       "variable_company_uuid": COMPANY})
    check("fallback XML: a LEAD call goes back to its number, untagged",
          'data="12135107512 XML public"' in xml and 'data="mcm_ic_skip_lead=1"' in xml
          and 'data="sip_h_X-CampaignUuid"' in xml)
    xml = d._mcm_ic_fallback_dialplan({"variable_cc_agent_bridged": "true", "variable_mcm_ic_fallback": "VOICEMAIL:1000",
                                       "variable_company_uuid": COMPANY})
    check("fallback XML: answered calls just end", 'application="hangup"' in xml and "save-voicemail" not in xml)
    xml = d._mcm_ic_fallback_dialplan({})
    check("fallback XML: CONTROL a bare request reaches nobody's voicemail",
          'application="hangup"' in xml and "vm_target_extension" not in xml)

print("\n%d checks passed" % passed)
