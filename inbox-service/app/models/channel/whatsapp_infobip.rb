# Trimmed from Floatchat-web-app's app/models/channel/whatsapp_infobip.rb.
# `account_id` -> `company_uuid`. A dedicated Infobip WhatsApp integration,
# a separate model/table from `Channel::Whatsapp` (Meta Cloud API) rather
# than a third `provider` value on it (see migration comment). Kept: the
# sender lifecycle (`status`/`quality_rating`/`messaging_tier`/
# `rejection_reason`), `infobip_sender_id` auto-derived from
# `phone_number`'s digits on create. Dropped (scope decision — heavy
# infra, not core Channel/Inbox/Conversation/Message behavior): Lago
# billing usage tracking, template component-based param building/HSM
# sync — outbound is a plain text/media send for this pass, template
# management is a follow-up once this is a live integration.
class Channel::WhatsappInfobip < ApplicationRecord
  self.table_name = "channel_whatsapp_infobip"

  encrypts :infobip_api_key

  STATUSES = { active: "active", suspended: "suspended", pending_signup: "pending_signup" }.freeze
  enum status: STATUSES

  has_one :inbox, as: :channel, dependent: :destroy_async

  before_validation :derive_infobip_sender_id

  validates :company_uuid, presence: true
  validates :phone_number, presence: true, uniqueness: true
  validates :infobip_base_url, presence: true
  validates :infobip_api_key, presence: true

  def name
    "Whatsapp Infobip"
  end

  def deliver_message!(message)
    InfobipWhatsappService.new(channel: self).send_text!(message)
  end

  private

  # Chatwoot: Channel::WhatsappInfobip#infobip_sender_id — Infobip
  # addresses WhatsApp senders by bare digits, no leading `+`.
  def derive_infobip_sender_id
    return if phone_number.blank?

    self.infobip_sender_id = phone_number.gsub(/\D/, "")
  end
end
