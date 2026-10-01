# One destination inside a Broadcasting::SmsCampaign. Populated when send
# runs (SMPP pass); until then delivery views may be empty for newly created
# rows.
module Broadcasting
  class SmsRecipient < ApplicationRecord
    self.table_name = "sms_recipients"

    STATUSES = %w[
      pending queued sending sent delivered failed blocked unsubscribed
    ].freeze

    belongs_to :sms_campaign, class_name: "Broadcasting::SmsCampaign"

    validates :company_uuid, presence: true
    validates :phone, presence: true
    validates :status, inclusion: { in: STATUSES }

    def as_api_json
      as_json
    end
  end
end
