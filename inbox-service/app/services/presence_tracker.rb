# Equivalent of Chatwoot's OnlineStatusTracker, scoped to agents only —
# Chatwoot also tracks Contact presence (drives the widget's typing/online
# indicators), which is out of scope here (plan: Channel/Inbox/
# Conversation/Message only, not the widget-facing half of Chatwoot).
#
# Chatwoot's presence signal has two halves: an implicit Redis heartbeat
# (sorted set, refreshed on every ActionCable ping) and an explicit
# online/busy/offline status hash the agent can set from the UI, falling
# back to a DB `account_users.availability` column when Redis has nothing.
# inbox-api has no ActionCable (its realtime layer is NATS + socket-api,
# see EventPublisher) and no local account_users table for a DB fallback.
# Checked both platform services with "socket"/"presence" in their name —
# socket-api and socket-presence-api — and neither currently implements
# anything Chatwoot-compatible to delegate to; both are pre-existing,
# early-stage Node scaffolds for an unrelated part of the platform. So
# this only ports the heartbeat half: whoever called #ping within
# PRESENCE_DURATION counts as online. No explicit busy/offline status.
# Callers (the frontend) are expected to call the presence-ping endpoint
# periodically while an agent has the inbox open — same cadence Chatwoot's
# ActionCable connection would.
class PresenceTracker
  PRESENCE_DURATION = ENV.fetch("PRESENCE_DURATION", 20).to_i.seconds

  class << self
    def ping(company_uuid, user_uuid)
      return if company_uuid.blank? || user_uuid.blank?

      RedisAlfred.zadd(key_for(company_uuid), Time.current.to_i, user_uuid)
    end

    def online?(company_uuid, user_uuid)
      online_user_uuids(company_uuid).include?(user_uuid)
    end

    def online_user_uuids(company_uuid)
      return [] if company_uuid.blank?

      range_start = (Time.current - PRESENCE_DURATION).to_i
      key = key_for(company_uuid)
      # Sweep stale entries first, same as Chatwoot's get_available_user_ids.
      RedisAlfred.zremrangebyscore(key, "-inf", "(#{range_start}")
      RedisAlfred.zrangebyscore(key, range_start, "+inf")
    end

    private

    def key_for(company_uuid)
      RedisAlfred.key_for(:online_presence_users, company_uuid: company_uuid)
    end
  end
end
