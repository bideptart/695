# WhatsApp template sync (Meta Cloud + Twilio Content). Prefer the
# in-process 5-minute Whatsapp::TemplatesSyncPollJob (started with
# Sidekiq). This rake task is a one-shot/manual fallback for deploys
# that don't run Sidekiq yet, e.g.:
#
#   bundle exec rake whatsapp:sync_templates
namespace :whatsapp do
  desc "Enqueue Meta + Twilio WhatsApp template sync for channels not synced in the last 5 minutes"
  task sync_templates: :environment do
    Channels::Whatsapp::TemplatesSyncSchedulerJob.perform_now
  end
end
