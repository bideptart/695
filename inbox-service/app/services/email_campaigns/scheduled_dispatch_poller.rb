# In-process stand-in for Floatchat's BroadcastingSchedulerWorker /
# sidekiq-cron. This app has no sidekiq-cron gem (see sla.rake /
# broadcasting.rake), so the Sidekiq server process itself owns a
# lightweight poll loop that hits EmailCampaigns::ScheduledDispatchService
# every INTERVAL.
#
# Intentionally does NOT use ActiveJob `wait`/`wait_until` to reschedule
# itself — those land in Sidekiq's `schedule` ZSET, which is the same
# mechanism that has been failing to drain for email campaigns. A plain
# Thread + sleep keeps the poller independent of that path.
class EmailCampaigns::ScheduledDispatchPoller
  INTERVAL = 30

  class << self
    def start!
      return if @thread&.alive?

      @stop = false
      @thread = Thread.new do
        Thread.current.name = "email-campaign-schedule-poller"
        # Brief delay so the Sidekiq heartbeat / Redis pool are up first.
        sleep 5
        until @stop
          begin
            EmailCampaigns::ScheduledDispatchService.new.call
          rescue StandardError => e
            Sidekiq.logger.error(
              "email-campaign-schedule-poller: #{e.class}: #{e.message}",
            )
          end
          sleep INTERVAL
        end
      end
    end

    def stop!
      @stop = true
    end
  end
end
