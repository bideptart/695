# Ported from Floatchat-web-app's app/services/broadcasting/rcs/bulk_send_service.rb.
# Wallet billing (charge!/attempt_charge/settle_uncovered_campaign!,
# Billing::BroadcastBatchChargeService/BroadcastCoverageCalculator) and the
# suppression-list filter (Broadcasting::SuppressionList -- doesn't exist
# in this build) are dropped -- heavy-infra-out-of-scope, same call as
# Channel::RcsInfobip's own header comment. Every resolved recipient is
# simply queued; there is no per-recipient cost/coverage split to make.
#
# Per-recipient jobs are routed into the company's lane
# (Broadcasting::Lanes) rather than the plain `broadcasting` queue, same as
# SMS -- so a large RCS send shares the dedicated broadcast worker's
# threads fairly with other companies' sends across every channel, and
# Broadcasting::RcsBroadcastJob is what actually paces submission against
# Broadcasting::CompanyRateLimiter's :rcs budget.
module Broadcasting
  module Rcs
    class BulkSendService
      MAX_RECIPIENTS = 5_000

      def initialize(campaign:, user_uuid: nil)
        @campaign = campaign
        @company_uuid = campaign.company_uuid
        @user_uuid = user_uuid
      end

      def call
        validate!
        return already_processing_result unless claim_for_preparation!

        @campaign.reload
        create_recipients!
        @campaign.update!(status: "sending", started_at: Time.current)
        # A worker enqueued during create_recipients! can finish (e.g. fail
        # instantly) before the status flip above -- its own settlement
        # attempt no-ops while the campaign is still 'preparing'. Re-check
        # once now so such a campaign can't get stuck 'sending' forever; for
        # the normal case this is a cheap no-op.
        Broadcasting::Rcs::SettlementService.new(campaign: @campaign).call
        { success: true, campaign: @campaign }
      rescue StandardError => e
        @campaign.update!(status: "failed")
        { success: false, error: e.message }
      end

      # Real, per-recipient profile list -- exposed publicly so callers (the
      # controller, for an upfront recipient-count estimate) see exactly
      # what this service will create. Deduped by phone; a contact_group
      # member's profile wins over a same-phone raw/chip entry, matching
      # Broadcasting::Sms::CampaignSendService#recipient_profiles.
      def recipient_profiles
        @recipient_profiles ||= begin
          by_phone = {}

          group_member_profiles.each do |profile|
            phone = normalize_phone(profile[:phone])
            next if phone.blank?

            by_phone[phone] = profile.merge(phone: phone)
          end

          parse_raw_profiles(@campaign.recipients_raw).each do |profile|
            phone = normalize_phone(profile[:phone])
            next if phone.blank?

            existing = by_phone[phone]
            by_phone[phone] = existing ? existing.merge(profile) { |_k, old, new| old.presence || new } : profile.merge(phone: phone)
          end

          by_phone.values
        end
      end

      def recipients
        recipient_profiles.map { |p| p[:phone] }
      end

      private

      def validate!
        phones = recipients
        raise "Recipient count #{phones.size} exceeds limit of #{MAX_RECIPIENTS}" if phones.size > MAX_RECIPIENTS
        raise "No recipients resolved for this campaign" if phones.empty?
      end

      def claim_for_preparation!
        @campaign.class.where(id: @campaign.id, status: "queued").update_all(status: "preparing").positive? # rubocop:disable Rails/SkipsModelValidations
      end

      def already_processing_result
        { success: false, error: "Campaign is already being processed" }
      end

      def group_member_profiles
        group = @campaign.contact_group
        return [] unless group

        group.members.where.not(phone: [nil, ""]).map do |member|
          {
            phone: member.phone,
            first_name: member.first_name.to_s,
            last_name: member.last_name.to_s,
            company_name: member.company.to_s,
            email: member.email.to_s,
          }
        end
      end

      # Accepts either a JSON array of {phone, first_name, last_name,
      # company_name, email} (named chips from the FE picker) or the
      # legacy newline/comma phone list (raw typed numbers -> blank name
      # vars, matching Broadcasting::Sms::CampaignSendService's own
      # fallback for a raw number with no profile).
      def parse_raw_profiles(raw)
        return [] if raw.blank?

        trimmed = raw.to_s.strip
        return parse_json_profiles(trimmed) if trimmed.start_with?("[")

        parse_plain_phones(trimmed)
      end

      def parse_json_profiles(json)
        rows = JSON.parse(json)
        return parse_plain_phones(json) unless rows.is_a?(Array)

        rows.filter_map do |row|
          next unless row.is_a?(Hash)

          phone = normalize_phone(row["phone"] || row["number"])
          next if phone.blank?

          {
            phone: phone,
            first_name: (row["first_name"] || row["firstName"] || "").to_s,
            last_name: (row["last_name"] || row["lastName"] || "").to_s,
            company_name: (row["company_name"] || row["companyName"] || row["company"] || "").to_s,
            email: (row["email"] || "").to_s,
          }
        end
      rescue JSON::ParserError
        # Looks like JSON but isn't -- treat as a legacy phone list instead
        # of returning [] and failing the campaign with "no recipients".
        parse_plain_phones(json)
      end

      def parse_plain_phones(raw)
        raw.split(/[\n,]+/).filter_map do |token|
          phone = normalize_phone(token)
          next if phone.blank?

          { phone: phone, first_name: "", last_name: "", company_name: "", email: "" }
        end
      end

      def normalize_phone(value)
        value.to_s.strip.gsub(/\s+/, "").presence
      end

      def create_recipients!
        profiles = recipient_profiles
        @campaign.update!(total_count: profiles.size)

        profiles.each do |profile|
          display_name = [profile[:first_name], profile[:last_name]].map(&:presence).compact.join(" ").presence
          rec = @campaign.recipients.create!(
            company_uuid: @company_uuid, number: profile[:phone], status: "queued",
            name: display_name, first_name: profile[:first_name], last_name: profile[:last_name],
            company_name: profile[:company_name], email: profile[:email]
          )
          Broadcasting::RcsBroadcastJob.set(queue: Broadcasting::Lanes.queue_for(@company_uuid)).perform_later(rec.id, @user_uuid)
        end
      end
    end
  end
end
