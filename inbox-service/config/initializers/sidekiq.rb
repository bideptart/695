# Wires up the job queue the Gemfile's `sidekiq` gem comment used to say
# "still not wired up — nothing in this build needs a job queue yet."
# That stopped being true once inbound webhook processing and outbound
# channel.deliver_message! sends both needed to move off the request
# thread (see app/jobs/webhooks/*, app/jobs/message_delivery_job.rb).
#
# Reuses the same REDIS_URL the rest of the app already depends on (see
# config/initializers/redis.rb's header comment) rather than a second
# env var — one Redis instance, a different logical use of it.
Sidekiq.configure_server do |config|
  config.redis = { url: ENV.fetch("REDIS_URL", "redis://localhost:6379/1") }

  # Kick off the SMS scheduled-dispatch minute sweep. The job
  # self-reschedules; Redis NX inside the job dedupes multi-process boot.
  # Same pattern for WhatsApp (Meta + Twilio) template status sync every 5 min.
  #
  # Floatchat fires BroadcastingSchedulerWorker every minute via
  # sidekiq-cron. We don't ship that gem, so the Sidekiq process itself
  # also runs EmailCampaigns::ScheduledDispatchPoller — without it,
  # scheduled email campaigns depend solely on Sidekiq's `schedule` ZSET
  # poller, which has left due jobs sitting unprocessed in local/dev.
  config.on(:startup) do
    Broadcasting::Sms::DispatchDueCampaignsJob.perform_later
    # Stuck-'sending'-recipient safety net for SMS broadcast (see the
    # job's own header comment) -- same self-rescheduling + Redis NX
    # dedupe pattern as DispatchDueCampaignsJob above, so it's safe that
    # both the main worker and the dedicated broadcast worker
    # (config/sidekiq_broadcasting.yml) run this same startup block.
    Broadcasting::Sms::StuckRecipientSweepJob.perform_later
    # RCS/Cascade's own scheduled-dispatch minute sweep -- same
    # self-rescheduling + Redis NX dedupe pattern. Without this, scheduled
    # RCS/Cascade campaigns only ever dispatched if something external
    # invoked lib/tasks/broadcasting.rake's dispatch_scheduled task, which
    Broadcasting::DispatchDueCampaignsJob.perform_later
    Whatsapp::TemplatesSyncPollJob.perform_later
    EmailCampaigns::ScheduledDispatchPoller.start!
  end
  config.on(:quiet) do
    EmailCampaigns::ScheduledDispatchPoller.stop!
  end
  config.on(:shutdown) do
    EmailCampaigns::ScheduledDispatchPoller.stop!
  end
end

Sidekiq.configure_client do |config|
  config.redis = { url: ENV.fetch("REDIS_URL", "redis://localhost:6379/1") }
end
