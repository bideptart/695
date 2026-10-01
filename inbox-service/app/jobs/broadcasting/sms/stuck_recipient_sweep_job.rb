# Safety net for the async SMS outcome pipeline (see
# Broadcasting::Sms::BroadcastSendJob's header comment): smpp-gateway
# accepts a batch and reports each recipient's real outcome later via
# webhooks/smpp_gateway -> Webhooks::SmppGatewayEventsJob. If the gateway
# crashes or drops an outcome somewhere between accepting a submit and
# posting it back, a recipient can be left claimed 'sending' with nothing
# left to ever move it further. The rate-limiter requeue path
# (Broadcasting::CompanyRateLimiter, see BroadcastSendJob) has a related
# gap: a rate-limited recipient goes back to 'queued', not 'sending', so
# it isn't caught by this sweep -- but if the requeue job itself were lost,
# nothing else currently re-picks up a 'queued' row either. This job only
# covers the 'sending' side of that.
#
# That matters because Broadcasting::Sms::CampaignProgressService only
# ever marks a campaign 'sent'/'failed' once no recipient is left in a
# non-terminal status -- without this sweep, one lost outcome leaves that
# campaign stuck 'sending' forever. This job reclaims recipients that have
# sat in 'sending' too long and fails them so the campaign can complete.
#
# Ported from Floatchat-web-app's Broadcasting::SmsStuckRecipientSweepWorker
# (a Sidekiq::Worker registered there via Sidekiq-Cron, queue:
# :broadcasting_scheduler). This app has no sidekiq-cron and no
# broadcasting_scheduler queue, so it follows
# Broadcasting::Sms::DispatchDueCampaignsJob's own self-rescheduling
# pattern instead: kicked off once at Sidekiq server startup (see
# config/initializers/sidekiq.rb), self-reschedules every INTERVAL, and
# uses a Redis NX lock so multi-process Sidekiq can't run duplicate
# concurrent sweeps. Runs on :broadcasting rather than a dedicated
# scheduler queue nothing polls -- both the main worker
# (config/sidekiq.yml) and the dedicated broadcast worker
# (config/sidekiq_broadcasting.yml) already poll :broadcasting, so either
# one can pick this up.
#
# Moved to app/jobs/broadcasting/sms/ (was app/jobs/sms/, and referenced
# Sms::CampaignProgressService / SmsRecipient with no Broadcasting::
# prefix -- both would have raised NameError, since this app renamed to
# the Broadcasting:: namespace and neither class exists under the old
# names). Zeitwerk autoloads a class's nesting from its file path, so
# Broadcasting::Sms::StuckRecipientSweepJob has to live under
# app/jobs/broadcasting/sms/, not app/jobs/sms/ -- those aren't
# interchangeable the way a namespace-only rename might suggest. This job
# never ran in production (it was dead code, never wired into
# config/initializers/sidekiq.rb's startup block until now), so unlike
# Sms::BroadcastSendJob it needs no app/jobs/sms/ alias for
# already-serialized payloads -- nothing was ever enqueued under the old
# class name.
module Broadcasting
  module Sms
    class StuckRecipientSweepJob < ApplicationJob
      queue_as :broadcasting

      LOCK_KEY = "sms:stuck_recipient_sweep_lock"
      LOCK_TTL = 250
      INTERVAL = 5.minutes

      # Generous on purpose, matching the reference: normal outcome
      # reporting is a submit_sm round trip plus at most a few seconds of
      # gateway-side retry backoff, well under this. This only needs to
      # catch "nothing is ever coming" -- a legitimately slow-but-recovering
      # campaign shouldn't get swept.
      STUCK_AFTER_MINUTES = ENV.fetch("SMS_SWEEP_STUCK_AFTER_MINUTES", "15").to_i

      ERROR_MESSAGE = "No delivery outcome received (stuck-recipient sweep)".freeze

      def perform
        return unless acquire_lock?

        begin
          sweep!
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

      def sweep!
        swept = claim_stuck_recipients!
        return if swept.empty?

        campaign_ids = swept.map(&:sms_campaign_id).uniq
        Rails.logger.warn(
          "[Broadcasting::Sms::StuckRecipientSweepJob] swept #{swept.size} recipient(s) stuck in 'sending' " \
          "across #{campaign_ids.size} campaign(s)"
        )
        campaign_ids.each { |id| Broadcasting::Sms::CampaignProgressService.touch(id) }
      end

      # One UPDATE ... WHERE ... RETURNING, not load-then-write -- same
      # reasoning as the claim guards in BroadcastSendJob and
      # Webhooks::SmppGatewayEventsJob: a real outcome can land in the gap
      # between reading a row and writing it, and only a WHERE clause (not a
      # Ruby check on a possibly-stale in-memory value) is safe against
      # that race. The WHERE's status = 'sending' check means this can never
      # clobber a row a real outcome already resolved.
      def claim_stuck_recipients!
        Broadcasting::SmsRecipient.find_by_sql([<<~SQL.squish, ERROR_MESSAGE, STUCK_AFTER_MINUTES])
          UPDATE sms_recipients
          SET status = 'failed', error_message = ?, failed_at = NOW(), updated_at = NOW()
          WHERE status = 'sending'
            AND updated_at < NOW() - (INTERVAL '1 minute' * ?)
          RETURNING id, sms_campaign_id
        SQL
      end
    end
  end
end
