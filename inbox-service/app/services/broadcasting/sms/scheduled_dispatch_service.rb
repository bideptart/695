# Finds due scheduled SMS campaigns and queues them for send.
# Invoked every minute by Broadcasting::Sms::DispatchDueCampaignsJob (and also
# when a single campaign's wait_until job fires via ScheduleCampaignJob).
module Broadcasting
  module Sms
    class ScheduledDispatchService
      def call
        Broadcasting::SmsCampaign.pending_schedule.find_each do |campaign|
          dispatch!(campaign)
        rescue StandardError => e
          Rails.logger.error("[Broadcasting::Sms::ScheduledDispatchService] campaign=#{campaign.id} #{e.class}: #{e.message}")
        end
      end

      def dispatch!(campaign)
        claimed = Broadcasting::SmsCampaign.where(id: campaign.id, status: "scheduled")
                                           .where("scheduled_at <= ?", Time.current)
                                           .update_all(status: "queued", updated_at: Time.current)
        return false if claimed.zero?

        campaign.reload
        result = Broadcasting::Sms::CampaignSendService.new(campaign: campaign).call
        begin
          clone = campaign.clone_for_next_occurrence
          Broadcasting::Sms::ScheduleCampaignJob.enqueue(clone) if clone
        rescue StandardError => e
          Rails.logger.error("[Broadcasting::Sms::ScheduledDispatchService] next occurrence campaign=#{campaign.id}: #{e.message}")
        end
        result
      end
    end
  end
end
