# Ported from Floatchat-web-app's app/models/broadcasting/cascade_recipient.rb.
# `account_id` -> `company_uuid`.
module Broadcasting
  class CascadeRecipient < ApplicationRecord
    self.table_name = "bc_cascade_recipients"

    belongs_to :campaign, class_name: "Broadcasting::CascadeCampaign"
    has_many :attempts, class_name: "Broadcasting::CascadeAttempt", foreign_key: :recipient_id, dependent: :destroy

    enum status: {
      queued: "queued", in_progress: "in_progress",
      delivered: "delivered", exhausted: "exhausted", cancelled: "cancelled"
    }, _prefix: :status

    validates :company_uuid, presence: true
  end
end
