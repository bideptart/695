# Derives campaign counters from recipient rows and publishes a socket
# event. Throttled so a burst of DLRs does not flood NATS.
module Broadcasting
  module Sms
    class CampaignProgressService
      THROTTLE_SECONDS = 2

      def self.touch(campaign_id)
        key = "sms_campaign_progress:#{campaign_id}"
        return if Rails.cache.read(key)

        Rails.cache.write(key, true, expires_in: THROTTLE_SECONDS.seconds)
        flush(campaign_id)
      end

      def self.flush(campaign_id)
        campaign = Broadcasting::SmsCampaign.find_by(id: campaign_id)
        return unless campaign

        counts = Broadcasting::SmsRecipient.where(sms_campaign_id: campaign.id).group(:status).count
        sent = counts.fetch("sent", 0) + counts.fetch("delivered", 0) + counts.fetch("failed", 0)
        delivered = counts.fetch("delivered", 0)
        failed = counts.fetch("failed", 0)
        total = campaign.total_recipients.positive? ? campaign.total_recipients : counts.values.sum

        attrs = {
          sent_count: sent,
          delivered_count: delivered,
          failed_count: failed,
          total_recipients: total
        }

        terminal = %w[sent delivered failed blocked unsubscribed]
        remaining = Broadcasting::SmsRecipient.where(sms_campaign_id: campaign.id)
                                              .where.not(status: terminal)
                                              .exists?

        if campaign.status.in?(%w[sending preparing queued]) && !remaining
          attrs[:status] = failed.positive? && delivered.zero? && sent == failed ? "failed" : "sent"
          attrs[:completed_at] = Time.current
        end

        campaign.update!(attrs)
        EventPublisher.sms_campaign_updated(campaign)
      end
    end
  end
end
