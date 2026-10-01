# Ported from Floatchat-web-app's
# app/workers/broadcasting/cascade_stack_worker.rb (Sidekiq::Worker there;
# ActiveJob here). Billing/refund tracking is dropped (no wallet subsystem
# in this build) -- this job only dispatches one stack attempt and records
# the outcome. Dispatch itself is delegated to
# Broadcasting::Cascade::Dispatcher (this app's own addition -- the
# reference called providers directly here).
module Broadcasting
  class CascadeStackJob < ApplicationJob
    queue_as :broadcasting

    def perform(recipient_id, stack_id)
      recipient = Broadcasting::CascadeRecipient.find_by(id: recipient_id)
      stack = Broadcasting::CascadeStack.find_by(id: stack_id)
      return unless recipient && stack

      campaign = stack.campaign
      return if recipient.campaign_id != campaign.id
      return if Broadcasting::CascadeAttempt.exists?(recipient_id: recipient_id, stack_id: stack_id)
      # The campaign (or this specific recipient) may have been cancelled
      # after this job was already enqueued -- e.g. staggered first-stack
      # sends, or a fallback to the next stack queued moments before cancel
      # came in. Don't dispatch a message for a cascade that was called off.
      return if campaign.status_cancelled? || recipient.status_cancelled?

      attempt = begin
        Broadcasting::CascadeAttempt.create!(
          company_uuid: recipient.company_uuid,
          recipient: recipient,
          stack: stack,
          campaign: campaign,
          channel: stack.channel,
          status: "sent",
          sent_at: Time.current,
          evaluate_at: stack.timeout_minutes.minutes.from_now
        )
      rescue ActiveRecord::RecordNotUnique
        return
      end

      begin
        result = Broadcasting::Cascade::Dispatcher.new(stack: stack, recipient: recipient, attempt_token: attempt.id).call
        attempt.update!(provider_message_id: result[:provider_message_id], inbox_id: result[:inbox_id])

        if result[:resolved_status].present?
          attempt.update!(status: result[:resolved_status], final_status_at: Time.current)
          Broadcasting::Cascade::ExecutionService.new(campaign: campaign).evaluate_attempt(attempt)
        else
          Broadcasting::CascadeEvaluateJob.set(wait_until: attempt.evaluate_at).perform_later(attempt.id)
        end
      rescue StandardError => e
        Rails.logger.error("[Broadcasting::CascadeStackJob] stack=#{stack_id} recipient=#{recipient_id} failed: #{e.message}")
        attempt.update!(status: "error", status_reason: e.message.to_s.truncate(500), final_status_at: Time.current)
        Broadcasting::Cascade::ExecutionService.new(campaign: campaign).evaluate_attempt(attempt)
      end
    end
  end
end
