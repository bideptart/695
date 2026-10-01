# Deletes a Broadcasting::WhatsappMessageTemplate. Drafts are local-only; once
# submitted to Meta we also DELETE /{waba_id}/message_templates?name=... so
# the WABA stays in sync.
module Broadcasting
  module Whatsapp
    class TemplateDeleteService
      GRAPH_API_BASE = "https://graph.facebook.com/v22.0".freeze

      class DeleteError < StandardError; end

      def initialize(template:)
        @template = template
        @channel = template.channel_whatsapp
      end

      def perform
        delete_remote! unless template.status.to_s.downcase == "draft"
        template.destroy!
      end

      private

      attr_reader :template, :channel

      def delete_remote!
        return if channel.blank? || channel.access_token.blank? || channel.business_account_id.blank?

        response = connection.delete("/#{channel.business_account_id}/message_templates") do |req|
          req.params["name"] = template.name
        end
        return if response.success? || response.status == 404

        raise DeleteError, error_message(response)
      end

      def connection
        Faraday.new(url: GRAPH_API_BASE) do |f|
          f.request :json
          f.response :json, content_type: /\bjson$/
          f.headers["Authorization"] = "Bearer #{channel.access_token}"
          f.adapter Faraday.default_adapter
        end
      end

      def error_message(response)
        body = response.body
        return "Meta API error (#{response.status})" unless body.is_a?(Hash)

        body.dig("error", "error_user_msg").presence ||
          body.dig("error", "message").presence ||
          "Meta API error (#{response.status})"
      end
    end
  end
end
