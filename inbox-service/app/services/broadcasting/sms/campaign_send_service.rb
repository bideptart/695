# Prepares a Broadcasting::SmsCampaign for dispatch: claim queued → preparing,
# insert SmsRecipient rows from contact-group phones + recipients_raw, slice
# into BroadcastSendJob batches, flip to sending. No billing (MCM decision).
#
# {{first_name}} / {{last_name}} / {{phone_number}} / {{company_name}} are
# rendered per recipient. Group members and named chips get real values;
# raw typed numbers leave name tokens blank (phone_number still fills).
module Broadcasting
  module Sms
    class CampaignSendService
      MAX_QUICK = ENV.fetch("MAX_QUICK_SMS_RECIPIENTS", "5000").to_i
      MAX_DLT = ENV.fetch("MAX_DLT_SMS_RECIPIENTS", "10000").to_i

      def initialize(campaign:)
        @campaign = campaign
        @send_service = SmppGatewaySendService.new
      end

      def call
        validate!
        return already_processing unless claim!

        @campaign.reload
        profiles = recipient_profiles
        if profiles.empty?
          @campaign.update!(status: "failed", completed_at: Time.current)
          EventPublisher.sms_campaign_updated(@campaign)
          return { success: false, error: "No recipients to send" }
        end

        create_recipients!(profiles)
        @campaign.update!(
          status: "sending",
          started_at: Time.current,
          total_recipients: profiles.size
        )
        Broadcasting::Sms::CampaignProgressService.flush(@campaign.id)
        { success: true, campaign: @campaign }
      rescue StandardError => e
        @campaign.update!(status: "failed", completed_at: Time.current)
        EventPublisher.sms_campaign_updated(@campaign)
        { success: false, error: e.message }
      end

      # Group contacts (with names) + recipients_raw chips/raw phones.
      # Deduped by phone; group/named profile wins over a bare raw number.
      def recipient_profiles
        @recipient_profiles ||= begin
          by_phone = {}

          group_recipient_profiles.each do |profile|
            phone = normalize_phone(profile[:phone])
            next if phone.blank?

            by_phone[phone] = profile.merge(phone: phone)
          end

          parse_raw_profiles(@campaign.recipients_raw).each do |profile|
            phone = normalize_phone(profile[:phone])
            next if phone.blank?

            existing = by_phone[phone]
            if existing
              # Keep group/named fields; only fill blanks from the chip payload.
              by_phone[phone] = existing.merge(profile) { |_k, old, new| old.presence || new }
            else
              by_phone[phone] = profile.merge(phone: phone)
            end
          end

          by_phone.values
        end
      end

      def recipient_phones
        recipient_profiles.map { |p| p[:phone] }
      end

      private

      def validate!
        limit = @campaign.campaign_type == "quick" ? MAX_QUICK : MAX_DLT
        raise "Recipient count #{recipient_profiles.size} exceeds limit of #{limit}" if recipient_profiles.size > limit

        if @campaign.campaign_type == "bulk_dlt"
          sender = @campaign.sms_sender_id
          raise "An approved sender ID is required for DLT campaigns" unless sender&.status == "approved"
        end
      end

      def claim!
        Broadcasting::SmsCampaign.where(id: @campaign.id, status: "queued").update_all(status: "preparing").positive?
      end

      def already_processing
        { success: false, error: "Campaign is already being processed" }
      end

      def group_recipient_profiles
        group_id = @campaign.contact_group_id
        return [] if group_id.blank?

        db_name = @campaign.resolved_db_name
        if db_name.blank?
          Rails.logger.warn("[Broadcasting::Sms::CampaignSendService] no db_name for company=#{@campaign.company_uuid}; skipping group #{group_id}")
          return []
        end

        ContactApiService.recipients_for_group(
          group_id: group_id,
          company_uuid: @campaign.company_uuid,
          db_name: db_name,
          user_uuid: @campaign.created_by_user_uuid
        )
      rescue ContactApiService::ContactApiError => e
        Rails.logger.error("[Broadcasting::Sms::CampaignSendService] group expansion failed: #{e.message}")
        raise "Failed to load contact group recipients: #{e.message}"
      end

      # Accepts either a JSON array of {phone, first_name, ...} (named chips)
      # or the legacy newline/comma phone list (raw numbers → blank name vars).
      def parse_raw_profiles(raw)
        return [] if raw.blank?

        trimmed = raw.to_s.strip
        if trimmed.start_with?("[")
          parse_json_profiles(trimmed)
        else
          trimmed.split(/[\n,;]+/).filter_map do |token|
            phone = normalize_phone(token)
            next if phone.blank?

            { phone: phone, first_name: "", last_name: "", company_name: "" }
          end
        end
      end

      def parse_json_profiles(json)
        rows = JSON.parse(json)
        return [] unless rows.is_a?(Array)

        rows.filter_map do |row|
          next unless row.is_a?(Hash)

          phone = normalize_phone(row["phone"] || row[:phone])
          next if phone.blank?

          {
            phone: phone,
            first_name: (row["first_name"] || row["firstName"] || "").to_s,
            last_name: (row["last_name"] || row["lastName"] || "").to_s,
            company_name: (row["company_name"] || row["companyName"] || "").to_s
          }
        end
      rescue JSON::ParserError
        []
      end

      def normalize_phone(value)
        value.to_s.strip.gsub(/\s+/, "").presence
      end

      def create_recipients!(profiles)
        gateway_id = @send_service.pick_gateway_id
        body = @campaign.body
        parts = @campaign.sms_parts.presence || 1
        now = Time.current

        # Enqueued per slice, inside this same loop, rather than in a
        # second pass over the whole campaign afterward -- so earlier
        # slices can start sending while later slices are still being
        # inserted, and a 50k-recipient campaign doesn't have to finish
        # every insert before the first job fires.
        profiles.each_slice(SmppGatewaySendService::BATCH_SIZE) do |slice|
          rows = slice.map do |profile|
            {
              company_uuid: @campaign.company_uuid,
              sms_campaign_id: @campaign.id,
              phone: profile[:phone],
              rendered_body: Broadcasting::Sms::MessageVariableRenderer.render(
                body,
                profile.merge(phone_number: profile[:phone])
              ),
              sms_parts: parts,
              status: "queued",
              created_at: now,
              updated_at: now
            }
          end
          inserted = Broadcasting::SmsRecipient.insert_all!(rows, returning: %w[id])
          enqueue_batch!(Array(inserted).map { |row| row["id"] })
          _ = gateway_id
        end
      end

      # One Broadcasting::Sms::BroadcastSendJob per inserted slice, routed
      # to the company's lane (Broadcasting::Lanes) instead of one shared
      # queue -- so this campaign only ever contends with other campaigns
      # from the same company, not every company's broadcast traffic at
      # once. The job itself (Broadcasting::CompanyRateLimiter) is what
      # paces actual submission to the company's TPS budget; this just
      # decides which Sidekiq queue it lands on.
      def enqueue_batch!(recipient_ids)
        return if recipient_ids.empty?

        Broadcasting::Sms::BroadcastSendJob
          .set(queue: Broadcasting::Lanes.queue_for(@campaign.company_uuid))
          .perform_later(recipient_ids)
      end
    end
  end
end
