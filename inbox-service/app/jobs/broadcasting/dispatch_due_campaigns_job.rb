# Minute sweep for due scheduled RCS/Cascade campaigns. Self-reschedules so
# we don't need sidekiq-cron -- same pattern as
# Broadcasting::Sms::DispatchDueCampaignsJob (see that job's header
# comment). Sidekiq server startup kicks the chain off (see
# config/initializers/sidekiq.rb). Redis NX lock keeps multi-process
# Sidekiq from running duplicate concurrent sweeps.
#
# This is what actually makes scheduled RCS/Cascade broadcasts dispatch in
# a real deployment: lib/tasks/broadcasting.rake's own dispatch_scheduled
# task only ever ran if something invoked it, and nothing in this app's
# deploy tooling (no cron, no Procfile clock process, no k8s CronJob) did.
module Broadcasting
  class DispatchDueCampaignsJob < ApplicationJob
    queue_as :default

    LOCK_KEY = "broadcasting:dispatch_due_campaigns_lock"
    LOCK_TTL = 50
    INTERVAL = 1.minute

    def perform
      return unless acquire_lock?

      begin
        Broadcasting::ScheduledDispatchService.new.call
      ensure
        release_lock
        self.class.set(wait: INTERVAL).perform_later
      end
    end

    private

    def acquire_lock?
      Sidekiq.redis { |c| c.set(LOCK_KEY, Process.pid.to_s, nx: true, ex: LOCK_TTL) }
    end

    def release_lock
      Sidekiq.redis { |c| c.del(LOCK_KEY) }
    rescue StandardError
      nil
    end
  end
end
