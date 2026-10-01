# Shared by every Meta-platform webhook receiver (WhatsApp Cloud API,
# Facebook Messenger, Instagram DMs) for the one-time GET handshake Meta
# performs when a webhook URL is registered in the App dashboard: it
# calls back with hub.mode=subscribe/hub.verify_token/hub.challenge, and
# expects the challenge echoed back verbatim if the token matches.
#
# Mirrors real Chatwoot's own MetaTokenVerifyConcern (app/controllers/
# concerns/meta_token_verify_concern.rb) — unlike that version, every
# Meta channel here currently shares one META_WEBHOOK_VERIFY_TOKEN
# (see .env.example) rather than Chatwoot's separate FB_VERIFY_TOKEN/
# IG_VERIFY_TOKEN/INSTAGRAM_VERIFY_TOKEN, since none of those are wired
# up to GlobalConfigService in this build. Split this into a per-channel
# token the same way if that's ever actually needed.
module MetaWebhookVerification
  private

  def verify_meta_webhook!
    if params["hub.mode"] == "subscribe" && params["hub.verify_token"] == ENV.fetch("META_WEBHOOK_VERIFY_TOKEN", nil)
      render plain: params["hub.challenge"]
    else
      head :forbidden
    end
  end
end
