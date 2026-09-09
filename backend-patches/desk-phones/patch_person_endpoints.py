"""Wire person_endpoints into dialplan_service.py. Every anchor must match exactly once."""
p = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
s = open(p).read()


def swap(old, new, count=1):
    global s
    n = s.count(old)
    assert n == count, "anchor found %d times, wanted %d:\n%s" % (n, count, old[:160])
    s = s.replace(old, new)


# A. import
swap("from queue_media import queue_audio_actions, queue_closed_route, fetch_greeting, safe_name\n",
     "from queue_media import queue_audio_actions, queue_closed_route, fetch_greeting, safe_name\n"
     "from person_endpoints import person_endpoints, render_bridge, describe as describe_endpoints\n")

# B. person_call_plan step 4
swap('''    # 4. The call rings. How long, and what happens if nobody picks up.
    plan["ring_seconds"], plan["person_seconds"] = person_ring_seconds(forwarding, own_ext, company_seconds)
    failure = _person_dict(incoming.get("failure_action"))
    route = person_route(failure, own_ext, allowed=PERSON_AFTER_RING_TYPES)
    if route and not (route["type"] == "EXTENSION" and route["value"] == own_ext):
        plan["after_ring"] = route
    elif not route:
        kind = str(failure.get("type") or "").strip().upper()
        if failure.get("enabled") and kind in PERSON_ROUTE_TYPES and kind not in PERSON_AFTER_RING_TYPES:
            plan["after_ring_skipped"] = kind
    return plan
''', '''    # 4. The call rings. Which devices, in what order, for how long, and what
    #    happens if nobody picks up. The device rows the screen saves are read
    #    by person_endpoints (the rules live in that module); a person who has
    #    touched nothing gets today's browser-plus-desk-phone bridge.
    plan["ring_seconds"], plan["person_seconds"] = person_ring_seconds(forwarding, own_ext, company_seconds)
    endpoints = person_endpoints(forwarding, own_ext, company_seconds)
    plan["endpoints"] = endpoints
    if endpoints["legs"]:
        plan["ring_seconds"] = endpoints["ring_seconds"]
    failure = _person_dict(incoming.get("failure_action"))
    route = person_route(failure, own_ext, allowed=PERSON_AFTER_RING_TYPES)
    if route and not (route["type"] == "EXTENSION" and route["value"] == own_ext):
        plan["after_ring"] = route
    elif not route:
        kind = str(failure.get("type") or "").strip().upper()
        if failure.get("enabled") and kind in PERSON_ROUTE_TYPES and kind not in PERSON_AFTER_RING_TYPES:
            plan["after_ring_skipped"] = kind
    if endpoints.get("all_off"):
        # Every device switched off is the person saying "do not ring me":
        # the caller goes where an unanswered call would have gone.
        plan["reroute"] = plan["after_ring"] or _own_voicemail(own_ext)
        plan["rule"] = "all devices switched off"
    return plan
''')

# C. internal call: keep the plan, use its ring time and its bridge
swap('''            except Exception as e:
                log("error", "person rules could not be judged for an internal call, "
                             "ringing as today: %s" % e, dst=dest_clean)
                internal_route = None
''', '''            except Exception as e:
                log("error", "person rules could not be judged for an internal call, "
                             "ringing as today: %s" % e, dst=dest_clean)
                internal_plan, internal_route = None, None
''')

swap('''                log("warn", "person rule for an internal call had no usable destination, "
                            "ringing as today", dst=dest_clean, rule=internal_plan.get("rule"))

            actions = [
''', '''                log("warn", "person rule for an internal call had no usable destination, "
                            "ringing as today", dst=dest_clean, rule=internal_plan.get("rule"))

            # The person's own devices, order and ring time (person_endpoints).
            # Anything unreadable leaves person_bridge empty and the fixed
            # browser-plus-desk-phone pair below rings as it always has.
            person_bridge = None
            try:
                if internal_plan and internal_plan.get("endpoints"):
                    person_bridge = render_bridge(internal_plan["endpoints"], dest_clean, domain) or None
                    ring_seconds = int(internal_plan.get("ring_seconds") or ring_seconds)
                    if internal_plan["endpoints"].get("source") == "rows":
                        log("info", "person devices", src=caller_ext, dst=dest_clean,
                            plan=describe_endpoints(internal_plan["endpoints"]))
            except Exception as e:
                log("error", "person devices could not be read, ringing as today: %s" % e, dst=dest_clean)
                person_bridge = None

            actions = [
''')

swap('''                {"application": "bridge", "data": f"[suppress_cng=true]user/{dest_clean}_web@{domain},[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus]user/{dest_clean}@{domain}"},
                # Direct calls used to end here: a colleague who was offline,
''', '''                {"application": "bridge", "data": person_bridge or f"[suppress_cng=true]user/{dest_clean}_web@{domain},[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus]user/{dest_clean}@{domain}"},
                # Direct calls used to end here: a colleague who was offline,
''')

# D. number -> person
swap('''    ring_seconds = None
    after_ring = []
    if route_type == "EXTENSION":
        try:
            own_ext = str(route_value or "").strip()
            plan = person_call_plan(person_record(company_uuid, own_ext), own_ext,
                                    company_ring_seconds(db_name, company_uuid))
''', '''    ring_seconds = None
    after_ring = []
    person_bridge, person_bridge_ext = None, None
    if route_type == "EXTENSION":
        try:
            own_ext = str(route_value or "").strip()
            plan = person_call_plan(person_record(company_uuid, own_ext), own_ext,
                                    company_ring_seconds(db_name, company_uuid))
''')

swap('''                ring_seconds = plan["ring_seconds"]
                if plan["after_ring"]:
                    log("info", "person rule applied", rule="busy or no answer", did=dest, extension=own_ext,
''', '''                ring_seconds = plan["ring_seconds"]
                # The person's own devices, order and ring time (person_endpoints).
                # Tied to this extension: if a rule below sends the call to a
                # colleague instead, the colleague rings the ordinary way.
                if plan.get("endpoints"):
                    person_bridge = render_bridge(plan["endpoints"], own_ext, domain) or None
                    person_bridge_ext = own_ext
                    if plan["endpoints"].get("source") == "rows":
                        log("info", "person devices", did=dest, extension=own_ext,
                            plan=describe_endpoints(plan["endpoints"]))
                if plan["after_ring"]:
                    log("info", "person rule applied", rule="busy or no answer", did=dest, extension=own_ext,
''')

swap('''        except Exception as e:
            log("error", "person rules could not be judged, ringing as today: %s" % e,
                did=dest, extension=route_value)
            ring_seconds = None
            after_ring = []
''', '''        except Exception as e:
            log("error", "person rules could not be judged, ringing as today: %s" % e,
                did=dest, extension=route_value)
            ring_seconds = None
            after_ring = []
            person_bridge, person_bridge_ext = None, None
''')

swap('''            {"application": "bridge", "data": f"[suppress_cng=true]user/{target_ext}_web@{domain},[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus]user/{target_ext}@{domain}"},
        ] + after_ring
        return build_internal_xml("public", f"inbound-{dest}", channel_guard + actions)
''', '''            {"application": "bridge", "data": (person_bridge if person_bridge and person_bridge_ext == target_ext else None) or f"[suppress_cng=true]user/{target_ext}_web@{domain},[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus]user/{target_ext}@{domain}"},
        ] + after_ring
        return build_internal_xml("public", f"inbound-{dest}", channel_guard + actions)
''')

open(p, "w").write(s)
print("patched: 8 anchors")
