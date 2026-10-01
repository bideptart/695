# Dedicated Facebook Page (Messenger) webhook receiver — split out of
# the old shared Api::WebhooksController#facebook_verify/#facebook_receive
# per request, to mirror Floatchat-web-app's own per-channel webhook
# controller layout (e.g. Webhooks::InstagramController). Real Chatwoot
# doesn't actually have a literal FacebookController of its own --
# Facebook Messenger there is handled by the `facebook-messenger` gem's
# mounted Rack server (`mount Facebook::Messenger::Server, at: 'bot'`,
# config/initializers/facebook_messenger.rb) -- but inbox-api
# deliberately isn't on that gem (plan §2, and see Channel::FacebookPage's
# header comment), so a plain controller playing the same role its
# Webhooks::InstagramController plays for the other Meta DM channel is
# the equivalent here, not a gem-mounted server.
#
# Deliberately NOT under ApplicationController's default-api
# bearer-token auth — this is called by Meta, not an authenticated
# UCASS user. Authenticates itself against the shared Meta App verify
# token (GET) / just processes whatever Meta posts (POST) -- Meta itself
# doesn't sign webhook deliveries with anything inbox-api currently
# verifies (see MetaWebhookVerification's header comment for the single
# shared META_WEBHOOK_VERIFY_TOKEN this and the other Meta channels
# use).
#
# Backgrounding webhook processing (Sidekiq wiring) — #receive now just
# enqueues Webhooks::MessengerEventsJob per messaging[] entry instead of
# processing inline; the actual channel/inbox resolution + message
# creation lives entirely in that job (and the
# InboundWebhookHelpers/MessengerWebhookProcessing concerns it includes)
# now, so this controller no longer needs either included here.
class Api::FacebookWebhookController < ActionController::API
  include MetaWebhookVerification

  # GET /api/webhooks/facebook — Meta's one-time subscribe handshake.
  def verify
    verify_meta_webhook!
  end

  # POST /api/webhooks/facebook — Messenger payload shape:
  # entry[].messaging[] = { sender: {id}, recipient: {id}, message: {mid, text} }
  #
  # `event.to_unsafe_h` — each `messaging[]` entry arrives as an
  # ActionController::Parameters (Rails wraps nested Hash/Array-of-Hash
  # request params automatically), and Sidekiq job arguments must be
  # plain JSON-safe values; Webhooks::MessengerEventsJob re-symbolizes
  # this Hash on arrival (see that job's header comment for why).
  def receive
    Array(params[:entry]).each do |entry|
      Array(entry[:messaging]).each do |event|
        Webhooks::MessengerEventsJob.perform_later(event.to_unsafe_h, channel_class_name: "Channel::FacebookPage",
                                                                        lookup_column: :page_id)
      end
    end
    head :ok
  end
end
