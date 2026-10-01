# Minute sweep for due scheduled SMS campaigns. Self-reschedules so we
# don't need sidekiq-cron. Sidekiq server startup kicks the chain off
# (see config/initializers/sidekiq.rb). Redis NX lock keeps multi-process
# Sidekiq from running duplicate concurrent sweeps.
module Broadcasting
  module Sms
    class DispatchDueCampaignsJob < ApplicationJob
      queue_as :default

      LOCK_KEY = "sms:dispatch_due_campaigns_lock"
      LOCK_TTL = 50
      INTERVAL = 1.minute

      def perform
        return unless acquire_lock?

        begin
          Broadcasting::Sms::ScheduledDispatchService.new.call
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
end
