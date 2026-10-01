# Outbound delivery for Channel::Telegram via the Bot API's `sendMessage`.
# Uses the channel's own Tier 2 `bot_token` (plan §6a). Not yet exercised
# against a live bot (plan §8/§9). Markdown->HTML content conversion
# (Chatwoot's `convert_markdown_to_telegram_html`) isn't ported — plain
# text only for now.
# Phase 7, task #2 — refactored onto BaseChannelSendService (see its
# header comment). Public interface unchanged.
class TelegramBotApiService < BaseChannelSendService
  # @param message [Message] outgoing Message; conversation's
  #   additional_attributes["chat_id"] is the Telegram chat id, set when
  #   the inbound message was received (see Api::WebhooksController#telegram).
  def send!(message)
    chat_id = message.conversation.additional_attributes["chat_id"]
    raise ArgumentError, "conversation has no chat_id to deliver to" if chat_id.blank?

    content = message.content
    if message.content_type == "input_csat"
      content = CsatTextFormatterService.format(message)
    end

    attachments = message.attachments.select(&:with_attached_file?)
    first_response = nil

    if attachments.empty?
      response = connection.post("sendMessage") do |req|
        req.body = { chat_id: chat_id, text: content }
      end
      first_response = response
    else
      attachments.each_with_index do |attachment, index|
        endpoint, payload_key = endpoint_and_payload_key(attachment)
        payload = { chat_id: chat_id, payload_key => attachment.file_url }
        payload[:caption] = content if index.zero? && content.present?

        response = connection.post(endpoint) do |req|
          req.body = payload
        end
        first_response ||= response
      end
    end

    handle_response!(message, first_response)
  end

  def endpoint_and_payload_key(attachment)
    case attachment.file_type
    when "image" then ["sendPhoto", :photo]
    when "audio" then ["sendAudio", :audio]
    when "video" then ["sendVideo", :video]
    else ["sendDocument", :document]
    end
  end

  # Resolves a Telegram `file_id` (from an inbound photo/document/
  # voice/video) to a stable download URL via `getFile` — matches
  # Chatwoot's own `get_telegram_file_path`. Unlike WhatsApp's media URLs
  # (see WhatsappCloudApiService#media_url), Telegram's file path itself
  # doesn't expire quickly, so this is safe to persist as
  # `Attachment#external_url` directly.
  def file_url(file_id)
    response = connection.get("getFile", { file_id: file_id })
    return nil unless response.success? && response.body.is_a?(Hash) && response.body["ok"]

    file_path = response.body.dig("result", "file_path")
    file_path.present? ? "https://api.telegram.org/file/bot#{@channel.bot_token}/#{file_path}" : nil
  end

  private

  def connection
    # Trailing slash matters: see TelegramChannelSetupService#connection's
    # comment — a base URL without one plus a leading-slash request path
    # drops "/bot<token>" entirely via Faraday/URI path-merge rules.
    Faraday.new(url: "https://api.telegram.org/bot#{@channel.bot_token}/") do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end

  def handle_response!(message, response)
    body = response.body
    unless response.success? && body.is_a?(Hash) && body["ok"]
      error = body.is_a?(Hash) ? body["description"] : body
      message.update!(status: "failed", additional_attributes: message.additional_attributes.merge("error" => error.to_s.truncate(500)))
      return
    end

    provider_id = body.dig("result", "message_id")
    message.update!(status: "sent", source_id: provider_id.to_s)
  end
end
