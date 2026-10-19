"""MCM_INBOUND_DELIVERY_V2 (19 Oct 2026) - identity part.

A lead of ANY campaign of the company who calls a campaign's number is shown
to the agent as a LEAD, with the campaign they belong to. Anybody else is the
call MCM_INBOUND_CAMPAIGN_V1 already makes (CONTACT / UNKNOWN).

The owner: "an existing lead calling back is shown in the campaign dialer
with their lead info and the campaign they belong to; anyone else is a normal
call."

Installed next to dialplan_service.py (/opt/fs-xml-api-1.2.5) beside
inbound_campaign.py (V1, required) and called from the three small hooks
patch_dialplan_lead_identity.py adds to V1's glue. Plain logic over whatever
the hooks hand it; tested without a switch or a database
(inbound_lead_identity_test.py).

Before (V1): on a NUMBER route the caller was LEAD only when they were a lead
(campaign_numbers row) of THIS campaign. An Inbound campaign has no lead
list, so a lead of another campaign calling it was a CONTACT.

Now, on every call that lands in a campaign queue from outside:

  caller is a lead of THIS campaign   X-ContactType: LEAD and V1's
                                      X-CampaignNumberUuid, as before, PLUS
                                      X-LeadCampaignUuid / -Name = this
                                      campaign, X-LeadRowUuid = the same row
  caller is a lead of ANOTHER campaign X-ContactType: LEAD, X-LeadCampaignUuid
  of the same company                 / -Name / X-LeadRowUuid = THAT campaign
                                      and row (a RUNNING campaign preferred,
                                      then the most recently touched row).
                                      X-CampaignNumberUuid is NOT set: the
                                      wrap-up binds an outcome to it for THIS
                                      campaign, and another campaign's row
                                      there would write an outcome onto that
                                      campaign's lead.
  rule-2 LEAD route (V1: the lead was X-LeadCampaignUuid / -Name / X-LeadRowUuid
  sent to their own campaign's queue) = that campaign and row (same as its
                                      X-CampaignUuid / X-CampaignNumberUuid)
  anybody else                        nothing new - V1's headers only

  X-LeadContactName (URL-encoded) is the lead row's contactName when it has
  one. Names are URL-encoded exactly like X-CampaignName.

Never raises: a failed lookup leaves the identity exactly as V1 made it.
Nothing in this file writes anything.
"""
from urllib.parse import quote

import inbound_campaign as _ic

MARK = "MCM_INBOUND_DELIVERY_V2"

# Every header this part may add. The dialplan hook appends them to
# inbound_campaign.HEADERS so the LEAD fallback (back to the dialled number's
# own rule) takes them off again with the rest.
LEAD_HEADERS = ("X-LeadCampaignUuid", "X-LeadCampaignName", "X-LeadRowUuid", "X-LeadContactName")

RUNNING = "PROCESSING"
# Lead rows looked at for one caller (newest first). The tenant collection has
# an index on (company_uuid, contactNumber).
LEAD_SCAN_LIMIT = 20


def _noop_log(*_a, **_k):
    return None


def _id(value):
    return str(value or "").strip()


def _oid(value):
    """An ObjectId for an id stored either way (ObjectId or 24-hex string)."""
    if value is None:
        return None
    if not isinstance(value, str):
        return value
    return _ic._object_id(value)


def find_lead_anywhere(main_db, tenant, company_uuid, caller_variants, exclude_campaign_id=""):
    """(lead row, campaign) - the caller as a lead of any campaign of this
    company other than `exclude_campaign_id`, best first: a RUNNING campaign,
    then the most recently touched row. (None, None) when they are nobody's
    lead. Campaigns that no longer exist or belong to another company are
    skipped. May raise (the caller catches)."""
    company_uuid = _id(company_uuid)
    exclude = _id(exclude_campaign_id)
    variants = [v for v in (caller_variants or []) if v]
    if not variants or not company_uuid:
        return None, None
    rows = list(tenant["campaign_numbers"].find(
        {"company_uuid": company_uuid, "contactNumber": {"$in": variants}},
        {"campaignId": 1, "contactId": 1, "contactName": 1, "updatedAt": 1},
    ).sort("updatedAt", -1).limit(LEAD_SCAN_LIMIT))
    ids = []
    for row in rows:
        cid = _oid(row.get("campaignId"))
        if cid is None or _id(cid) == exclude or cid in ids:
            continue
        ids.append(cid)
    if not ids:
        return None, None
    campaigns = {
        _id(c.get("_id")): c
        for c in main_db["campaigns"].find(
            {"_id": {"$in": ids}, "company_uuid": company_uuid},
            {"name": 1, "campaignStatus": 1, "dialMethod": 1, "company_uuid": 1})
    }
    best = None
    for rank, row in enumerate(rows):  # rows are newest first already
        campaign = campaigns.get(_id(_oid(row.get("campaignId"))))
        if campaign is None or _id(campaign.get("_id")) == exclude:
            continue
        if _id(campaign.get("company_uuid")) != company_uuid:
            continue
        running = str(campaign.get("campaignStatus") or "").strip().upper() == RUNNING
        key = (0 if running else 1, rank)
        if best is None or key < best[0]:
            best = (key, row, campaign)
    if best is None:
        return None, None
    return best[1], best[2]


