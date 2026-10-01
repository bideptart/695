# DLT Sender ID (header) registered against a Principal Entity. Only
# `approved` rows may be chosen as the From on a DLT send.
module Broadcasting
  class SmsSenderId < ApplicationRecord
    include Broadcasting::Approvable

    self.table_name = "sms_sender_ids"

    OPERATORS = %w[Airtel BSNL JIO VI Videocon Tata].freeze

    belongs_to :dlt_entity, class_name: "Broadcasting::DltEntity", optional: true
    has_many :sms_templates, class_name: "Broadcasting::SmsTemplate", dependent: :nullify
    has_many :sms_campaigns, class_name: "Broadcasting::SmsCampaign", dependent: :nullify

    validates :company_uuid, presence: true
    validates :sender_id, presence: true, length: { maximum: 20 },
                          uniqueness: { scope: :company_uuid, case_sensitive: false }
    validates :operator, inclusion: { in: OPERATORS }, allow_blank: true

    def as_api_json
      as_json
    end

    alias as_admin_json as_api_json
  end
end
