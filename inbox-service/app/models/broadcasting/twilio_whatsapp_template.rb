# Twilio Content WhatsApp template for Channel::TwilioSms (medium: whatsapp).
# Placed under Broadcasting:: next to Broadcasting::RcsTemplate /
# Broadcasting::WhatsappMessageTemplate. Table stays twilio_whatsapp_templates.
module Broadcasting
  class TwilioWhatsappTemplate < ApplicationRecord
    self.table_name = "twilio_whatsapp_templates"

    STATUSES = %w[draft pending approved rejected].freeze

    belongs_to :channel_twilio_sms, class_name: "Channel::TwilioSms"

    validates :company_uuid, presence: true
    validates :name, presence: true
    validates :language, presence: true
    validates :category, presence: true
    validates :status, inclusion: { in: STATUSES }, allow_nil: true
    validates :name, uniqueness: { scope: %i[channel_twilio_sms_id language], case_sensitive: false }
  end
end
