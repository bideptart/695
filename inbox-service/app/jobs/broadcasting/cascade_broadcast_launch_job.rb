# Ported from Floatchat-web-app's
# app/workers/broadcasting/cascade_broadcast_launch_worker.rb (Sidekiq::Worker
# there; ActiveJob here, matching this app's own job convention). Enqueued
# by Api::CascadeCampaignsController#start/#resume, and by
# `bin/rails broadcasting:dispatch_scheduled` once a scheduled campaign's
# time comes due.
module Broadcasting
  class CascadeBroadcastLaunchJob < ApplicationJob
    queue_as :broadcasting

    def perform(campaign_id)
      campaign = Broadcasting::CascadeCampaign.find_by(id: campaign_id)
      return unless campaign
      return unless %w[draft scheduled].include?(campaign.status)

      Broadcasting::Cascade::ExecutionService.new(campaign: campaign).start!
    end
  end
end
