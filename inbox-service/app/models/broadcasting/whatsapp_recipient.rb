# Ported from Floatchat-web-app's app/models/broadcasting/whatsapp_recipient.rb.
# `account_id` -> `company_uuid`. The pending->sending claim is an atomic
# UPDATE (see Broadcasting::WhatsappBroadcastJob), so a crashed-and-restarted
# campaign can't message the same person twice.
module Broadcasting
  class WhatsappRecipient < ApplicationRecord
    self.table_name = "bc_whatsapp_recipients"

    belongs_to :whatsapp_message, class_name: "Broadcasting::WhatsappCampaign"

    enum :status, {
      pending: "pending", sending: "sending", sent: "sent",
      delivered: "delivered", read: "read", failed: "failed"
    }, prefix: true

    validates :number, presence: true

    NON_TERMINAL_STATUSES = %w[pending sending].freeze
  end
end
