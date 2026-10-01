# Ported from Floatchat-web-app's app/models/broadcasting/rcs_campaign.rb.
# `account_id` -> `company_uuid`. Dropped (heavy-infra-out-of-scope, same
# call as Channel::RcsInfobip's own header comment): Moderatable (no
# moderation pipeline in this build) and the "brand must be approved"
# validation, replaced with `channel.configured?` -- this build's RCS
# sending only requires a channel with sender_id/base_url/api_key filled
# in, same gate InfobipRcsService itself already uses, not a Super Admin
# approval status that doesn't exist here.
module Broadcasting
  class RcsCampaign < ApplicationRecord
    self.table_name = "bc_rcs_campaigns"
    include Broadcasting::Recurrable

    belongs_to :inbox
    belongs_to :contact_group, class_name: "Broadcasting::ContactGroup", optional: true
    has_many :recipients, class_name: "Broadcasting::RcsRecipient", foreign_key: :rcs_message_id, dependent: :destroy, inverse_of: :rcs_message

    MESSAGE_KINDS = %w[text rich_card carousel].freeze
    STATUSES = %w[draft queued preparing sending sent failed scheduled cancelled paused].freeze

    enum message_kind: MESSAGE_KINDS.index_with(&:itself), _prefix: :message_kind
    enum status: STATUSES.index_with(&:itself), _prefix: :status

    validates :company_uuid, presence: true
    validates :name, presence: true, length: { maximum: 200 }
    validates :body_text, presence: true
    validates :inbox_id, presence: true
    validate :inbox_must_be_rcs_channel

    scope :pending_schedule, -> { where(status: "scheduled").where(scheduled_at: ..Time.current) }

    private

    def inbox_must_be_rcs_channel
      return unless inbox

      unless inbox.channel_type == "Channel::RcsInfobip"
        errors.add(:inbox_id, "must be an RCS inbox")
        return
      end

      errors.add(:inbox_id, "is not configured to send yet") unless inbox.channel.configured?
    end
  end
end
