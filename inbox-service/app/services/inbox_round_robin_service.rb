# Equivalent of Chatwoot's AutoAssignment::InboxRoundRobinService,
# flat-named per this service's Zeitwerk-avoidance convention (see
# RedisAlfred's header comment). Operates on user_uuid strings instead of
# local User ids (plan §3a).
class InboxRoundRobinService
  def initialize(inbox:)
    @inbox = inbox
  end

  # called on inbox delete
  def clear_queue
    RedisAlfred.delete(round_robin_key)
  end

  # called on inbox_member create
  def add_agent_to_queue(user_uuid)
    RedisAlfred.lpush(round_robin_key, user_uuid)
  end

  # called on inbox_member delete
  def remove_agent_from_queue(user_uuid)
    RedisAlfred.lrem(round_robin_key, user_uuid)
  end

  def reset_queue
    clear_queue
    inbox.member_uuids.each { |uuid| add_agent_to_queue(uuid) }
  end

  # allowed_agent_uuids: the pool this particular assignment is allowed to
  # pick from (already narrowed to inbox members / team members / online
  # agents by AgentAssignmentService).
  def available_agent_uuid(allowed_agent_uuids: [])
    reset_queue unless valid_queue?
    pick_from_queue(allowed_agent_uuids)
  end

  private

  attr_reader :inbox

  def pick_from_queue(allowed_agent_uuids)
    return if allowed_agent_uuids.blank?

    # queue is ordered head (most-recently-assigned) -> tail
    # (longest-waiting); intersecting preserves that order, so the last
    # element of the intersection is the longest-waiting eligible agent —
    # matches Chatwoot's `queue.intersection(allowed_agent_ids).pop`.
    user_uuid = (queue & allowed_agent_uuids).last
    return if user_uuid.blank?

    remove_agent_from_queue(user_uuid)
    add_agent_to_queue(user_uuid)
    user_uuid
  end

  def valid_queue?
    inbox.member_uuids.sort == queue.sort
  end

  def queue
    RedisAlfred.lrange(round_robin_key)
  end

  def round_robin_key
    RedisAlfred.key_for(:round_robin_agents, inbox_id: inbox.id)
  end
end
