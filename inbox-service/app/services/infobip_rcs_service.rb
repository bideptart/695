# Outbound delivery for Channel::RcsInfobip via Infobip's RCS Business
# Messaging API (`POST {base_url}/rcs/2/messages`), `App <api_key>` auth.
#
# Media (media-messages-handling-plan.md Phase 1 -- "Infobip RCS: add
# the rich-card/media message type currently explicitly skipped",
# implemented at the user's "implement both" follow-up): when the
# outgoing Message has an attachment, sends a CARD instead of TEXT,
# mirroring Floatchat-web-app's own Rcs::SendOnService#build_card_content
# field-for-field (read directly from that reference) -- media.file.url
# + height MEDIUM, title from message.content, description from
# additional_attributes['rcs_description']. Only the first attachment
# is sent (Infobip's RCS card model is one media item per card; a
# carousel of several would be a separate future enhancement). The
# media URL is `attachment.file_url` -- the signed, unauthenticated
# public URL Api::PublicAttachmentsController serves (media-messages-
# handling-plan.md Phase 0, already built) -- Infobip's own servers
# fetch it directly, same "provider fetches our URL" pattern this
# app already uses for WhatsApp/Messenger/Telegram outbound media.
#
# Confirmed against Infobip's real docs (infobip.com/docs/tutorials/
# send-rcs-messages-to-end-users), which show a CARD example with this
# exact nesting -- content: {type: "CARD", orientation:, alignment:,
# content: {title:, description:, media: {file: {url:}, height:}}}.
#
# Bug fix (RCS gap analysis, see project doc
# rcs-infobip-channel-analysis.md §1a): this used to POST to
# `/rcs/1/message/text` with a flat `{from:, to:, content:}` body. That
# endpoint/shape doesn't match Infobip's real API — confirmed against
# Infobip's own current docs (infobip.com/docs/tutorials/
# send-rcs-messages-to-end-users), which show `POST /rcs/2/messages`
# with a `messages: [{sender:, destinations: [{to:}], content:}]`
# array body, matching what Floatchat-web-app's
# Rcs::Infobip::Client#send_message already does. Every outbound RCS
# send was failing against the real API before this fix.
#
# Response shape (confirmed via the same docs):
#   { "bulkId": "...", "messages": [{ "messageId": "...", "status": {...}, "destination": "..." }] }
# Phase 7, task #2 — refactored onto BaseChannelSendService (see its
# header comment). Public interface unchanged.
class InfobipRcsService < BaseChannelSendService
  # @param message [Message] outgoing Message; conversation's
  #   contact_inbox.source_id is the recipient's RCS-addressable MSISDN.
  def send!(message)
    # RCS inbox-creation flow build (rcs-inbox-settings-and-create-flow-build.md):
    # inbox creation no longer requires sender_id/infobip_base_url/
    # infobip_api_key up front (Channel::RcsInfobip#configured?), so a
    # freshly created inbox can reach here before an admin has filled
    # those in on the Settings page. Without this guard that would hit
    # Faraday.new(url: nil) below and raise an opaque connection error
    # instead of a message the agent composing this send would
    # understand -- same "raise ArgumentError, caught non-retryably by
    # BaseChannelSendService" pattern the "no contact_inbox" check below
    # already uses.
    raise ArgumentError, "RCS sender not configured — set a Sender ID and an Infobip API Key on this inbox's Settings tab, or ask an admin to set the platform-wide INFOBIP_API_KEY env var (Channel::RcsInfobip#resolved_base_url/#resolved_api_key)" unless @channel.configured?

    to = message.conversation.contact_inbox&.source_id
    raise ArgumentError, "conversation has no contact_inbox to deliver to" if to.blank?

    response = connection.post("/rcs/2/messages") do |req|
      req.body = {
        messages: [
          {
            sender: @channel.sender_name,
            destinations: [{ to: to.to_s.gsub(/\D/, "") }],
            content: build_content(message),
          },
        ],
      }
    end

    handle_response!(message, response)
  end

  private

  def build_content(message)
    attachment = message.attachments.first
    return { text: message.content.to_s, type: "TEXT" } if attachment.blank?

    card_content = {
      media: { file: { url: attachment.file_url }, height: "MEDIUM" },
    }
    card_content[:title] = message.content.to_s.truncate(200) if message.content.present?
    description = message.additional_attributes&.dig("rcs_description")
    card_content[:description] = description.to_s.truncate(2000) if description.present?

    { type: "CARD", orientation: "VERTICAL", alignment: "LEFT", content: card_content }
  end

  def connection
    Faraday.new(url: @channel.resolved_base_url) do |f|
      f.request :json
      f.headers["Authorization"] = "App #{@channel.resolved_api_key}"
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end

  def handle_response!(message, response)
    unless response.success?
      error = response.body.is_a?(Hash) ? (response.body.dig("requestError", "serviceException", "text") || response.body["title"]) : response.body
      message.update!(status: "failed", additional_attributes: message.additional_attributes.merge("error" => error.to_s.truncate(500)))
      return
    end

    body = response.body.is_a?(Hash) ? response.body : {}
    provider_id = body.dig("messages", 0, "messageId") || body["bulkId"]
    message.update!(status: "sent", source_id: provider_id)
  end
end
