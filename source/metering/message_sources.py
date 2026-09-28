"""Where a sent message actually lives, and how it becomes a meterable event.

READ THIS BEFORE CHANGING ANYTHING HERE.

The build brief for this lane said messages would be found in "the tenant
message history tables", alongside call_history. They are not there. Measured
read-only on 104.194.8.181 (reliablesite) on 21 September 2026:

    control: 83 of 83 tenant databases contain `call_history`
    result:  0 of 83 tenant databases contain any table whose name matches
             sms, message, mms or fax
    control: the same search across every non-tenant schema finds only
             `sms_rates` and `fax_number_coverage`, which are a price list and
             a coverage list - neither holds a message

The control passes, so the zero means something. There is no message history
table in MySQL anywhere on that host. Messages are in MongoDB, and in two
different shapes:

  SMS and MMS   one SHARED MongoDB database (`mycountrymobile_db`), collection
                `did_message_lists`, tenant separation by a `companyId` field
                only. 44 documents live. The dialled number is NOT on the
                message document - it is on `did_sms_lists`, joined by `chatId`.
  FAX           one MongoDB database PER TENANT, collection `fax_histories`.
                Found in mcm_1785851118409 (15 documents). This collection does
                carry `to`, `from`, `company_uuid`, `pageCount` and `direction`
                on the same document, and is indexed.

Field values seen live in `did_message_lists`, verbatim:

    direction         ["Outbound"]
    messageMimeType   ["mms", "sms"]        (lower case)
    dlrStatus         ["Delivered", "Rejected", "Success"]
    destinationCountry["CA", "IN"]
    messageSegments   ["1", "5", "6", "33"] (STRINGS, not numbers)
    chargedSegments   ["1", "5", "6", "33"] (STRINGS, not numbers)
    free_sms_used     [0]

`fax_histories.direction` is lower case ("outbound"), the opposite convention
from SMS. Both are handled below; neither is corrected at the source.

The rating and ledger half of message metering does not care about any of this.
It consumes `MessageEvent` dictionaries. A source is anything with an
`events(db_name, company, since)` method returning them, so the rating,
allowance, snapshot and idempotency behaviour is tested end to end against
fixtures without a MongoDB anywhere near the test.
"""

# What every source must produce. Anything else on the document is ignored.
#   source_id        str   stable, ordered, unique within the tenant
#   service          str   SMS | MMS | FAX
#   direction        str   Outbound | Inbound  (normalised here, once)
#   destination      str   the dialled number, digits or +digits
#   units            int   segments for SMS/MMS, pages for fax. At least 1
#   created_at       datetime
#   delivered        bool  only a delivered message is meterable
MESSAGE_FIELDS = ("source_id", "service", "direction", "destination", "units",
                  "created_at", "delivered")

# dlrStatus values that mean the carrier accepted and delivered the message.
# "Rejected" is not here: a rejected message is not charged for.
DELIVERED_STATES = {"delivered", "success"}


def _int_at_least_one(value):
    """Segment and page counts arrive as strings, as None, and as 0."""
    try:
        n = int(str(value or "").strip() or 0)
    except (TypeError, ValueError):
        return 1
    return n if n > 0 else 1


def normalise_direction(value):
    """SMS says "Outbound", fax says "outbound". One word out of both."""
    word = str(value or "").strip().lower()
    if word.startswith("in"):
        return "Inbound"
    if word.startswith("out"):
        return "Outbound"
    return None


def map_sms_document(doc, thread):
    """One `did_message_lists` document plus its `did_sms_lists` thread -> event.

    Pure, so the mapping is tested against the real document shapes without a
    database. `thread` may be None - the message is then unmeterable, because
    the number it was sent to exists nowhere else, and a guessed destination
    would produce a guessed rate."""
    if not doc:
        return None
    direction = normalise_direction(doc.get("direction"))
    destination = None
    if thread:
        # The thread's `to` is the far end for an outbound message and `from` is
        # the far end for an inbound one.
        destination = thread.get("to") if direction == "Outbound" else thread.get("from")
    if not destination:
        return None
    mime = str(doc.get("messageMimeType") or "sms").strip().lower()
    return {
        "source_id": str(doc.get("_id") or doc.get("messageId") or ""),
        "service": "MMS" if mime == "mms" else "SMS",
        "direction": direction,
        "destination": str(destination),
        "units": _int_at_least_one(doc.get("chargedSegments") or doc.get("messageSegments")),
        "created_at": doc.get("createdAt"),
        "delivered": str(doc.get("dlrStatus") or "").strip().lower() in DELIVERED_STATES,
    }


