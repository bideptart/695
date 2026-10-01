# Outbound delivery for Channel::Whatsapp via Meta's WhatsApp Cloud API
# Graph endpoint (`POST /{phone-number-id}/messages`). Only needs the
# channel's own Tier 2 credentials (plan §6a) — `access_token` and
# `phone_number_id` — the Tier 1 shared Meta App (META_APP_ID/SECRET) is
# what authorizes the *webhook subscription*, not individual sends. Not
# yet exercised against a live number (plan §8/§9 — placeholder
# credentials scaffold); the request shape matches Meta's documented
# contract.
# Phase 7, task #2 — refactored onto BaseChannelSendService (shared
# private-note/message_type guard + rescue-to-failed-status; see its
# header comment). Public interface unchanged: callers still do
# `WhatsappCloudApiService.new(channel: self).send_text!(message)`.
class WhatsappCloudApiService < BaseChannelSendService
  GRAPH_API_BASE = "https://graph.facebook.com/v22.0/".freeze # trailing slash: request paths must stay relative

  # @param message [Message] an outgoing Message whose conversation's
  #   contact_inbox.source_id is the recipient's E.164 phone number.
  def send!(message)
    to = message.conversation.contact_inbox&.source_id
    raise ArgumentError, "conversation has no contact_inbox to deliver to" if to.blank?

    # One API call per attachment (WhatsApp takes a single media object per
    # message); the text is the first attachment's caption. First response
    # supplies source_id; any failed send marks the message failed.
    first_response = nil
    outbound_payloads(message, to).each do |payload|
      response = connection.post("#{@channel.phone_number_id}/messages") { |req| req.body = payload }
      unless response.success?
        handle_response!(message, response)
        return
      end
      first_response ||= response
    end

    handle_response!(message, first_response)
  end

  # Resolves a WhatsApp media id (from an inbound message's
  # image/video/audio/document payload) to a temporary download URL via
  # `GET /{media-id}`. NOTE: Meta's returned URL is short-lived (Meta
  # docs: a few minutes) and requires the same bearer token to actually
  # fetch — storing it as a permanent `Attachment#external_url` is a
  # known limitation of this scaffold (plan §9 follow-up), not a solved
  # problem. A production version needs to download the bytes promptly
  # (synchronously here, or via a background job once one exists) rather
  # than persist this URL.
  MEDIA_TYPE_MAP = { "image" => "image", "audio" => "audio", "video" => "video", "file" => "document" }.freeze

  def media_url(media_id)
    response = connection.get(media_id.to_s)
    response.success? ? response.body["url"] : nil
  end

  # Broadcast sends — raw phone-number variants used by the WhatsApp
  # campaign pipeline (ported from Floatchat-web-app's
  # Channel::WhatsappInfobip#send_template_message /
  # #send_broadcast_text_message, retargeted at Meta Cloud instead of
  # Infobip). These bypass the Message/conversation plumbing deliberately:
  # a broadcast recipient has no conversation yet. Both raise
  # Faraday/RuntimeError on failure — the campaign job records the outcome
  # per-recipient rather than on a Message row.
  #
  # Returns Meta's message id (for delivery-report matching).
  def send_broadcast_text!(to:, text:)
    response = connection.post("#{@channel.phone_number_id}/messages") do |req|
      req.body = {
        messaging_product: "whatsapp",
        to: to,
        type: "text",
        text: { body: text },
      }
    end
    broadcast_response_id!(response)
  end

  # template: a Broadcasting::WhatsappMessageTemplate row; variables: {"1"=>"John", ...,
  # "header"=>"..."} — numeric keys fill body {{n}} placeholders in order,
  # "header" fills a TEXT-format header placeholder.
  def send_broadcast_template!(to:, template:, variables: {})
    response = connection.post("#{@channel.phone_number_id}/messages") do |req|
      req.body = {
        messaging_product: "whatsapp",
        to: to,
        type: "template",
        template: {
          name: template.name,
          language: { code: template.language },
          components: template_send_components(template, variables),
        }.compact,
      }
    end
    broadcast_response_id!(response)
  end

  private

  # One payload per sendable attachment (text as the first one's caption; WhatsApp
  # audio has no caption, so text then goes as its own message), or a single
  # text payload when there are no attachments.
  def outbound_payloads(message, to)
    base = { messaging_product: "whatsapp", to: to }
    attachments = message.attachments.select(&:with_attached_file?)
    raise ArgumentError, "message has no text or sendable attachment" if attachments.empty? && message.content.blank?

    text_payload = base.merge(type: "text", text: { body: message.content })
    return [text_payload] if attachments.empty?

    caption = message.content.presence
    payloads = attachments.map do |attachment|
      type = MEDIA_TYPE_MAP.fetch(attachment.file_type, "document")
      media = { link: attachment.file_url }
      if caption && type != "audio"
        media[:caption] = caption
        caption = nil
      end
      media[:filename] = attachment.filename if type == "document" && attachment.filename.present?
      base.merge(type: type, type => media)
    end
    payloads << text_payload if caption
    payloads
  end

  def broadcast_response_id!(response)
    unless response.success?
      error = self.class.format_error(response.body, response.status)
      raise "WhatsApp send failed: #{error.to_s.truncate(400)}"
    end
    response.body.dig("messages", 0, "id")
  end

  def template_send_components(template, variables)
    components = template.components.is_a?(Array) ? template.components : []
    send_components = []

    body = components.find { |c| c["type"].to_s.upcase == "BODY" }
    placeholder_count = body ? body["text"].to_s.scan(/\{\{\d+\}\}/).size : 0
    if placeholder_count.positive?
      send_components << {
        type: "body",
        parameters: (1..placeholder_count).map { |i| { type: "text", text: variables[i.to_s].to_s } },
      }
    end

    header = components.find { |c| c["type"].to_s.upcase == "HEADER" }
    if header && header["format"].to_s.upcase == "TEXT" && header["text"].to_s.match?(/\{\{\d+\}\}/)
      send_components << { type: "header", parameters: [{ type: "text", text: variables["header"].to_s }] }
    end

    send_components.presence
  end

  def connection
    Faraday.new(url: GRAPH_API_BASE) do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.headers["Authorization"] = "Bearer #{@channel.access_token}"
      f.adapter Faraday.default_adapter
    end
  end

  def self.format_error(body, status)
    return "WhatsApp API error (HTTP #{status})" unless body.is_a?(Hash) && body["error"].is_a?(Hash)

    err = body["error"]
    base = [err["code"], err["message"]].compact.join(": ")
    [base, err.dig("error_data", "details")].compact_blank.uniq.join(" - ").presence || "WhatsApp API error (HTTP #{status})"
  end

  def handle_response!(message, response)
    unless response.success?
      Rails.logger.error("inbox-api: WhatsApp Cloud send failed for message #{message.id}: HTTP #{response.status}")
      record_failure!(message, self.class.format_error(response.body, response.status))
      return
    end

    provider_id = response.body.dig("messages", 0, "id")
    message.update!(status: "sent", source_id: provider_id)
  end
end
