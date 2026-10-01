# Ported from Floatchat-web-app's
# app/services/broadcasting/cascade/dlr_handler_service.rb, minus refund
# handling (no wallet subsystem in this build). Called from each channel's
# existing webhook-processing path alongside its own logic -- see the call
# sites in InfobipWebhookProcessing#process_infobip_status_update!,
# WhatsappWebhookProcessing#process_whatsapp_status!,
# Api::WebhooksController#twilio_status, and
# Webhooks::SmppGatewayEventsJob#handle_dlr! -- so an attempt resolves the
# moment a real delivery receipt arrives, without waiting for its timeout.
module Broadcasting
  module Cascade
    class DlrResolver
      # Returns true once a matching 'sent' attempt was found and resolved,
      # false when nothing matched -- callers use this to fall through to
      # their own (non-cascade) handling when it returns false.
      def self.resolve!(provider_message_id:, status:, status_reason: nil)
        return false if provider_message_id.blank?
        return false unless %w[delivered failed].include?(status)

        attempt = Broadcasting::CascadeAttempt.where(status: "sent", provider_message_id: provider_message_id.to_s).first
        return false unless attempt

        attempt.update!(status: status, status_reason: status_reason, final_status_at: Time.current)
        Broadcasting::Cascade::ExecutionService.new(campaign: attempt.campaign).evaluate_attempt(attempt)
        true
      rescue StandardError => e
        Rails.logger.error("[Broadcasting::Cascade::DlrResolver] failed for provider_message_id=#{provider_message_id}: #{e.message}")
        true
      end
    end
  end
end
