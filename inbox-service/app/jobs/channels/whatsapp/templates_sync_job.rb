# Pulls Meta Graph message templates for one Channel::Whatsapp into
# Broadcasting::WhatsappMessageTemplate. Mirrors Floatchat-web-app's
# Channels::Whatsapp::TemplatesSyncJob.
module Channels
  module Whatsapp
    class TemplatesSyncJob < ApplicationJob
      queue_as :default

      def perform(channel_id)
        channel = Channel::Whatsapp.find_by(id: channel_id)
        return if channel.blank?

        Broadcasting::Whatsapp::TemplateSyncService.new(channel: channel).perform
      end
    end
  end
end
