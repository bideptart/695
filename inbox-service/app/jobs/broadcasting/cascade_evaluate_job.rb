# Ported from Floatchat-web-app's
# app/workers/broadcasting/cascade_evaluate_worker.rb (Sidekiq::Worker
# there; ActiveJob here). Refund handling is dropped (no wallet subsystem).
module Broadcasting
  class CascadeEvaluateJob < ApplicationJob
    queue_as :broadcasting

    def perform(attempt_id)
      attempt = Broadcasting::CascadeAttempt.find_by(id: attempt_id)
      return unless attempt

      # A DLR webhook may have already resolved this attempt -- nothing to do.
      return if Broadcasting::CascadeAttempt::FINAL_STATUSES.include?(attempt.status) && !attempt.status_sent?

      # Still in 'sent' state -- timed out waiting for a delivery receipt.
      if attempt.status_sent?
        attempt.update!(status: "timed_out", final_status_at: Time.current)
      end

      Broadcasting::Cascade::ExecutionService.new(campaign: attempt.campaign).evaluate_attempt(attempt)
    end
  end
end
