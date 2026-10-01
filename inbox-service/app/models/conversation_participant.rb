# Trimmed from Floatchat-web-app's app/models/conversation_participant.rb.
# `user_id` -> `user_uuid` (plan §3a). "Must have inbox access" validation
# reuses Inbox#assignable_agent_uuids (already the trimmed-from-Chatwoot
# member+admin pool — see that method's own comment on the admin half
# being dropped).
class ConversationParticipant < ApplicationRecord
  self.table_name = "conversation_participants"

  belongs_to :conversation

  validates :company_uuid, presence: true
  validates :user_uuid, presence: true, uniqueness: { scope: :conversation_id }
  validate :ensure_inbox_access

  before_validation :set_company_uuid

  private

  def set_company_uuid
    self.company_uuid ||= conversation&.company_uuid
  end

  def ensure_inbox_access
    return if conversation.blank?

    errors.add(:user_uuid, "must have inbox access") if conversation.inbox.assignable_agent_uuids.exclude?(user_uuid)
  end
end
