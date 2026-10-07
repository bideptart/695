import logging
from livekit import api as lk_api
from livekit.protocol import sip as sip_proto
from app.config.settings import settings

logger = logging.getLogger(__name__)


def _client():
    return lk_api.LiveKitAPI(
        settings.livekit_url,
        settings.livekit_api_key,
        settings.livekit_api_secret,
    )


async def provision(phone_number: str, label: str, channel_id: int) -> tuple[str | None, str | None]:
    """Create a LiveKit SIP inbound trunk + dispatch rule for a voice channel.
    Returns (trunk_id, rule_id) or (None, None) on failure."""
    if not (settings.livekit_url and settings.livekit_api_key and settings.livekit_api_secret):
        logger.warning("LiveKit not configured — skipping SIP provisioning for %s", phone_number)
        return None, None

    lk = _client()
    try:
        # Check if trunk already exists for this number
        trunks = await lk.sip.list_inbound_trunk(lk_api.ListSIPInboundTrunkRequest())
        existing = next((t for t in trunks.items if phone_number in list(t.numbers)), None)
        trunk_id = existing.sip_trunk_id if existing else None

        if not trunk_id:
            trunk = await lk.sip.create_inbound_trunk(lk_api.CreateSIPInboundTrunkRequest(
                trunk=sip_proto.SIPInboundTrunkInfo(
                    name=f"captain-voice-channel-{channel_id}",
                    numbers=[phone_number],
                )
            ))
            trunk_id = trunk.sip_trunk_id
            logger.info("Created LiveKit SIP trunk %s for %s", trunk_id, phone_number)

        # Check if dispatch rule already exists for this trunk
        rules = await lk.sip.list_dispatch_rule(lk_api.ListSIPDispatchRuleRequest())
        existing_rule = next((r for r in rules.items if trunk_id in list(r.trunk_ids)), None)
        rule_id = existing_rule.sip_dispatch_rule_id if existing_rule else None

        if not rule_id:
            rule = await lk.sip.create_dispatch_rule(lk_api.CreateSIPDispatchRuleRequest(
                name=f"captain-voice-channel-{channel_id}",
                trunk_ids=[trunk_id],
                rule=sip_proto.SIPDispatchRule(
                    dispatch_rule_individual=sip_proto.SIPDispatchRuleIndividual(
                        room_prefix="captain-voice-",
                    )
                ),
            ))
            rule_id = rule.sip_dispatch_rule_id
            logger.info("Created LiveKit SIP dispatch rule %s for trunk %s", rule_id, trunk_id)

        return trunk_id, rule_id
    except Exception as exc:
        logger.warning("LiveKit SIP provisioning failed for %s: %s", phone_number, exc)
        return None, None
    finally:
        await lk.aclose()


async def deprovision(trunk_id: str | None, rule_id: str | None, phone_number: str):
    """Delete the LiveKit SIP trunk and dispatch rule for a voice channel."""
    if not (settings.livekit_url and settings.livekit_api_key and settings.livekit_api_secret):
        return

    lk = _client()
    try:
        if rule_id:
            await lk.sip.delete_sip_dispatch_rule(lk_api.DeleteSIPDispatchRuleRequest(sip_dispatch_rule_id=rule_id))
            logger.info("Deleted LiveKit SIP dispatch rule %s", rule_id)
        if trunk_id:
            await lk.sip.delete_sip_trunk(lk_api.DeleteSIPTrunkRequest(sip_trunk_id=trunk_id))
            logger.info("Deleted LiveKit SIP trunk %s for %s", trunk_id, phone_number)
    except Exception as exc:
        logger.warning("LiveKit SIP deprovision failed for %s: %s", phone_number, exc)
    finally:
        await lk.aclose()
