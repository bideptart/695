"""MongoMessageSource against a REAL MongoDB. The audit could not verify this.

Until now `pymongo` was not installed at all, so `MongoClient` had never
executed anywhere and the message meter's live source was a code read. These
tests run it against a throwaway MongoDB on 215:

    docker run -d --name pa-test-pa4-mongo -p 127.0.0.1:27018:27017 mongo:7
    ...
    docker rm -f pa-test-pa4-mongo

The documents seeded here are the SHAPES MEASURED ON 181 on 21 September 2026 -
segments as strings, `direction` capitalised for SMS and lower case for fax, the
dialled number absent from the message and present only on the thread, and the
two separate stores. Values are invented; only the shape is real.

Nothing here touches 104.194.8.181.
"""
import os

import pytest

from message_sources import MongoMessageSource, map_sms_document, map_fax_document

MONGO_URI = os.environ.get("PA4_MONGO_URI", "mongodb://127.0.0.1:27018")
SHARED_DB = "pa4_mycountrymobile_db"
TENANT_DB = "pa4_mcm_testtenant"
COMPANY = "11111111-1111-1111-1111-111111111111"
OTHER_COMPANY = "22222222-2222-2222-2222-222222222222"

# ObjectId hex strings, ascending, so the watermark ordering is testable.
OID = {n: f"6500000000000000000000{n:02x}" for n in range(1, 12)}


@pytest.fixture()
def mongo():
    pytest.importorskip("pymongo")
    from pymongo import MongoClient
    from pymongo.errors import ServerSelectionTimeoutError
    client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=3000)
    try:
        client.admin.command("ping")
    except ServerSelectionTimeoutError as exc:                    # pragma: no cover
        message = (f"throwaway MongoDB not reachable at {MONGO_URI} ({exc}).\n"
                   f"Start it:  docker run -d --name pa-test-pa4-mongo "
                   f"-p 127.0.0.1:27018:27017 mongo:7")
        if os.environ.get("PA4_ALLOW_SKIP") == "1":
            pytest.skip(message)
        pytest.fail(message, pytrace=False)
    client.drop_database(SHARED_DB)
    client.drop_database(TENANT_DB)
    yield client
    client.drop_database(SHARED_DB)
    client.drop_database(TENANT_DB)
    client.close()


def seed_documents(client):
    """The measured shapes. `_id` is a plain string here, which is what the
    source must tolerate as well as a real ObjectId."""
    shared = client[SHARED_DB]
    shared["did_message_lists"].insert_many([
        {"_id": OID[1], "companyId": COMPANY, "chatId": "chat-1", "direction": "Outbound",
         "messageMimeType": "sms", "dlrStatus": "Delivered", "messageSegments": "1",
         "chargedSegments": "1", "destinationCountry": "CA", "free_sms_used": 0},
        {"_id": OID[2], "companyId": COMPANY, "chatId": "chat-1", "direction": "Outbound",
         "messageMimeType": "mms", "dlrStatus": "Success", "messageSegments": "5",
         "chargedSegments": "5", "destinationCountry": "IN", "free_sms_used": 0},
        {"_id": OID[3], "companyId": COMPANY, "chatId": "chat-1", "direction": "Outbound",
         "messageMimeType": "sms", "dlrStatus": "Rejected", "messageSegments": "1",
         "chargedSegments": "1"},
        # Another tenant's message. Separation here is a field, not a database.
        {"_id": OID[4], "companyId": OTHER_COMPANY, "chatId": "chat-9", "direction": "Outbound",
         "messageMimeType": "sms", "dlrStatus": "Delivered", "chargedSegments": "1"},
    ])
    shared["did_sms_lists"].insert_many([
        {"_id": "thread-1", "chatId": "chat-1", "to": "15557654321", "from": "15551110000",
         "metaData": {"lastMessage": "x", "direction": "Outbound", "messageType": "sms"}},
        {"_id": "thread-9", "chatId": "chat-9", "to": "15550009999", "from": "15551110000",
         "metaData": {"lastMessage": "x", "direction": "Outbound", "messageType": "sms"}},
    ])
    # Fax: a DIFFERENT database per tenant, lower-case direction, real page count.
    client[TENANT_DB]["fax_histories"].insert_many([
        {"_id": OID[5], "direction": "outbound", "to": "15557654321", "from": "15551110000",
         "pageCount": 3, "status": "delivered", "company_uuid": COMPANY},
        {"_id": OID[6], "direction": "outbound", "to": "15557654321", "from": "15551110000",
         "pageCount": 1, "status": "failed", "company_uuid": COMPANY},
    ])


