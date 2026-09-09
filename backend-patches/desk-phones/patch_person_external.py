"""Router: outside-number legs for a person's ring plan (step three)."""
p = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
s = open(p).read()


def swap(old, new, count=1):
    global s
    assert s.count(old) == count, "anchor found %d times: %s" % (s.count(old), old[:120])
    s = s.replace(old, new)


# helper, placed just before person_after_ring_actions
swap('''def person_after_ring_actions(route, own_ext, domain, company_uuid):''',
'''def person_external_leg(company_uuid):
    """A renderer for the outside-number leg of a person's ring plan, or None
    when the company cannot place outside calls right now.

    The leg is a carrier call, so it carries everything the outbound branch
    puts on a carrier call - the provider's prefixes, the billing headers,
    G.711 codecs, the route through the proxy - as per-leg options, because it
    rings inside the same bridge as the browser and the desk phone.

    Two things are deliberate. The caller ID is one of the company's own
    numbers: a carrier rejects a forwarded call that presents the original
    caller's number, and a rejected forward is a lost call. And the leg is
    only connected after the person presses 1: a mobile network's own
    voicemail answers within seconds, and without the confirmation it would
    take every call the person did not pick up before the browser or desk
    phone could."""
    provider = get_outbound_provider()
    if not provider:
        return None
    caller = re.sub(r"^\\+", "", str(get_caller_did(company_uuid) or ""))
    if not caller:
        return None

    def render(number, seconds):
        formatted = format_outbound_number(number, provider)
        opts = ",".join([
            "leg_timeout=%d" % int(seconds),
            "group_confirm_key=1",
            "group_confirm_file=%sivr-to_accept_press_one.wav" % CALLIE_IVR,
            "origination_caller_id_number=%s" % caller,
            "origination_caller_id_name=%s" % caller,
            "sip_from_uri=sip:%s@%s" % (caller, SERVER_IP),
            "sip_route_uri=sip:127.0.0.1:5060",
            "absolute_codec_string=^^:PCMA:PCMU:G729",
            "rtcp_mux=false",
            "sip_h_X-Outbound=Y",
            "sip_h_X-Billable=Y",
            "sip_h_X-Billing-Owner-UUID=%s" % company_uuid,
            "sip_h_X-Outbound-Row-Owner=%s" % company_uuid,
            "sip_h_X-ForwardType=PERSON_DEVICE",
            "provider_uuid=%s" % provider["uuid"],
        ])
        return "[%s]sofia/external-carrier/%s@%s" % (opts, formatted, provider["host_ip_outbound"])

    return render


def person_after_ring_actions(route, own_ext, domain, company_uuid):''')

# internal-call site
swap('''                    person_bridge = render_bridge(internal_plan["endpoints"], dest_clean, domain) or None''',
     '''                    person_bridge = render_bridge(internal_plan["endpoints"], dest_clean, domain,
                                                  external=person_external_leg(company_uuid)) or None''')
# number-to-person site
swap('''                    person_bridge = render_bridge(plan["endpoints"], own_ext, domain) or None''',
     '''                    person_bridge = render_bridge(plan["endpoints"], own_ext, domain,
                                                  external=person_external_leg(company_uuid)) or None''')
open(p, "w").write(s)
print("router patched: 3 anchors")
