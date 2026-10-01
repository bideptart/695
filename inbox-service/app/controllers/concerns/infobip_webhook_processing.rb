# Infobip (WhatsApp + RCS) inbound-processing logic — split out of the
# old monolithic Api::WebhooksController (same reason as
# WhatsappWebhookProcessing: needs to be `include`-able from both the
# controller and Webhooks::InfobipEventsJob). Shared by both
# whatsapp_infobip and rcs_infobip since Infobip's webhook envelope
# (`results[]`, a `message` key means inbound, a `status` key means a
# DLR/seen-receipt update) is identical for both products — only the
# channel class and sender-id lookup column differ.
#
# A fourth shape was added at the "when infobip accept the rcs sender,
# we should mark it as approved" follow-up: RCS-only, a `senderStatus`
# + `senderName` pair (Infobip's real `SENDER_UPDATE` event, now
# subscribed to -- InfobipRcsWebhookSubscriptionService::EVENTS). See
# #process_infobip_sender_update! below.
module InfobipWebhookProcessing
  private

  def process_infobip_result!(result, channel_class:, lookup_column:, digits_only:)
    if result[:message].present?
      process_infobip_message!(result, channel_class: channel_class, lookup_column: lookup_column, digits_only: digits_only)
    elsif result[:status].present?
      process_infobip_status_update!(result)
    # A "seen report" is a materially different event shape from a normal
    # DLR -- confirmed against a real production payload (see the
    # reference's own Rcs::WebhookProcessor#process_dlr comment, and this
    # project's rcs-infobip-channel-analysis.md §1c): no `status` object
    # at all, just {messageId, sender/to, sentAt, seenAt}. Previously
    # matched neither branch above and was silently dropped -- read
    # receipts could never land. REGRESSION NOTE: this fix, and the
    # result[:sender] fix directly below, were already documented as
    # applied in rcs-infobip-channel-analysis.md, but this file (split
    # out of the old monolithic Api::WebhooksController afterward, per
    # this module's own header comment) shipped without either --
    # re-applied here after actually re-reading the live file rather
    # than trusting the doc's own account of it.
    elsif result[:seenAt].present?
      process_infobip_status_update!(result, group_name_override: "SEEN")
    # RCS sender-status push (SENDER_UPDATE event) -- see module header
    # comment. Only ever present for Channel::RcsInfobip (WhatsApp-
    # Infobip's own subscription doesn't request this event), and
    # mutually exclusive with the three shapes above: this one carries
    # `senderStatus`/`senderName`, never `message`/`status`/`seenAt`.
    elsif result[:senderStatus].present? && result[:senderName].present?
      process_infobip_sender_update!(result, channel_class: channel_class, lookup_column: lookup_column)
    end
  end

  def process_infobip_message!(result, channel_class:, lookup_column:, digits_only:)
    to = result[:to] # our own sender address (phone digits for WhatsApp, sender_id for RCS)
    # Infobip's real inbound-message webhook uses `sender` for the
    # contact's number, not `from` -- confirmed against Infobip's own
    # docs (infobip.com/docs/tutorials/set-up-webhook-notifications-for-
    # messaging-events) and the reference's Rcs::WebhookProcessor, which
    # reads `sender`/`from` in that same priority order (RCS's own docs
    # example only shows `sender`; keeping `from` as a fallback costs
    # nothing and covers a channel/version where it's actually used).
    from = result[:sender] || result[:from]
    return if from.blank? || to.blank?

    lookup_value = digits_only ? to.to_s.gsub(/\D/, "") : to.to_s
    channel = channel_class.find_by(lookup_column => lookup_value)
    return unless channel

    inbox = Inbox.find_by(channel_id: channel.id, channel_type: channel_class.name)
    return unless inbox

    conversation = find_or_create_conversation!(inbox, contact_uuid: from.to_s, source_id: from.to_s,
                                                        identifier_type: :phone,
                                                        display_name: result.dig(:contact, :name).presence || phone_display_name(from))
    payload = result[:message] || {}
    additional_attributes = { infobip_message_id: result[:messageId] }
    additional_attributes[:rcs_postback_data] = payload[:postbackData] if payload[:postbackData].present?

    create_incoming_message!(conversation, content: infobip_message_text(payload), sender_uuid: from.to_s,
                                            additional_attributes: additional_attributes,
                                            external_refs: infobip_media_refs(payload, channel))
  end

  # RCS sender-status push -- confirmed real payload shape via Infobip's
  # own "Receive an RCS sender update event" API reference (a
  # JS-rendered Redoc page, read through the browser pane): `{event,
  # senderName, reason, senderStatus, googleAgentId, updatedAt,
  # platform}`. `reason` is the useful bit beyond the plain senderStatus
  # value -- it's how this can tell "a launch attempt just concluded"
  # (`LAUNCH_REQUEST_RESULT`) apart from a routine edit
  # (`SENDER_CREATED_OR_EDITED`) or a new-provider notice
  # (`NEW_PROVIDER_AVAILABLE`), which a bare senderStatus can't do on its
  # own (InfobipRcsSenderRegistrationService's own class comment has the
  # full writeup of why senderStatus alone is ambiguous here).
  #
  # Only wired for Channel::RcsInfobip -- WhatsApp-Infobip has no sender-
  # launch concept, and its subscription doesn't request SENDER_UPDATE
  # anyway (InfobipRcsWebhookSubscriptionService is RCS-only), so this is
  # a defensive guard, not something expected to actually fire for the
  # other channel class this method is shared with.
  def process_infobip_sender_update!(result, channel_class:, lookup_column:)
    return unless channel_class == Channel::RcsInfobip

    sender_name = result[:senderName]
    return if sender_name.blank?

    channel = channel_class.find_by(lookup_column => sender_name.to_s)
    return unless channel

    status = result[:senderStatus]
    agent_id = result[:googleAgentId]
    update_attrs = { infobip_sender_status: status }
    update_attrs[:infobip_agent_id] = agent_id if agent_id.present? && channel.infobip_agent_id.blank?

    if InfobipRcsSenderRegistrationService::LAUNCHED_STATUSES.include?(status.to_s.upcase)
      update_attrs[:status] = "approved"
      update_attrs[:rejection_reason] = nil
    elsif result[:reason].to_s == "LAUNCH_REQUEST_RESULT"
      # A launch *result* was reported and the status still isn't one of
      # the launched-and-usable values above -- per Infobip's own docs, a
      # sender whose launch failed everywhere simply reverts to
      # READY_FOR_TESTING (the same value it had before ever attempting a
      # launch), so this is the closest real signal available without
      # subscribing to the richer per-provider SENDER_LAUNCH_UPDATE event
      # (deliberately not built this pass -- InfobipRcsWebhookSubscriptionService's
      # own comment).
      update_attrs[:status] = "rejected"
      update_attrs[:rejection_reason] = "Infobip: sender launch did not complete successfully (status: #{status})"
    end

    channel.update!(update_attrs)
  end

  # media-messages-handling-plan.md Phase 2 ("Infobip inbound media
  # parsing") -- implemented at the user's "implement both" follow-up
  # (webhook subscription registration being the other half). RCS's own
  # inbound-message type vocabulary, confirmed directly against
  # Infobip's real API reference (infobip.com/docs/api/channels/rcs/
  # receive-incoming-rcs, the "FILE"/"SUGGESTION" example payloads --
  # not guessed, and not the reference's own `POSTBACK` assumption,
  # which that confirmed schema doesn't use): TEXT ({text:}), FILE
  # ({url:, name:, contentType:, size:}), SUGGESTION ({text:,
  # postbackData:}), LOCATION (not handled -- falls through to the
  # generic branch below like any other unrecognized type, same as
  # before this pass). Deliberately a case/else rather than a strict
  # allowlist: this method is shared with whatsapp_infobip
  # (InfobipWebhookProcessing's own header comment -- "Infobip's
  # unified webhook envelope... only the channel class and lookup
  # column differ"), and WhatsApp-Infobip's own inbound media shape
  # hasn't been independently confirmed here, so anything that isn't
  # FILE/SUGGESTION keeps exactly today's behavior (read `message.text`,
  # blank if absent) rather than risking a regression on a channel this
  # pass wasn't asked to touch.
  # WhatsApp (Infobip) inbound media types; RCS uses "FILE".
  INFOBIP_WA_MEDIA_TYPES = { "IMAGE" => "image", "STICKER" => "image", "VIDEO" => "video",
                             "AUDIO" => "audio", "VOICE" => "audio", "DOCUMENT" => "file" }.freeze

  def infobip_message_text(payload)
    type = payload[:type].to_s.upcase
    return nil if type == "FILE" # RCS: the attachment carries the content
    return payload[:caption].presence if INFOBIP_WA_MEDIA_TYPES.key?(type)

    # TEXT -> text/cleanText; BUTTON/BUTTON_REPLY/LIST_REPLY -> the tapped label/payload
    payload[:text].presence || payload[:cleanText].presence || payload[:payload].presence
  end

  def infobip_media_refs(payload, channel = nil)
    type = payload[:type].to_s.upcase
    url = payload[:url].presence || payload[:mediaUrl].presence
    return [] if url.blank?

    if INFOBIP_WA_MEDIA_TYPES.key?(type)
      ref = { file_type: INFOBIP_WA_MEDIA_TYPES[type], external_url: url, fallback_title: payload[:caption].presence || payload[:name] }
      # Infobip media URLs need the channel's API key ("App <key>") to fetch.
      key = channel.try(:infobip_api_key)
      ref[:auth] = { header: "App #{key}" } if key.present?
      return [ref]
    end
    return [] unless type == "FILE"

    [{ file_type: infobip_rcs_file_type_for(payload[:contentType]), external_url: url, fallback_title: payload[:name] }]
  end

  RCS_IMAGE_EXTENSIONS = %w[jpg jpeg png gif].freeze
  RCS_VIDEO_EXTENSIONS = %w[mp4 m4v mpeg mpeg4 webm h263 mov].freeze
  RCS_AUDIO_EXTENSIONS = %w[mp3 wav ogg m4a aac].freeze

  def infobip_rcs_file_type_for(content_type)
    ext = content_type.to_s.downcase.delete_prefix(".")
    return "image" if RCS_IMAGE_EXTENSIONS.include?(ext)
    return "video" if RCS_VIDEO_EXTENSIONS.include?(ext)
    return "audio" if RCS_AUDIO_EXTENSIONS.include?(ext)

    "file"
  end

  # Chatwoot: Whatsapp::Infobip::WebhookProcessor#process_status / the RCS
  # equivalent (gap-audit §2 "provider delivery receipts"). Correlates by
  # source_id, which InfobipWhatsappService/InfobipRcsService's
  # #handle_response! stamps onto the outgoing Message from the send
  # response. Billing-refund/broadcast-notify side effects and the
  # template-status branch are dropped (no billing subsystem / template
  # sync in this build).
  def process_infobip_status_update!(result, group_name_override: nil)
    provider_id = result[:messageId]
    group_name = group_name_override || result.dig(:status, :groupName)
    return if provider_id.blank? || group_name.blank?

    new_status = normalize_infobip_status(group_name)
    return if new_status.blank?

    message = Message.find_by(source_id: provider_id.to_s)
    reason = (result.dig(:status, :description).presence || result.dig(:error, :description).presence || "Delivery failed (#{group_name.to_s.downcase})") if new_status == "failed"
    MessageStatusUpdateService.new(message, new_status, reason).perform if message

    # RCS Broadcasting -- a DLR/seen-report for a broadcast send correlates
    # by this same provider `messageId`, but against
    # Broadcasting::RcsRecipient rather than (or in addition to, once
    # RcsBroadcastJob's own best-effort mirror has run) a Message. A
    # WhatsApp-Infobip DLR simply won't match any row here (only RCS
    # campaigns create RcsRecipient rows), so this is a no-op for that case.
    process_rcs_recipient_status_update!(provider_id.to_s, new_status, result)

    # Cascade Broadcasting -- a DLR for a cascade RCS stack attempt
    # correlates by this same provider `messageId`, against
    # Broadcasting::CascadeAttempt rather than Broadcasting::RcsRecipient.
    # A no-op for a plain RCS broadcast or 2-way message's DLR (only
    # cascade attempts create CascadeAttempt rows).
    Broadcasting::Cascade::DlrResolver.resolve!(provider_message_id: provider_id.to_s, status: new_status)
  end

  def process_rcs_recipient_status_update!(provider_id, new_status, result)
    recipient = Broadcasting::RcsRecipient.find_by(provider_message_id: provider_id)
    return unless recipient
    # Don't let a late-arriving DLR retroactively downgrade a recipient
    # that already reached a further-along terminal state (e.g. a
    # duplicate/out-of-order "DELIVERED" arriving after "READ").
    return if %w[read failed].include?(recipient.status) || (recipient.status_delivered? && new_status == "delivered")

    attrs = { status: new_status }
    case new_status
    when "delivered" then attrs[:delivered_at] = Time.current
    when "read" then attrs[:read_at] = Time.current
    when "failed" then attrs[:failed_at] = Time.current
    end
    recipient.update!(attrs)

    campaign = recipient.rcs_message
    campaign.increment!("#{new_status}_count") if %w[delivered read failed].include?(new_status)
    Broadcasting::Rcs::SettlementService.new(campaign: campaign).call
    campaign.reload
    EventPublisher.broadcasting_campaign_updated(campaign, channel: "rcs")
  rescue StandardError => e
    Rails.logger.error("inbox-api: process_rcs_recipient_status_update! failed for provider_id=#{provider_id}: #{e.message}")
  end

  def normalize_infobip_status(group_name)
    case group_name.to_s.upcase
    when "DELIVERED" then "delivered"
    when "SEEN", "READ" then "read"
    when "REJECTED", "EXPIRED", "UNDELIVERABLE" then "failed"
    end
  end
end
