# Equivalent of Chatwoot's `lib/redis/alfred.rb` — a thin wrapper so every
# caller talks to Redis through the same interface rather than reaching
# for `$redis` directly, and so key formatting lives in one place (see
# `key_for`). Named `RedisAlfred` rather than `Redis::Alfred` deliberately:
# nesting app code under a module named identically to the `redis` gem's
# own top-level `Redis` class is exactly the kind of thing that's fragile
# to get away with and isn't worth replicating for its own sake.
#
# Only the operations actually used by RoundRobinService/PresenceTracker
# are ported — Chatwoot's Alfred has a much larger surface (scan_each,
# rpoplpush, hmget, etc.) used by features not in this build.
class RedisAlfred
  KEYS = {
    round_robin_agents: "inbox_round_robin_agents:%<inbox_id>s",
    online_presence_users: "online_presence_users:%<company_uuid>s",
    # Reauthorizable (Phase 7, task #1) — consecutive-auth-failure
    # counter keyed by channel class + id.
    channel_authorization_errors: "channel_authorization_errors:%<channel_class>s:%<channel_id>s",
    # Broadcasting::CompanyRateLimiter -- fixed-window per-company,
    # per-channel send-rate counter, one key per (company, channel,
    # wall-clock second). Channel keeps SMS/RCS/WhatsApp/Email budgets
    # independent -- without it, a company's SMS traffic would eat into
    # its WhatsApp budget and vice versa, since both would land on the
    # exact same counter for the same second.
    broadcast_tps_window: "broadcast_tps_window:%<company_uuid>s:%<channel>s:%<epoch_second>s",
  }.freeze

  class << self
    def key_for(name, **params)
      format(KEYS.fetch(name), **params)
    end

    def set(key, value, ex: nil)
      $redis.set(key, value, ex: ex)
    end

    def get(key)
      $redis.get(key)
    end

    def delete(key)
      $redis.del(key)
    end

    # Reauthorizable (Phase 7, task #1) — a plain incrementing counter
    # with a TTL, distinct from the list/sorted-set ops below.
    def incr(key)
      $redis.incr(key)
    end

    # Broadcasting::CompanyRateLimiter -- reserves `count` slots in one
    # round trip instead of `count` separate incr calls.
    def incrby(key, count)
      $redis.incrby(key, count)
    end

    def expire(key, ttl_seconds)
      $redis.expire(key, ttl_seconds)
    end

    # list operations (round-robin queue)
    def lrange(key, start_index = 0, end_index = -1)
      $redis.lrange(key, start_index, end_index)
    end

    def lpush(key, value)
      $redis.lpush(key, value)
    end

    def lrem(key, value, count = 0)
      $redis.lrem(key, count, value)
    end

    # sorted-set operations (presence)
    def zadd(key, score, value)
      $redis.zadd(key, score, value)
    end

    def zscore(key, value)
      $redis.zscore(key, value)
    end

    def zrangebyscore(key, range_start, range_end)
      $redis.zrangebyscore(key, range_start, range_end)
    end

    def zremrangebyscore(key, range_start, range_end)
      $redis.zremrangebyscore(key, range_start, range_end)
    end
  end
end
