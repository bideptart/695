# Lean equivalent of Chatwoot's `Reauthorizable` concern
# (app/models/concerns/reauthorizable.rb), mixed into Chatwoot's real
# OAuth/token-based channels (Facebook Page, Instagram, WhatsApp, ...).
# Chatwoot's real version counts consecutive provider auth failures in
# Redis, flips `reauthorization_required` once a threshold is hit, and
# sends a `Notification`/admin email once that happens. This build has
# no local Users table and no notification/mailer system to notify an
# admin through (plan §3a — see README's "Deliberately not carried
# over" section), so this is deliberately the counting + flag half
# only: `authorization_error!`/`authorization_error_count_reset!`, no
# notification side effect. A later phase with a real notification path
# should hook it in right where `update!(reauthorization_required:
# true)` fires below, not rebuild the counting.
#
# Mixed into the four Phase 2 OAuth/token-based channels:
# Channel::FacebookPage, Channel::Instagram, Channel::Whatsapp,
# Channel::Telegram (bot token — same "provider can invalidate this out
# from under us" risk as an OAuth token). Each including model needs a
# boolean `reauthorization_required` column (see this task's migration)
# and may override `authorization_error_threshold` (a `class_attribute`,
# default 5, matching Chatwoot's own hardcoded threshold).
#
# Uses RedisAlfred (see its header comment) rather than talking to
# `$redis` directly, same convention as InboxRoundRobinService/
# PresenceTracker.
module Reauthorizable
  extend ActiveSupport::Concern

  included do
    class_attribute :authorization_error_threshold, default: 5
  end

  # Call this from a provider-call rescue path (an outbound *Service's
  # response handler, or a future inbound signature/token-validation
  # failure) specifically when the provider signals the credential
  # itself is invalid/expired/revoked (Chatwoot: a 401/OAuthException-
  # shaped error) — NOT a generic network blip or 5xx, which isn't a
  # reauthorization problem and shouldn't count toward this threshold.
  def authorization_error!
    count = RedisAlfred.incr(authorization_error_key)
    RedisAlfred.expire(authorization_error_key, 1.day.to_i)
    return if count < authorization_error_threshold

    update!(reauthorization_required: true) unless reauthorization_required?
  end

  # Call this on any successful provider call. Clears the Redis streak
  # (so a stale count from a since-resolved outage doesn't keep counting
  # toward the threshold) and lifts the flag once the channel is working
  # again.
  def authorization_error_count_reset!
    RedisAlfred.delete(authorization_error_key)
    update!(reauthorization_required: false) if reauthorization_required?
  end

  private

  def authorization_error_key
    RedisAlfred.key_for(:channel_authorization_errors, channel_class: self.class.name, channel_id: id)
  end
end
