# Ported from Floatchat-web-app's
# app/workers/broadcasting/rcs_broadcast_launch_worker.rb (Sidekiq::Worker
# there; ActiveJob here to match this app's own job convention -- see
# ApplicationJob's header comment). Enqueued by
# Api::RcsCampaignsController#create (immediate send) and by
# `bin/rails broadcasting:dispatch_scheduled_rcs` (lib/tasks/broadcasting.rake)
# once a scheduled campaign's time comes due.
module Broadcasting
  class RcsBroadcastLaunchJob < ApplicationJob
    queue_as :broadcasting

    def perform(campaign_id, user_uuid = nil)
      campaign = Broadcasting::RcsCampaign.find_by(id: campaign_id)
      return unless campaign
      return unless %w[queued scheduled].include?(campaign.status)

      Broadcasting::Rcs::BulkSendService.new(campaign: campaign, user_uuid: user_uuid).call
    end
  end
end
