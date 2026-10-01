# Ported from Floatchat-web-app's app/models/broadcasting/rcs_template.rb
# (`account_id` -> `company_uuid`). Replaces this app's own earlier
# `RcsTemplate` (table `rcs_templates`, a single `content` jsonb blob
# keyed by `channel_rcs_infobip_id`) at the user's explicit "match
# Floatchat-web-app's schema exactly" direction — see
# DropLegacyRcsTables/CreateBcRcsTemplates. `channel_rcs_infobip_id` ->
# `inbox_id` (the reference links a template to the Inbox, same as
# Broadcasting::RcsCampaign already does here, not directly to the
# channel row). Dropped, same call as Broadcasting::RcsCampaign's own
# header comment: Moderatable (no moderation pipeline in this build) and
# the "brand must be approved" validation, replaced with
# `channel.configured?`.
#
# Api::RcsTemplatesController translates between this model's flat
# body_text/rich_card/carousel_cards/suggestions columns and the
# frontend's existing nested `content: {...}` request/response shape
# (unchanged, so no frontend rewrite was needed for this migration) --
# see that controller's own header comment for the exact mapping.
module Broadcasting
  class RcsTemplate < ApplicationRecord
    self.table_name = "bc_rcs_templates"

    belongs_to :inbox, optional: true

    MESSAGE_KINDS = %w[text rich_card carousel].freeze
    STATUSES = %w[draft approved rejected].freeze

    enum message_kind: MESSAGE_KINDS.index_with(&:itself), _prefix: :message_kind
    enum status: STATUSES.index_with(&:itself), _prefix: :status

    validates :company_uuid, presence: true
    validates :name, presence: true, length: { maximum: 200 }
    validates :body_text, presence: true
    validates :message_kind, presence: true
    validate :inbox_must_be_rcs_channel

    scope :for_inbox, ->(inbox_id) { where(inbox_id: inbox_id) }

    private

    def inbox_must_be_rcs_channel
      return unless inbox

      errors.add(:inbox_id, "must be an RCS brand") unless inbox.channel_type == "Channel::RcsInfobip"
    end
  end
end
