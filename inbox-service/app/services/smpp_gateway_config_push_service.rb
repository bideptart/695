# Pushes SmppGateway config to mcm-repos/smpp-gateway's own internal API
# (src/routes/internal.js) -- the arrow in the plan doc's diagram
# labeled "Push gateway configuration". Faraday + Bearer-token auth,
# same HTTP-client convention this app already uses for its other
# outbound service calls (see InfobipRcsService#connection,
# CaptainAiReplyJob#connection) -- just a different shared secret
# (SMPP_GATEWAY_INTERNAL_TOKEN, matching mcm-repos/smpp-gateway's own
# env var of the same name on the other side, per that service's own
# .env.example: "Chatwoot sends this on all calls to the gateway").
#
# Deliberately synchronous, no retry/background job -- see the plan
# doc §4d/§8: a failed push is surfaced on the SmppGateway row itself
# (sync_status/last_sync_error) for an admin to retry explicitly, not
# silently retried from a job queue this call site doesn't need to
# depend on.
class SmppGatewayConfigPushService
  class ConfigurationError < StandardError; end
  class GatewayError < StandardError; end

  TIMEOUT_SECONDS = 10

  # POST /config -- upsert. Called after every SmppGateway create/update
  # (unconditionally -- manager.js#applyConfig itself already no-ops a
  # restart when none of the six connection fields actually changed, see
  # SmppGateway#connection_fields_changed?, so there's no need to guard
  # this call site on that check too).
  def push(gateway)
    response = connection.post("/config") do |req|
      req.headers["Authorization"] = "Bearer #{internal_token}"
      req.body = gateway.gateway_config_payload
    end

    raise GatewayError, response.body["error"] || "smpp-gateway returned #{response.status}" unless response.success?

    gateway.mark_synced!
    true
  rescue Faraday::Error => e
    gateway.mark_sync_failed!(e.message)
    false
  rescue GatewayError => e
    gateway.mark_sync_failed!(e.message)
    false
  end

  # DELETE /config/:id -- called BEFORE the SmppGateway row is destroyed
  # (plan §9: a delete needs the downstream SMPP bind to actually let go
  # before the upstream record disappears, not the other way around).
  # Raises on failure rather than swallowing it, so the caller can abort
  # the destroy -- see Api::Internal::SmppGatewaysController#destroy.
  def remove(gateway_id)
    response = connection.delete("/config/#{gateway_id}") do |req|
      req.headers["Authorization"] = "Bearer #{internal_token}"
    end

    raise GatewayError, response.body["error"] || "smpp-gateway returned #{response.status}" unless response.success?

    true
  rescue Faraday::Error => e
    raise GatewayError, e.message
  end

  # POST /test -- ephemeral bind using request-body credentials, no
  # persistence on either side (mirrors internal.js's own design). Used
  # by admin-portal's "Test connection" button before a gateway is ever
  # saved, and available for testing an existing gateway's current
  # credentials too.
  # @param credentials [Hash] host:, port:, systemId:, password:, systemType:, bindType:
  # @return [Hash] { "ok" => bool, "latencyMs" => Integer, "error" => String? }
  def test(credentials)
    response = connection.post("/test") do |req|
      req.headers["Authorization"] = "Bearer #{internal_token}"
      req.body = credentials
    end
    response.body
  rescue Faraday::Error => e
    { "ok" => false, "error" => e.message }
  end

  # GET /status -- live per-gateway runtime state, keyed by gateway id
  # (string). Returned as-is; Api::Internal::SmppGatewaysController
  # merges it onto the persisted list for admin-portal's "live status"
  # column.
  # @return [Hash] { "<id>" => { "state" =>, "submits" =>, "dlrs" =>, "errors" => ... } }
  def status
    response = connection.get("/status") do |req|
      req.headers["Authorization"] = "Bearer #{internal_token}"
    end
    return {} unless response.success?

    response.body
  rescue Faraday::Error
    {}
  end

  private

  def connection
    base_url = ENV.fetch("SMPP_GATEWAY_URL", "http://localhost:4567")
    Faraday.new(url: base_url) do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.options.timeout = TIMEOUT_SECONDS
      f.adapter Faraday.default_adapter
    end
  end

  def internal_token
    ENV.fetch("SMPP_GATEWAY_INTERNAL_TOKEN", "")
  end
end
