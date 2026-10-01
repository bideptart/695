# Fires one scheduled campaign when its scheduled_at arrives (ActiveJob
# wait_until). The minute sweep is the safety net if this job is delayed
# or Sidekiq was down; this path is the low-latency primary.
module Broadcasting
  module Sms
    class ScheduleCampaignJob < ApplicationJob
      queue_as :default

      def self.enqueue(campaign)
        return unless campaign&.status == "scheduled"
        return if campaign.scheduled_at.blank?

        wait_until = campaign.scheduled_at
        wait_until = Time.current if wait_until <= Time.current
        set(wait_until: wait_until).perform_later(campaign.id)
      end

      def perform(campaign_id)
        campaign = Broadcasting::SmsCampaign.find_by(id: campaign_id)
        return unless campaign&.status == "scheduled"
        return if campaign.scheduled_at.present? && campaign.scheduled_at > Time.current

        Broadcasting::Sms::ScheduledDispatchService.new.dispatch!(campaign)
      end
    end
  end
end
