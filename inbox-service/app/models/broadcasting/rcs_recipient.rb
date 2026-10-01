# Ported from Floatchat-web-app's app/models/broadcasting/rcs_recipient.rb.
# `account_id` -> `company_uuid`. `billing_decision`/`cost_cents` schema
# matched back in (AlignBroadcastingRcsTablesWithReference) at the user's
# explicit "match Floatchat-web-app's schema exactly" direction -- still
# unwired to an actual billing/refund service in this build (no wallet
# subsystem here), same "column exists, subsystem doesn't" scope line
# channel_rcs_infobip's reviewed_at/reviewed_by draw too.
module Broadcasting
  class RcsRecipient < ApplicationRecord
    self.table_name = "bc_rcs_recipients"

    belongs_to :rcs_message, class_name: "Broadcasting::RcsCampaign"

    CAPABILITIES = %w[rcs_capable sms_fallback unreachable unknown].freeze
    STATUSES = %w[pending queued sending sent delivered read failed unsubscribed].freeze
    BILLING_DECISIONS = %w[charge refund manual_review].freeze

    enum capability: CAPABILITIES.index_with(&:itself), _prefix: :capability
    enum status: STATUSES.index_with(&:itself), _prefix: :status
    enum billing_decision: BILLING_DECISIONS.index_with(&:itself), _prefix: :billing_decision

    validates :number, presence: true
  end
end
