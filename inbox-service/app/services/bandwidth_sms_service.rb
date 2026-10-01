# Outbound delivery for Channel::Sms via Bandwidth's Messaging API v2
# (`POST /api/v2/users/{accountId}/messages`), basic-auth over the
# `api_key`/`api_secret` held in the channel's own `provider_config` jsonb
# (per-channel credentials, not shared). Supports a `media` array of
# already-hosted URLs for MMS, matching Bandwidth's documented request
# shape — local ActiveStorage-backed attachments aren't uploaded to a
# public URL here (same "needs a publicly reachable URL" limitation noted
# on WhatsappCloudApiService#media_url). Not yet exercised against a live
# account — placeholder-credentials scaffold, same caveat as every other
# channel service in this codebase.
# Phase 7, task #2 — refactored onto BaseChannelSendService (see its
# header comment). Public interface unchanged.
class BandwidthSmsService < BaseChannelSendService
  BASE_URL = "https://messaging.bandwidth.com/api/v2".freeze

  # @param message [Message] outgoing Message; conversation's
  #   contact_inbox.source_id is the recipient's E.164 phone number.
  def send!(message)
    to = message.conversation.contact_inbox&.source_id
    raise ArgumentError, "conversation has no contact_inbox to deliver to" if to.blank?

    config = @channel.provider_config
    response = connection(config).post("/users/#{config['account_id']}/messages") do |req|
      req.body = {
        to: [to],
        from: @channel.phone_number,
        # Message-layer depth (Phase 6), task #5 — strips Markdown syntax
        # down to plain text before sending (see
        # MessageContentRendererService's header comment); Bandwidth SMS
        # has no rich-text rendering of its own for `**bold**`-style
        # syntax to hit.
        text: MessageContentRendererService.render(message.content, @channel.class.name),
        applicationId: config["application_id"],
        media: media_urls(message),
      }.compact
    end

    handle_response!(message, response)
  end

  private

  def media_urls(message)
    urls = message.attachments.filter_map(&:external_url)
    urls.presence
  end

  def connection(config)
    Faraday.new(url: BASE_URL) do |f|
      f.request :json
      f.request :authorization, :basic, config["api_key"], config["api_secret"]
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end

  def handle_response!(message, response)
    unless response.success?
      error = response.body.is_a?(Hash) ? (response.body["description"] || response.body["type"]) : response.body
      message.update!(status: "failed", additional_attributes: message.additional_attributes.merge("error" => error.to_s.truncate(500)))
      return
    end

    provider_id = response.body.is_a?(Hash) ? response.body["id"] : nil
    message.update!(status: "sent", source_id: provider_id)
  end
end
