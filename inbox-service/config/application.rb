require_relative "boot"

require "rails"
require "active_model/railtie"
require "active_job/railtie"
require "active_record/railtie"
require "action_controller/railtie"
require "active_storage/engine"
# Still no action_view/action_mailer/action_cable railties — no HTML
# views, no outbound mail, and realtime stays NATS -> socket-api (plan
# §5), not Rails ActionCable. ActiveStorage IS now in (message
# attachments, plan's "exact functionality" pass) — it works standalone
# in an api_only app for storing/associating files; what it does NOT get
# for free here is its own file-serving controllers (`rails_blob_url` and
# friends expect a full Rails::Base controller stack with view rendering,
# which api_only deliberately doesn't load) — see
# `Api::AttachmentsController#download` for the explicit send_data route
# used instead.

Bundler.require(*Rails.groups)

module InboxApi
  class Application < Rails::Application
    config.load_defaults 7.1
    config.api_only = true

    # Every table is scoped by company_uuid/user_uuid, not Rails' usual
    # per-request current_user from a local User model — see plan §3a.
    config.autoload_paths << Rails.root.join("app/services")

    # ActiveRecord Encryption (plan §6a Tier 2 — per-tenant channel
    # secrets: Channel::Email's imap/smtp passwords, Channel::Whatsapp's
    # access_token, Channel::FacebookPage's page/user_access_token,
    # Channel::Instagram's access_token, Channel::Telegram's bot_token).
    # inbox-api gets its own independent keys rather than sharing
    # default-api's CRYPTO_SECRET (plan §9 — smaller blast radius,
    # accepted trade-off of one more secret to provision). Unlike
    # Chatwoot's own `Chatwoot.encryption_configured?` guard, these
    # `encrypts` declarations are unconditional here — a blank key in a
    # real environment should raise loudly (ActiveRecord::Encryption's
    # own Configuration error) rather than silently falling back to
    # plaintext, which is exactly the Chatwoot behavior plan §6a flags as
    # a footgun, not a standard to copy.
    config.active_record.encryption.primary_key = ENV["ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY"]
    config.active_record.encryption.deterministic_key = ENV["ACTIVE_RECORD_ENCRYPTION_DETERMINISTIC_KEY"]
    config.active_record.encryption.key_derivation_salt = ENV["ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT"]

    # Background jobs (see the `sidekiq` gem's Gemfile comment and
    # app/jobs/*) — Sidekiq itself is configured in
    # config/initializers/sidekiq.rb; this is the ActiveJob-level switch
    # that makes `perform_later` actually enqueue to it instead of
    # Rails' default in-process `:async` adapter, which doesn't survive
    # a process restart and gives no real retry/backoff — not something
    # to build outbound-send reliability on.
    config.active_job.queue_adapter = :sidekiq
  end
end