def enrich(identity, queues, db_name, caller, log=_noop_log):
    """V1's identity (inbound_campaign.campaign_identity) with the lead's own
    campaign added. Returns a NEW dict; on any failure the identity as given.

    Added keys: lead_campaign_uuid, lead_campaign_name, lead_campaign_status,
    lead_row_uuid, lead_contact_name, lead_other_campaign (True when the lead
    row belongs to another campaign). campaign_number_uuid is never changed.
    """
    if not isinstance(identity, dict) or not identity:
        return identity
    out = dict(identity)
    try:
        kind = str(out.get("contact_type") or "").strip().upper()
        if kind == "LEAD" and _id(out.get("campaign_number_uuid")):
            # A lead of THIS campaign: one set of headers for the portal.
            out.update(
                lead_campaign_uuid=_id(out.get("campaign_uuid")),
                lead_campaign_name=str(out.get("campaign_name") or ""),
                lead_campaign_status=str(out.get("campaign_status") or ""),
                lead_row_uuid=_id(out.get("campaign_number_uuid")),
                lead_contact_name=str(out.get("contact_name") or ""),
                lead_other_campaign=False,
            )
            return out
        if kind == "LEAD" or not _id(db_name):
            return identity
        variants = _ic.number_variants(caller)
        if not variants:
            return identity
        main_db = queues.database
        this_oid = _ic._object_id(out.get("campaign_uuid"))
        if this_oid is None:
            return identity
        this = main_db["campaigns"].find_one({"_id": this_oid}, {"company_uuid": 1})
        company_uuid = _id(_ic.as_object(this).get("company_uuid"))
        if not company_uuid:
            return identity
        tenant = main_db.client[_id(db_name)]
        lead, campaign = find_lead_anywhere(main_db, tenant, company_uuid, variants, out.get("campaign_uuid"))
        if lead is None:
            return identity
        out.update(
            contact_type="LEAD",
            lead_campaign_uuid=_id(campaign.get("_id")),
            lead_campaign_name=str(campaign.get("name") or ""),
            lead_campaign_status=str(campaign.get("campaignStatus") or "").upper(),
            lead_row_uuid=_id(lead.get("_id")),
            lead_contact_name=str(lead.get("contactName") or ""),
            lead_other_campaign=True,
        )
        if not _id(out.get("contact_uuid")) and _id(lead.get("contactId")):
            out["contact_uuid"] = _id(lead.get("contactId"))
            contact_oid = _oid(lead.get("contactId"))
            if contact_oid is not None and not out.get("vip"):
                contact = tenant["contacts"].find_one({"_id": contact_oid}, {"is_vip": 1})
                out["vip"] = bool(_ic.as_object(contact).get("is_vip"))
        if not str(out.get("contact_name") or "").strip() and out["lead_contact_name"]:
            out["contact_name"] = out["lead_contact_name"]
        return out
    except Exception as e:
        log("warn", "inbound campaign: lead-of-any-campaign lookup failed, caller shown as before: %s" % str(e)[:160],
            mark=MARK, campaign=_id(identity.get("campaign_uuid")))
        return identity


def lead_of_callback(callback):
    """The lead fields of a rule-2 LEAD route (V1 lead_route's dict)."""
    callback = _ic.as_object(callback)
    if not _id(callback.get("campaign_uuid")):
        return {}
    return {
        "lead_campaign_uuid": _id(callback.get("campaign_uuid")),
        "lead_campaign_name": str(callback.get("campaign_name") or ""),
        "lead_row_uuid": _id(callback.get("campaign_number_uuid")),
        "lead_contact_name": str(callback.get("contact_name") or ""),
        "lead_other_campaign": False,
    }


def _set(name, value):
    return {"application": "set", "data": "sip_h_%s=%s" % (name, value)}


def lead_header_actions(identity=None, callback=None):
    """The set actions for X-LeadCampaignUuid / -Name, X-LeadRowUuid and
    X-LeadContactName; [] when the caller is nobody's lead. A rule-2
    `callback` wins over `identity` (on that route V1 hands over no identity)."""
    lead = lead_of_callback(callback) if callback else _ic.as_object(identity)
    campaign_uuid = _ic._token(lead.get("lead_campaign_uuid"))
    if not campaign_uuid:
        return []
    actions = [
        _set("X-LeadCampaignUuid", campaign_uuid),
        _set("X-LeadCampaignName", quote(str(lead.get("lead_campaign_name") or ""), safe="")),
    ]
    row = _ic._token(lead.get("lead_row_uuid"))
    if row:
        actions.append(_set("X-LeadRowUuid", row))
    name = str(lead.get("lead_contact_name") or "").strip()
    if name:
        actions.append(_set("X-LeadContactName", quote(name, safe="")))
    return actions
