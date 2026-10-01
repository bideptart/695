# Facebook Page connect — "login with Facebook, get pages + tokens" half
# of the new Channels wizard's Facebook step (mcm-repos/frontend's
# pages/channels/inboxes/facebook-step.tsx). Matches this repo's
# established "real code calling real Meta endpoints, but only works
# once real META_APP_ID/META_APP_SECRET replace the blank .env
# placeholders" pattern from Phase 2 / MetaEmbeddedSignupService (see
# that file's header comment) — nothing here has been exercised against
# a real Meta app yet.
#
# Uses its OWN app id/secret (META_APP_ID/META_APP_SECRET), NOT
# INFOBIP_META_APP_ID/INFOBIP_META_APP_SECRET (2026-09-23 fix — this
# file used to read those by mistake). INFOBIP_META_APP_ID is paired
# with INFOBIP_META_CONFIG_ID and belongs to the WhatsApp Embedded
# Signup app (MetaEmbeddedSignupService) — a config_id only exists for
# that flow. That app was never configured with a Facebook Login for
# Business use case, so requesting FACEBOOK_LOGIN_SCOPE's Page/
# Instagram permissions against it failed with Meta's "It looks like
# this app isn't available — This app needs at least one supported
# permission" error even though the app id/secret themselves were
# valid. Point META_APP_ID/META_APP_SECRET at a Meta App that has that
# use case configured (see .env's header comment for this block).
#
# Mirrors Floatchat-web-app's own real implementation
# (Api::V1::Accounts::CallbacksController#facebook_pages, which uses the
# Koala gem) rather than reinventing the shape: given a short-lived user
# access token (from the Facebook JS SDK's FB.login() in the browser —
# see facebook-sdk.ts on the frontend), this
#   1. exchanges it for a long-lived token (`GET /oauth/access_token`,
#      grant_type=fb_exchange_token — same Graph endpoint
#      MetaEmbeddedSignupService uses for its own, differently-shaped
#      code exchange),
#   2. lists every Facebook Page the user administers via
#      `GET /me/accounts`, each with its own page-scoped access token
#      (a page access token, not the user token — that's what actually
#      lets `POST /api/inboxes` create a working Channel::FacebookPage),
#   3. flags pages already connected as an inbox for this company, so
#      the frontend can grey those out the way Chatwoot's own page
#      picker does (`mark_already_existing_facebook_pages`).
#
# Deliberately does NOT create the Channel::FacebookPage/Inbox itself —
# same split as MetaEmbeddedSignupService: this is a pure lookup the
# frontend calls once, then feeds the agent's chosen page's `id`/
# `access_token` (plus this call's own `user_access_token`) into the
# normal `POST /api/inboxes` call as `channel_attributes`
# (channel_type: "Channel::FacebookPage" — see
# lib/channels/channel-type-mapping.ts#buildChannelAttributes on the
# frontend, which already sends exactly these three fields).
class FacebookPagesLookupService
  GRAPH_API_BASE = "https://graph.facebook.com/v22.0".freeze

  # Meta caps a single /me/accounts page at 100 — deliberately not
  # following `paging.next` beyond that (same "first cut, documented
  # limitation" call as MetaEmbeddedSignupService not paginating
  # anything): an agent managing over 100 Facebook Pages on one account
  # is far outside what this wizard step needs to handle to be useful
  # today.
  PAGE_LIMIT = 100

  class LookupError < StandardError; end

  # @param short_lived_token [String] FB.login()'s authResponse.accessToken.
  # @param company_uuid [String] Current.company_uuid — scopes the
  #   "already connected" check to this company's own
  #   Channel::FacebookPage rows, not every company's.
  def initialize(short_lived_token:, company_uuid:)
    @short_lived_token = short_lived_token
    @company_uuid = company_uuid
  end

  # @return [Hash] { user_access_token:, page_details: [{id:, name:,
  #   access_token:, category:, exists:}, ...] }
  def perform
    raise LookupError, "META_APP_ID/META_APP_SECRET not configured" if app_id.blank? || app_secret.blank?
    raise LookupError, "short-lived Facebook access token is required" if short_lived_token.blank?

    long_lived_token = exchange_for_long_lived_token!
    pages = fetch_pages!(long_lived_token)

    { user_access_token: long_lived_token, page_details: annotate_existing(pages) }
  end

  private

  attr_reader :short_lived_token, :company_uuid

  def app_id
    ENV["META_APP_ID"]
  end

  def app_secret
    ENV["META_APP_SECRET"]
  end

  def exchange_for_long_lived_token!
    response = connection.get("/oauth/access_token") do |req|
      req.params["grant_type"] = "fb_exchange_token"
      req.params["client_id"] = app_id
      req.params["client_secret"] = app_secret
      req.params["fb_exchange_token"] = short_lived_token
    end
    raise LookupError, error_message(response) unless response.success?

    token = response.body.is_a?(Hash) ? response.body["access_token"] : nil
    raise LookupError, "Meta did not return a long-lived access token" if token.blank?

    token
  end

  def fetch_pages!(token)
    response = connection.get("/me/accounts") do |req|
      req.params["access_token"] = token
      req.params["fields"] = "id,name,access_token,category"
      req.params["limit"] = PAGE_LIMIT
    end
    raise LookupError, error_message(response) unless response.success?

    (response.body.is_a?(Hash) ? response.body["data"] : nil) || []
  end

  def annotate_existing(pages)
    existing_page_ids = Channel::FacebookPage.where(company_uuid: company_uuid).pluck(:page_id).to_set

    pages.map do |page|
      {
        id: page["id"],
        name: page["name"],
        access_token: page["access_token"],
        category: page["category"],
        exists: existing_page_ids.include?(page["id"]),
      }
    end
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
