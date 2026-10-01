# Phase 8 — Telegram integration. Matches this repo's established "real
# code calling real Telegram endpoints, but only does anything once a
# real bot_token from @BotFather is entered" pattern (see
# MetaEmbeddedSignupService's header comment for the WhatsApp
# equivalent). Runs at Channel::Telegram creation time
# (Api::InboxesController#create_channel!), before the row is ever saved:
#
#   1. `GET /getMe` — verifies the bot token is real and live, and reads
#      back the bot's own @username, so a copy-pasted typo fails loudly
#      right here instead of silently creating a channel that will never
#      receive a message. The returned username also becomes
#      Channel::Telegram#bot_name (previously an unused column — see
#      that model's header comment on why the old auto-`getMe` was
#      dropped; this service is where it now lives) and, when the agent
#      didn't type an inbox name (telegram-step.tsx has no Inbox Name
#      field — see its header comment), the inbox's own display name.
#   2. `POST /setWebhook` (#register_webhook!) — registers this app's
#      inbound endpoint (POST /api/webhooks/telegram/:bot_token,
#      Api::WebhooksController#telegram) with Telegram. Unlike Meta's
#      dashboard-configured webhook URL (one URL for every WhatsApp
#      number/Page/IG account on this deployment), Telegram has no
#      per-app webhook concept — every bot token needs its own
#      `setWebhook` call, which is why this runs per-channel here rather
#      than once via .env, and why webhooks/telegram/:bot_token is in
#      the URL at all (Telegram has no signature/verify-token concept
#      like Meta's `hub.verify_token` to check requests against instead).
#
# Deliberately does NOT create the Channel::Telegram row itself, same
# division of responsibility as MetaEmbeddedSignupService: this is a
# pure "talk to the provider" helper Api::InboxesController#create_channel!
# calls first, then feeds the resulting bot_name into the normal
# Channel::Telegram.create!.
class TelegramChannelSetupService
  TELEGRAM_API_BASE = "https://api.telegram.org".freeze

  class SetupError < StandardError; end

  # @param bot_token [String] the token from @BotFather, exactly as
  #   entered in telegram-step.tsx's "Bot Token" field.
  def initialize(bot_token:)
    @bot_token = bot_token
  end

  # @return [String, nil] the bot's Telegram @username (getMe's
  #   `result.username`), or nil if Telegram didn't return one.
  # @raise [SetupError] if the token is invalid/revoked, or Telegram
  #   can't be reached at all.
  def perform
    bot_username = fetch_bot_username!
    register_webhook!
    bot_username
  end

  private

  attr_reader :bot_token

  def fetch_bot_username!
    response = connection.get("getMe")
    body = response.body
    raise SetupError, error_message(body, "Telegram rejected this bot token.") unless response.success? && body.is_a?(Hash) && body["ok"]

    body.dig("result", "username")
  rescue Faraday::Error => e
    raise SetupError, "Couldn't reach Telegram to verify this bot token: #{e.message}"
  end

  # Deliberately non-fatal, same reasoning as
  # MetaEmbeddedSignupService#subscribe_app!: a channel with a verified,
  # live bot token should still be created even if webhook registration
  # hiccups (network blip, Telegram outage) — it can be retried by hand
  # (POST https://api.telegram.org/bot<token>/setWebhook?url=...) without
  # losing the channel itself.
  def register_webhook!
    webhook_url = Rails.application.routes.url_helpers.api_webhooks_telegram_url(
      bot_token: bot_token,
      host: ENV.fetch("FRONTEND_URL", "http://localhost:3002"),
    )
    response = connection.post("setWebhook") do |req|
      req.body = { url: webhook_url }
    end
    body = response.body
    unless response.success? && body.is_a?(Hash) && body["ok"]
      Rails.logger.warn("[TelegramChannelSetupService] setWebhook failed: #{error_message(body, response.status)}")
    end
  rescue Faraday::Error => e
    Rails.logger.warn("[TelegramChannelSetupService] setWebhook request errored: #{e.message}")
  end

  def error_message(body, fallback)
    body.is_a?(Hash) && body["description"].present? ? body["description"] : fallback.to_s
  end

  def connection
    # Trailing slash matters: Faraday/URI merges an absolute request path
    # (one starting with "/") by replacing the base URL's entire path, so
    # a base URL without a trailing slash plus a leading-slash request
    # path (e.g. get("/getMe")) silently drops "/bot<token>" and hits
    # api.telegram.org/getMe directly, which 404s. Base ends in "/" and
    # request paths below are relative (no leading slash) so they append.
    Faraday.new(url: "#{TELEGRAM_API_BASE}/bot#{bot_token}/") do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end
end
