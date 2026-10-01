# Meta Cloud WhatsApp message template for Channel::Whatsapp.
# Placed under Broadcasting:: next to Broadcasting::RcsTemplate (same
# product surface as Admin Settings > Templates > WhatsApp). Table stays
# whatsapp_message_templates — not renamed to bc_* (Meta Graph templates
# predate the bc_ broadcast naming; RCS was created as bc_ from day one).
module Broadcasting
  class WhatsappMessageTemplate < ApplicationRecord
    self.table_name = "whatsapp_message_templates"

    STATUSES = %w[draft pending approved rejected].freeze

    belongs_to :channel_whatsapp, class_name: "Channel::Whatsapp"

    validates :company_uuid, presence: true
    validates :name, presence: true
    validates :language, presence: true
    validates :category, presence: true
    validates :status, inclusion: { in: STATUSES }, allow_nil: true
    validates :name, uniqueness: { scope: %i[channel_whatsapp_id language], case_sensitive: false }
  end
end
