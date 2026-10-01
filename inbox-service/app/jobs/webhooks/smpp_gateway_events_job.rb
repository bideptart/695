# Backgrounds Api::SmppGatewayWebhookController#events.
# Always audits via SmppGatewayEvent.record!. For broadcast outcomes
# (message-submitted / message-submit-failed / message-delivered /
# message-failed) also updates the matching Broadcasting::SmsRecipient by recipientId.
module Webhooks
  class SmppGatewayEventsJob < ApplicationJob
    queue_as :webhooks

    include InboundWebhookHelpers

    DLR_EVENTS = %w[message-delivered message-failed].freeze
    SUBMIT_EVENTS = %w[message-submitted message-submit-failed].freeze
    SUPPORTED = (DLR_EVENTS + SUBMIT_EVENTS).freeze

    def perform(event)
      payload = event.respond_to?(:deep_symbolize_keys) ? event.deep_symbolize_keys : event
      safely { SmppGatewayEvent.record!(payload) }
      safely { apply_recipient_outcome!(payload) }
    end

    private

    def apply_recipient_outcome!(params)
      type = params[:type].to_s
      return unless SUPPORTED.include?(type)

      if SUBMIT_EVENTS.include?(type)
        handle_submit!(params)
      else
        handle_dlr!(params)
      end
    end

    def handle_submit!(params)
      return handle_cascade_submit!(params) if cascade_recipient_id?(params[:recipientId])

      recipient = Broadcasting::SmsRecipient.find_by(id: params[:recipientId])
      return unless recipient

      if params[:type] == "message-submitted"
        message_id = params.dig(:message, :id)
        claimed = Broadcasting::SmsRecipient.where(id: recipient.id)
                              .where.not(status: %w[sent delivered failed])
                              .update_all(
                                status: "sent",
                                sent_at: Time.current,
                                provider_message_id: message_id,
                                updated_at: Time.current
                              )
        if claimed.zero? && recipient.provider_message_id.blank? && message_id.present?
          recipient.update!(provider_message_id: message_id)
        end
      else
        Broadcasting::SmsRecipient.where(id: recipient.id)
                    .where.not(status: %w[sent delivered failed])
                    .update_all(
                      status: "failed",
                      error_message: (params[:error] || params[:description] || "submit failed").to_s.truncate(500),
                      failed_at: Time.current,
                      updated_at: Time.current
                    )
      end

      Broadcasting::Sms::CampaignProgressService.touch(recipient.sms_campaign_id)
    end

    def handle_dlr!(params)
      return handle_cascade_dlr!(params) if cascade_recipient_id?(params[:recipientId])

      message_id = params.dig(:message, :id)
      recipient = if params[:recipientId].present?
                    Broadcasting::SmsRecipient.find_by(id: params[:recipientId]) ||
                      Broadcasting::SmsRecipient.find_by(provider_message_id: message_id)
                  else
                    Broadcasting::SmsRecipient.find_by(provider_message_id: message_id)
                  end
      return unless recipient

      applied = if params[:type] == "message-delivered"
                  Broadcasting::SmsRecipient.where(id: recipient.id)
                              .where.not(status: "delivered")
                              .update_all(status: "delivered", delivered_at: Time.current, updated_at: Time.current)
                              .positive?
                else
                  error = "#{params[:errorCode]} - #{params[:description]}"
                  Broadcasting::SmsRecipient.where(id: recipient.id)
                              .where.not(status: %w[delivered failed])
                              .update_all(
                                status: "failed",
                                error_message: error.to_s.truncate(500),
                                failed_at: Time.current,
                                updated_at: Time.current
                              )
                              .positive?
                end

      Broadcasting::Sms::CampaignProgressService.touch(recipient.sms_campaign_id) if applied
    end

    # Cascade Broadcasting -- Broadcasting::Cascade::Dispatcher submits SMS
    # stack sends with a "cascade-<attempt id>" recipientId token instead of
    # a real SmsRecipient id (a cascade attempt has no SmsRecipient row), so
    # smpp-gateway's submit/DLR events for those sends need routing here
    # instead of the SmsRecipient lookup above.
    def cascade_recipient_id?(recipient_id)
      recipient_id.to_s.start_with?("cascade-")
    end

    def cascade_attempt_for(recipient_id)
      attempt_id = recipient_id.to_s.delete_prefix("cascade-")
      Broadcasting::CascadeAttempt.find_by(id: attempt_id, status: "sent")
    end

    def handle_cascade_submit!(params)
      attempt = cascade_attempt_for(params[:recipientId])
      return unless attempt

      if params[:type] == "message-submitted"
        message_id = params.dig(:message, :id)
        attempt.update!(provider_message_id: message_id) if message_id.present? && attempt.provider_message_id.blank?
      else
        attempt.update!(status: "failed", status_reason: (params[:error] || params[:description] || "submit failed").to_s.truncate(500), final_status_at: Time.current)
        Broadcasting::Cascade::ExecutionService.new(campaign: attempt.campaign).evaluate_attempt(attempt)
      end
    end

    def handle_cascade_dlr!(params)
      attempt = cascade_attempt_for(params[:recipientId])
      return unless attempt

      if params[:type] == "message-delivered"
        attempt.update!(status: "delivered", final_status_at: Time.current)
        Broadcasting::Cascade::ExecutionService.new(campaign: attempt.campaign).evaluate_attempt(attempt)
      else
        error = "#{params[:errorCode]} - #{params[:description]}"
        attempt.update!(status: "failed", status_reason: error.to_s.truncate(500), final_status_at: Time.current)
        Broadcasting::Cascade::ExecutionService.new(campaign: attempt.campaign).evaluate_attempt(attempt)
      end
    end
  end
end
