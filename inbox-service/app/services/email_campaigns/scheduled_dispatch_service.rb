# Polls the DB for due scheduled email campaigns and enqueues their launch
# jobs. Port of Floatchat's Broadcasting::ScheduledDispatchService (email
# branch only).
#
# Why this exists alongside Sidekiq `wait_until`: the wait_until job is a
# nice fast-path, but Sidekiq's scheduled-set poller can stall (Redis
# flushes, stale process entries inflating the poll interval, or the
# poller thread dying), and then a campaign sits in `scheduled` forever.
# Sweeping the DB is the durable source of truth — same reason Floatchat
# cron-polls rather than relying on perform_at alone.
#
# Safe to run concurrently with a wait_until job: EmailCampaignLaunchJob
# claims via conditional UPDATE, so only one of them sends.
class EmailCampaigns::ScheduledDispatchService
  def call
    EmailCampaign.pending_schedule.find_each do |campaign|
      EmailCampaignLaunchJob.perform_later(campaign.id)
      Rails.logger.info(
        "inbox-api: EmailCampaigns::ScheduledDispatchService enqueued " \
        "email_campaign #{campaign.id} (scheduled_at #{campaign.scheduled_at})",
      )
    rescue StandardError => e
      Rails.logger.error(
        "inbox-api: EmailCampaigns::ScheduledDispatchService failed for " \
        "email_campaign #{campaign.id}: #{e.class}: #{e.message}",
      )
    end
  end
end
