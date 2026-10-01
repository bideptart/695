# Ported from Floatchat-web-app's
# app/workers/broadcasting/whatsapp_broadcast_launch_worker.rb (Sidekiq::Worker
# there; ActiveJob here — see Broadcasting::RcsBroadcastLaunchJob). Also how
# scheduled campaigns fire: the send endpoint enqueues this with
# `set(wait_until: scheduled_at)`, standing in for the source's minutely
# BroadcastingSchedulerWorker cron.
module Broadcasting
  class WhatsappBroadcastLaunchJob < ApplicationJob
    queue_as :broadcasting

    def perform(campaign_id)
      campaign = Broadcasting::WhatsappCampaign.find_by(id: campaign_id)
      return if campaign.nil?

      # A scheduled campaign arrives here parked as 'scheduled'; flip it to
      # 'queued' so the bulk-send claim can take it. A cancelled/paused one
      # stays put — the WHERE makes this a no-op for them.
      Broadcasting::WhatsappCampaign.where(id: campaign.id, status: "scheduled").update_all(status: "queued")

      campaign.reload
      return unless campaign.sendable?

      Broadcasting::Whatsapp::BulkSendService.new(campaign: campaign).call
    end
  end
end
