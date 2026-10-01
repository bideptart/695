# Phase 7, task #8 — runs a saved Macro's `actions` against one
# Conversation (Chatwoot's real MacroActionService, flat-named per this
# service's Zeitwerk-avoidance convention, see RedisAlfred). Each action
# is `{"action_name" => ..., "action_params" => {...}}` (see Macro's own
# validation, which uses SUPPORTED_ACTIONS below as its single source of
# truth for what's dispatchable).
class MacroExecutionService
  SUPPORTED_ACTIONS = %w[add_private_note send_message add_label assign_agent].freeze

  def initialize(macro:)
    @macro = macro
  end

  def perform(conversation)
    Array(macro.actions).each { |action| dispatch!(conversation, action) }
  end

  private

  attr_reader :macro

  def dispatch!(conversation, action)
    params = action["action_params"] || {}
    case action["action_name"]
    when "add_private_note" then add_message!(conversation, params, private: true)
    when "send_message" then add_message!(conversation, params, private: false)
    when "add_label" then add_label!(conversation, params)
    when "assign_agent" then assign_agent!(conversation, params)
    end
  end

  # add_private_note / send_message — Chatwoot: MacroActionService's
  # add_label/send_message action handlers create a Message directly
  # (no MessageBuilder in between); this does the same, per this task's
  # own instruction: reuse `Message.create!` directly with the right
  # message_type/private flag rather than going through
  # Api::Conversations::MessagesController (attachments/reply-to/
  # translation aren't macro-action concerns).
  def add_message!(conversation, params, private:)
    content = params["content"]
    return if content.blank?

    message = conversation.messages.create!(
      company_uuid: conversation.company_uuid,
      inbox_id: conversation.inbox_id,
      sender_type: "agent",
      sender_uuid: Current.user_uuid,
      message_type: :outgoing,
      private: private,
      content: content,
    )
    EventPublisher.message_created(message)
    WebhookDeliveryService.deliver("message_created", message.as_json, company_uuid: message.company_uuid, inbox_id: message.inbox_id)
    deliver_to_channel!(conversation, message) unless private
    message
  end

  # Deliberately minimal compared to Api::Conversations::
  # MessagesController#deliver_to_channel! — skips MessageWindowService's
  # 24-hour WhatsApp window check (a macro-driven send outside that
  # window would still just fail at the provider and get recorded as
  # failed via MessageStatusUpdateService inside BaseChannelSendService/
  # MessageDeliveryJob, same end state, one fewer moving part to
  # duplicate here).
  #
  # Sidekiq wiring (background jobs) — same as
  # MessagesController#deliver_to_channel!: the actual provider call now
  # happens in MessageDeliveryJob (queue: `deliveries`, with retries on
  # a transient network failure — see that job's header comment) instead
  # of inline here. The rescue below now guards the *enqueue* call
  # (e.g. Redis/Sidekiq unreachable), not the provider send itself — same
  # fire-and-forget reasoning as before: a queueing outage shouldn't fail
  # macro execution either.
  def deliver_to_channel!(conversation, message)
    channel = conversation.inbox.channel
    return unless channel.respond_to?(:deliver_message!)

    MessageDeliveryJob.perform_later(channel, message)
  rescue StandardError => e
    Rails.logger.error("inbox-api: MacroExecutionService failed to enqueue outbound delivery for message #{message.id}: #{e.message}")
  end

  # add_label — Chatwoot: MacroActionService#add_labels. Same
  # find_or_create_by! pattern Api::BulkActionsController#apply_labels!
  # already uses (avoids a duplicate ConversationLabel row / re-firing
  # its own after_create_commit activity message if the label's already
  # attached).
  def add_label!(conversation, params)
    label_id = params["label_id"]
    return if label_id.blank?

    label = Label.find_by(id: label_id, company_uuid: conversation.company_uuid)
    return if label.blank?

    ConversationLabel.find_or_create_by!(conversation: conversation, label: label)
  end

  # assign_agent — Chatwoot: MacroActionService#assign_agent.
  def assign_agent!(conversation, params)
    assignee_uuid = params["assignee_uuid"]
    return if assignee_uuid.blank?

    conversation.assign_agent!(assignee_uuid, target_name: params["assignee_name"])
  end
end
