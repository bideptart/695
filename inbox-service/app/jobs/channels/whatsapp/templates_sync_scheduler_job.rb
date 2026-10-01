# Enqueues Meta + Twilio WhatsApp template sync for channels whose last
# sync is older than 5 minutes (or never synced). Called every 5 minutes
# by Whatsapp::TemplatesSyncPollJob (self-rescheduling Sidekiq loop —
# this app has no sidekiq-cron).
module Channels
  module Whatsapp
    class TemplatesSyncSchedulerJob < ApplicationJob
      queue_as :default

      STALE_AFTER = 5.minutes
      BATCH_LIMIT = 25

      def perform
        enqueue_meta!
        enqueue_twilio!
      end

      private

      def enqueue_meta!
        Channel::Whatsapp
          .order(Arel.sql("message_templates_last_updated IS NULL DESC, message_templates_last_updated ASC"))
          .where("message_templates_last_updated <= ? OR message_templates_last_updated IS NULL", STALE_AFTER.ago)
          .limit(BATCH_LIMIT)
          .each do |channel|
            Channels::Whatsapp::TemplatesSyncJob.perform_later(channel.id)
          end
      end

      def enqueue_twilio!
        Channel::TwilioSms.whatsapp
          .order(Arel.sql("content_templates_last_updated IS NULL DESC, content_templates_last_updated ASC"))
          .where("content_templates_last_updated <= ? OR content_templates_last_updated IS NULL", STALE_AFTER.ago)
          .limit(BATCH_LIMIT)
          .each do |channel|
            Channels::Twilio::TemplatesSyncJob.perform_later(channel.id)
          end
      end
    end
  end
end
