# Dedicated Instagram DM webhook receiver — split out of the old shared
# Api::WebhooksController#instagram_verify/#instagram_receive to match
# Api::FacebookWebhookController's own split (see that file's header
# comment for the full rationale: mirrors Floatchat-web-app's per-channel
# webhook controller layout, e.g. Webhooks::InstagramController, even
# though real Chatwoot's Instagram handling isn't a standalone
# controller there either — this repo treats both Meta DM channels the
# same way for consistency).
#
# Deliberately NOT under ApplicationController's default-api
# bearer-token auth — this is called by Meta, not an authenticated
# UCASS user. Authenticates itself against the shared Meta App verify
# token (GET) / just processes whatever Meta posts (POST) — same shared
# META_WEBHOOK_VERIFY_TOKEN as every other Meta channel (see
# MetaWebhookVerification's header comment).
#
# Backgrounding webhook processing (Sidekiq wiring) — #receive just
# enqueues Webhooks::MessengerEventsJob per messaging[] entry instead of
# processing inline; the actual channel/inbox resolution + message
# creation lives entirely in that job (and the
# InboundWebhookHelpers/MessengerWebhookProcessing concerns it includes)
# now, so this controller doesn't need either included here — same shape
# as Api::FacebookWebhookController.
class Api::InstagramWebhookController < ActionController::API
  include MetaWebhookVerification

  # GET /api/webhooks/instagram — Meta's one-time subscribe handshake.
  def verify
    verify_meta_webhook!
  end

  # POST /api/webhooks/instagram — same envelope shape Meta uses for
  # Messenger, scoped to the connected Instagram account id:
  # entry[].messaging[] = { sender: {id}, recipient: {id}, message: {mid, text} }
  def receive
    Array(params[:entry]).each do |entry|
      Array(entry[:messaging]).each do |event|
        Webhooks::MessengerEventsJob.perform_later(event.to_unsafe_h, channel_class_name: "Channel::Instagram",
                                                                        lookup_column: :instagram_id)
      end
    end
    head :ok
  end
end
