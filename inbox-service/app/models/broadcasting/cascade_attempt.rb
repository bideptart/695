# Ported from Floatchat-web-app's app/models/broadcasting/cascade_attempt.rb.
# `account_id` -> `company_uuid`. `inbox_id` is new here — see this
# feature's migration header comment (Twilio DLR signature verification).
module Broadcasting
  class CascadeAttempt < ApplicationRecord
    self.table_name = "bc_cascade_attempts"

    belongs_to :recipient, class_name: "Broadcasting::CascadeRecipient"
    belongs_to :stack, class_name: "Broadcasting::CascadeStack"
    belongs_to :campaign, class_name: "Broadcasting::CascadeCampaign"
    belongs_to :inbox, optional: true

    enum status: {
      sent: "sent", delivered: "delivered", failed: "failed",
      timed_out: "timed_out", error: "error", cancelled: "cancelled"
    }, _prefix: :status

    FINAL_STATUSES = %w[delivered failed timed_out error cancelled].freeze

    validates :channel, presence: true
    validates :sent_at, presence: true
    validates :evaluate_at, presence: true

    scope :due_for_evaluation, -> { where(status: "sent").where(evaluate_at: ..Time.current) }
  end
end
