# Ported from Floatchat-web-app's
# app/services/broadcasting/whatsapp/settlement_service.rb. Same one-time-claim
# shape: only once no recipient is left non-terminal does the campaign flip
# to its final status, and only the claimer of that flip issues the bundled
# refund for the failures. Safe to call repeatedly and concurrently.
#
# Called from: Broadcasting::WhatsappBroadcastJob (after every send/failure)
# and the cancel endpoint (which marks the unsent failed first).
module Broadcasting
  module Whatsapp
    class SettlementService
      def initialize(campaign:)
        @campaign = campaign
      end

      def call
        @campaign.reload
        return unless @campaign.status_sending? || @campaign.status_cancelled?

        if @campaign.status_cancelled?
          @campaign.recipients.where(status: Broadcasting::WhatsappRecipient::NON_TERMINAL_STATUSES)
                   .update_all(status: "failed", error_message: "Campaign cancelled", failed_at: Time.current, updated_at: Time.current)
        elsif @campaign.recipients.where(status: Broadcasting::WhatsappRecipient::NON_TERMINAL_STATUSES).exists?
          return
        end

        sent_count = @campaign.recipients.where(status: %w[sent delivered read]).count
        failed_count = @campaign.recipients.status_failed.count
        final_status = if @campaign.status_cancelled?
                         "cancelled"
                       else
                         sent_count.positive? ? "sent" : "failed"
                       end

        claimed = Broadcasting::WhatsappCampaign.where(id: @campaign.id, status: %w[sending cancelled], completed_at: nil)
                                                 .update_all(status: final_status, completed_at: Time.current,
                                                             sent_count: sent_count, failed_count: failed_count,
                                                             updated_at: Time.current)
        return unless claimed.positive?

        refund_amount = (@campaign.cost_per_message * failed_count).round(4)
        BroadcastBillingService.new(company_uuid: @campaign.company_uuid)
                               .refund(refund_amount, reference: "whatsapp_campaign_#{@campaign.id}")
      end
    end
  end
end
