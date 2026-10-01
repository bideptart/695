# New model, no Floatchat-web-app equivalent by this exact name — ports
# Chatwoot's real `Channel::Sms` (generic/Bandwidth provider; Twilio SMS is
# handled by the separate `Channel::TwilioSms` below). `account_id` ->
# `company_uuid`. Kept: `provider_config` (jsonb) holding Bandwidth's
# `account_id`/`api_key`/`api_secret`/`application_id`, `provider`
# defaulting to `"default"` (Chatwoot's own default value, meaning
# Bandwidth). Dropped (scope decision — heavy infra, not core Channel/
# Inbox/Conversation/Message behavior): Lago billing usage tracking,
# A2P 10DLC brand/campaign registration (`Sms10dlc::*` — `Inbox` already
# carries `has_one :sms_10dlc_brand`/`has_one :sms_10dlc_campaign` per the
# feature inventory, but those tables/models aren't built here), and the
# SMPP gateway/bulk-SMS load-balancer. `BandwidthSmsService` is the
# outbound/delivery-status counterpart.
class Channel::Sms < ApplicationRecord
  self.table_name = "channel_sms"

  REQUIRED_PROVIDER_CONFIG_KEYS = %w[account_id api_key api_secret application_id].freeze

  has_one :inbox, as: :channel, dependent: :destroy_async

  validates :company_uuid, presence: true
  validates :phone_number, presence: true, uniqueness: true
  validates :provider, presence: true
  validate :provider_config_present

  def name
    "Sms"
  end

  def deliver_message!(message)
    BandwidthSmsService.new(channel: self).send_text!(message)
  end

  private

  def provider_config_present
    return if provider_config.is_a?(Hash) && REQUIRED_PROVIDER_CONFIG_KEYS.all? { |k| provider_config[k].present? }

    errors.add(:provider_config, "must include #{REQUIRED_PROVIDER_CONFIG_KEYS.join(', ')}")
  end
end
