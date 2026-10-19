"""Checks for MCM_INBOUND_DELIVERY_V2, identity part.

    python3 inbound_lead_identity_test.py            # the rules (inbound_lead_identity.py)
    python3 inbound_lead_identity_test.py --plan     # also the PATCHED dialplan_service.py

Run from a folder holding inbound_campaign.py (V1) and inbound_lead_identity.py
(and, for --plan, the V1+V2-patched dialplan_service.py with its sibling
modules). No database, switch or queue service: the Mongo collections are
small fakes below.
"""
import datetime
import os
import sys
import unittest

sys.path.insert(0, os.getcwd())
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

PLAN = "--plan" in sys.argv
if PLAN:
    sys.argv.remove("--plan")

import inbound_campaign as ic  # noqa: E402
import inbound_lead_identity as ild  # noqa: E402
from bson import ObjectId  # noqa: E402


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
    def __init__(self, docs, database=None, fail=False):
        self.docs = docs
        self.database = database
        self.fail = fail

    def find(self, query, projection=None):
        if self.fail:
            raise RuntimeError("mongo down")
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
OTHER_COMPANY = "0f0f0f0f-0000-4000-8000-000000000000"
DB = "mcm_1788355756574"
DID = "+16592427181"
LEAD_PHONE = "+919004583988"        # lead of PROG (running) and of DONE (completed, newer row)
PAUSED_ONLY = "+918356998852"       # lead only of PAUSED
OWN_LEAD = "+918604388376"          # lead of the INBOUND campaign itself
CONTACT_PHONE = "+919820360057"     # in the contact book, nobody's lead
FOREIGN = "+917700000001"           # a row whose campaign is another company's
STRANGER = "+15550001111"

INBOUND_C = ObjectId("6ad0852c7e1b8fc9021fbee0")
INBOUND_Q = ObjectId("6ad0852c7e1b8fc9021fbed5")
PROG_C = ObjectId("6ad0614a7e1b8fc902162b69")
PROG_Q = ObjectId("6ad0614a7e1b8fc902162b56")
DONE_C = ObjectId("6acf81c965cc48dbac6f0a79")
PAUSED_C = ObjectId("6acf81c965cc48dbac6f0a7a")
FOREIGN_C = ObjectId("6acf81c965cc48dbac6f0a7b")
CONTACT_ID = ObjectId("6aa3c70e23f9e1aa22c0078a")
LEAD_CONTACT_ID = ObjectId("6ac8b355685366d61f4bda6b")
ROW_PROG = ObjectId("6ad0614a7e1b8fc902162b78")
ROW_DONE = ObjectId("6acf81c965cc48dbac6f0a99")
ROW_PAUSED = ObjectId("6acf81c965cc48dbac6f0a9a")
ROW_OWN = ObjectId("6acf81c965cc48dbac6f0a9b")
ROW_FOREIGN = ObjectId("6acf81c965cc48dbac6f0a9c")

MEMBERS = [{"user_uuid": "5ac58f2a", "extension": "1000", "role": "ADMIN"}]


