# Pulls Twilio Content templates for one WhatsApp Channel::TwilioSms into
# Broadcasting::TwilioWhatsappTemplate. Mirrors Floatchat-web-app's
# Channels::Twilio::TemplatesSyncJob.
module Channels
  module Twilio
    class TemplatesSyncJob < ApplicationJob
      queue_as :default

      def perform(channel_id)
        channel = Channel::TwilioSms.find_by(id: channel_id)
        return if channel.blank? || !channel.whatsapp?

        Broadcasting::Whatsapp::TwilioTemplateSyncService.new(channel: channel).perform
      end
    end
  end
end
