# Queued after send_campaign; expands recipients and enqueues per-recipient
# delivery jobs. Thin stand-in for Floatchat's EmailBroadcastLaunchWorker
# (moderation skipped in this pass).
#
# Scheduled sends reach here two ways:
#   1. Fast-path: send/reschedule enqueues with `wait_until: scheduled_at`
#   2. Durable path: EmailCampaigns::ScheduledDispatchPoller (and the
#      email_campaigns:dispatch_scheduled rake task) sweeps due rows from
#      the DB and enqueues this job immediately — same idea as Floatchat's
#      Broadcasting::ScheduledDispatchService.
# This job owns the "scheduled" -> "queued" claim either way.
#
# Pause leaves any already-enqueued wait_until job alone on purpose. When it
# fires it sees "paused" and exits; #resume enqueues a fresh job.
#
# On `broadcasting`, not `deliveries` -- same reasoning as SMS/RCS/WhatsApp
# broadcast jobs: a large campaign launch and the per-recipient sends it
# fans out (EmailCampaignDeliveryJob, also moved off `deliveries`) shouldn't
# compete with time-sensitive one-off agent email replies for the same
# queue's threads.
class EmailCampaignLaunchJob < ApplicationJob
  queue_as :broadcasting

  def perform(campaign_id)
    campaign = EmailCampaign.find_by(id: campaign_id)
    return if campaign.blank?
    return if campaign.status_paused? || campaign.status_cancelled?

    if campaign.status_scheduled?
      # Rescheduled to a later time after this job was enqueued (#reschedule
      # deliberately doesn't try to unschedule the old job) — re-arm for the
      # new time rather than sending early.
      unless campaign.schedule_due?
        self.class.set(wait_until: campaign.scheduled_at).perform_later(campaign.id)
        return
      end

      # Conditional update so a duplicate job (a reschedule, the rake sweep,
      # or a Sidekiq retry) can't claim the same campaign twice.
      return unless claim_scheduled!(campaign)

      campaign.reload
    end

    return unless campaign.status_queued?

    EmailCampaigns::BulkSendService.new(campaign: campaign).call
  end

  private

  def claim_scheduled!(campaign)
    EmailCampaign
      .where(id: campaign.id, status: "scheduled")
      .update_all(status: "queued", updated_at: Time.current)
      .positive?
  end
end
