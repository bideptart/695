from pydantic_settings import BaseSettings
from dotenv import load_dotenv

load_dotenv()

class Settings(BaseSettings):
    # LiveKit Cloud
    livekit_url: str
    livekit_api_key: str
    livekit_api_secret: str

    # Agent name — must match the WorkerOptions agent_name in agent.py
    livekit_agent_name: str = "captain-voice"
    livekit_worker_port: int = 8091

    # LiveKit Inference — STT / LLM / TTS routed through LiveKit Cloud
    # Auth uses the livekit_api_key / livekit_api_secret above — no extra keys needed
    stt_model: str = "deepgram/nova-3"
    llm_model: str = "openai/gpt-4o-mini"
    tts_model: str = "cartesia/sonic-2"
    tts_voice_id: str = "a0e99841-438c-4a64-b679-ae501e7d6091"

    # captain-api integration — shared secret + base URL
    captain_api_url: str = "http://localhost:8000"
    internal_service_secret: str

    # Call recording — set recording_s3_bucket to enable
    recording_enabled: bool = False
    recording_s3_bucket: str = ""
    recording_s3_region: str = ""
    recording_s3_access_key: str = ""
    recording_s3_secret_key: str = ""
    recording_s3_prefix: str = "voice-recordings/"

    # Composio sidecar
    composio_service_url: str = "http://localhost:8001"

    # FastAPI health service
    host: str = "0.0.0.0"
    port: int = 8002

    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"
        case_sensitive = False


settings = Settings()
