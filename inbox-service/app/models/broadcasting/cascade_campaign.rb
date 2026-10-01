# Ported from Floatchat-web-app's app/models/broadcasting/cascade_campaign.rb.
# `account_id` -> `company_uuid`. No cost/billing fields (see this
# feature's migration header comment).
module Broadcasting
  class CascadeCampaign < ApplicationRecord
    self.table_name = "bc_cascade_campaigns"

    # Optional -- matches Broadcasting::RcsCampaign. A campaign's recipients
    # can come from this group, from `recipients_raw` (ad-hoc CRM contacts/
    # lead-groups/CSV picked via the shared BroadcastRecipientPicker), or
    # both merged together -- see ExecutionService#recipient_profiles.
    belongs_to :contact_group, class_name: "Broadcasting::ContactGroup", optional: true
    has_many :stacks, class_name: "Broadcasting::CascadeStack", foreign_key: :campaign_id, dependent: :destroy
    has_many :recipients, class_name: "Broadcasting::CascadeRecipient", foreign_key: :campaign_id, dependent: :destroy

    STATUSES = %w[draft running completed failed cancelled scheduled paused].freeze
    enum status: STATUSES.index_with(&:itself), _prefix: :status

    validates :company_uuid, presence: true
    validates :name, presence: true, length: { maximum: 150 }
    validate :stacks_count_in_range, on: :create

    scope :pending_schedule, -> { where(status: "scheduled").where(scheduled_at: ..Time.current) }

    def ordered_stacks
      stacks.order(:position)
    end

    private

    def stacks_count_in_range
      return unless stacks.any?

      count = stacks.size
      errors.add(:stacks, "must have between 1 and 5 stacks") unless count.between?(1, 5)
    end
  end
end
