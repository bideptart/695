# Pulls Twilio Content templates for a WhatsApp Channel::TwilioSms and
# upserts Broadcasting::TwilioWhatsappTemplate rows.
module Broadcasting
  module Whatsapp
    class TwilioTemplateSyncService
      CONTENT_API_BASE = "https://content.twilio.com".freeze

      STATUS_RANK = {
        "draft" => 0,
        "pending" => 1,
        "rejected" => 2,
        "approved" => 3,
      }.freeze

      def initialize(channel:)
        @channel = channel
      end

      def perform
        raise ArgumentError, "channel must be Twilio WhatsApp" unless channel.is_a?(Channel::TwilioSms) && channel.whatsapp?

        fetch_contents!.filter_map { |payload| upsert_template!(payload) }
      end

      private

      attr_reader :channel

      def fetch_contents!
        response = connection.get("/v1/Content") { |req| req.params["PageSize"] = 200 }
        return [] unless response.success?

        Array(response.body["contents"] || response.body["results"] || [])
      end

      def upsert_template!(payload)
        name = payload["friendly_name"].presence || payload["sid"]
        language = payload["language"].presence || "en"
        content_sid = payload["sid"]
        return nil if content_sid.blank?

        remote_status = fetch_whatsapp_status(content_sid)

        template = find_template(content_sid: content_sid, name: name, language: language)
        return nil if template.new_record?

        return nil if skip_stale_sibling?(template, content_sid, remote_status)

        template.company_uuid = channel.company_uuid
        template.category ||= "utility"
        template.status = merge_status(template.status, remote_status)
        template.content_sid = content_sid if should_take_sid?(template, content_sid, remote_status)
        template.components = template.components.presence || [{ "type" => "BODY", "text" => extract_body(payload) }]
        if template.status != "draft" && template.content_sid.present?
          template.submitted_at ||= Time.current
        end
        template.approved_at = Time.current if template.status == "approved" && template.approved_at.blank?
        template.save!
        template
      end

      def find_template(content_sid:, name:, language:)
        by_sid = Broadcasting::TwilioWhatsappTemplate.find_by(channel_twilio_sms_id: channel.id, content_sid: content_sid)
        return by_sid if by_sid

        existing = Broadcasting::TwilioWhatsappTemplate.find_by(
          channel_twilio_sms_id: channel.id,
          name: name,
          language: language,
        )
        return existing if existing

        Broadcasting::TwilioWhatsappTemplate.new(
          channel_twilio_sms_id: channel.id,
          name: name,
          language: language,
        )
      end

      def skip_stale_sibling?(template, content_sid, remote_status)
        return false if template.new_record?
        return false if template.content_sid.blank? || template.content_sid == content_sid

        local_rank = STATUS_RANK.fetch(template.status.to_s.downcase, 0)
        remote_rank = STATUS_RANK.fetch(remote_status.to_s.downcase, 0)
        local_rank > remote_rank || (local_rank == remote_rank && template.submitted_at.present?)
      end

      def should_take_sid?(template, content_sid, remote_status)
        return true if template.content_sid.blank?
        return true if template.content_sid == content_sid

        STATUS_RANK.fetch(remote_status.to_s.downcase, 0) > STATUS_RANK.fetch(template.status.to_s.downcase, 0)
      end

      def merge_status(local, remote)
        local_s = local.to_s.downcase.presence || "draft"
        remote_s = remote.to_s.downcase.presence || "pending"

        return local_s if remote_s == "draft" && STATUS_RANK.fetch(local_s, 0) > 0

        (STATUS_RANK.fetch(remote_s, 0) >= STATUS_RANK.fetch(local_s, 0)) ? remote_s : local_s
      end

      def fetch_whatsapp_status(content_sid)
        response = connection.get("/v1/Content/#{content_sid}/ApprovalRequests")
        return "pending" unless response.success?

        raw = response.body.dig("whatsapp", "status").to_s.downcase
        case raw
        when "approved" then "approved"
        when "rejected" then "rejected"
        when "unsubmitted", "received", "pending", "in_review", "submitted", "" then "pending"
        else "pending"
        end
      rescue StandardError
        "pending"
      end

      def extract_body(payload)
        types = payload["types"] || {}
        %w[twilio/text twilio/media twilio/quick-reply twilio/call-to-action twilio/catalog].each do |key|
          body = types.dig(key, "body")
          return body if body.present?
        end
        ""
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
    end
  end
end
