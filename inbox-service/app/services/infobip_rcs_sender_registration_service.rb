# Real Infobip sender-registration call, run on approval. Originally
# called from Api::InboxesController#approve_rcs_sender (company-admin
# approval); that action was removed and this call moved to
# Api::Internal::RcsSendersController#approve when approval became a
# platform Super Admin-only action (rcs-sender-super-admin-only.md) --
# unchanged otherwise, still the user's original explicit request: "call
# the infobip apis to register the sender there and if infobip approves
# the sender then we'll approve it otherwise we'll reject the sender
# with the reasons provided by infobip."
#
# The wizard build (rcs-sender-registration-wizard-build.md) and the
# lightweight-approval build (rcs-sender-registration-approval-build.md)
# both deliberately scoped this out — "no real Infobip sender-
# registration API call, no platform-wide Super-Admin" — because
# Floatchat-web-app's own reference version of this (SuperAdmin::
# RcsInfobipChannelsController#approve -> Admin::RcsSenderApprovalService
# -> Rcs::Infobip::Client#create_sender, all read directly from that repo
# for this build) is real, tested infrastructure this project's earlier
# passes had no reason to reach for yet. This is that reversal, scoped to
# exactly what was asked: the sender-registration call and interpreting
# its verdict. Two things that reference build also does are still NOT
# built here (same "narrow to what was asked" discipline as the rest of
# this project) — see the class comment's own list below.
#
# CREDENTIALS: platform-wide, via Channel::RcsInfobip#resolved_base_url/
# #resolved_api_key (INFOBIP_BASE_URL/INFOBIP_API_KEY env vars) — the
# same credentials InfobipRcsService's outbound sends already use, and
# the same ones Channel::WhatsappInfobip's sibling Infobip integration
# already reads this way. This was originally per-channel (every RCS
# inbox carrying its own infobip_base_url/infobip_api_key columns), then
# moved to global at the user's own explicit request, confirmed against
# Floatchat-web-app first — see rcs-sender-registration-approval-build.md's
# follow-up section for the full writeup of that change.
#
# WHAT "APPROVES" MEANS HERE -- CORRECTED against Infobip's real,
# confirmed sender-status vocabulary (follow-up: "when infobip accept
# the rcs sender, we should mark it as approved"). The original version
# of this comment guessed a senderStatus vocabulary (VERIFIED/APPROVED/
# ACTIVE/ENABLED/LAUNCHED for approval, REJECTED/DISAPPROVED/DECLINED/
# SUSPENDED for rejection) that turned out not to match reality -- it
# was "probed defensively" rather than confirmed. Reading Infobip's own
# rendered API reference directly (GET /rcs/1/senders/{name}'s response
# schema, and the "Receive an RCS sender update event" /
# "...sender launch update event" webhook docs -- all JS-rendered Redoc
# pages, read through the browser pane, not WebFetch) gives the REAL,
# closed enum for `senderStatus`:
#
#   DRAFT, PENDING, READY_FOR_TESTING, PENDING_LAUNCH,
#   SENDER_UPDATE_REQUIRED, LAUNCHED_IN_PROGRESS,
#   LAUNCHED_PARTIAL_SUCCESS, LAUNCHED
#
# LAUNCHED / LAUNCHED_IN_PROGRESS / LAUNCHED_PARTIAL_SUCCESS are the only
# three the docs explicitly say the sender "can be used for sending
# traffic" under (LAUNCHED_STATUSES below) -- everything else is simply
# not launched yet. Critically: there is NO sender-level "rejected"
# status in this enum. A launch that fails across every provider
# reverts the sender to READY_FOR_TESTING -- the exact same value it had
# before ever attempting a launch -- so a plain GET/POST response can
# NEVER positively distinguish "rejected" from "not yet launched".
# Per-provider rejection detail (with a real rejectionReason) only
# exists inside the richer SENDER_LAUNCH_UPDATE webhook's own `coverage`
# array, which this pass does not subscribe to (see
# InfobipRcsWebhookSubscriptionService's own comment on that trade-off).
#
# So `interpret` below (used by both the just-created-it path and the
# idempotent re-check path) can only ever return :approved or :pending
# -- never :rejected -- from a plain GET/create response. The one
# legitimate :rejected outcome left in `#call` is the 4xx branch further
# down: Infobip refusing the submitted *data* outright is a real,
# confirmed rejection (distinct from a launch verdict), unchanged from
# before this correction.
#
# THE REAL PATH TO AUTOMATIC APPROVAL: Infobip's own docs make clear
# that actually launching a sender to carriers is mediated by Infobip's
# Account Manager / CUP UI (their own words, on the senderStatus enum's
# PENDING_LAUNCH value) -- there is no public POST-a-launch-request
# endpoint in their RCS API for this app to call. What this app CAN do
# is find out when that happens: subscribe to Infobip's real
# `SENDER_UPDATE` webhook event (now wired in --
# InfobipRcsWebhookSubscriptionService::EVENTS) and handle it
# (InfobipWebhookProcessing#process_infobip_sender_update!), which is
# what actually flips `status` to "approved"/"rejected" as Infobip's own
# asynchronous process concludes, without anyone needing to click
# Approve again. Re-clicking Approve here still helps (it re-checks via
# GET, so it can pick up a since-completed LAUNCHED status even if the
# webhook delivery was missed) but can no longer surface a rejection
# verdict on its own, per the correction above.
#
# NOT BUILT HERE (same discipline as the rest of this project's RCS
# work — see rcs-infobip-channel-analysis.md §2 and the wizard/approval
# builds' own "deliberately not built" sections):
#   - the richer SENDER_LAUNCH_UPDATE event / per-provider coverage
#     detail (real per-country rejection reasons) -- SENDER_UPDATE's own
#     `reason` field is enough to know a launch concluded without
#     success, just not exactly which provider/country refused it.
#   - a standalone "sync current status from Infobip" action -- the
#     webhook now does this automatically; re-clicking Approve still
#     works as a manual fallback (see above).
class InfobipRcsSenderRegistrationService
  # The real, confirmed senderStatus enum -- see class comment above for
  # where this came from and why there's no *_STATUSES list for
  # rejection anymore. Shared with InfobipWebhookProcessing (referenced
  # by its full constant path) so the webhook-driven path and this
  # polling path agree on what "approved" means.
  LAUNCHED_STATUSES = %w[LAUNCHED LAUNCHED_IN_PROGRESS LAUNCHED_PARTIAL_SUCCESS].freeze

  Result = Struct.new(:outcome, :infobip_sender_status, :infobip_agent_id, :reason, keyword_init: true)

  # This channel has nothing to call Infobip with — distinct from a
  # GatewayError (Infobip's own problem) or a rejected verdict (Infobip's
  # actual answer): here, no call was even attempted.
  class ConfigurationError < StandardError; end

  # 5xx from Infobip, or a network-level failure — not a verdict on this
  # sender, so the caller must NOT treat this as a rejection (same
  # ClientError-vs-GatewayError split the reference's own
  # Rcs::Infobip::Client makes).
  class GatewayError < StandardError; end

  def initialize(channel)
    @channel = channel
  end

  def call
    unless @channel.resolved_base_url_valid? && @channel.resolved_api_key.present?
      raise ConfigurationError, config_error_message
    end

    if @channel.infobip_agent_id.present?
      # Idempotency: already registered with Infobip (e.g. an earlier
      # approve attempt succeeded on Infobip's side but this app's own
      # save failed, or the sender was just left :pending last time) —
      # skip straight to re-checking status rather than re-submitting,
      # same guard Admin::RcsSenderApprovalService#approve makes in the
      # reference.
      agent_id = @channel.infobip_agent_id
      status = fetch_fresh_status
      register_webhook_subscription!
      return interpret(status, agent_id, {})
    end

    response = post_sender
    body = parsed_body(response)

    unless response.success?
      raise GatewayError, error_message(body, response.status) if response.status >= 500

      # A 4xx here is Infobip refusing the *data*, which the wizard's own
      # client-side validation (rcs-inbox-settings.tsx's step2Errors)
      # already tries to catch — Infobip is simply the authority that
      # actually decides, same "admin must fix + retry" framing the
      # reference gives this same status range. Per the ask: report it
      # back as a rejection with Infobip's own reason, not a generic
      # error the admin has to decode themselves.
      return Result.new(outcome: :rejected, infobip_sender_status: body["senderStatus"], reason: error_message(body, response.status))
    end

    agent_id = body["googleAgentId"].presence || body["senderName"].presence || @channel.sender_name
    status = fetch_fresh_status(agent_id) || body["senderStatus"]
    register_webhook_subscription!

    interpret(status, agent_id, body)
  end

  private

  # Register (or confirm) the DLR/inbound-message webhook subscription
  # with Infobip -- see InfobipRcsWebhookSubscriptionService's own
  # header comment for the full reasoning ("implement both" follow-up:
  # media + this). Non-fatal, same as the reference's own "Register
  # webhook subscription with Infobip (non-fatal if it fails)" --
  # a sender that registered successfully but whose webhook
  # subscription failed is still a real, usable sender for outbound
  # sends; it just won't receive inbound/DLR events until a later
  # approve click (or a future manual re-sync action) succeeds.
  # Skipped once webhook_registered_at is already set, so a repeat
  # approve click on an already-registered sender doesn't make an extra
  # HTTP call every time -- re-registering would be harmless (Infobip's
  # own 409 handling makes it idempotent) but pointless once it's done.
  def register_webhook_subscription!
    return if @channel.webhook_registered_at.present?

    subscription_id = InfobipRcsWebhookSubscriptionService.new(@channel).register!
    return if subscription_id.blank?

    @channel.update!(infobip_subscription_id: subscription_id, webhook_registered_at: Time.current)
  end

  # Distinguishes the two ways #call's guard can fail, since they need
  # different admin instructions -- see Channel::RcsInfobip#resolved_base_url_valid?
  # for why a malformed override needs its own message rather than
  # reading like a missing key.
  def config_error_message
    unless @channel.resolved_base_url_valid?
      return "This inbox's Infobip Base URL (#{@channel.resolved_base_url.inspect}) isn't a valid absolute URL " \
             "(e.g. https://api.infobip.com) -- fix it on the Settings tab, or clear the override to use the default."
    end

    "This inbox has no Infobip API key -- set one on this inbox's Settings tab, or configure the platform-wide INFOBIP_API_KEY env var (Channel::RcsInfobip#resolved_base_url/#resolved_api_key)."
  end

  def post_sender
    connection.post("/rcs/1/senders") { |req| req.body = build_payload }
  end

  # Best-effort refresh straight after create (or on a repeat approve
  # attempt) — non-fatal if it fails, same as the reference's own
  # "Immediately fetch fresh carrier status. Non-fatal if it fails —
  # admin can sync manually" comment; falls back to whatever the create
  # response itself said.
  def fetch_fresh_status(_agent_id = nil)
    response = connection.get("/rcs/1/senders/#{ERB::Util.url_encode(@channel.sender_name.to_s)}")
    return nil unless response.success?

    parsed_body(response)["senderStatus"]
  rescue StandardError => e
    Rails.logger.warn("[InfobipRcsSenderRegistrationService] get_sender failed (non-fatal): #{e.message}")
    nil
  end

  def interpret(status, agent_id, _body)
    normalized = status.to_s.upcase

    if LAUNCHED_STATUSES.include?(normalized)
      Result.new(outcome: :approved, infobip_sender_status: status, infobip_agent_id: agent_id)
    else
      # Never :rejected from here -- see class comment: a plain GET/create
      # response has no way to positively say "rejected" versus "not yet
      # launched" (READY_FOR_TESTING means both). That verdict, when it
      # exists, comes from the SENDER_UPDATE webhook's own `reason` field
      # instead (InfobipWebhookProcessing#process_infobip_sender_update!).
      Result.new(outcome: :pending, infobip_sender_status: status, infobip_agent_id: agent_id)
    end
  end

  def build_payload
    payload = {
      senderName: @channel.sender_name,
      displayName: @channel.display_name,
      description: @channel.description,
      color: @channel.brand_color,
      billingCategory: @channel.billing_category.to_s.upcase,
      useCase: @channel.use_case.to_s.upcase,
      hostingRegion: @channel.hosting_region.to_s.upcase.tr(" ", "_"),
      bannerUrl: @channel.banner_url,
      logoUrl: @channel.logo_url,
      brand: { brandName: @channel.brand_name },
      privacy: { url: @channel.privacy_policy_url },
      termsOfService: { url: @channel.terms_of_service_url },
    }
    payload[:phones] = [{ phoneNumber: @channel.phone_number, label: @channel.phone_label.presence || "Phone" }] if @channel.phone_number.present?
    payload[:emails] = [{ address: @channel.email_address, label: @channel.email_label.presence || "Email" }] if @channel.email_address.present?
    payload[:websites] = [{ url: @channel.website_url, label: @channel.website_label.presence || "Website" }] if @channel.website_url.present?
    payload
  end

  # Same violations[] > description > nested-legacy-format > raw-body
  # priority as the reference's Rcs::Infobip::ErrorFormatter.call.
  def error_message(body, status)
    violations = Array(body["violations"])
    return violations.map { |v| "#{v['property']}: #{v['violation']}" }.join("; ") if violations.any?
    return body["description"] if body["description"].present?

    nested = body.dig("requestError", "serviceException", "text")
    return nested if nested.present?

    "Infobip returned #{status} with no further detail"
  end

  def parsed_body(response)
    response.body.is_a?(Hash) ? response.body : {}
  end

  # Same Faraday setup InfobipRcsService already uses for outbound sends
  # — per-channel infobip_base_url/infobip_api_key, `App <key>` auth.
  def connection
    @connection ||= Faraday.new(url: @channel.resolved_base_url) do |f|
      f.request :json
      f.headers["Authorization"] = "App #{@channel.resolved_api_key}"
      f.headers["Accept"] = "application/json"
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end
end
