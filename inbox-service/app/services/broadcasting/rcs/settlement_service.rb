# Ported from Floatchat-web-app's app/services/broadcasting/rcs/settlement_service.rb.
# Billing refund (Billing::BroadcastBatchRefundService) is dropped -- no
# wallet subsystem in this build -- so this only flips the campaign's
# final status and publishes the update; there is nothing to bundle-refund.
#
# Settles a campaign only once every recipient has reached a truly final
# outcome (delivered, read, or failed), not merely once every send was
# attempted -- a recipient in 'sent' has been accepted by Infobip but its
# real outcome is still unknown until the DLR arrives.
#
# Called from:
#   - RcsBroadcastWorker (after every individual send/failure)
#   - the Infobip webhook processing (each DLR -- the last one to land settles)
#   - BulkSendService (once, right after the campaign flips to 'sending',
#     covering workers that finished before that flip)
#
# Safe to call repeatedly/concurrently -- the `where.not(status: TERMINAL)`
# claim below makes settling an already-terminal campaign a no-op.
module Broadcasting
  module Rcs
    class SettlementService
      NON_TERMINAL_STATUSES = %w[pending queued sending sent].freeze
      TERMINAL_STATUSES = %w[sent failed cancelled].freeze

      def initialize(campaign:)
        @campaign = campaign
      end

      def call
        @campaign.reload
        return unless @campaign.status_sending?
        return if @campaign.recipients.where(status: NON_TERMINAL_STATUSES).exists?

        final_status = @campaign.recipients.where(status: %w[delivered read]).exists? ? "sent" : "failed"
        claimed = @campaign.class.where(id: @campaign.id).where.not(status: TERMINAL_STATUSES)
                            .update_all(status: final_status, completed_at: Time.current) # rubocop:disable Rails/SkipsModelValidations
        return unless claimed.positive?

        @campaign.reload
        EventPublisher.broadcasting_campaign_updated(@campaign, channel: "rcs")
      end
    end
  end
end
