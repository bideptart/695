# Outbound delivery for Channel::FacebookPage via the Messenger Send API
# (`POST /me/messages`). Uses the channel's own Tier 2 `page_access_token`
# (plan §6a). Phase 7, task #2 — refactored onto BaseChannelSendService
# (see its header comment). Public interface unchanged.
#
# Media (media-messages-handling-plan.md, Phase 1 — Facebook-only slice):
# Messenger's Send API accepts exactly ONE of `text` or `attachment` per
# call, so a message with both a caption (content) and one or more
# attachments has to go out as multiple calls -- see #send_payloads!.
# Each attachment is sent `attachment: { type, payload: { url } }`,
# pointing at Attachment#file_url -- the Phase 0 signed, expiring public
# URL (Api::PublicAttachmentsController) that makes this fetchable by
# Meta's own servers at all; the old bearer-token-gated download URL
# always 401'd for a request with no agent session. `is_reusable: true`
# asks Meta to cache the asset against an attachment_id we could reuse
# for a later resend without re-uploading -- not exploited yet (we don't
# persist that id anywhere), but harmless to request and free to add
# later without a payload-shape change.
class FacebookMessengerService < BaseChannelSendService
  GRAPH_API_BASE = "https://graph.facebook.com/v22.0".freeze

  # Attachment#file_type's enum values that are actually sendable media —
  # matches Messenger's own `attachment.type` vocabulary 1:1, so this is
  # a passthrough, not a real translation table. Everything else on that
  # enum (location/fallback/share/contact/...) is an inbound-only concept
  # with no Messenger Send API equivalent and is skipped, not sent as a
  # broken attachment.
  SENDABLE_ATTACHMENT_TYPES = %w[image audio video file].freeze

  # @param message [Message] outgoing Message; conversation's
  #   contact_inbox.source_id is the contact's page-scoped id (PSID).
  def send!(message)
    psid = message.conversation.contact_inbox&.source_id
    raise ArgumentError, "conversation has no contact_inbox to deliver to" if psid.blank?

    responses = send_payloads!(psid, message)
    raise ArgumentError, "message has neither content nor a sendable attachment" if responses.empty?

    handle_responses!(message, responses)
  end

  private

  # Attachments first, text last -- matches how the media reads naturally
  # on the recipient's side (the caption comments on what was just sent),
  # same ordering Chatwoot's own Facebook integration uses.
  def send_payloads!(psid, message)
    payloads = message.attachments.select { |a| SENDABLE_ATTACHMENT_TYPES.include?(a.file_type) }
                       .map { |attachment| attachment_payload(attachment) }
    payloads << { text: message.content } if message.content.present?

    payloads.map { |payload| post_message!(psid, payload) }
  end

  def attachment_payload(attachment)
    {
      attachment: {
        type: attachment.file_type,
        payload: { url: attachment.file_url, is_reusable: true },
      },
    }
  end

  def post_message!(psid, payload)
    connection.post("/me/messages") do |req|
      req.params["access_token"] = @channel.page_access_token
      req.body = { recipient: { id: psid }, message: payload }
    end
  end

  def connection
    Faraday.new(url: GRAPH_API_BASE) do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end

  # One message can now mean several Send API calls (see #send_payloads!)
  # -- if any of them failed, the whole message is "failed" (the error
  # recorded is the first failure found, not necessarily the first call
  # made); this deliberately does NOT try to distinguish "the photo sent
  # but the caption didn't" from the message's single status column, same
  # as every other channel's all-or-nothing status. `source_id` is the
  # last successful call's message_id (the text call's, when there was
  # one, otherwise the last attachment's) -- Message only has room for
  # one provider id, so this is a best-effort pick rather than a
  # meaningful "the" id when a message became multiple Messenger sends.
  #
  # Known limitation, not solved here: if a later call in the loop raises
  # a retryable transport error (Faraday::TimeoutError/ConnectionFailed/
  # SSLError -- see BaseChannelSendService::RETRYABLE_ERRORS), earlier
  # calls in the same #send_payloads! loop already succeeded and
  # MessageDeliveryJob's retry will re-send them, since there's no
  # per-attachment sent-tracking yet. Acceptable for this pass (a rare
  # partial-failure edge case, not the common path); flagged rather than
  # silently accepted.
  def handle_responses!(message, responses)
    failed = responses.find { |r| !r.success? }
    if failed
      error = failed.body.is_a?(Hash) ? failed.body.dig("error", "message") : failed.body
      message.update!(status: "failed", additional_attributes: message.additional_attributes.merge("error" => error.to_s.truncate(500)))
      return
    end

    provider_id = responses.last.body.is_a?(Hash) ? responses.last.body["message_id"] : nil
    message.update!(status: "sent", source_id: provider_id)
  end
end
