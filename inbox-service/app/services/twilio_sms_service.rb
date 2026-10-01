# Outbound delivery + inbound webhook signature verification for
# Channel::TwilioSms (SMS and WhatsApp, both media). `send_text!` uses
# either raw Account SID/Auth Token or, when the channel has an API Key
# configured, Twilio API Key auth (`api_key_sid`/`api_key_secret`) —
# either way the request URL is always addressed by `account_sid`, per
# Twilio's REST API. `messaging_service_sid` (pool-based sending) takes
# priority over a fixed `phone_number` when both are absent-or-present is
# impossible (model-level XOR validation). GSM-7/UCS-2 segment billing
# counting and Content Template (WhatsApp HSM) building are dropped —
# scope decision, billing/compliance-adjacent, not core send/receive.
#
# `.verify_signature?` implements Twilio's standard request-validation
# algorithm (HMAC-SHA1 of the full request URL + sorted POST params,
# each key+value concatenated with no delimiter, against the channel's
# `auth_token`, base64-compared to the `X-Twilio-Signature` header) — the
# regular messaging webhook's signature check; the separate 10DLC
# webhook-signature sub-system Chatwoot also has is not ported (scope
# decision — compliance infra, not core webhook security).
require "base64"

# Phase 7, task #2 — refactored onto BaseChannelSendService (see its
# header comment). Public interface unchanged. `.verify_signature?`
# stays a plain class method, untouched by this refactor (it isn't a
# send path).
class TwilioSmsService < BaseChannelSendService
  # Host only. The API version lives in MESSAGES_PATH: a Faraday base URL
  # with a path segment is DROPPED when a request path starts with "/", which
  # sent every request to https://api.twilio.com/Accounts/... (404).
  BASE_URL = "https://api.twilio.com".freeze
  API_VERSION = "2010-04-01".freeze

  ERROR_HINTS = {
    "20003" => "Twilio authentication failed. Check the Account SID / Auth Token (or API key) on this inbox.",
    "20404" => "Twilio resource not found. Check the Account SID and sender on this inbox.",
    "21211" => "The recipient's phone number is not valid.",
    "21608" => "Twilio trial accounts can only message verified numbers.",
    "21610" => "The recipient has opted out (replied STOP).",
    "21614" => "The recipient's number is not a valid mobile number.",
    "63003" => "The recipient is not a valid WhatsApp user.",
    "63007" => "Twilio found no WhatsApp channel for the sender number. Check it is an approved WhatsApp sender.",
    "63015" => "Sandbox: the recipient has not joined the Twilio WhatsApp sandbox. Ask them to send the join code first.",
    "63016" => "Outside the 24-hour WhatsApp window. Send an approved template message instead of free-form text.",
    "63018" => "WhatsApp rate limit reached for this sender. Retry later.",
    "63032" => "WhatsApp could not deliver this message for policy reasons.",
    "63038" => "Daily WhatsApp conversation limit reached for this Twilio account.",
    "63049" => "Meta chose not to deliver this marketing template to the recipient."
  }.freeze

  # Shared by send failures (REST body) and status callbacks (ErrorCode only).
  def self.format_error(code, detail = nil)
    code = code.to_s.presence
    text = ERROR_HINTS[code] || detail.to_s.presence
    [code, text].compact.join(" - ").truncate(500).presence || "Unknown Twilio error"
  end

  # @param message [Message] outgoing Message; conversation's
  #   contact_inbox.source_id is the recipient's E.164 phone number
  #   (no `whatsapp:` prefix stored — added here when medium is whatsapp).
  def send!(message)
    to = message.conversation.contact_inbox&.source_id
    raise ArgumentError, "conversation has no contact_inbox to deliver to" if to.blank?

    # Message-layer depth (Phase 6), task #5 — strips Markdown syntax down to
    # plain text before sending (see MessageContentRendererService's header
    # comment); applies to both SMS and Twilio WhatsApp sends.
    # WhatsApp has its own native formatting (*bold* _italic_ ~strike~ `code`), which the SMS
    # markdown-stripper would destroy -- so Twilio WhatsApp sends the text as-is.
    content = message.content
    if message.content_type == "input_csat"
      content = CsatTextFormatterService.format(message)
    end

    body = (@channel.whatsapp? ? content.to_s : MessageContentRendererService.render(content, @channel.class.name)).presence
    media_urls = outbound_media_urls(message)
    raise ArgumentError, "message has no text or sendable attachment" if body.blank? && media_urls.empty?

    # Twilio takes ONE MediaUrl per message, so N attachments = N sends. The text
    # rides on the first one as its caption. The first response supplies the
    # message's source_id (status callbacks are matched on it); any failed send
    # marks the whole message failed with that send's reason.
    first_response = nil
    (media_urls.presence || [nil]).each_with_index do |media_url, index|
      response = connection.post(messages_path) do |req|
        req.body = { To: destination(to), Body: (index.zero? ? body : nil), MediaUrl: media_url,
                     StatusCallback: status_callback_url }.merge(from_params).compact
      end
      unless response.success?
        handle_response!(message, response)
        return
      end
      first_response ||= response
    end

    handle_response!(message, first_response)
  end

  # Broadcast path — mirrors Floatchat-web-app Twilio::SendOnTwilioService
  # ContentSid Messages.create (no persisted Message row yet).
  def send_broadcast_template!(to:, template:, variables: {})
    content_sid = template.content_sid.to_s
    raise ArgumentError, "Twilio template has no content_sid" if content_sid.blank?

    body = {
      To: destination(to),
      ContentSid: content_sid,
      StatusCallback: status_callback_url,
    }.merge(from_params)

    cleaned = content_variables(variables)
    body[:ContentVariables] = cleaned.to_json if cleaned.present?

    response = connection.post(messages_path) do |req|
      req.body = body.compact
    end
    broadcast_response_id!(response)
  end

  def send_broadcast_text!(to:, text:)
    response = connection.post(messages_path) do |req|
      req.body = {
        To: destination(to),
        Body: text.to_s,
        StatusCallback: status_callback_url,
      }.merge(from_params).compact
    end
    broadcast_response_id!(response)
  end

  def self.verify_signature?(channel, url, params, signature)
    return false if signature.blank? || channel&.auth_token.blank?

    data = params.to_a.sort_by { |k, _v| k.to_s }.each_with_object(+url) { |(k, v), memo| memo << k.to_s << v.to_s }
    expected = Base64.strict_encode64(OpenSSL::HMAC.digest("SHA1", channel.auth_token, data))
    ActiveSupport::SecurityUtils.secure_compare(expected, signature.to_s)
  end

  private

  def outbound_media_urls(message)
    message.attachments.select(&:with_attached_file?).map(&:file_url).compact_blank
  end

  def messages_path
    "/#{API_VERSION}/Accounts/#{@channel.account_sid}/Messages.json"
  end

  def destination(to)
    return to unless @channel.whatsapp?

    digits = to.to_s.sub(/\Awhatsapp:/i, "")
    digits = "+#{digits}" unless digits.start_with?("+")
    "whatsapp:#{digits}"
  end

  def from_params
    return { MessagingServiceSid: @channel.messaging_service_sid } if @channel.messaging_service_sid.present?

    { From: destination(@channel.phone_number) }
  end

  # Per-send delivery-status callback (Twilio's `StatusCallback` param) —
  # simpler than configuring one globally on the Messaging Service, and
  # matches how each channel's own credentials/routing are already kept
  # self-contained in this codebase.
  def status_callback_url
    Rails.application.routes.url_helpers.api_webhooks_twilio_status_url(host: ENV.fetch("FRONTEND_URL", "http://localhost:3002"))
  end

  def connection
    Faraday.new(url: BASE_URL) do |f|
      f.request :url_encoded
      if @channel.api_key_sid.present?
        f.request :authorization, :basic, @channel.api_key_sid, @channel.api_key_secret
      else
        f.request :authorization, :basic, @channel.account_sid, @channel.auth_token
      end
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end

  def handle_response!(message, response)
    unless response.success?
      body = response.body
      error = body.is_a?(Hash) ? self.class.format_error(body["code"], body["message"]) : "Twilio HTTP #{response.status}: #{body.to_s.truncate(200)}"
      Rails.logger.error("inbox-api: Twilio send failed for message #{message.id}: HTTP #{response.status} #{error}")
      record_failure!(message, error)
      return
    end

    provider_id = response.body.is_a?(Hash) ? response.body["sid"] : nil
    message.update!(status: "sent", source_id: provider_id)
  end

  def broadcast_response_id!(response)
    unless response.success?
      body = response.body
      error = body.is_a?(Hash) ? self.class.format_error(body["code"], body["message"] || body["error_message"]) : body
      raise "Twilio WhatsApp send failed: #{error.to_s.truncate(400)}"
    end
    response.body.is_a?(Hash) ? response.body["sid"] : nil
  end

  # Twilio Content Variables expect string keys "1","2",… matching {{1}} in
  # the Content template — same shape Meta broadcasts use.
  def content_variables(variables)
    return {} if variables.blank?

    variables.each_with_object({}) do |(k, v), memo|
      key = k.to_s
      next if key.blank? || v.nil?

      memo[key] = v.to_s
    end
  end
end