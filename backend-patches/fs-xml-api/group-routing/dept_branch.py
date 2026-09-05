    if route_type == "DEPARTMENT":
        # A Group rings several people at once. Everything it needs lives on the
        # group's own record, not on the number: who is in it, how long to ring
        # and where the caller goes when nobody answers.
        #
        # Before this branch existed the type fell through to "unhandled route
        # type", which returns NOT_FOUND - and a caller heard the switch's own
        # busy treatment and was hung up on. That is the whole bug: the Groups
        # screen has always been able to save a number to a group, and the
        # switch has never known what one is.
        group = department_record(db_name, route_value)
        group_name = str(biz_hours.get("name") or (group or {}).get("name") or route_value)
        members = (group or {}).get("extensions") or []

        # `after_ring` is the NUMBER's own no-answer rule. The group's failover
        # is what its own screen configured, so that wins where it is set; the
        # number's rule is the fallback, exactly as it is for a single extension.
        group_after = []
        if group and group.get("failover"):
            group_after = person_after_ring_actions(
                group["failover"], group.get("extension") or "", domain, company_uuid)
        fallback = group_after or after_ring

        if not members:
            # An empty or unreadable group. Say so in the log - this is a setting
            # somebody needs to fix - and still land the caller somewhere rather
            # than dropping them into the busy treatment this branch exists to
            # stop. A caller must never be hung up on without being told why.
            log("warn", "group has no members to ring", did=dest,
                group=route_value, name=group_name)
            actions = [
                {"application": "set", "data": f"sip_h_X-Domain={domain}"},
                {"application": "set", "data": f"company_uuid={company_uuid}"},
                {"application": "set", "data": "call_blocked=group-empty"},
                {"application": "answer", "data": ""},
            ] + (fallback or [{"application": "hangup", "data": "NORMAL_CLEARING"}])
            return build_internal_xml("public", f"group-{dest}", channel_guard + actions)

        ring_for = group.get("timeout") or ring_seconds or company_ring_seconds(db_name, company_uuid)
        target = department_bridge_target(members, domain, group.get("strategy") or "ring_all")
        recording_mode = company_recording_policy(db_name)

        log("info", "routing to group", did=dest, group=group_name,
            members=len(members), strategy=group.get("strategy"), timeout=ring_for)

        actions = [
            {"application": "set", "data": f"sip_h_X-Domain={domain}"},
            {"application": "set", "data": f"company_uuid={company_uuid}"},
            {"application": "set", "data": f"sip_h_X-Billing-Owner-UUID={company_uuid}"},
            # Reporting reads these off the channel, the same way the queue
            # branch tags a queue call.
            {"application": "set", "data": f"sip_h_X-DID={dest}"},
            {"application": "set", "data": "sip_h_X-ForwardType=DEPARTMENT"},
            {"application": "set", "data": f"sip_h_X-ForwardValue={route_value}"},
            {"application": "set", "data": f"sip_h_X-ForwardName={group_name}"},
            {"application": "set", "data": f"group_members={','.join(members)}"},
            {"application": "set", "data": f"call_timeout={ring_for}"},
            {"application": "set", "data": "continue_on_fail=true"},
            {"application": "set", "data": "hangup_after_bridge=true"},
        ] + (recording_actions(company_uuid) if should_record(recording_mode, "inbound") else []) + (
            ondemand_actions(company_uuid, "peer") if company_on_demand_enabled(db_name) else []
        ) + [
            {"application": "bridge", "data": target},
        ] + fallback
        return build_internal_xml("public", f"group-{dest}", channel_guard + actions)

