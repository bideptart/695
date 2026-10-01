# Submits a Broadcasting::TwilioWhatsappTemplate draft to Twilio Content API,
# then requests WhatsApp approval (POST links.approval_create).
require "base64"

module Broadcasting
  module Whatsapp
    class TwilioTemplateSubmitService
      CONTENT_API_BASE = "https://content.twilio.com".freeze

      class SubmitError < StandardError; end

      def initialize(template:)
        @template = template
        @channel = template.channel_twilio_sms
      end

      def perform
        raise SubmitError, "Twilio WhatsApp channel is missing" if channel.blank?
        raise SubmitError, "Twilio channel is not a WhatsApp medium" unless channel.whatsapp?
        raise SubmitError, "Twilio credentials are incomplete" if credentials_blank?

        types = TwilioTemplatePayload.components_to_types(template.components)
        variables = TwilioTemplatePayload.example_variables(template.components)

        content_sid = template.content_sid.presence
        approval_url = nil

        if content_sid.blank?
          create_body = {
            friendly_name: template.name,
            language: template.language,
            types: types,
          }
          create_body[:variables] = variables if variables.present?

          create_response = connection.post("/v1/Content") { |req| req.body = create_body }
          unless create_response.success? && create_response.body.is_a?(Hash) && create_response.body["sid"].present?
            raise SubmitError, error_message(create_response)
          end

          content_sid = create_response.body["sid"]
          approval_url = create_response.body.dig("links", "approval_create")
        else
          approval_url = "#{CONTENT_API_BASE}/v1/Content/#{content_sid}/ApprovalRequests/whatsapp"
        end

        remote_status = "pending"

        if approval_url.present?
          path = approval_url.sub(CONTENT_API_BASE, "")
          approval_response = connection.post(path) do |req|
            req.body = {
              name: template.name,
              category: template.category.to_s.upcase,
            }
          end
          if approval_response.success?
            raw = approval_response.body.dig("whatsapp", "status").to_s.downcase.presence
            remote_status = %w[approved rejected pending].include?(raw) ? raw : "pending"
          else
            Rails.logger.warn("[Broadcasting::Whatsapp::TwilioTemplateSubmitService] approval failed: #{error_message(approval_response)}")
            remote_status = "pending"
          end
        end

        template.update!(
          content_sid: content_sid,
          status: remote_status,
          submitted_at: Time.current,
          approved_at: remote_status == "approved" ? Time.current : template.approved_at,
          rejection_reason: nil,
        )
        template
      rescue ArgumentError => e
        raise SubmitError, e.message
      end

      private

      attr_reader :template, :channel

      def credentials_blank?
        channel.account_sid.blank? || (channel.api_key_sid.present? ? channel.api_key_secret.blank? : channel.auth_token.blank?)
      end

      def connection
        Faraday.new(url: CONTENT_API_BASE) do |f|
          f.request :json
          f.response :json, content_type: /\bjson$/
          if channel.api_key_sid.present?
            f.request :authorization, :basic, channel.api_key_sid, channel.api_key_secret
          else
            f.request :authorization, :basic, channel.account_sid, channel.auth_token
          end
          f.adapter Faraday.default_adapter
        end
      end

      def error_message(response)
        body = response.body
        return "Twilio Content API error (#{response.status})" unless body.is_a?(Hash)

        body["message"].presence || body.dig("error", "message").presence || "Twilio Content API error (#{response.status})"
      end
    end
  end
end
