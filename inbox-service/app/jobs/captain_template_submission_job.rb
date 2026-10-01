# frozen_string_literal: true

# The async half of a visitor's custom-action-widget submission/call_tool
# click. Api::WebhooksController#web_widget_submit_template enqueues this
# after verifying the submitted message_id/custom_tool_id actually belong
# to the requesting visitor's own conversation; this job calls captain-api's
# own business logic (submission persistence for the Activity page,
# lead/form webhook delivery, call_tool HTTP invocation + polish) over the
# SAME internal HTTP boundary CaptainAiReplyJob already established for AI
# replies, and turns whatever captain-api hands back into real Inbox
# Message(s) -- captain-api never writes an inbox-api Message itself, same
# principle inbox_bridge_internal.py's own header comment states for
# /internal/captain/reply.
class CaptainTemplateSubmissionJob < ApplicationJob
  queue_as :default

  # Raised when captain-api returns a 5xx so that the normal retry_on path
  # picks it up, same as a connection-level failure.  4xx responses (tool not
  # found, bad request) are NOT raised here because retrying them would never
  # succeed — they are logged and silently dropped instead (see #request_submission).
  class CaptainApiServerError < StandardError; end

  RETRYABLE_ERRORS = [Faraday::ConnectionFailed, Faraday::TimeoutError, CaptainApiServerError].freeze

  # Same reasoning as CaptainAiReplyJob's own retry_on: a final failure here
  # has nothing to mark "failed" on -- the visitor's widget is already left
  # in its submitted/locked state client-side regardless of whether the
  # server-side side effects (webhook delivery, success message, call_tool)
  # actually ran.
  retry_on(*RETRYABLE_ERRORS, wait: :polynomially_longer, attempts: 5) do |job, error|
    Rails.logger.error("inbox-api: CaptainTemplateSubmissionJob failed for message #{job.arguments[2]} after #{job.executions} attempt(s): #{error.class}: #{error.message}")
  end

  def perform(inbox_id, conversation_id, message_id, custom_tool_id, values, invoked_tool_slug)
    inbox = Inbox.find_by(id: inbox_id)
    return unless inbox # deleted since enqueue -- nothing to reply to

    conversation = Conversation.where(inbox_id: inbox.id).find_by(id: conversation_id)
    return unless conversation

    response = request_submission(
      inbox: inbox, conversation: conversation, message_id: message_id,
      custom_tool_id: custom_tool_id, values: values, invoked_tool_slug: invoked_tool_slug
    )
    return unless response

    create_result_messages!(conversation: conversation, response: response)
  end

  private

  # Mirrors CaptainAiReplyJob#create_template_messages! exactly: each item
  # captain-api hands back becomes its own real, channel-agnostic outgoing
  # Message (content_type/content_attributes are actual columns on this
  # table, not a captain-specific format).
  def create_result_messages!(conversation:, response:)
    Array(response["messages"]).each do |m|
      next if m.blank? || m["content"].blank?

      message = conversation.messages.create!(
        company_uuid: conversation.company_uuid,
        inbox_id: conversation.inbox_id,
        sender_type: "agent_bot",
        message_type: :outgoing,
        content: m["content"],
        content_type: m["content_type"].presence || "text",
        content_attributes: m["content_attributes"] || {},
      )
      conversation.update_last_activity!
      EventPublisher.message_created(message)
      WebhookDeliveryService.deliver("message_created", message.as_json, company_uuid: message.company_uuid, inbox_id: message.inbox_id)
    rescue StandardError => e
      Rails.logger.error("inbox-api: CaptainTemplateSubmissionJob failed to create a result message on conversation #{conversation.id}: #{e.message}")
    end
  end

  def request_submission(inbox:, conversation:, message_id:, custom_tool_id:, values:, invoked_tool_slug:)
    body = {
      company_uuid: inbox.company_uuid,
      assistant_id: inbox.captain_assistant_id,
      conversation_id: conversation.id,
      message_id: message_id,
      custom_tool_id: custom_tool_id,
      values: values,
      invoked_tool_slug: invoked_tool_slug,
    }.compact

    response = connection.post("/internal/captain/template-submission") do |req|
      req.headers["Authorization"] = "Bearer #{private_call_secret}"
      req.body = body
    end

    unless response.success?
      if response.status >= 500
        # Transient server error — raise so retry_on kicks in (same behaviour as
        # a connection failure: we have not lost the job arguments, just hit a
        # temporarily unavailable upstream).
        raise CaptainApiServerError, "captain-api returned #{response.status} for message #{message_id}: #{response.body}"
      else
        # 4xx (tool not found, validation error) — retrying will never help.
        Rails.logger.error("inbox-api: CaptainTemplateSubmissionJob captain-api call failed (#{response.status}) for message #{message_id}: #{response.body}")
        return nil
      end
    end

    response.body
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