def test_the_live_source_reads_both_stores(mongo):
    """The proof the audit could not run: MongoClient actually executing."""
    seed_documents(mongo)
    source = MongoMessageSource(MONGO_URI, SHARED_DB)
    events = source.events(TENANT_DB, {"uuid": COMPANY}, {}, 100)

    by_id = {e["source_id"]: e for e in events}
    assert set(by_id) == {OID[1], OID[2], OID[3], OID[5], OID[6]}, \
        f"wrong documents came back: {sorted(by_id)}"
    assert OID[4] not in by_id, "another tenant's message leaked into this tenant's events"

    sms = by_id[OID[1]]
    assert sms["service"] == "SMS"
    assert sms["destination"] == "15557654321", "the number must come from the joined thread"
    assert sms["units"] == 1
    assert sms["delivered"] is True

    mms = by_id[OID[2]]
    assert mms["service"] == "MMS"
    assert mms["units"] == 5, "chargedSegments is a STRING on the real documents"
    assert mms["delivered"] is True

    assert by_id[OID[3]]["delivered"] is False, "a Rejected message must not be meterable"

    fax = by_id[OID[5]]
    assert fax["service"] == "FAX"
    assert fax["direction"] == "Outbound", "fax_histories uses lower case; it must normalise"
    assert fax["units"] == 3
    assert fax["delivered"] is True
    assert by_id[OID[6]]["delivered"] is False


def test_control_an_empty_store_returns_nothing(mongo):
    """A zero from the test above proves nothing unless an empty store also
    reads as empty rather than erroring into silence."""
    source = MongoMessageSource(MONGO_URI, SHARED_DB)
    assert source.events(TENANT_DB, {"uuid": COMPANY}, {}, 100) == []


def test_d_pa4_7_the_two_stores_keep_separate_watermarks(mongo):
    """D-PA4-7. One mark for both stores meant whichever stream was ahead
    silenced the other. Here the SMS mark is far ahead of every fax id; the fax
    documents must still come back."""
    seed_documents(mongo)
    source = MongoMessageSource(MONGO_URI, SHARED_DB)

    events = source.events(TENANT_DB, {"uuid": COMPANY}, {"shared": OID[9], "fax": None}, 100)
    ids = {e["source_id"] for e in events}
    assert ids == {OID[5], OID[6]}, \
        f"a shared-store mark ahead of the fax ids hid the fax documents: {sorted(ids)}"

    # And the other way round.
    events = source.events(TENANT_DB, {"uuid": COMPANY}, {"shared": None, "fax": OID[9]}, 100)
    ids = {e["source_id"] for e in events}
    assert ids == {OID[1], OID[2], OID[3]}, \
        f"a fax mark hid the shared-store documents: {sorted(ids)}"

    # CONTROL: marks that are behind everything hide nothing.
    events = source.events(TENANT_DB, {"uuid": COMPANY}, {"shared": None, "fax": None}, 100)
    assert len(events) == 5


def test_a_message_with_no_thread_is_dropped_not_guessed(mongo):
    """Without the thread there is no dialled number, and a guessed
    destination is a guessed rate."""
    mongo[SHARED_DB]["did_message_lists"].insert_one(
        {"_id": OID[7], "companyId": COMPANY, "chatId": "chat-missing", "direction": "Outbound",
         "messageMimeType": "sms", "dlrStatus": "Delivered", "chargedSegments": "1"})
    source = MongoMessageSource(MONGO_URI, SHARED_DB)
    assert source.events(TENANT_DB, {"uuid": COMPANY}, {}, 100) == []


def test_a_tenant_with_no_fax_collection_is_not_an_error(mongo):
    seed_documents(mongo)
    source = MongoMessageSource(MONGO_URI, SHARED_DB)
    events = source.events("pa4_mcm_no_such_tenant", {"uuid": COMPANY}, {}, 100)
    assert {e["service"] for e in events} == {"SMS", "MMS"}, \
        "a tenant with no fax_histories must still yield its shared-store messages"


def test_the_mapping_functions_agree_with_the_live_source(mongo):
    """The pure mappers and the live reader must not drift apart."""
    seed_documents(mongo)
    doc = mongo[SHARED_DB]["did_message_lists"].find_one({"_id": OID[2]})
    thread = mongo[SHARED_DB]["did_sms_lists"].find_one({"chatId": "chat-1"})
    direct = map_sms_document(doc, thread)
    via_source = next(e for e in MongoMessageSource(MONGO_URI, SHARED_DB)
                      .events(TENANT_DB, {"uuid": COMPANY}, {}, 100) if e["source_id"] == OID[2])
    assert direct == via_source

    fax_doc = mongo[TENANT_DB]["fax_histories"].find_one({"_id": OID[5]})
    assert map_fax_document(fax_doc)["units"] == 3
