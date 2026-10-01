# 5-minute WhatsApp template status poll (Meta Cloud + Twilio Content).
# Self-reschedules like Broadcasting::Sms::DispatchDueCampaignsJob so we don't need
# sidekiq-cron. Sidekiq server startup kicks the chain off
# (config/initializers/sidekiq.rb). Redis NX lock keeps multi-process
# Sidekiq from running duplicate concurrent sweeps.
module Whatsapp
  class TemplatesSyncPollJob < ApplicationJob
    queue_as :default

    LOCK_KEY = "whatsapp:templates_sync_poll_lock"
    LOCK_TTL = 270 # slightly under INTERVAL so a dead worker doesn't block forever
    INTERVAL = 5.minutes

    def perform
      return unless acquire_lock?

      begin
        Channels::Whatsapp::TemplatesSyncSchedulerJob.perform_now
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
