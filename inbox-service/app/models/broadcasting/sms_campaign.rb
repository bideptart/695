# One SMS broadcast — Quick or DLT bulk. Send goes through
# Broadcasting::Sms::CampaignSendService → smpp-gateway /send/batch.
module Broadcasting
  class SmsCampaign < ApplicationRecord
    include Broadcasting::Recurrable

    self.table_name = "sms_campaigns"

    CAMPAIGN_TYPES = %w[quick bulk_dlt].freeze
    STATUSES = %w[
      draft queued preparing sending sent failed
      scheduled paused cancelled
    ].freeze
    EDITABLE_STATUSES = %w[scheduled paused].freeze
    LIVE_STATUSES = %w[queued preparing sending].freeze

    belongs_to :sms_sender_id, class_name: "Broadcasting::SmsSenderId", optional: true
    belongs_to :sms_template, class_name: "Broadcasting::SmsTemplate", optional: true
    has_many :sms_recipients, class_name: "Broadcasting::SmsRecipient", dependent: :destroy

    validates :company_uuid, presence: true
    validates :name, presence: true, length: { maximum: 200 }
    validates :body, presence: true
    validates :campaign_type, inclusion: { in: CAMPAIGN_TYPES }
    validates :status, inclusion: { in: STATUSES }

    scope :scheduled_queue, -> { where(status: %w[scheduled paused]).order(scheduled_at: :asc) }
    scope :delivery_list, -> { where(campaign_type: CAMPAIGN_TYPES).order(created_at: :desc) }
    scope :pending_schedule, lambda {
      where(status: "scheduled").where("scheduled_at <= ?", Time.current)
    }

    def sender_name
      sms_sender_id&.sender_id.presence || "—"
    end

    # contact-api tenant DB: campaign column first, else any inbox for the company.
    def resolved_db_name
      company_db_name.presence ||
        Inbox.where(company_uuid: company_uuid).where.not(db_name: [nil, ""]).order(id: :desc).pick(:db_name)
    end

    def as_api_json
      as_json.merge("sender_name" => sender_name)
    end

    def as_scheduled_json
      {
        "id" => id,
        "name" => name,
        "status" => status,
        "scheduled_at" => scheduled_at,
        "created_at" => created_at,
        "repeat_pattern" => repeat_pattern,
        "repeat_timezone" => repeat_timezone,
        "total_recipients" => total_recipients,
        "body" => body,
        "campaign_type" => campaign_type,
        "sender_name" => sender_name
      }
    end
  end
end
