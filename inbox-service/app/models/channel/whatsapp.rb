# Trimmed from Floatchat-web-app's app/models/channel/whatsapp.rb.
# `account_id` -> `company_uuid`. Kept: the Cloud API provider fields,
# uniqueness validations, `has_one :inbox`. Dropped (plan §8 — Phase 2 is
# a code scaffold with placeholder credentials, not a live integration
# yet): Lago billing usage tracking (UCASS-irrelevant), and the
# `Whatsapp::WebhookSetupService`/`WebhookTeardownService` calls
# Chatwoot makes to Meta's Graph API on create/destroy — registering/
# tearing down webhook subscriptions with real Meta credentials is a
# follow-up once this scaffold is wired to default-api's actual
# metaConfig.ts values (plan §9).
#
# Phase 7, task #3 — 360dialog provider support added back (the
# "360dialog isn't relevant here" note above was true when this was
# Cloud-API-only; see `provider`/`provider_service` below). Inbound
# webhook parsing (Api::WebhooksController#whatsapp_receive) still
# assumes a Cloud-API-shaped payload for both providers — see that
# method's header comment for the documented gap on 360dialog's
# classic (non-Cloud-API-compatible) webhook shape.
class Channel::Whatsapp < ApplicationRecord
  self.table_name = "channel_whatsapp"

  PROVIDERS = %w[whatsapp_cloud whatsapp_360dialog].freeze

  # Phase 7, task #1 — Reauthorizable (see its header comment for the
  # scoped-down-from-Chatwoot writeup): counts consecutive access_token
  # auth failures and flips reauthorization_required once
  # authorization_error_threshold is hit.
  include Reauthorizable

  encrypts :access_token
  # Phase 7, task #3 — 360dialog's D360-API-KEY, Tier 2 (plan §6a).
  encrypts :d360_api_key

  has_one :inbox, as: :channel, dependent: :destroy_async
  # Explicit foreign_key: Rails' default has_many FK inference for a
  # namespaced class like Channel::Whatsapp is unreliable to assume
  # without a real boot to confirm against — spelled out to match
  # exactly what the migration/Broadcasting::WhatsappMessageTemplate model actually
  # use (`channel_whatsapp_id`).
  has_many :whatsapp_message_templates,
           class_name: "Broadcasting::WhatsappMessageTemplate",
           foreign_key: :channel_whatsapp_id,
           dependent: :destroy_async,
           inverse_of: :channel_whatsapp

  before_validation :ensure_webhook_verify_token, on: :create

  validates :company_uuid, presence: true
  validates :phone_number, presence: true, uniqueness: true
  validates :phone_number_id, presence: true, uniqueness: true
  validates :business_account_id, presence: true
  validates :provider, inclusion: { in: PROVIDERS }

  def name
    "Whatsapp"
  end

  # Phase 7, task #3 — resolves which outbound service handles this
  # channel's sends. Both services share the same public interface
  # (`send_text!(message)`, `media_url(media_id)`) — see
  # Whatsapp360DialogService's header comment.
  def provider_service
    provider == "whatsapp_360dialog" ? Whatsapp360DialogService : WhatsappCloudApiService
  end

  def deliver_message!(message)
    provider_service.new(channel: self).send_text!(message)
  end

  # Stamp before/regardless of Meta Graph success so failed channels do
  # not keep winning the TemplatesSyncSchedulerJob stale-order forever.
  def mark_message_templates_updated!
    # rubocop:disable Rails/SkipsModelValidations
    update_column(:message_templates_last_updated, Time.current)
    # rubocop:enable Rails/SkipsModelValidations
  end

  private

  def ensure_webhook_verify_token
    self.webhook_verify_token ||= SecureRandom.hex(16)
  end
end

