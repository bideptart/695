# Equivalent of Chatwoot's `Account::ConversationsResolutionSchedulerJob`
# (enqueues, per account with `auto_resolve_duration` set, one
# `Conversations::ResolutionJob` per matching conversation) collapsed
# into a single plain rake task rather than the job pair. This service
# deliberately runs with no Sidekiq/ActiveJob (plan's documented
# deviation on background jobs — see EventPublisher/CsatSurveyService for
# the same "no job wrapper" pattern applied elsewhere), so there is no
# scheduler process inside the app to fire this periodically. It is meant
# to be invoked by an external cron in deployment, e.g.:
#
#   */5 * * * * cd /path/to/inbox-api && bin/rails auto_resolve:run
#
# Per-inbox rather than per-account: `auto_resolve_after` lives on
# `Inbox`, not on a local Account model (plan §3a — no Account table
# here), so the sweep is "for every inbox that has it configured" instead
# of "for every account". See the auto_resolve_after migration's header
# comment for the full account-vs-inbox rationale.
#
# Chatwoot's real ResolutionJob does three things per matching
# conversation: send an optional message (`Conversations::MessageBuilder`
# / MessageTemplates::Template::ConversationResolution-ish), attach an
# optional label, then resolve. Mirrored here in the same order. Each
# conversation is wrapped in its own rescue so one bad row can't abort
# the rest of the sweep (matches this repo's established per-item
# error-handling style — see EventPublisher.publish and
# Inbox#delete_round_robin_agents's caller-side usage).
namespace :auto_resolve do
  desc "Auto-resolve open/pending conversations idle past their inbox's auto_resolve_after window"
  task run: :environment do
    Inbox.where.not(auto_resolve_after: nil).find_each do |inbox|
      AutoResolveRunner.new(inbox: inbox).perform
    end
  end
end

# Kept in the same file as the task (no app/services entry) since this is
# a one-task, cron-only sweep rather than something invoked from request
# code — nothing else in the app calls into this. If that changes, move
# it to app/services/auto_resolve_runner.rb, flat-named per this
# service's Zeitwerk-avoidance convention (see RedisAlfred).
class AutoResolveRunner
  def initialize(inbox:)
    @inbox = inbox
  end

  def perform
    return if inbox.auto_resolve_after.blank?

    stale_conversations.find_each do |conversation|
      resolve_conversation!(conversation)
    rescue StandardError => e
      Rails.logger.error(
        "inbox-api: auto_resolve failed for conversation #{conversation.id} " \
        "(inbox #{inbox.id}): #{e.class}: #{e.message}"
      )
    end
  end

  private

  attr_reader :inbox

  def stale_conversations
    inbox.conversations
         .where(status: %i[open pending])
         .where("last_activity_at < ?", inbox.auto_resolve_after.to_i.minutes.ago)
  end

  def resolve_conversation!(conversation)
    send_auto_resolve_message!(conversation)
    attach_auto_resolve_label!(conversation)
    conversation.resolved!
  end

  def send_auto_resolve_message!(conversation)
    return if inbox.auto_resolve_message.blank?

    conversation.messages.create!(
      company_uuid: conversation.company_uuid,
      inbox_id: conversation.inbox_id,
      message_type: :template,
      content: inbox.auto_resolve_message
    )
  end

  def attach_auto_resolve_label!(conversation)
    return if inbox.auto_resolve_label_id.blank?

    label = Label.find_by(id: inbox.auto_resolve_label_id, company_uuid: inbox.company_uuid)
    return if label.blank?
    return if conversation.labels.include?(label)

    conversation.labels << label
  end
end
