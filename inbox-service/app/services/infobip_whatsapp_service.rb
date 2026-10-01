# Outbound delivery for Channel::WhatsappInfobip via Infobip's WhatsApp
# API (`POST {base_url}/whatsapp/1/message/text`), `App <api_key>` auth.
# Sends plain text only for this pass — template component-based param
# building/HSM sync is dropped (scope decision, more than core scope
# needs). Not yet exercised against a live account — placeholder-
# credentials scaffold, same caveat as every other channel service here.
# Phase 7, task #2 — refactored onto BaseChannelSendService (see its
# header comment). Public interface unchanged.
class InfobipWhatsappService < BaseChannelSendService
  # @param message [Message] outgoing Message; conversation's
  #   contact_inbox.source_id is the recipient's WhatsApp-addressable
  #   phone number.
  def send!(message)
    to = message.conversation.contact_inbox&.source_id
    raise ArgumentError, "conversation has no contact_inbox to deliver to" if to.blank?

    first_response = nil
    outbound_requests(message).each do |path, content|
      response = connection.post(path) do |req|
        req.body = { from: @channel.infobip_sender_id, to: to.to_s.gsub(/\D/, ""), content: content }
      end
      unless response.success?
        handle_response!(message, response)
        return
      end
      first_response ||= response
    end

    handle_response!(message, first_response)
  end

  private

  MEDIA_ENDPOINTS = { "image" => "image", "video" => "video", "audio" => "audio", "file" => "document" }.freeze

  # One request per attachment (text as the first one's caption; audio takes no
  # caption, so text then goes as its own message); plain text uses /message/text.
  def outbound_requests(message)
    attachments = message.attachments.select(&:with_attached_file?)
    raise ArgumentError, "message has no text or sendable attachment" if attachments.empty? && message.content.blank?

    text_request = ["/whatsapp/1/message/text", { text: message.content }]
    return [text_request] if attachments.empty?

    caption = message.content.presence
    requests = attachments.map do |attachment|
      kind = MEDIA_ENDPOINTS.fetch(attachment.file_type, "document")
      content = { mediaUrl: attachment.file_url }
      if caption && kind != "audio"
        content[:caption] = caption
        caption = nil
      end
      content[:filename] = attachment.filename if kind == "document" && attachment.filename.present?
      ["/whatsapp/1/message/#{kind}", content]
    end
    requests << text_request if caption
    requests
  end

  def connection
    Faraday.new(url: @channel.infobip_base_url) do |f|
      f.request :json
      f.headers["Authorization"] = "App #{@channel.infobip_api_key}"
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end

  def self.format_error(body, status)
    return "Infobip HTTP #{status}" unless body.is_a?(Hash)

    violations = Array(body["violations"]).map { |v| "#{v['property']}: #{v['violation']}" }.join("; ")
    text = violations.presence || body["description"].presence ||
           body.dig("requestError", "serviceException", "text").presence || body["title"].presence
    status.to_i == 401 ? "Infobip authentication failed (check the API key): #{text}" : (text || "Infobip HTTP #{status}")
  end

  def handle_response!(message, response)
    unless response.success?
      Rails.logger.error("inbox-api: Infobip WhatsApp send failed for message #{message.id}: HTTP #{response.status}")
      record_failure!(message, self.class.format_error(response.body, response.status))
      return
    end

    provider_id = response.body.is_a?(Hash) ? response.body["messageId"] : nil
    message.update!(status: "sent", source_id: provider_id)
  end
end
