# Deletes a Broadcasting::TwilioWhatsappTemplate. Always removes Content on
# Twilio when a content_sid exists (including "draft" rows that Sync stamped
# with a SID). Also deletes sibling Content SIDs that share the same
# friendly_name so Sync cannot resurrect stale siblings after a re-submit.
module Broadcasting
  module Whatsapp
    class TwilioTemplateDeleteService
      CONTENT_API_BASE = "https://content.twilio.com".freeze

      class DeleteError < StandardError; end

      def initialize(template:)
        @template = template
        @channel = template.channel_twilio_sms
      end

      def perform
        delete_remote_contents!
        template.destroy!
      end

      private

      attr_reader :template, :channel

      def delete_remote_contents!
        return if channel.blank?

        sids = remote_sids_to_delete
        sids.each { |sid| delete_sid!(sid) }
      end

      def remote_sids_to_delete
        sids = []
        sids << template.content_sid if template.content_sid.present?

        name = template.name.to_s
        if name.present?
          fetch_contents!.each do |payload|
            friendly = payload["friendly_name"].to_s
            next unless friendly.casecmp?(name)

            sid = payload["sid"]
            sids << sid if sid.present?
          end
        end

        sids.uniq
      end

      def fetch_contents!
        response = connection.get("/v1/Content") { |req| req.params["PageSize"] = 200 }
        return [] unless response.success?

        Array(response.body["contents"] || response.body["results"] || [])
      rescue StandardError => e
        Rails.logger.warn("[Broadcasting::Whatsapp::TwilioTemplateDeleteService] list contents failed: #{e.message}")
        []
      end

      def delete_sid!(sid)
        response = connection.delete("/v1/Content/#{sid}")
        return if response.success? || response.status == 404

        raise DeleteError, error_message(response)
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

        body["message"].presence || "Twilio Content API error (#{response.status})"
      end
    end
  end
end
