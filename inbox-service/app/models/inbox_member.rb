# Trimmed from Floatchat-web-app's app/models/inbox_member.rb. `user_id` ->
# `user_uuid` (plan §3a). after_create/after_destroy push/pull the agent
# from that inbox's Redis round-robin queue via InboxRoundRobinService
# (Task #25/gap-audit 1.2b), matching Chatwoot's InboxMember exactly.
class InboxMember < ApplicationRecord
  self.table_name = "inbox_members"

  belongs_to :inbox

  validates :inbox_id, presence: true
  validates :user_uuid, presence: true, uniqueness: { scope: :inbox_id }

  after_create :add_agent_to_round_robin
  after_destroy :remove_agent_from_round_robin

  private

  def add_agent_to_round_robin
    InboxRoundRobinService.new(inbox: inbox).add_agent_to_queue(user_uuid)
  end

  def remove_agent_from_round_robin
    InboxRoundRobinService.new(inbox: inbox).remove_agent_from_queue(user_uuid) if inbox.present?
  end
end
