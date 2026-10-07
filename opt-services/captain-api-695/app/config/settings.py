from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str
    redis_url: str = "redis://localhost:6379/0"

    openai_api_key: str
    openai_embedding_model: str = "text-embedding-3-small"
    openai_chat_model: str = "gpt-5.4"

    jwt_secret: str
    jwt_algorithm: str = "HS256"

    # Platform message bus. esl-manager publishes transcript lines to
    # `socket.emitRoom`; the copilot worker subscribes and publishes its
    # suggestions back onto the same subject.
    nats_url: str = "nats://localhost:4222"
    nats_socket_subject: str = "socket.emitRoom"
    # Own queue group so this worker gets its own copy of each message and
    # never competes with socket-api's plain subscription.
    nats_queue_group: str = "captain-copilot"

    # This box runs FreeSWITCH and esl-manager against the local bus above,
    # while socket-api talks to the fleet bus. Set this to the fleet bus and
    # `nats_bridge_worker` carries the two transcript subjects across; leave it
    # empty and the bridge stays off. See that worker for why esl-manager is
    # not simply repointed instead.
    nats_bridge_remote_url: str = ""
    nats_bridge_request_subject: str = "transcript.request"
    nats_bridge_queue_group: str = "captain-nats-bridge"
    # esl-manager gives socket.emitRoom 2s before it gives up, so the forward
    # has to come back inside that or the reply is worthless anyway.
    nats_bridge_timeout_seconds: float = 1.5

    # How often the copilot is allowed to think about a live call. Without a
    # limit it would call the model on every transcript line — dozens of times
    # a call, for a panel a busy agent glances at. Whichever of these two is
    # not yet satisfied holds the next run back.
    copilot_suggest_min_seconds: float = 15.0
    copilot_suggest_min_new_turns: int = 2
    # Run Celery tasks inline (in-process, synchronously) instead of dispatching
    # to a worker. Lets the document crawl / FAQ pipeline run with just the API
    # process for local dev. Production keeps this false and runs a real worker.
    celery_task_always_eager: bool = False

    internal_service_secret: str = ""

    # default-api is the authority on what a login token means and on which
    # company owns a FreeSWITCH domain; this service asks it rather than
    # keeping a second copy of either answer. Must include the /api prefix.
    main_api_url: str = "http://localhost:3000/api"
    # Separate URL for internal-only calls (enable-ai-routing, resolve-domain).
    # Defaults to local default-api so these never go through the external proxy.
    captain_internal_api_url: str = "http://127.0.0.1:3000/api"
    # Identity sits in front of every tenant read, so a slow answer must fail
    # fast rather than hold the request open.
    identity_timeout_seconds: float = 5.0
    # Shared with default-api (PRIVATE_CALL_SECRET there). Presented as a Bearer
    # token on internal calls, which is that service's existing convention.
    private_call_secret: str = ""
    composio_service_url: str = "http://localhost:8001"
    livekit_service_url: str = "http://localhost:8002"
    livekit_url: str | None = None
    livekit_api_key: str | None = None
    livekit_api_secret: str | None = None
    livekit_agent_name: str = "captain-voice"
    esl_manager_url: str = "http://localhost:5555"
    captain_internal_tool_hosts: str = "composio-service,localhost,127.0.0.1"

    host: str = "0.0.0.0"
    port: int = 8000

    # notification-api owns the only mailer in the fleet; captain-api posts to it
    # rather than holding SMTP credentials itself. Per the fleet convention this
    # value already includes the `/api/v1` prefix, e.g. http://localhost:3005/api/v1
    notification_api_url: str | None = None

    sms_service_api_url: str | None = None
    sms_service_api_secret: str | None = None
    sms_service_sender_id: str | None = None
    sms_notification_from: str | None = None

    # Captain admin console (admin-captain.mycountrymobile.com): its own signing key, and the secret its nginx adds to every call.
    captain_admin_jwt_secret: str = ""
    captain_admin_gateway_secret: str = ""
    captain_admin_token_hours: int = 12

    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"
        case_sensitive = False


settings = Settings()
