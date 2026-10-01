# Finds due scheduled RCS/Cascade campaigns and queues them for send, and
# generates each RCS campaign's next recurring occurrence. Invoked every
# minute by Broadcasting::DispatchDueCampaignsJob (see that job's header
# comment for why -- no sidekiq-cron/sidekiq-scheduler gem in this app).
#
# Same logic `broadcasting:dispatch_scheduled` (lib/tasks/broadcasting.rake)
# already ran -- extracted here so both the rake task (manual/external-cron
# invocation) and the self-rescheduling job call one implementation.
module Broadcasting
  class ScheduledDispatchService
    def call
      Broadcasting::RcsCampaign.pending_schedule.find_each do |campaign|
        dispatch_rcs!(campaign)
      rescue StandardError => e
        Rails.logger.error("Broadcasting::ScheduledDispatchService: failed for rcs campaign #{campaign.id}: #{e.class}: #{e.message}")
      end

      Broadcasting::CascadeCampaign.pending_schedule.find_each do |campaign|
        dispatch_cascade!(campaign)
      rescue StandardError => e
        Rails.logger.error("Broadcasting::ScheduledDispatchService: failed for cascade campaign #{campaign.id}: #{e.class}: #{e.message}")
      end
    end

    private

    def dispatch_rcs!(campaign)
      # BulkSendService only claims a 'queued' campaign -- flip out of
      # 'scheduled' here so the dispatch actually goes through.
      campaign.update!(status: "queued")
      Broadcasting::RcsBroadcastLaunchJob.perform_later(campaign.id)
      generate_next_occurrence(campaign)
    end

    def dispatch_cascade!(campaign)
      campaign.update!(status: "draft")
      Broadcasting::CascadeBroadcastLaunchJob.perform_later(campaign.id)
    end

    # A failure here (e.g. a bad clone) must not abort the rest of the sweep --
    # every other due campaign still needs to dispatch. Cascade campaigns
    # don't recur, so only RCS calls this.
    def generate_next_occurrence(campaign)
      campaign.clone_for_next_occurrence
    rescue StandardError => e
      Rails.logger.error("Broadcasting::ScheduledDispatchService: failed to generate next occurrence for #{campaign.class.name}##{campaign.id}: #{e.message}")
    end
  end
end
