# Instagram Business Login — "login with Instagram, exchange the
# authorization code, get the connected professional account's profile
# + a long-lived access token" half of the new Channels wizard's
# Instagram step (mcm-repos/frontend's pages/channels/inboxes/
# instagram-step.tsx). instagram-channel-build-plan.md, Phase 2.
#
# NOT the same shape as FacebookPagesLookupService, on purpose: Facebook
# Login is a client-side JS SDK popup that hands the frontend a user
# access token directly, so that service only ever needs to *exchange*
# a token it's given. Instagram messaging has its own, separate OAuth
# product ("Instagram API with Instagram Login" / "Business Login for
# Instagram") that is a server-side authorization-code redirect flow —
# confirmed against Meta's current docs and Chatwoot's own real
# Instagram App Review setup (developers.chatwoot.com/self-hosted/
# instagram-app-review) while researching instagram-channel-build-plan.md
# — so the frontend can only hand this service an authorization `code`
# (from the redirect_uri Instagram sends the browser back to), and this
# does the whole three-call server-side exchange:
#
#   1. `POST https://api.instagram.com/oauth/access_token` (form-encoded,
#      grant_type=authorization_code) — code -> short-lived token.
#   2. `GET https://graph.instagram.com/access_token`
#      (grant_type=ig_exchange_token) — short-lived -> long-lived (60
#      day) token. Note: no /v22.0/ version segment on this or the /me
#      call below — Meta's own docs/examples show these two Instagram-
#      Login-specific endpoints unversioned, unlike the messaging Send
#      API calls in InstagramMessengerService/MetaSenderProfileLookupService
#      which DO carry a version (those are the general Graph API, these
#      two are Instagram-Login-flow-specific).
#   3. `GET https://graph.instagram.com/me` — long-lived token -> the
#      connected account's id/username/name/profile picture, so the
#      wizard step can show the user what they just connected before
#      they hit Continue.
#
# BUG FIX (2026-09-15, found live: webhook delivered recipient.id that
# never matched any stored Channel::Instagram#instagram_id): `/me`
# returns TWO different id fields, and this used to store the wrong
# one. `id` is an app-scoped Instagram-scoped ID, specific to the
# app/token pair that made the request — NOT what Meta puts in webhook
# payloads. `user_id` is the account's actual platform-wide Instagram
# Business Account ID, and IS what `entry[].id`/`messaging[].recipient.id`
# carries on every inbound webhook. Confirmed against Floatchat-web-app's
# own Instagram::CallbacksController#find_or_create_inbox, which
# explicitly requests `user_id` as an extra field and stores
# `user_details['user_id']` as `instagram_id` — never `id`. Now matched
# here: `fetch_profile!` requests `user_id` too, and `perform` uses
# `profile[:user_id]` for both the returned `instagram_id:` and the
# `exists:` lookup.
#
# Deliberately does NOT create the Channel::Instagram/Inbox itself —
# same split as FacebookPagesLookupService/MetaEmbeddedSignupService:
# this is a pure exchange the frontend calls once, then feeds the
# resulting `instagram_id`/`access_token` into the normal
# `POST /api/inboxes` call as `channel_attributes` — the existing
# `buildChannelAttributes('instagram', ...)` on the frontend already
# sends exactly these two fields, so no inbox-creation code needed here.
#
# Uses INSTAGRAM_APP_ID/INSTAGRAM_APP_SECRET, NOT META_APP_ID/
# META_APP_SECRET — Meta's App Dashboard shows a distinct Instagram App
# ID/Secret under the Instagram product's own "API setup with Instagram
# business login" page, separate numbers from the main Facebook App ID/
# Secret `facebook_pages_controller`/`FacebookPagesLookupService` use.
#
# Not yet exercised against a real Instagram professional account (same
# "real code, real endpoints, untested without real credentials" caveat
# as everything else in this scaffold, plan §8/§9) — the user confirmed
# the Meta App already has the Instagram Login product + a tester
# account set up, so this should be directly testable once
# INSTAGRAM_APP_ID/INSTAGRAM_APP_SECRET are filled in.
class InstagramLoginService
  SHORT_LIVED_TOKEN_HOST = "https://api.instagram.com".freeze
  GRAPH_HOST = "https://graph.instagram.com".freeze

  class LoginError < StandardError; end

  # @param code [String] the `code` query param Instagram's redirect
  #   sent back to the frontend's own redirect_uri.
  # @param redirect_uri [String] must exactly match the redirect_uri the
  #   frontend used to build the authorization URL (Instagram's token
  #   exchange validates this) — see instagram-oauth.ts on the frontend.
  # @param company_uuid [String] Current.company_uuid — scopes the
  #   "already connected" check to this company's own Channel::Instagram
  #   rows, not every company's.
  def initialize(code:, redirect_uri:, company_uuid:)
    @code = code
    @redirect_uri = redirect_uri
    @company_uuid = company_uuid
  end

  # @return [Hash] { instagram_id:, username:, name:, profile_picture_url:,
  #   access_token:, expires_in:, exists: }
  def perform
    raise LoginError, "INSTAGRAM_APP_ID/INSTAGRAM_APP_SECRET not configured" if app_id.blank? || app_secret.blank?
    raise LoginError, "authorization code is required" if code.blank?

    short_lived_token = exchange_code_for_short_lived_token!
    long_lived = exchange_for_long_lived_token!(short_lived_token)
    profile = fetch_profile!(long_lived[:access_token])

    ig_user_id = profile[:user_id].presence&.to_s

    {
      instagram_id: ig_user_id,
      username: profile[:username],
      name: profile[:name],
      profile_picture_url: profile[:profile_picture_url],
      access_token: long_lived[:access_token],
      expires_in: long_lived[:expires_in],
      exists: ig_user_id.present? && Channel::Instagram.where(company_uuid: company_uuid).exists?(instagram_id: ig_user_id),
    }
  end

  private

  attr_reader :code, :redirect_uri, :company_uuid

  def app_id
    ENV["INSTAGRAM_APP_ID"]
  end

  def app_secret
    ENV["INSTAGRAM_APP_SECRET"]
  end

  def exchange_code_for_short_lived_token!
    response = short_lived_connection.post("/oauth/access_token") do |req|
      req.headers["Content-Type"] = "application/x-www-form-urlencoded"
      req.body = URI.encode_www_form(
        client_id: app_id,
        client_secret: app_secret,
        grant_type: "authorization_code",
        redirect_uri: redirect_uri,
        code: code,
      )
    end
    raise LoginError, error_message(response) unless response.success?

    token = response.body.is_a?(Hash) ? response.body["access_token"] : nil
    raise LoginError, "Instagram did not return a short-lived access token" if token.blank?

    token
  end

  def exchange_for_long_lived_token!(short_lived_token)
    response = graph_connection.get("/access_token") do |req|
      req.params["grant_type"] = "ig_exchange_token"
      req.params["client_secret"] = app_secret
      req.params["access_token"] = short_lived_token
    end
    raise LoginError, error_message(response) unless response.success?

    token = response.body.is_a?(Hash) ? response.body["access_token"] : nil
    raise LoginError, "Instagram did not return a long-lived access token" if token.blank?

    { access_token: token, expires_in: response.body["expires_in"] }
  end

  def fetch_profile!(access_token)
    response = graph_connection.get("/me") do |req|
      # `user_id` (the platform-wide Instagram Business Account ID that
      # webhook payloads use) alongside `id` (the app-scoped id, kept
      # here only in case a future caller needs it — not used as
      # instagram_id, see the header comment's 2026-09-15 bug fix note).
      req.params["fields"] = "id,user_id,username,name,profile_picture_url"
      req.params["access_token"] = access_token
    end
    raise LoginError, error_message(response) unless response.success?
    return {} unless response.body.is_a?(Hash)

    response.body.symbolize_keys
  end

  def error_message(response)
    return "Instagram API error (#{response.status})" unless response.body.is_a?(Hash)

    response.body.dig("error", "message") || response.body["error_message"] || response.body["error_description"] || "Instagram API error"
  end

  def short_lived_connection
    Faraday.new(url: SHORT_LIVED_TOKEN_HOST) do |f|
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end

  def graph_connection
    Faraday.new(url: GRAPH_HOST) do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end
end
