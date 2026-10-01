# Registers this sender's DLR + inbound-message webhook subscription
# with Infobip (POST /subscriptions/1/subscription/RCS) -- the piece
# InfobipRcsSenderRegistrationService's own header comment explicitly
# flagged as "NOT BUILT HERE", implemented now at the user's follow-up
# "implement both" (this, plus RCS media both directions). Without
# this, Infobip has no standing reason to ever POST to
# /api/webhooks/rcs-infobip for a given sender -- the endpoint has
# worked correctly since InfobipWebhookProcessing was fixed, but
# nothing ever told Infobip to call it.
#
# Mirrors Floatchat-web-app's own Rcs::Infobip::Client#register_subscription
# field-for-field (read directly from that reference, not guessed): a
# deterministic subscriptionId/profileId derived from the sender name
# (so a retry naturally reuses/replaces the same subscription instead
# of piling up duplicates), events DELIVERY/SEEN/INBOUND_MESSAGE --
# exactly the three things InfobipWebhookProcessing already knows how
# to handle (a DLR, a seen report, an inbound message). One difference
# from the reference, already established elsewhere in this codebase
# and confirmed against rcs-infobip-channel-analysis.md §2: this app
# subscribes ONE shared webhook URL (POST /api/webhooks/rcs-infobip,
# which resolves the channel from the payload's own `to` field) rather
# than a per-inbox URL like the reference's `/webhooks/infobip_rcs/:inbox_id`
# -- architecturally consistent with how this app already handles
# WhatsApp-Infobip, not a gap to close.
class InfobipRcsWebhookSubscriptionService
  # SENDER_UPDATE added at the user's follow-up ("when infobip accept
  # the rcs sender, we should mark it as approved") -- confirmed real
  # event name via Infobip's own rendered API reference
  # (infobip.com/docs/api/channels/rcs/rcs-service-management/rcs-
  # sender-management/receive-rcs-sender-update-events, a JS-rendered
  # Redoc page read through the browser pane, not guessed). This is
  # what lets InfobipWebhookProcessing#process_infobip_sender_update!
  # actually happen -- without subscribing to it, Infobip has no
  # standing reason to ever push a sender-status change to us, the
  # same class of gap InfobipRcsSenderRegistrationService's own header
  # comment already flagged for DELIVERY/SEEN/INBOUND_MESSAGE before
  # this service existed. SENDER_LAUNCH_UPDATE (the more granular,
  # per-country/per-provider event) is deliberately NOT subscribed to
  # here -- see InfobipWebhookProcessing's own comment on why.
  EVENTS = %w[DELIVERY SEEN INBOUND_MESSAGE SENDER_UPDATE].freeze

  def initialize(channel)
    @channel = channel
  end

  # Returns the subscriptionId on success (including the "already
  # registered" 409 case, treated as success same as the reference),
  # or nil if registration failed. Callers treat this as non-fatal --
  # same as the reference's own "Register webhook subscription with
  # Infobip (non-fatal if it fails)" comment in
  # Admin::RcsSenderApprovalService#approve. Never raises.
  def register!
    return nil if @channel.sender_name.blank?

    response = connection.post("/subscriptions/1/subscription/RCS") { |req| req.body = payload }
    body = parsed_body(response)

    if response.success?
      body["subscriptionId"].presence || subscription_id
    elsif response.status == 409
      # Already exists under this exact deterministic id -- reuse it,
      # not an error. Same as the reference's own
      # `rescue Rcs::Infobip::ClientError => e; raise unless e.status == 409`.
      Rails.logger.info("[InfobipRcsWebhookSubscriptionService] subscription #{subscription_id} already exists -- reusing")
      subscription_id
    else
      Rails.logger.warn("[InfobipRcsWebhookSubscriptionService] registration failed (non-fatal): #{response.status} #{body}")
      nil
    end
  rescue StandardError => e
    Rails.logger.warn("[InfobipRcsWebhookSubscriptionService] registration failed (non-fatal): #{e.message}")
    nil
  end

  private

  # Deterministic (not a random UUID) so re-registering the same sender
  # reuses/replaces the same subscription instead of accumulating
  # duplicate Infobip-side subscriptions -- exact same derivation as
  # the reference's own register_subscription.
  def subscription_id
    @subscription_id ||= "rcs-dlr-#{@channel.sender_name.to_s.downcase.gsub(/[^a-z0-9]/, "-")[0, 60]}"
  end

  def profile_id
    "NOTIF-RCS-#{@channel.sender_name.to_s.upcase.gsub(/[^A-Z0-9]/, "-")[0, 40]}"
  end

  # This app's own shared endpoint, not a per-inbox one -- see class
  # comment above. Same FRONTEND_URL env var (this app's own publicly-
  # reachable base URL) every other webhook/public-URL builder in this
  # codebase already uses (Attachment#file_url, TwilioSmsService's
  # status-callback URL, TelegramChannelSetupService's webhook URL).
  def webhook_url
    Rails.application.routes.url_helpers.api_webhooks_rcs_infobip_url(host: ENV.fetch("FRONTEND_URL", "http://localhost:3002"))
  end

  def payload
    {
      subscriptionId: subscription_id,
      name: "RCS Webhook - #{@channel.brand_name}",
      events: EVENTS,
      resources: [@channel.sender_name],
      profile: { profileId: profile_id, webhook: { notifyUrl: webhook_url } },
    }
  end

  def parsed_body(response)
    response.body.is_a?(Hash) ? response.body : {}
  end

  # Same Faraday setup InfobipRcsService/InfobipRcsSenderRegistrationService
  # already use -- the hybrid per-channel-override-falling-back-to-
  # platform-wide credentials (Channel::RcsInfobip#resolved_base_url/
  # #resolved_api_key).
  def connection
    Faraday.new(url: @channel.resolved_base_url) do |f|
      f.request :json
      f.headers["Authorization"] = "App #{@channel.resolved_api_key}"
      f.headers["Accept"] = "application/json"
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end
end
