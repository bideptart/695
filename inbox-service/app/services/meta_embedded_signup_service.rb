# Phase 7, task #4 — WhatsApp Embedded Signup. Matches this repo's
# established "real code calling real Meta endpoints, but only works
# once real INFOBIP_META_APP_ID/INFOBIP_META_APP_SECRET/INFOBIP_META_CONFIG_ID are in
# .env" pattern from Phase 2 (see README's Phase 2 section and
# .env.example) — untestable in this environment without a real Meta
# App, but the contract below matches Meta's documented flow exactly.
#
# Meta's Embedded Signup flow (WhatsApp Business Platform, "Embedded
# Signup for Cloud API") runs almost entirely client-side via Meta's JS
# SDK: the frontend embeds Meta's signup UI, and on completion gets back
# a short-lived OAuth `code` (FB.login's callback) plus the `waba_id`/
# `phone_number_id` Meta assigned (Meta's session-info `message` event —
# see whatsapp-embedded-step.tsx). The things that MUST happen
# server-side (client secret never belongs in a browser) are:
#   1. `GET /oauth/access_token` (App Access Token exchange, Meta's
#      documented Embedded Signup step) with client_id/client_secret/code.
#   2. `GET /{phone_number_id}?fields=display_phone_number,verified_name`
#      using the resulting token, to hand the frontend back the phone
#      number it just connected (for confirmation before the agent
#      actually submits `POST /api/inboxes` with channel_type:
#      "Channel::Whatsapp").
#   3. `POST /{waba_id}/subscribed_apps` (#subscribe_app!) — subscribes
#      this app to the WABA's webhook events, the step that makes inbound
#      messages actually start arriving at POST /api/webhooks/whatsapp.
#      Chatwoot's own Embedded Signup integration does this at the same
#      point, right after the token exchange succeeds.
#
# Deliberately does NOT create the Channel::Whatsapp/Inbox itself —
# Api::InboxesController#create already does that from
# `channel_attributes`, and duplicating its validation/creation logic
# here for one extra field (the token this service resolves) isn't
# worth it. This is a pure token-exchange helper the frontend calls
# first, then feeds `access_token`/`phone_number_id`/`business_account_id`
# into the normal inbox-creation call as `channel_attributes`.
class MetaEmbeddedSignupService
  GRAPH_API_BASE = "https://graph.facebook.com/v22.0".freeze

  class SignupError < StandardError; end

  # @param code [String] the OAuth code Meta's Embedded Signup JS SDK
  #   handed the frontend on completion.
  # @param phone_number_id [String] also handed back by the JS SDK.
  # @param business_account_id [String] the WABA id, also handed back by
  #   the JS SDK's session-info `message` event (see
  #   whatsapp-embedded-step.tsx) — needed here only to subscribe this
  #   app to the WABA's webhooks (#subscribe_app!); the caller still
  #   separately submits it as Channel::Whatsapp#business_account_id on
  #   the normal POST /api/inboxes call.
  def initialize(code:, phone_number_id:, business_account_id:)
    @code = code
    @phone_number_id = phone_number_id
    @business_account_id = business_account_id
  end

  # @return [Hash] { access_token:, display_phone_number:, verified_name: }
  def perform
    raise SignupError, "INFOBIP_META_APP_ID/INFOBIP_META_APP_SECRET not configured" if app_id.blank? || app_secret.blank?

    token = exchange_code_for_token!
    phone_info = fetch_phone_number_info!(token)
    subscribe_app!(token)

    {
      access_token: token,
      display_phone_number: phone_info["display_phone_number"],
      verified_name: phone_info["verified_name"],
    }
  end

  private

  attr_reader :code, :phone_number_id, :business_account_id

  def app_id
    ENV["INFOBIP_META_APP_ID"]
  end

  def app_secret
    ENV["INFOBIP_META_APP_SECRET"]
  end

  def exchange_code_for_token!
    response = connection.get("/oauth/access_token") do |req|
      req.params["client_id"] = app_id
      req.params["client_secret"] = app_secret
      req.params["code"] = code
    end
    raise SignupError, error_message(response) unless response.success?

    response.body["access_token"]
  end

  def fetch_phone_number_info!(token)
    response = connection.get("/#{phone_number_id}") do |req|
      req.params["fields"] = "display_phone_number,verified_name"
      req.headers["Authorization"] = "Bearer #{token}"
    end
    raise SignupError, error_message(response) unless response.success?

    response.body
  end

  # Meta's documented last Embedded Signup step (WhatsApp Business
  # Platform "Get Started" guide): subscribing THIS app to the WABA's
  # webhook events. Without this call, Meta never sends inbound-message/
  # status webhooks for the number to POST /api/webhooks/whatsapp — the
  # gap this codebase's own README flagged as still open ("Registering
  # webhook subscriptions with Meta... deliberately not automatic model
  # callbacks", Phase 2 section). Embedded Signup is the one path where
  # doing it automatically is safe/expected (Chatwoot's own Embedded
  # Signup integration does the same subscribe_apps call at this exact
  # point) — unlike the manual Cloud API provider step, there's no
  # "placeholder credentials, might not be real yet" concern once we've
  # already successfully exchanged a real System User token above.
  # Deliberately non-fatal: a failed subscribe shouldn't block the
  # channel from being created (the agent can re-trigger it, or an admin
  # can do it by hand in Meta's dashboard) since #perform's real job is
  # the token exchange.
  def subscribe_app!(token)
    response = connection.post("/#{business_account_id}/subscribed_apps") do |req|
      req.headers["Authorization"] = "Bearer #{token}"
    end
    Rails.logger.warn("[MetaEmbeddedSignupService] subscribed_apps failed for WABA #{business_account_id}: #{error_message(response)}") unless response.success?
  rescue Faraday::Error => e
    Rails.logger.warn("[MetaEmbeddedSignupService] subscribed_apps request errored for WABA #{business_account_id}: #{e.message}")
  end

  def error_message(response)
    response.body.is_a?(Hash) ? (response.body.dig("error", "message") || "Meta API error") : "Meta API error (#{response.status})"
  end

  def connection
    Faraday.new(url: GRAPH_API_BASE) do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end
end