def map_fax_document(doc):
    """One `fax_histories` document -> event. Pure."""
    if not doc:
        return None
    direction = normalise_direction(doc.get("direction"))
    destination = doc.get("to") if direction == "Outbound" else doc.get("from")
    if not destination:
        return None
    status = str(doc.get("status") or "").strip().lower()
    return {
        "source_id": str(doc.get("_id") or doc.get("faxId") or ""),
        "service": "FAX",
        "direction": direction,
        "destination": str(destination),
        "units": _int_at_least_one(doc.get("pageCount")),
        "created_at": doc.get("createdAt"),
        "delivered": status in DELIVERED_STATES or status == "fax.delivered",
    }


class FixtureMessageSource:
    """A list of already-mapped events. What the tests meter against."""

    def __init__(self, by_db):
        self._by_db = by_db or {}

    def events(self, db_name, company, marks, limit):
        rows = sorted(self._by_db.get(db_name, []), key=lambda e: str(e.get("source_id")))
        marks = marks or {}
        kept = []
        for event in rows:
            store = "fax" if event.get("service") == "FAX" else "shared"
            mark = marks.get(store)
            if mark and str(event["source_id"]) <= str(mark):
                continue
            kept.append(event)
        return kept[:limit]


class MongoMessageSource:
    """The live source. SMS and MMS from the shared database, fax per tenant.

    Ordered and resumed by `_id`: a MongoDB ObjectId begins with a 4-byte
    timestamp, so its hexadecimal form sorts in creation order, which is what
    makes a string watermark sound here. Never raises - a tenant whose messages
    cannot be read yields nothing and the rest of the run continues, matching
    how usage-meter.py already treats a tenant it cannot connect to."""

    def __init__(self, connection_string, shared_db_name):
        from pymongo import MongoClient                     # optional dependency
        self._client = MongoClient(connection_string, serverSelectionTimeoutMS=5000)
        self._shared = self._client[shared_db_name]

    def events(self, db_name, company, marks, limit):
        """`marks` is one mark PER STORE (D-PA4-7), never one for both."""
        marks = marks or {}
        out = []
        out.extend(self._sms_events(company, marks.get("shared"), limit))
        out.extend(self._fax_events(db_name, marks.get("fax"), limit))
        out.sort(key=lambda e: str(e["source_id"]))
        return out[:limit]

    def _after(self, after_source_id):
        from bson import ObjectId
        if not after_source_id:
            return {}
        try:
            return {"_id": {"$gt": ObjectId(str(after_source_id))}}
        except Exception:
            return {}

    def _sms_events(self, company, after_source_id, limit):
        try:
            query = {"companyId": company.get("uuid"), **self._after(after_source_id)}
            docs = list(self._shared["did_message_lists"].find(query).sort("_id", 1).limit(limit))
            if not docs:
                return []
            chat_ids = sorted({d.get("chatId") for d in docs if d.get("chatId")})
            threads = {t.get("chatId"): t for t in
                       self._shared["did_sms_lists"].find({"chatId": {"$in": chat_ids}})}
            mapped = (map_sms_document(d, threads.get(d.get("chatId"))) for d in docs)
            return [e for e in mapped if e]
        except Exception as exc:
            print(f"  [messages] shared store unreadable for {company.get('uuid')}: {exc}")
            return []

    def _fax_events(self, db_name, after_source_id, limit):
        try:
            tenant = self._client[db_name]
            if "fax_histories" not in tenant.list_collection_names():
                return []
            docs = tenant["fax_histories"].find(self._after(after_source_id)).sort("_id", 1).limit(limit)
            return [e for e in (map_fax_document(d) for d in docs) if e]
        except Exception as exc:
            print(f"  [messages] fax store unreadable for {db_name}: {exc}")
            return []
