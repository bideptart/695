"""Invented rows for the tests. Nothing here came from a customer.

The uuids are obviously fake, the numbers are in the reserved 555 range where
possible, and the rates are round figures chosen so a hand calculation is easy
to check in a failure message.
"""
import datetime

COMPANY = "11111111-1111-1111-1111-111111111111"
COMPANY_B = "22222222-2222-2222-2222-222222222222"
PLAN = "33333333-3333-3333-3333-333333333333"
PLAN_NO_INBOUND = "34343434-3434-3434-3434-343434343434"
OUT_CARD = "44444444-4444-4444-4444-444444444444"
IN_CARD = "55555555-5555-5555-5555-555555555555"
SMS_CARD = "66666666-6666-6666-6666-666666666666"
BUY_CARD = "77777777-7777-7777-7777-777777777777"
PROVIDER = "88888888-8888-8888-8888-888888888888"
CARRIER_HOST = "38.147.130.91"

CYCLE_START = datetime.datetime(2026, 9, 1, 0, 0, 0)


def insert(conn, table, **values):
    cols = ", ".join(f"`{k}`" for k in values)
    marks = ", ".join(["%s"] * len(values))
    with conn.cursor() as cur:
        cur.execute(f"insert into {table} ({cols}) values ({marks})", list(values.values()))
        return cur.lastrowid


def seed_main(main, tenant_db, *, inbound_card=IN_CARD, domestic_allowance=600,
              tollfree_seconds=0, free_sms=0, free_mms=0, credits="100.0000",
              pool_minutes=5):
    """One company, one plan, and the rate cards the meters look for."""
    insert(main, "ratecards", uuid=OUT_CARD, name="Call", service="CALL", type="Sell")
    insert(main, "ratecards", uuid=IN_CARD, name="Inbound", service="CALL", type="Sell")
    insert(main, "ratecards", uuid=SMS_CARD, name="SMS", service="SMS", type="Sell")
    insert(main, "ratecards", uuid=BUY_CARD, name="Carrier buy", service="CALL", type="Buy")

    # Outbound sell rates. 1 = North America, 44 = a long-distance destination.
    insert(main, "call_rates", uuid="r-out-1", ratecard_uuid=OUT_CARD, dialprefix="1",
           alpha2code="US", type="Landline", rate="0.0100", billingblock=60,
           progressiveblock=60, status="A")
    insert(main, "call_rates", uuid="r-out-44", ratecard_uuid=OUT_CARD, dialprefix="44",
           alpha2code="GB", type="Mobile", rate="0.2000", billingblock=60,
           progressiveblock=60, status="A")
    # A landline in a pooled country: the only way to reach the POOL bucket.
    insert(main, "call_rates", uuid="r-out-4420", ratecard_uuid=OUT_CARD, dialprefix="4420",
           alpha2code="GB", type="Landline", rate="0.1500", billingblock=60,
           progressiveblock=60, status="A")
    # Inbound sell rates: toll-free costs more to receive than an ordinary DID.
    insert(main, "call_rates", uuid="r-in-1", ratecard_uuid=IN_CARD, dialprefix="1",
           alpha2code="US", type="Landline", rate="0.0050", billingblock=60,
           progressiveblock=60, status="A")
    insert(main, "call_rates", uuid="r-in-1800", ratecard_uuid=IN_CARD, dialprefix="1800",
           alpha2code="US", type="Landline", rate="0.0300", billingblock=60,
           progressiveblock=60, status="A")
    # Carrier buy rates, deliberately below the sell rates.
    insert(main, "call_rates", uuid="r-buy-1", ratecard_uuid=BUY_CARD, dialprefix="1",
           alpha2code="US", type="Landline", rate="0.0040", billingblock=60,
           progressiveblock=60, status="A")
    insert(main, "call_rates", uuid="r-buy-44", ratecard_uuid=BUY_CARD, dialprefix="44",
           alpha2code="GB", type="Mobile", rate="0.0900", billingblock=60,
           progressiveblock=60, status="A")
    # SMS sell rates.
    insert(main, "sms_rates", uuid="r-sms-1", ratecard_uuid=SMS_CARD, dialprefix="1",
           alpha2code="US", type="Mobile", rate="0.0080", billingblock=60,
           progressiveblock=60, status="A", service="SMS")

    insert(main, "providers", uuid=PROVIDER, name="Test carrier", ratecard_uuid=BUY_CARD,
           type="CALL", status="A", host_ip_outbound=CARRIER_HOST, host_ip_inbound=CARRIER_HOST)

    insert(main, "plans", uuid=PLAN, plan_name="Test plan", product_line="BUSINESS",
           outbound_ratecard_uuid=OUT_CARD, inbound_ratecard_uuid=inbound_card,
           sms_rate_card_uuid=SMS_CARD, call_countries='["US"]', status="A",
           intl_pool_minutes=pool_minutes, intl_pool_countries='["GB"]',
           free_sms=free_sms, free_outbound_mms=free_mms)
    insert(main, "plans", uuid=PLAN_NO_INBOUND, plan_name="No inbound card",
           product_line="BUSINESS", outbound_ratecard_uuid=OUT_CARD,
           inbound_ratecard_uuid=None, sms_rate_card_uuid=SMS_CARD,
           call_countries='["US"]', status="A", intl_pool_minutes=0)

    insert(main, "companies", uuid=COMPANY, name="Test Company", db_name=tenant_db,
           plan_uuid=PLAN, licenses=1, call_duration=domestic_allowance * 60,
           toll_free_duration=tollfree_seconds, plan_start_date=CYCLE_START,
           free_sms=free_sms, free_mms=free_mms, credits=credits)
    return {"company": COMPANY, "plan": PLAN}


def add_call(tenant, *, direction, destination, billsec, caller="15550001111",
             minutes_ago=60, forward_type=None, uuid=None):
    stamp = datetime.datetime(2026, 9, 10, 12, 0, 0) - datetime.timedelta(minutes=minutes_ago)
    return insert(tenant, "call_history", xml_cdr_uuid=uuid or f"cdr-{destination}-{minutes_ago}",
                  accountcode=COMPANY, direction=direction, destination_number=destination,
                  caller_id_number=caller, billsec=billsec, duration=billsec + 2,
                  start_stamp=stamp, answer_stamp=stamp, forward_type=forward_type,
                  status="ANSWER", is_deleted="N", is_voicemail=0)
