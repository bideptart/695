# Equivalent of Chatwoot's AutoAssignment::AgentAssignmentService — the
# legacy (non-"v2") round-robin path only. Assignment V2
# (AutoAssignment::AssignmentJob, gated on an account-level feature flag
# in Chatwoot) isn't ported — inbox-api has no feature-flag system, and
# the legacy path is what plan's "exact functionality" scope actually
# needs (gap-audit 1.2b).
class AgentAssignmentService
  def initialize(conversation:, allowed_agent_uuids:)
    @conversation = conversation
    @allowed_agent_uuids = Array(allowed_agent_uuids)
  end

  def find_assignee_uuid
    round_robin_service.available_agent_uuid(allowed_agent_uuids: allowed_online_agent_uuids)
  end

  def perform
    new_assignee_uuid = find_assignee_uuid
    conversation.assign_agent!(new_assignee_uuid) if new_assignee_uuid.present?
  end

  private

  attr_reader :conversation, :allowed_agent_uuids

  # We want to round-robin only over online agents — intersect the
  # allowed pool with who's actually present (PresenceTracker).
  def allowed_online_agent_uuids
    @allowed_online_agent_uuids ||= PresenceTracker.online_user_uuids(conversation.company_uuid) & allowed_agent_uuids
  end

  def round_robin_service
    @round_robin_service ||= InboxRoundRobinService.new(inbox: conversation.inbox)
  end
end
