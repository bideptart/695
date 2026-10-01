# Trimmed from Floatchat-web-app's app/models/mention.rb. `user_id` ->
# `user_uuid` (plan §3a). Chatwoot's after_commit dispatches a
# CONVERSATION_MENTIONED event for the notification subsystem — not
# ported (no Notification model/system in this build, same "no
# notifications" scope boundary as elsewhere).
class Mention < ApplicationRecord
  self.table_name = "mentions"

  belongs_to :conversation

  validates :company_uuid, presence: true
  validates :user_uuid, presence: true, uniqueness: { scope: :conversation_id }
  validates :mentioned_at, presence: true

  before_validation :set_company_uuid

  scope :latest, -> { order(mentioned_at: :desc) }

  private

  def set_company_uuid
    self.company_uuid ||= conversation&.company_uuid
  end
end
