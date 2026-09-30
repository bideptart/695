import uuid

from fastapi import APIRouter
from livekit import api
from livekit.protocol.agent_dispatch import RoomAgentDispatch
from livekit.protocol.room import RoomConfiguration
from pydantic import BaseModel

from config import settings

router = APIRouter(tags=["test-session"])

TEST_NUMBER_ATTR = "captain.test_to_number"


class TestSessionRequest(BaseModel):
    phone_number: str
    identity: str
    name: str = "Playground tester"


# Browser voice test: a room with the voice agent dispatched into it.
@router.post("/test-session")
async def create_test_session(body: TestSessionRequest):
    room = f"captain-test-{uuid.uuid4().hex[:12]}"
    token = (
        api.AccessToken(settings.livekit_api_key, settings.livekit_api_secret)
        .with_identity(f"tester-{body.identity}-{uuid.uuid4().hex[:6]}")
        .with_name(body.name)
        .with_ttl(__import__("datetime").timedelta(minutes=15))
        .with_grants(api.VideoGrants(room_join=True, room=room, can_publish=True, can_subscribe=True))
        .with_attributes({TEST_NUMBER_ATTR: body.phone_number})
        .with_room_config(
            RoomConfiguration(agents=[RoomAgentDispatch(agent_name=settings.livekit_agent_name)])
        )
        .to_jwt()
    )
    return {"url": settings.livekit_url, "token": token, "room": room}
