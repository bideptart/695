# Ported from Floatchat-web-app's
# app/services/broadcasting/whatsapp/bulk_send_service.rb. Kept structurally
# identical: claim -> validate -> charge upfront -> create recipient rows ->
# enqueue a job per recipient -> flip to sending. Differences from the source
# are the ones this codebase forces: tenancy by company_uuid, channel FKs
# instead of inbox_id, wallet over HTTP (BroadcastBillingService), and
# all-or-nothing coverage instead of the source's partial-coverage split.
#
# Per-recipient jobs are routed into the company's lane
# (Broadcasting::Lanes), same as SMS/RCS -- Broadcasting::WhatsappBroadcastJob
# is what actually paces submission against Broadcasting::CompanyRateLimiter's
# :whatsapp budget, a safety ceiling against Meta/Twilio throttling (and,
# for Meta, against the sending number's quality-rating tier taking a hit)
# more than a throughput target.
module Broadcasting
  module Whatsapp
    class BulkSendService
      def initialize(campaign:)
        @campaign = campaign
      end

      def call
        return failure("Campaign is already being processed") unless claim_for_preparation!

        @campaign.reload

        error = validate
        if error
          @campaign.update!(status: "failed", error_message: error, completed_at: Time.current)
          return failure(error)
        end

        total_cost = (@campaign.cost_per_message * recipients.size).round(4)
        begin
          billing.charge!(total_cost, reference: charge_reference)
        rescue BroadcastBillingService::InsufficientBalanceError => e
          @campaign.update!(status: "failed", error_message: e.message.truncate(500), completed_at: Time.current)
          return failure(e.message)
        end

        create_recipients!
        @campaign.update!(status: "sending", started_at: Time.current, total_recipients: recipients.size, total_cost: total_cost)

        @campaign.recipients.status_pending.pluck(:id).each do |recipient_id|
          Broadcasting::WhatsappBroadcastJob.set(queue: Broadcasting::Lanes.queue_for(@campaign.company_uuid)).perform_later(recipient_id)
        end

        { success: true, campaign: @campaign }
      end

      # Normalised, deduped recipient list — public so the controller can
      # cost-preview against exactly what will be sent.
      def recipients
        @recipients ||= begin
          raw = @campaign.manual_numbers.is_a?(Array) ? @campaign.manual_numbers : []
          raw.filter_map { |n| self.class.normalize_number(n) }.uniq
        end
      end

      def self.normalize_number(raw)
        digits = raw.to_s.gsub(/\D/, "")
        digits.length.between?(7, 15) ? digits : nil
      end

      private

      def claim_for_preparation!
        Broadcasting::WhatsappCampaign.where(id: @campaign.id, status: "queued").update_all(status: "preparing").positive?
      end

      def validate
        if @campaign.twilio?
          channel = @campaign.channel_twilio_sms
          return "No connected Twilio WhatsApp number on this campaign" if channel.nil?
          return "Twilio channel must be WhatsApp medium" unless channel.whatsapp?

          if @campaign.kind_template?
            template = @campaign.twilio_whatsapp_template
            return "Campaign template not found" if template.nil?
            return "Only Twilio-approved templates can be broadcast" unless template.status.to_s.casecmp("approved").zero?
            return "Twilio template is missing content_sid — Sync after Twilio approves" if template.content_sid.blank?
          elsif @campaign.body_text.blank?
            return "Campaign has no message body"
          end
        else
          channel = @campaign.channel_whatsapp
          return "No connected WhatsApp number on this campaign" if channel.nil? || channel.phone_number_id.blank?

          if @campaign.kind_template?
            template = @campaign.whatsapp_message_template
            return "Campaign template not found" if template.nil?
            return "Only Meta-approved templates can be broadcast" unless template.status.to_s.casecmp("approved").zero?
          elsif @campaign.body_text.blank?
            return "Campaign has no message body"
          end
        end

        return "Campaign has no valid recipients" if recipients.empty?
        return "Recipient count #{recipients.size} exceeds limit of #{Broadcasting::WhatsappCampaign::MAX_RECIPIENTS}" if recipients.size > Broadcasting::WhatsappCampaign::MAX_RECIPIENTS

        nil
      end

      def create_recipients!
        now = Time.current
        Broadcasting::WhatsappRecipient.insert_all(
          recipients.map do |number|
            {
              company_uuid: @campaign.company_uuid,
              whatsapp_message_id: @campaign.id,
              number: number,
              status: "pending",
              cost: @campaign.cost_per_message,
              created_at: now,
              updated_at: now,
            }
          end,
        )
      end

      def billing
        @billing ||= BroadcastBillingService.new(company_uuid: @campaign.company_uuid)
      end

      def charge_reference
        "whatsapp_campaign_#{@campaign.id}"
      end

      def failure(message)
        { success: false, error: message }
      end
    end
  end
end
