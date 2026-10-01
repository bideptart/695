# frozen_string_literal: true

# Website-widget-consolidation Phase C/D/E -- the async half of the
# generic Inbox-message -> Captain-AI trigger. Message#trigger_captain_ai_reply!
# enqueues this for ANY incoming message on ANY channel whose inbox has a
# Captain assistant attached (Inbox#captain_ai_enabled?) -- there is no
# `if channel == WebWidget` anywhere in this path, by explicit requirement.
#
# What this job does NOT do, on purpose: reuse/rewrite AgentOrchestrator
# (it stays entirely inside captain-api -- see
# mcm-repos/captain-api/app/routers/inbox_bridge_internal.py, the HTTP
# endpoint this job calls), or write anything into captain_conversations/
# captain_messages (Phase E: those are not the source of truth for this
# path -- the reply becomes a real Inbox `Message`, same table/model
# every other channel's replies already use).
#
# HTTP client / auth convention: Faraday + PRIVATE_CALL_SECRET-as-Bearer-
# token, same as ContactApiService's own outbound calls (see that file's
# #connection) and the same shared secret Api::Internal::ProvisioningController
# already verifies inbound from captain-api -- this job is simply that
# same trust boundary used in the other direction for the first time.
class CaptainAiReplyJob < ApplicationJob
  queue_as :default

  MAX_HISTORY_MESSAGES = 30

  RETRYABLE_ERRORS = [Faraday::ConnectionFailed, Faraday::TimeoutError].freeze

  # Unlike MessageDeliveryJob, a final failure here has nothing to mark
  # "failed" on (there's no reply Message yet to fail) -- just log it.
  # The visitor/customer simply doesn't get an AI reply for this
  # message; a human agent picking up the conversation normally is the
  # fallback, same as if Captain's own widget had been down.
  retry_on(*RETRYABLE_ERRORS, wait: :polynomially_longer, attempts: 5) do |job, error|
    Rails.logger.error("inbox-api: CaptainAiReplyJob failed for message #{job.arguments.first} after #{job.executions} attempt(s): #{error.class}: #{error.message}")
  end

  def perform(message_id)
    message = Message.find_by(id: message_id)
    return unless message # deleted since enqueue -- nothing to reply to

    conversation = message.conversation
    inbox = conversation.inbox
    return unless inbox.captain_ai_enabled?
    return if conversation.pending?
    # NOT `conversation.assignee_uuid.present?` -- Inbox#enable_auto_assignment?
    # defaults to true (schema.rb), so the instant a conversation is created
    # on any inbox that has agent members, Conversation#run_auto_assignment
    # (see that model) silently sets assignee_uuid before this job's first
    # message even lands, with no notification of any kind sent to that
    # agent (inbox-api has no assignment-notification mailer/job at all).
    # The old assignee_uuid check therefore made Captain permanently silent
    # on every inbox that has agents assigned to it -- working only on an
    # inbox with no agent members (nothing for auto-assignment to assign),
    # not because Captain was tied to a specific account. Checking for an
    # actual outgoing agent message instead only defers to a human once one
    # has genuinely engaged, which is what "a human is handling this" should
    # mean here.
    return if conversation.messages.exists?(message_type: :outgoing, sender_type: "agent")

    # Idempotency -- a Sidekiq retry (or, in principle, a duplicate
    # enqueue for the same incoming message) must not produce a second
    # AI reply. Reuses the existing self-referential FK
    # (Message#in_reply_to_message_id, see its migration's header
    # comment) instead of a new dedup column/table.
    return if conversation.messages.where(in_reply_to_message_id: message.id).exists?

    response = request_reply(inbox: inbox, message: message, conversation: conversation)
    return unless response

    reply_text = response["reply"].to_s
    return if reply_text.blank? # AI disabled for this assistant, or nothing to say

    # Step 10 fix: the `.where(in_reply_to_message_id: ...).exists?` guard
    # above is a fast-path for the common case, but it is check-then-act
    # and cannot by itself stop two concurrent executions of this exact
    # job (a Sidekiq retry racing the original attempt) from both
    # reaching this line. index_messages_on_in_reply_to_message_id_agent_bot
    # (see its migration) is the actual safety net: a second concurrent
    # insert for the same message.id raises RecordNotUnique instead of
    # creating a duplicate reply, and that loser simply stands down --
    # exactly the same outcome as if its own pre-check above had caught
    # it a moment earlier.
    reply = begin
      conversation.messages.create!(
        company_uuid: conversation.company_uuid,
        inbox_id: conversation.inbox_id,
        sender_type: "agent_bot",
        message_type: :outgoing,
        content: reply_text,
        in_reply_to_message_id: message.id,
      )
    rescue ActiveRecord::RecordNotUnique
      Rails.logger.info("inbox-api: CaptainAiReplyJob detected a concurrent duplicate reply for message #{message.id}; standing down.")
      return
    end
    conversation.update_last_activity!
    EventPublisher.message_created(reply)
    WebhookDeliveryService.deliver("message_created", reply.as_json, company_uuid: reply.company_uuid, inbox_id: reply.inbox_id)

    # Handoff: captain-api's AgentOrchestrator decided a human should
    # take over (e.g. the visitor asked for one, or hit a guardrail).
    # Reuses Conversation::STATUSES[:pending] -- Chatwoot's own "needs a
    # human" status, already in this schema/enum but not otherwise used
    # anywhere in this app yet -- rather than inventing a new column or
    # guessing at a specific assignee_uuid to fake-assign (there is no
    # real agent to assign here). Message#trigger_captain_ai_reply!'s own
    # guard already skips a `pending` conversation, so this also is what
    # stops further auto-replies on this thread.
    conversation.update!(status: "pending") if response["handoff"]

    deliver_to_channel!(conversation, reply)

    create_template_messages!(conversation: conversation, response: response)
  end

  private

  # Step 11 fix: captain-api's AgentOrchestrator can, in the same turn as
  # its text reply, queue "pending_templates" -- a lead/form/button/widget
  # UI a custom tool asked to present (CustomHttpTool#_present_template,
  # mcm-repos/captain-api/app/services/tools/custom_http_tool.py). The old
  # Captain widget bridge (widget_public.py's own #public_post_message)
  # already turns each one into its own captain_messages row with that
  # exact `content_type`/`content_attributes` shape. This job used to just
  # drop `response["pending_templates"]` on the floor entirely -- found
  # live while verifying Step 6/11, captain-api's own reply already
  # included them (see /internal/captain/reply's response shape), inbox-api
  # simply never read the key. Fixed the same way the main text reply
  # already works: each queued template becomes its own real, channel-
  # agnostic Inbox `Message` (content_type/content_attributes are actual
  # columns on this table, not a captain-specific format) -- not a captain_
  # messages row, and not any kind of raw Python object serialization.
  #
  # Deliberately NOT set on `in_reply_to_message_id`: that column now has
  # a unique index scoped to sender_type "agent_bot" (Step 10's dedup
  # fix) that already claims message.id for the main `reply` above -- a
  # second agent_bot row referencing the same id would violate it. These
  # rows don't need their own idempotency key: they only ever get created
  # in the same run that already won the primary reply's uniqueness race,
  # so a losing concurrent run never reaches this method at all.
  def create_template_messages!(conversation:, response:)
    templates = response["pending_templates"]
    return if templates.blank?

    templates.each do |t|
      next if t.blank?

      template_msg = conversation.messages.create!(
        company_uuid: conversation.company_uuid,
        inbox_id: conversation.inbox_id,
        sender_type: "agent_bot",
        message_type: :outgoing,
        content: "",
        content_type: t["content_type"],
        content_attributes: t["content_attributes"] || {},
      )
      conversation.update_last_activity!
      EventPublisher.message_created(template_msg)
      WebhookDeliveryService.deliver("message_created", template_msg.as_json, company_uuid: template_msg.company_uuid, inbox_id: template_msg.inbox_id)
      deliver_to_channel!(conversation, template_msg)
    rescue StandardError => e
      Rails.logger.error("inbox-api: CaptainAiReplyJob failed to create a pending_templates message on conversation #{conversation.id}: #{e.message}")
    end
  end

  def request_reply(inbox:, message:, conversation:)
    body = {
      assistant_id: inbox.captain_assistant_id,
      company_uuid: inbox.company_uuid,
      message: message.content.to_s,
      history: build_history(conversation, before_id: message.id),
      conversation: {
        id: conversation.id,
        inbox_id: conversation.inbox_id,
        status: conversation.status,
        # captain-api keeps Markdown links only where the channel renders them.
        channel_type: inbox.channel_type,
      },
      contact: { uuid: conversation.contact_uuid }.compact,
    }

    response = connection.post("/internal/captain/reply") do |req|
      req.headers["Authorization"] = "Bearer #{private_call_secret}"
      req.body = body
    end

    unless response.success?
      Rails.logger.error("inbox-api: CaptainAiReplyJob captain-api call failed (#{response.status}) for message #{message.id}: #{response.body}")
      return nil
    end

    response.body
  end

  # Channel-agnostic conversation history, built entirely from Inbox's
  # own Conversation/Message rows -- the same canonical, user-visible
  # history the standard Chat screen shows, not a copy of anything
  # captain-api owns. Mirrors widget_public.py's _recent_history() shape
  # exactly ({"role": "user"|"assistant", "content": ...}, oldest first,
  # capped at MAX_HISTORY_MESSAGES) so AgentOrchestrator sees the same
  # input shape regardless of caller. Template/private/system messages
  # are excluded -- they're not part of the actual back-and-forth an LLM
  # should be conditioned on.
  def build_history(conversation, before_id:)
    scope = conversation.messages.where("messages.id < ?", before_id).order(id: :desc).limit(MAX_HISTORY_MESSAGES)
    scope.to_a.reverse.filter_map do |m|
      if m.incoming? && m.sender_type == "contact"
        { role: "user", content: m.content.to_s }
      elsif m.outgoing? && !m.private? && %w[agent agent_bot].include?(m.sender_type)
        { role: "assistant", content: m.content.to_s }
      end
    end.select { |h| h[:content].present? }
  end

  # Deliberately minimal, same convention as MacroExecutionService's own
  # #deliver_to_channel! (see that file's header comment for why this
  # isn't shared as a common helper -- each call site already duplicates
  # this one small method rather than the other way around). Website
  # Widget/Api channels don't define `deliver_message!` at all (pulled
  # via polling, not pushed) so this is a no-op for them -- exactly the
  # cross-channel behavior Phase E asks for: Website gets the reply via
  # the existing #web_widget_poll it already reads, every other channel
  # gets it pushed the same way a human agent's reply already is.
  def deliver_to_channel!(conversation, message)
    channel = conversation.inbox.channel
    return unless channel.respond_to?(:deliver_message!)

    MessageDeliveryJob.perform_later(channel, message)
  rescue StandardError => e
    Rails.logger.error("inbox-api: CaptainAiReplyJob failed to enqueue outbound delivery for message #{message.id}: #{e.message}")
  end

  def connection
    base_url = ENV.fetch("CAPTAIN_API_URL", "http://localhost:8000")
    Faraday.new(url: base_url) do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end

  def private_call_secret
    ENV.fetch("PRIVATE_CALL_SECRET", "")
  end
end