def world(tenant_fails=False):
    client = Client()
    t0 = datetime.datetime(2026, 10, 15, 7, 0)
    main = Database(client, {
        "queues": [
            {"_id": INBOUND_Q, "name": "Test Inbound", "extension": "5624", "campaign_uuid": str(INBOUND_C)},
            {"_id": PROG_Q, "name": "Renewals", "extension": "4414", "campaign_uuid": str(PROG_C)},
        ],
        "campaigns": [
            {"_id": INBOUND_C, "name": "Test Inbound", "dialMethod": "INBOUND", "campaignStatus": "PROCESSING",
             "callerId": [DID], "company_uuid": COMPANY, "queue_uuid": str(INBOUND_Q), "members": MEMBERS},
            {"_id": PROG_C, "name": "Renewals Q4", "dialMethod": "PROGRESSIVE", "campaignStatus": "PROCESSING",
             "company_uuid": COMPANY, "queue_uuid": str(PROG_Q), "members": MEMBERS},
            {"_id": DONE_C, "name": "Old Drive", "dialMethod": "PREVIEW", "campaignStatus": "COMPLETED",
             "company_uuid": COMPANY},
            {"_id": PAUSED_C, "name": "Spring & Summer <sale>", "dialMethod": "PROGRESSIVE",
             "campaignStatus": "PAUSE", "company_uuid": COMPANY},
            {"_id": FOREIGN_C, "name": "Not ours", "dialMethod": "PROGRESSIVE", "campaignStatus": "PROCESSING",
             "company_uuid": OTHER_COMPANY},
        ],
    })
    client["mycountrymobile_db"] = main
    tenant = Database(client, {
        "campaign_numbers": [
            {"_id": ROW_PROG, "campaignId": PROG_C, "company_uuid": COMPANY, "contactId": LEAD_CONTACT_ID,
             "contactName": "Umar Ansari", "contactNumber": LEAD_PHONE, "updatedAt": t0},
            {"_id": ROW_DONE, "campaignId": DONE_C, "company_uuid": COMPANY, "contactId": LEAD_CONTACT_ID,
             "contactName": "Umar A.", "contactNumber": LEAD_PHONE, "updatedAt": t0 + datetime.timedelta(hours=1)},
            {"_id": ROW_PAUSED, "campaignId": str(PAUSED_C), "company_uuid": COMPANY, "contactId": None,
             "contactName": "John Carter", "contactNumber": PAUSED_ONLY, "updatedAt": t0},
            {"_id": ROW_OWN, "campaignId": INBOUND_C, "company_uuid": COMPANY, "contactId": CONTACT_ID,
             "contactName": "Own Lead", "contactNumber": OWN_LEAD, "updatedAt": t0},
            {"_id": ROW_FOREIGN, "campaignId": FOREIGN_C, "company_uuid": COMPANY, "contactId": None,
             "contactName": "Foreign", "contactNumber": FOREIGN, "updatedAt": t0},
        ],
        "contacts": [
            {"_id": CONTACT_ID, "companyId": COMPANY, "name": {"first": "karan", "last": "Mehta"},
             "contact": {"phone": CONTACT_PHONE}, "is_vip": True, "deletedAt": None},
            {"_id": LEAD_CONTACT_ID, "companyId": COMPANY, "name": {"first": "Umar"},
             "contact": {"phone": "+910000000000"}, "is_vip": True, "deletedAt": None},
        ],
    })
    if tenant_fails:
        for name in ("campaign_numbers", "contacts"):
            tenant[name].fail = True
    client[DB] = tenant
    return main["queues"]


def identity_for(caller, queue=INBOUND_Q, q=None):
    q = q or world()
    return ic.campaign_identity(str(queue), caller, DB, q), q


def datas(actions):
    return [a["data"] for a in actions]


