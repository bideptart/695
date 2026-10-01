# Submits a local Broadcasting::WhatsappMessageTemplate draft to Meta Graph API
# (`POST /{waba_id}/message_templates`) using the Channel::Whatsapp's
# Embedded-Signup access_token + business_account_id.
module Broadcasting
  module Whatsapp
    class TemplateSubmitService
      GRAPH_API_BASE = "https://graph.facebook.com/v22.0".freeze

      class SubmitError < StandardError; end

      def initialize(template:)
        @template = template
        @channel = template.channel_whatsapp
      end

      def perform
        raise SubmitError, "WhatsApp channel is missing" if channel.blank?
        raise SubmitError, "WhatsApp channel has no access token" if channel.access_token.blank?
        raise SubmitError, "WhatsApp channel has no WABA id" if channel.business_account_id.blank?

        response = connection.post("/#{channel.business_account_id}/message_templates") do |req|
          req.body = {
            name: template.name,
            category: template.category.to_s.upcase,
            language: template.language,
            components: template.components || [],
          }
        end

        unless response.success?
          raise SubmitError, error_message(response)
        end

        remote_status = response.body["status"].to_s.downcase.presence || "pending"
        template.update!(
          status: remote_status,
          meta_template_id: response.body["id"].presence || template.meta_template_id,
          submitted_at: Time.current,
          approved_at: remote_status == "approved" ? Time.current : template.approved_at,
          rejection_reason: response.body["rejected_reason"],
        )
        template
      end

      private

      attr_reader :template, :channel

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
