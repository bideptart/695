# Reusable SMS body for DLT (has `dlt_template_id`) or Quick SMS (null).
# Separate from sms-api's Mongo templates — this is the broadcasting
# product surface in inbox-api, same home as rcs_templates.
module Broadcasting
  class SmsTemplate < ApplicationRecord
    include Broadcasting::Approvable

    self.table_name = "sms_templates"

    belongs_to :sms_sender_id, class_name: "Broadcasting::SmsSenderId", optional: true
    has_many :sms_campaigns, class_name: "Broadcasting::SmsCampaign", dependent: :nullify

    validates :company_uuid, presence: true
    validates :name, presence: true, length: { maximum: 200 }
    validates :message, presence: true
    validates :media_type, presence: true

    # Templates without a DLT id are Quick SMS content and don't need
    # operator review — auto-approve on create, matching the source app.
    before_validation :auto_approve_quick_template, on: :create

    def as_api_json
      as_json
    end

    alias as_admin_json as_api_json

    private

    def auto_approve_quick_template
      return if dlt_template_id.present?

      self.status = "approved"
      self.approved_at = Time.current
    end
  end
end