class LeadOfAnyCampaign(unittest.TestCase):
    def setUp(self):
        ic._lead_cache.clear()
        ic._lead_cache_at.clear()

    def test_lead_of_this_campaign_keeps_v1_and_names_this_campaign(self):
        v1, q = identity_for(OWN_LEAD)
        self.assertEqual((v1["contact_type"], v1["campaign_number_uuid"]), ("LEAD", str(ROW_OWN)))
        out = ild.enrich(v1, q, DB, OWN_LEAD)
        self.assertEqual(out["contact_type"], "LEAD")
        self.assertEqual(out["campaign_number_uuid"], str(ROW_OWN))
        self.assertEqual(out["lead_campaign_uuid"], str(INBOUND_C))
        self.assertEqual(out["lead_campaign_name"], "Test Inbound")
        self.assertEqual(out["lead_row_uuid"], str(ROW_OWN))
        self.assertFalse(out["lead_other_campaign"])
        hd = datas(ic.header_actions(out, OWN_LEAD, "NUMBER", 1) + ild.lead_header_actions(out, None))
        self.assertIn("sip_h_X-CampaignNumberUuid=%s" % ROW_OWN, hd)
        self.assertIn("sip_h_X-LeadCampaignUuid=%s" % INBOUND_C, hd)
        self.assertIn("sip_h_X-LeadRowUuid=%s" % ROW_OWN, hd)
        self.assertIn("sip_h_X-LeadContactName=Own%20Lead", hd)

    def test_lead_of_another_running_campaign_is_a_lead_of_that_campaign(self):
        v1, q = identity_for(LEAD_PHONE)
        self.assertEqual(v1["contact_type"], "UNKNOWN")  # V1 today (phone not in the contact book)
        out = ild.enrich(v1, q, DB, LEAD_PHONE)
        self.assertEqual(out["contact_type"], "LEAD")
        # running PROG preferred over the NEWER row of the COMPLETED campaign
        self.assertEqual(out["lead_campaign_uuid"], str(PROG_C))
        self.assertEqual(out["lead_campaign_name"], "Renewals Q4")
        self.assertEqual(out["lead_campaign_status"], "PROCESSING")
        self.assertEqual(out["lead_row_uuid"], str(ROW_PROG))
        self.assertTrue(out["lead_other_campaign"])
        self.assertEqual(out["campaign_number_uuid"], "", "another campaign's row must never be X-CampaignNumberUuid")
        self.assertEqual(out["campaign_uuid"], str(INBOUND_C), "the call still belongs to THIS campaign")
        self.assertEqual(out["contact_uuid"], str(LEAD_CONTACT_ID))
        self.assertEqual(out["contact_name"], "Umar Ansari")
        self.assertTrue(out["vip"])
        hd = datas(ic.header_actions(out, LEAD_PHONE, "NUMBER", 1) + ild.lead_header_actions(out, None))
        self.assertIn("sip_h_X-ContactType=LEAD", hd)
        self.assertIn("sip_h_X-CampaignUuid=%s" % INBOUND_C, hd)
        self.assertIn("sip_h_X-LeadCampaignUuid=%s" % PROG_C, hd)
        self.assertIn("sip_h_X-LeadCampaignName=Renewals%20Q4", hd)
        self.assertIn("sip_h_X-LeadRowUuid=%s" % ROW_PROG, hd)
        self.assertFalse([d for d in hd if d.startswith("sip_h_X-CampaignNumberUuid")])

    def test_v1_input_is_not_mutated(self):
        v1, q = identity_for(LEAD_PHONE)
        before = dict(v1)
        ild.enrich(v1, q, DB, LEAD_PHONE)
        self.assertEqual(v1, before)

    def test_lead_only_of_a_paused_campaign_is_still_their_lead(self):
        v1, q = identity_for(PAUSED_ONLY)
        out = ild.enrich(v1, q, DB, PAUSED_ONLY)
        self.assertEqual(out["contact_type"], "LEAD")
        self.assertEqual(out["lead_campaign_uuid"], str(PAUSED_C))  # campaignId stored as a string
        self.assertEqual(out["lead_campaign_status"], "PAUSE")
        self.assertEqual(out["lead_row_uuid"], str(ROW_PAUSED))
        self.assertEqual(out["contact_uuid"], "")
        self.assertEqual(out["contact_name"], "John Carter")
        hd = datas(ild.lead_header_actions(out, None))
        self.assertIn("sip_h_X-LeadCampaignName=Spring%20%26%20Summer%20%3Csale%3E", hd)
        self.assertIn("sip_h_X-LeadContactName=John%20Carter", hd)

    def test_not_a_lead_contact_unchanged(self):
        v1, q = identity_for(CONTACT_PHONE)
        self.assertEqual(v1["contact_type"], "CONTACT")
        out = ild.enrich(v1, q, DB, CONTACT_PHONE)
        self.assertEqual(out, v1)
        self.assertEqual(ild.lead_header_actions(out, None), [])

    def test_not_a_lead_stranger_unchanged(self):
        v1, q = identity_for(STRANGER)
        out = ild.enrich(v1, q, DB, STRANGER)
        self.assertEqual(out, v1)
        self.assertEqual(out["contact_type"], "UNKNOWN")
        self.assertEqual(ild.lead_header_actions(out, None), [])

    def test_another_companys_campaign_is_ignored(self):
        v1, q = identity_for(FOREIGN)
        self.assertEqual(ild.enrich(v1, q, DB, FOREIGN), v1)

    def test_lookup_error_leaves_identity_unchanged(self):
        v1, _ = identity_for(LEAD_PHONE)
        seen = []
        out = ild.enrich(v1, world(tenant_fails=True), DB, LEAD_PHONE, log=lambda *a, **k: seen.append(a))
        self.assertEqual(out, v1)
        self.assertTrue(seen and seen[0][0] == "warn")

    def test_bad_inputs_never_raise(self):
        v1, q = identity_for(LEAD_PHONE)
        self.assertEqual(ild.enrich(v1, q, "", LEAD_PHONE), v1)
        self.assertEqual(ild.enrich(v1, q, DB, ""), v1)
        self.assertEqual(ild.enrich(v1, None, DB, LEAD_PHONE), v1)
        self.assertIsNone(ild.enrich(None, q, DB, LEAD_PHONE))
        self.assertEqual(ild.lead_header_actions(None, None), [])

    def test_rule2_lead_route_headers_come_from_the_callback(self):
        callback = {"campaign_uuid": str(PROG_C), "campaign_name": "Renewals Q4",
                    "campaign_number_uuid": str(ROW_PROG), "contact_name": "Umar Ansari"}
        hd = datas(ild.lead_header_actions({"vip": False}, callback))
        self.assertEqual(hd, ["sip_h_X-LeadCampaignUuid=%s" % PROG_C, "sip_h_X-LeadCampaignName=Renewals%20Q4",
                              "sip_h_X-LeadRowUuid=%s" % ROW_PROG, "sip_h_X-LeadContactName=Umar%20Ansari"])

    def test_header_values_are_tokens_or_url_encoded(self):
        hd = datas(ild.lead_header_actions({"lead_campaign_uuid": "abc<x>;y", "lead_campaign_name": "a,b",
                                            "lead_row_uuid": "r\nX", "lead_contact_name": "O'Neil & co"}))
        self.assertEqual(hd, ["sip_h_X-LeadCampaignUuid=abcxy", "sip_h_X-LeadCampaignName=a%2Cb",
                              "sip_h_X-LeadRowUuid=rX", "sip_h_X-LeadContactName=O%27Neil%20%26%20co"])


