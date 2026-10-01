# Truly cross-channel helpers every inbound webhook receiver needs
# (web widget, email, generic API, WhatsApp, Facebook Messenger,
# Instagram, Telegram, SMS/Twilio/Infobip) — split out of what used to
# be one big Api::WebhooksController so a channel-specific controller
# (e.g. Api::FacebookWebhookController) can include just this instead of
# duplicating them.
module InboundWebhookHelpers
  private

  # One malformed event can't turn a provider's batch delivery into a
  # 5xx that makes it retry the *whole* payload — every per-event call
  # site wraps itself in this instead.
  def safely
    yield
  rescue StandardError => e
    Rails.logger.error("inbox-api webhook: #{e.class}: #{e.message}")
  end

  # Phase 7, task #5 — extracted to InboundMessageBuilder (see its
  # header comment) so lib/tasks/fetch_imap_emails.rake can build
  # inbound Conversations/Messages the exact same way every webhook
  # receiver does. #find_or_create_conversation!/#create_incoming_message!
  # below are thin delegators to it, not a behavior change.
  #
  # FIX (found while backgrounding webhook processing into jobs, not a
  # behavior change on its own): this wrapper used to declare only
  # `contact_uuid:`/`source_id:`, silently dropping `identifier_type:`
  # and `display_name:` even though InboundMessageBuilder itself accepts
  # both (`identifier_type: :phone` is what actually routes a contact
  # through ContactApiService for real resolution — see that service's
  # header comment). Five call sites across WhatsApp/Bandwidth SMS/
  # Twilio/Infobip pass `identifier_type: :phone` today, and WhatsApp
  # also passes `display_name:` — every one of them would have raised
  # `ArgumentError: unknown keyword` the moment real traffic hit them.
  # Now forwarded instead of dropped.
  def find_or_create_conversation!(inbox, contact_uuid:, source_id:, identifier_type: :opaque, display_name: nil, social: nil)
    InboundMessageBuilder.find_or_create_conversation!(inbox, contact_uuid: contact_uuid, source_id: source_id,
                                                                identifier_type: identifier_type, display_name: display_name,
                                                                social: social)
  end

  def reuse_conversation?(inbox, conversation)
    InboundMessageBuilder.reuse_conversation?(inbox, conversation)
  end

  # Formats a raw phone identifier as "+<digits>" for use as a
  # brand-new contact's display_name (see #find_or_create_conversation!
  # above) -- shared by every phone-identified inbound webhook processor
  # (Infobip WhatsApp/RCS, Twilio, Bandwidth SMS). Without this, a
  # brand-new contact created via ContactApiService#create_by_phone!
  # gets the literal name "Contact" (that method's own
  # #split_display_name helper defaults a blank display_name to that
  # string) -- confirmed as the actual cause of a fresh phone-identified
  # contact showing as "Unknown Contact" in the frontend's own
  # unwrapContact fallback chain once contact-api's real (blank-ish)
  # name comes back. Only ever applied at contact-CREATION time --
  # ContactApiService#find_or_create_by_phone! returns an existing
  # contact untouched, so this never overwrites a name an agent already
  # set. Matches Floatchat-web-app's own convention (its
  # Rcs::WebhookProcessor#find_or_create_contact_inbox and
  # Whatsapp::Infobip::WebhookProcessor#find_or_create_contact_inbox
  # both do `contact_attributes: { name: phone, phone_number: phone }`).
  def phone_display_name(raw)
    digits = raw.to_s.gsub(/\D/, "")
    return nil if digits.blank?

    "+#{digits}"
  end

  def create_incoming_message!(conversation, content:, sender_uuid:, additional_attributes: {}, content_attributes: {}, uploads: [], external_refs: [], source_id: nil, external_source_ids: {}, skip_reopen: false)
    InboundMessageBuilder.create_incoming_message!(
      conversation, content: content, sender_uuid: sender_uuid, additional_attributes: additional_attributes,
      content_attributes: content_attributes, uploads: uploads, external_refs: external_refs, source_id: source_id,
      external_source_ids: external_source_ids, skip_reopen: skip_reopen
    )
  end
end
