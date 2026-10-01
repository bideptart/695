# Outbound delivery for Channel::Instagram via the Instagram Messaging API
# (`POST /<ig-user-id>/messages`, graph.instagram.com). Uses the channel's
# own Instagram User access token (`Channel::Instagram#access_token`).
# Phase 7, task #2 — refactored onto BaseChannelSendService (see its
# header comment). Public interface unchanged.
#
# Endpoint host confirmed against Meta's current docs while researching
# instagram-channel-build-plan.md: "Instagram API with Instagram Login"
# documents this messaging surface only under graph.instagram.com with an
# Instagram User access token — this service already had that right, it
# just never sent media.
#
# Media (instagram-channel-build-plan.md, Phase 1) — mirrors
# FacebookMessengerService's #send_payloads! pattern exactly: the
# Instagram Send API is modeled on the same Messenger Send API shape
# (recipient/message envelope) and is assumed to share the same
# exactly-one-of-text-or-attachment-per-call constraint — unverified
# against a live account (no real Instagram credentials in this
# scaffold), but the safer assumption than guessing it accepts both at
# once. Each attachment is sent `attachment: { type, payload: { url } }`,
# pointing at Attachment#file_url — same Phase 0 signed, expiring public
# URL Facebook's media sends already rely on. `is_reusable: true` mirrors
# FacebookMessengerService's own reasoning (see that file's comment) —
# requested for a future resend-without-reupload optimization, not
# exploited yet.
class InstagramMessengerService < BaseChannelSendService
  GRAPH_API_BASE = "https://graph.instagram.com/v22.0".freeze

  # Attachment#file_type's enum values that are actually sendable media —
  # same set FacebookMessengerService uses; Instagram DMs support the
  # same image/audio/video/file vocabulary. See that file's own comment
  # for why the rest of the enum (location/fallback/share/contact/...) is
  # inbound-only and skipped here, not sent as a broken attachment.
  SENDABLE_ATTACHMENT_TYPES = %w[image audio video file].freeze

  # @param message [Message] outgoing Message; conversation's
  #   contact_inbox.source_id is the contact's Instagram-scoped id (IGSID).
  def send!(message)
    igsid = message.conversation.contact_inbox&.source_id
    raise ArgumentError, "conversation has no contact_inbox to deliver to" if igsid.blank?

    responses = send_payloads!(igsid, message)
    raise ArgumentError, "message has neither content nor a sendable attachment" if responses.empty?

    handle_responses!(message, responses)
  end

  private

  # Attachments first, text last — same ordering/reasoning as
  # FacebookMessengerService#send_payloads! (the caption reads like it's
  # commenting on what was just sent).
  def send_payloads!(igsid, message)
    payloads = message.attachments.select { |a| SENDABLE_ATTACHMENT_TYPES.include?(a.file_type) }
                       .map { |attachment| attachment_payload(attachment) }
    payloads << { text: message.content } if message.content.present?

    payloads.map { |payload| post_message!(igsid, payload) }
  end

  def attachment_payload(attachment)
    {
      attachment: {
        type: attachment.file_type,
        payload: { url: attachment.file_url, is_reusable: true },
      },
    }
  end

  def post_message!(igsid, payload)
    connection.post("/#{@channel.instagram_id}/messages") do |req|
      req.params["access_token"] = @channel.access_token
      req.body = { recipient: { id: igsid }, message: payload }
    end
  end

  def connection
    Faraday.new(url: GRAPH_API_BASE) do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end

  # Same all-or-nothing status/best-effort source_id posture as
  # FacebookMessengerService#handle_responses! — see that method's own
  # comment for the full reasoning (including the known partial-failure/
  # retry limitation, which applies identically here).
  #
  # BUG FIX (2026-09-15): sets "delivered" on a successful Send API call,
  # not "sent" — deliberately different from FacebookMessengerService,
  # which correctly leaves it at "sent" and lets the real
  # `message_deliveries` webhook flip it to "delivered" later. Instagram
  # has no such event (see messenger_webhook_processing.rb's header
  # comment on process_messenger_delivery_status! — Meta's Instagram
  # webhook object only ever sends `messaging_seen`/read receipts, never
  # a delivery confirmation), so a message would otherwise sit at "sent"
  # (a single grey tick) forever, jumping straight to "read" only if/when
  # the contact opens it — never showing the double-tick "delivered"
  # state the frontend's WhatsApp-style ReadReceipt component renders.
  # Treating a successful Send API response (Meta accepted the message)
  # as "delivered" is the closest available proxy given Instagram simply
  # doesn't expose a real delivery signal — still gets corrected to
  # "read" by apply_read_receipt_by_mid! once/if an actual read receipt
  # arrives, same as it would from a genuine "delivered" starting point.
  def handle_responses!(message, responses)
    failed = responses.find { |r| !r.success? }
    if failed
      error = failed.body.is_a?(Hash) ? failed.body.dig("error", "message") : failed.body
      message.update!(status: "failed", additional_attributes: message.additional_attributes.merge("error" => error.to_s.truncate(500)))
      return
    end

    provider_id = responses.last.body.is_a?(Hash) ? responses.last.body["message_id"] : nil
    message.update!(status: "delivered", source_id: provider_id)
  end
end
