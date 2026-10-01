# Equivalent of Chatwoot's SLA breach-detection background job, collapsed
# into a plain rake task the same way lib/tasks/auto_resolve.rake
# replaces Account::ConversationsResolutionSchedulerJob/
# Conversations::ResolutionJob -- this build deliberately has no
# Sidekiq/ActiveJob (the same documented deviation called out throughout
# this repo, see auto_resolve.rake/EventPublisher/CsatSurveyService), so
# there is no in-process scheduler to fire this periodically. Meant to be
# invoked by an external cron in deployment, e.g.:
#
#   */5 * * * * cd /path/to/inbox-api && bin/rails sla:evaluate
#
# Sweeps SlaSession rows (not every Conversation) that are still "active"
# or "active_with_breaches" -- a conversation with no sla_policy_id never
# gets a session at all (Conversation#handle_sla_policy_assignment), so
# it's simply never visited here. For each such session:
#   - FRT (first response time): breaches once, if the conversation has
#     never had an agent reply and the policy's threshold has elapsed
#     since creation.
#   - RT (resolution time): breaches once, if the policy's threshold has
#     elapsed since creation and the conversation still isn't resolved.
#   - NRT (next response time): breaches whenever the contact has been
#     waiting on a reply again (Conversation#waiting_since, reset by
#     Message#update_waiting_since on every real agent reply) longer than
#     the policy's threshold -- de-duped per waiting_since "window" (see
#     #check_nrt_breach! below) rather than once ever, since a
#     conversation can legitimately re-enter a waiting state many times
#     over its life and each one is its own NRT clock, unlike FRT/RT
#     which are each a once-per-conversation event.
# Each threshold is independently nullable on the policy (SlaPolicy) --
# a nil threshold skips that check entirely, same "opt out of a
# dimension" semantics as the policy's own validation. Business-hours-
# aware duration math (`only_during_business_hours`) is NOT implemented
# here -- see SlaPolicy's header comment; every check below is plain
# wall-clock elapsed time.
#
# Each session is wrapped in its own rescue so one bad row can't abort
# the rest of the sweep, matching auto_resolve.rake's established
# per-item error-handling style.
namespace :sla do
  desc "Evaluate active SLA sessions for FRT/NRT/RT breaches and finalize sessions whose conversation already resolved"
  task evaluate: :environment do
    SlaSession.where(session_status: %w[active active_with_breaches]).find_each do |session|
      SlaEvaluationRunner.new(sla_session: session).perform
    rescue StandardError => e
      Rails.logger.error(
        "inbox-api: sla:evaluate failed for sla_session #{session.id} " \
        "(conversation #{session.conversation_id}): #{e.class}: #{e.message}"
      )
    end
  end
end

# Kept in the same file as the task (no app/services entry), same
# rationale as AutoResolveRunner in auto_resolve.rake -- a one-task,
# cron-only sweep nothing else in the app calls into.
class SlaEvaluationRunner
  def initialize(sla_session:)
    @session = sla_session
    @conversation = sla_session.conversation
    @policy = sla_session.sla_policy
  end

  def perform
    return if conversation.blank? || policy.blank?

    # Safety net: session finalization is normally handled immediately by
    # Conversation#finalize_sla_session_on_resolve (an after_commit hook
    # -- see that model's comment for why finalization lives there
    # instead of here). Every real resolve path in this app (manual
    # PATCH .../status, auto_resolve.rake's conversation.resolved!, mute!)
    # goes through a real ActiveRecord save and so already fires that
    # hook -- this branch only catches a session left "active"/
    # "active_with_breaches" some other way (e.g. data from before this
    # feature existed, or a hook that failed to run) instead of sitting
    # unfinalized forever.
    unless conversation.open? || conversation.pending?
      session.finalize!
      return
    end

    check_frt_breach!
    check_rt_breach!
    check_nrt_breach!
  end

  private

  attr_reader :session, :conversation, :policy

  def check_frt_breach!
    return if policy.first_response_time_threshold.blank?
    return if conversation.first_reply_created_at.present?
    return unless breached?(conversation.created_at, policy.first_response_time_threshold)
    return if SlaMetricLog.exists?(sla_session_id: session.id, metric_type: :frt)

    record_breach!(:frt)
  end

  def check_rt_breach!
    return if policy.resolution_time_threshold.blank?
    return unless breached?(conversation.created_at, policy.resolution_time_threshold)
    return if SlaMetricLog.exists?(sla_session_id: session.id, metric_type: :rt)

    record_breach!(:rt)
  end

  # De-duped per waiting_since "window": only skip logging if an NRT
  # breach was already recorded since the *current* waiting_since started
  # (rather than "ever", like FRT/RT). waiting_since is nil'd out and
  # reset every time the contact goes back to waiting on a reply
  # (Message#update_waiting_since), so each such window is its own NRT
  # clock and can independently breach.
  def check_nrt_breach!
    return if policy.next_response_time_threshold.blank?
    return if conversation.waiting_since.blank?
    return unless breached?(conversation.waiting_since, policy.next_response_time_threshold)
    return if SlaMetricLog.where(sla_session_id: session.id, metric_type: :nrt).where("created_at >= ?", conversation.waiting_since).exists?

    record_breach!(:nrt)
  end

  def breached?(since, threshold_seconds)
    since.present? && since + threshold_seconds.to_i.seconds <= Time.current
  end

  def record_breach!(metric_type)
    SlaMetricLog.create!(sla_session_id: session.id, metric_type: metric_type)
    session.update_column(:session_status, "active_with_breaches") unless session.active_with_breaches?
  end
end
