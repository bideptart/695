# Outbound delivery for Channel::Whatsapp when `provider ==
# "whatsapp_360dialog"` (Phase 7, task #3 — the alternative to
# WhatsappCloudApiService; see Channel::Whatsapp#provider_service).
# Same public interface as WhatsappCloudApiService (`send_text!`, via
# BaseChannelSendService, plus `media_url`) so
# Channel::Whatsapp#deliver_message! can call either one identically.
#
# Hits 360dialog's own hosted "Cloud API"-compatible v2 REST API
# (https://developers.360dialog.com/), which mirrors Meta's Cloud API
# request/response shapes closely but swaps Meta's `Bearer <access_token>`
# auth for a flat `D360-API-KEY: <key>` header and drops the
# phone-number-id path segment (360dialog's API key is already scoped to
# one WhatsApp number, so there's nothing to put in the path). Base URL
# and exact path are best-effort against 360dialog's documented contract,
# same "not yet exercised against a live account" caveat as every other
# provider integration in this codebase (placeholder-credentials
# scaffold, plan §8/§9) — `d360_api_key` is a blank placeholder until a
# real 360dialog account exists to smoke-test this against.
class Whatsapp360DialogService < BaseChannelSendService
  BASE_URL = "https://waba-v2.360dialog.io".freeze

  # @param message [Message] an outgoing Message whose conversation's
  #   contact_inbox.source_id is the recipient's E.164 phone number.
  def send!(message)
    to = message.conversation.contact_inbox&.source_id
    raise ArgumentError, "conversation has no contact_inbox to deliver to" if to.blank?

    response = connection.post("/messages") do |req|
      req.body = {
        messaging_product: "whatsapp",
        to: to,
        type: "text",
        text: { body: message.content },
      }
    end

    handle_response!(message, response)
  end

  # Mirrors WhatsappCloudApiService#media_url's contract (short-lived
  # download URL, same "persist promptly, don't treat as permanent"
  # caveat — see that method's comment).
  def media_url(media_id)
    response = connection.get("/media/#{media_id}")
    response.success? ? response.body["url"] : nil
  end

  private

  def connection
    Faraday.new(url: BASE_URL) do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.headers["D360-API-KEY"] = @channel.d360_api_key
      f.adapter Faraday.default_adapter
    end
  end

  # Same response shape as Meta's Cloud API (360dialog's v2 product is
  # Cloud-API-compatible on purpose) — mirrors
  # WhatsappCloudApiService#handle_response! exactly.
  def handle_response!(message, response)
    unless response.success?
      error = response.body.is_a?(Hash) ? response.body.dig("error", "message") : response.body
      message.update!(status: "failed", additional_attributes: message.additional_attributes.merge("error" => error.to_s.truncate(500)))
      return
    end

    provider_id = response.body.dig("messages", 0, "id")
    message.update!(status: "sent", source_id: provider_id)
  end
end
