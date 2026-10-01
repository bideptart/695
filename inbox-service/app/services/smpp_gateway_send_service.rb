# Outbound SMS submit to mcm-repos/smpp-gateway. Shares Faraday + Bearer
# auth with SmppGatewayConfigPushService (same SMPP_GATEWAY_URL /
# SMPP_GATEWAY_INTERNAL_TOKEN). Batch path only — single /send is unused
# by broadcasting (campaigns always go through /send/batch).
class SmppGatewaySendService
  class ConfigurationError < StandardError; end
  class GatewayError < StandardError; end

  TIMEOUT_SECONDS = 30
  BATCH_SIZE = 1_000

  # messages: array of hashes with keys recipient_id, from, to, text,
  # optional gateway_id / pe_id / template_id.
  def send_batch(messages:)
    raise ConfigurationError, "SMPP_GATEWAY_URL not configured" if base_url.blank?
    raise ArgumentError, "messages required" if messages.blank?

    response = connection.post("/send/batch") do |req|
      req.headers["Authorization"] = "Bearer #{internal_token}"
      req.body = {
        messages: messages.map { |m| batch_payload(m) }
      }
    end

    unless response.success?
      err = response.body.is_a?(Hash) ? (response.body["error"] || response.body["message"]) : response.body
      raise GatewayError, err.presence || "smpp-gateway returned #{response.status}"
    end

    response.body
  rescue Faraday::Error => e
    raise GatewayError, e.message
  end

  def pick_gateway_id
    SmppGateway.where(enabled: true).order(:id).limit(1).pick(:id)&.to_s
  end

  private

  def batch_payload(message)
    {
      recipientId: message[:recipient_id] || message["recipient_id"],
      from: message[:from] || message["from"],
      to: message[:to] || message["to"],
      text: message[:text] || message["text"],
      gatewayId: message[:gateway_id] || message["gateway_id"],
      peId: message[:pe_id] || message["pe_id"],
      templateId: message[:template_id] || message["template_id"]
    }.compact
  end

  def connection
    Faraday.new(url: base_url) do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.options.timeout = TIMEOUT_SECONDS
      f.adapter Faraday.default_adapter
    end
  end

  def base_url
    ENV.fetch("SMPP_GATEWAY_URL", "").to_s.sub(%r{/+\z}, "")
  end

  def internal_token
    ENV.fetch("SMPP_GATEWAY_INTERNAL_TOKEN", "")
  end
end
