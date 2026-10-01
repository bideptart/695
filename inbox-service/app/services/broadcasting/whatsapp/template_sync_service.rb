# Pulls a Channel::Whatsapp's message templates from Meta Graph
# (`GET /{business_account_id}/message_templates`) and upserts
# Broadcasting::WhatsappMessageTemplate rows.
module Broadcasting
  module Whatsapp
    class TemplateSyncService
      GRAPH_API_BASE = "https://graph.facebook.com/v22.0".freeze

      def initialize(channel:)
        @channel = channel
      end

      # @return [Array<Broadcasting::WhatsappMessageTemplate>] the templates upserted.
      def perform
        channel.mark_message_templates_updated!
        fetch_templates!.map { |payload| upsert_template!(payload) }
      end

      private

      attr_reader :channel

      def fetch_templates!
        response = connection.get("/#{channel.business_account_id}/message_templates")
        return [] unless response.success?

        Array(response.body["data"])
      end

      def upsert_template!(payload)
        template = Broadcasting::WhatsappMessageTemplate.find_or_initialize_by(
          channel_whatsapp_id: channel.id,
          name: payload["name"],
          language: payload["language"],
        )
        next_status = payload["status"].to_s.downcase.presence || template.status || "pending"
        template.company_uuid = channel.company_uuid
        template.category = payload["category"].to_s.downcase.presence || template.category
        template.status = next_status
        template.components = payload["components"] || template.components || []
        template.meta_template_id = payload["id"].presence || template.meta_template_id
        template.rejection_reason = payload["rejected_reason"].presence || template.rejection_reason
        template.approved_at = Time.current if next_status == "approved" && template.approved_at.blank?
        template.save!
        template
      end

      def connection
        Faraday.new(url: GRAPH_API_BASE) do |f|
          f.request :json
          f.response :json, content_type: /\bjson$/
          f.headers["Authorization"] = "Bearer #{channel.access_token}"
          f.adapter Faraday.default_adapter
        end
      end
    end
  end
end
