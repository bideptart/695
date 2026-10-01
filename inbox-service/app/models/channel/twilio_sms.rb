# Trimmed from Floatchat-web-app's app/models/channel/twilio_sms.rb.
# `account_id` -> `company_uuid`. One model doubles as Twilio SMS and
# Twilio WhatsApp (`medium`), matching Chatwoot's real table. Kept: the
# `messaging_service_sid`/`phone_number` XOR validation, optional
# `api_key_sid`/`api_key_secret` for Twilio API Key auth instead of raw
# Account SID/Auth Token. Dropped (scope decision — heavy infra, not core
# Channel/Inbox/Conversation/Message behavior): GSM-7/UCS-2 segment
# billing counting, Content Template (WhatsApp HSM) sync/management,
# CSAT template stuff, and the 10DLC webhook-signature-verification
# sub-system — the *regular* messaging webhook still gets signature
# verification (`TwilioSmsService.verify_signature?`), since that's core
# webhook security, not billing/compliance.
class Channel::TwilioSms < ApplicationRecord
  self.table_name = "channel_twilio_sms"

  encrypts :auth_token
  encrypts :api_key_secret

  MEDIUMS = { sms: "sms", whatsapp: "whatsapp" }.freeze
  enum medium: MEDIUMS

  has_one :inbox, as: :channel, dependent: :destroy_async
  has_many :twilio_whatsapp_templates,
           class_name: "Broadcasting::TwilioWhatsappTemplate",
           foreign_key: :channel_twilio_sms_id,
           dependent: :destroy_async,
           inverse_of: :channel_twilio_sms

  validates :company_uuid, presence: true
  validates :account_sid, presence: true
  validates :medium, presence: true
  validates :messaging_service_sid, uniqueness: true, allow_blank: true
  validates :phone_number, uniqueness: true, allow_blank: true
  validate :exactly_one_of_messaging_service_sid_or_phone_number
  validate :api_key_secret_present_when_api_key_sid_set

  def name
    medium == "whatsapp" ? "Twilio Whatsapp" : "Twilio SMS"
  end

  def deliver_message!(message)
    TwilioSmsService.new(channel: self).send_text!(message)
  end

  # Stamp before/regardless of Twilio Content API success so failed
  # channels do not keep winning the TemplatesSyncSchedulerJob stale-order.
  def mark_content_templates_updated!
    # rubocop:disable Rails/SkipsModelValidations
    update_column(:content_templates_last_updated, Time.current)
    # rubocop:enable Rails/SkipsModelValidations
  end

  private

  def exactly_one_of_messaging_service_sid_or_phone_number
    return if messaging_service_sid.present? ^ phone_number.present?

    errors.add(:base, "exactly one of messaging_service_sid or phone_number must be set")
  end


  def api_key_secret_present_when_api_key_sid_set
    return if api_key_sid.blank? || api_key_secret.present?

    errors.add(:api_key_secret, "must be present when api_key_sid is set")
  end
end