@unittest.skipUnless(PLAN, "needs --plan and the patched dialplan_service.py")
class PatchedDialplan(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import dialplan_service as d
        cls.d = d
        cls.src = open(d.__file__).read()

    def setUp(self):
        ic._lead_cache.clear()
        ic._lead_cache_at.clear()
        d = self.d
        self.q = world()
        d._mcm_ic_queues = lambda: self.q
        d._mcm_ic_deliverable = lambda qid: {"found": True, "agents": [{"name": "1000@x", "deliverable": True}]}
        d._mcm_ic_previous_rule = lambda qid: {"type": "EXTENSION", "value": "1000"}
        d.person_greeting_actions = lambda company, ext: []
        d.voicemail_limit_actions = lambda company: []

    def test_markers(self):
        self.assertIn("MCM_INBOUND_CAMPAIGN_V1", self.src)
        self.assertEqual(self.src.count("# MCM_INBOUND_DELIVERY_V2"), 5)
        self.assertIsNotNone(self.d._mcm_ild)

    def test_unset_list_holds_the_new_headers(self):
        for h in ild.LEAD_HEADERS:
            self.assertIn(h, ic.HEADERS)
        unset = datas(ic.unset_header_actions())
        self.assertIn("sip_h_X-LeadCampaignUuid", unset)
        xml = self.d._mcm_ic_fallback_dialplan({"variable_mcm_ic_fallback": "NUMBER:12135107512",
                                                "variable_company_uuid": COMPANY})
        for h in ild.LEAD_HEADERS:
            self.assertIn('data="sip_h_%s"' % h, xml)

    def test_number_call_from_another_campaigns_lead(self):
        params = {"Caller-Caller-ID-Number": LEAD_PHONE, "Caller-Destination-Number": DID}
        head, tail = self.d._mcm_ic_queue_actions(params, DID, str(INBOUND_Q), DB, None, [])
        hd = datas(head)
        self.assertIn("sip_h_X-CampaignUuid=%s" % INBOUND_C, hd)
        self.assertIn("sip_h_X-ContactType=LEAD", hd)
        self.assertIn("sip_h_X-LeadCampaignUuid=%s" % PROG_C, hd)
        self.assertIn("sip_h_X-LeadRowUuid=%s" % ROW_PROG, hd)
        self.assertFalse([x for x in hd if x.startswith("sip_h_X-CampaignNumberUuid")])
        self.assertIn("mcm_ic_fallback=VOICEMAIL:1000", hd)
        self.assertEqual(tail[0]["data"], "mcm-inbound-fallback XML public")
        # the fallback marker comes last in head, after every header
        self.assertTrue(hd[-1].startswith("mcm_ic_fallback="))

    def test_number_call_from_own_lead(self):
        params = {"Caller-Caller-ID-Number": OWN_LEAD}
        head, _ = self.d._mcm_ic_queue_actions(params, DID, str(INBOUND_Q), DB, None, [])
        hd = datas(head)
        self.assertIn("sip_h_X-CampaignNumberUuid=%s" % ROW_OWN, hd)
        self.assertIn("sip_h_X-LeadCampaignUuid=%s" % INBOUND_C, hd)
        self.assertIn("sip_h_X-LeadRowUuid=%s" % ROW_OWN, hd)

    def test_number_call_from_contact_and_stranger_unchanged(self):
        for caller, kind in ((CONTACT_PHONE, "CONTACT"), (STRANGER, "UNKNOWN")):
            head, _ = self.d._mcm_ic_queue_actions({"Caller-Caller-ID-Number": caller}, DID, str(INBOUND_Q), DB, None, [])
            hd = datas(head)
            self.assertIn("sip_h_X-ContactType=%s" % kind, hd)
            self.assertFalse([x for x in hd if x.startswith("sip_h_X-Lead")])

    def test_rule2_lead_route_gets_lead_headers(self):
        callback = {"campaign_uuid": str(PROG_C), "campaign_name": "Renewals Q4",
                    "campaign_number_uuid": str(ROW_PROG), "contact_name": "Umar Ansari", "queue_uuid": str(PROG_Q)}
        head, tail = self.d._mcm_ic_queue_actions({"Caller-Caller-ID-Number": LEAD_PHONE}, "+12135107512",
                                                  str(PROG_Q), DB, callback, [{"application": "set", "data": "x"}])
        hd = datas(head)
        self.assertIn("sip_h_X-CampaignRoute=LEAD", hd)
        self.assertIn("sip_h_X-LeadCampaignUuid=%s" % PROG_C, hd)
        self.assertIn("sip_h_X-LeadRowUuid=%s" % ROW_PROG, hd)
        self.assertIn("mcm_ic_fallback=NUMBER:12135107512", hd)

    def test_tenant_failure_is_todays_behaviour(self):
        self.q = world(tenant_fails=True)
        self.d._mcm_ic_queues = lambda: self.q
        head, _ = self.d._mcm_ic_queue_actions({"Caller-Caller-ID-Number": LEAD_PHONE}, DID, str(INBOUND_Q), DB, None, [])
        # V1 itself reads the tenant for the caller: it gives up untagged, as before.
        self.assertEqual(head, [])

    def test_enrich_failure_is_todays_behaviour(self):
        d = self.d
        real = d._mcm_ild

        class Broken:
            MARK = real.MARK

            @staticmethod
            def enrich(*a, **k):
                raise RuntimeError("boom")

            @staticmethod
            def lead_header_actions(*a, **k):
                raise RuntimeError("boom")
        d._mcm_ild = Broken
        try:
            head, _ = d._mcm_ic_queue_actions({"Caller-Caller-ID-Number": LEAD_PHONE}, DID, str(INBOUND_Q), DB, None, [])
        finally:
            d._mcm_ild = real
        hd = datas(head)
        self.assertIn("sip_h_X-CampaignUuid=%s" % INBOUND_C, hd)
        self.assertIn("sip_h_X-ContactType=UNKNOWN", hd)
        self.assertFalse([x for x in hd if x.startswith("sip_h_X-Lead")])

    def test_module_missing_is_todays_behaviour(self):
        d = self.d
        real = d._mcm_ild
        d._mcm_ild = None
        try:
            head, _ = d._mcm_ic_queue_actions({"Caller-Caller-ID-Number": LEAD_PHONE}, DID, str(INBOUND_Q), DB, None, [])
        finally:
            d._mcm_ild = real
        self.assertFalse([x for x in datas(head) if x.startswith("sip_h_X-Lead")])


if __name__ == "__main__":
    unittest.main(verbosity=1)
