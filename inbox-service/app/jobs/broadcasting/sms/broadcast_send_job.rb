# Claims a slice of Broadcasting::SmsRecipient rows, partitions them against
# the company's SMS send-rate budget (Broadcasting::CompanyRateLimiter), and
# POSTs whatever's left under budget to smpp-gateway /send/batch in one
# call. Recipients over budget go back to 'queued' and retry in this same
# lane a second later.
#
# This partition/requeue step is what actually paces submission to a target
# TPS -- smpp-gateway's own BullMQ concurrency (SUBMIT_WORKER_CONCURRENCY)
# only bounds how many submit_sm calls it keeps in flight at once, it has no
# concept of "TPS" or of separate companies. Without this step (the
# situation before this change), every recipient in a claimed batch got
# submitted to the gateway in the same call, as fast as Sidekiq could claim
# batches, with nothing standing between this app and a burst that exceeds
# whatever the shared gateway/carrier can actually sustain.
#
# Outcomes arrive later via webhooks/smpp_gateway → SmppGatewayEventsJob
# (message-submitted / message-submit-failed).
#
# Ported from the reference Floatchat-web-app's
# Broadcasting::SmsBroadcastWorker (app/workers/broadcasting/
# sms_broadcast_worker.rb there), adapted to this app's ActiveJob +
# company_uuid shape. Unlike the reference, this job does not render or
# bulk-persist recipient bodies itself -- Broadcasting::Sms::
# CampaignSendService already renders each recipient's body up front, at
# insert time, which the earlier SMS broadcasting audit called out as a
# reasonable simplification worth keeping.
module Broadcasting
  module Sms
    class BroadcastSendJob < ApplicationJob
      queue_as :broadcasting

      def perform(recipient_ids)
        recipients = []
        recipients = claim_recipients!(Array(recipient_ids))
        return if recipients.empty?

        campaign_id = recipients.first.sms_campaign_id
        context = Broadcasting::Sms::SendContext.for(campaign_id)

        ready, deferred_ids = partition_by_rate_limit(recipients, context)
        requeue_rate_limited(deferred_ids, context[:company_uuid]) if deferred_ids.any?
        return if ready.empty?

        messages = ready.map { |recipient| message_for(recipient, context) }
        SmppGatewaySendService.new.send_batch(messages: messages)
      rescue StandardError => e
        if recipients.present?
          fail_batch!(recipients, e)
          Broadcasting::Sms::CampaignProgressService.touch(recipients.first.sms_campaign_id)
        end
        Rails.logger.error("[Broadcasting::Sms::BroadcastSendJob] #{e.class}: #{e.message}")
      end

      private

      def claim_recipients!(recipient_ids)
        return [] if recipient_ids.blank?

        Broadcasting::SmsRecipient.find_by_sql([<<~SQL.squish, recipient_ids])
          UPDATE sms_recipients
          SET status = 'sending', updated_at = NOW()
          WHERE id IN (?)
            AND status NOT IN ('sent', 'delivered', 'failed', 'sending')
          RETURNING *
        SQL
      end

      # acquire_batch reserves all of this job's slots in one round trip
      # instead of a per-recipient loop -- see CompanyRateLimiter's own
      # comment for why that matters at up to 1,000 recipients/job.
      def partition_by_rate_limit(recipients, context)
        allowed = Broadcasting::CompanyRateLimiter.acquire_batch(context[:company_uuid], :sms, context[:tps_limit], recipients.size)
        [recipients.first(allowed), recipients.drop(allowed).map(&:id)]
      end

      def requeue_rate_limited(recipient_ids, company_uuid)
        Broadcasting::SmsRecipient.where(id: recipient_ids, status: "sending").update_all(status: "queued", updated_at: Time.current)
        self.class.set(queue: Broadcasting::Lanes.queue_for(company_uuid), wait: 1.second).perform_later(recipient_ids)
      end

      def message_for(recipient, context)
        {
          recipient_id: recipient.id,
          from: context[:from],
          to: recipient.phone,
          text: recipient.rendered_body.presence || context[:body],
          gateway_id: context[:gateway_id],
          pe_id: context[:pe_id],
          template_id: context[:template_id]
        }
      end

      def fail_batch!(recipients, error)
        Broadcasting::SmsRecipient.where(id: recipients.map(&:id)).update_all(
          status: "failed",
          error_message: error.message.to_s.truncate(500),
          failed_at: Time.current,
          updated_at: Time.current
        )
      end
    end
  end
end
