# Ported from Floatchat-web-app's
# app/services/broadcasting/cascade/execution_service.rb. Billing/cost
# estimation is dropped (no wallet subsystem here); `recipient_preview`
# replaces `cost_preview` so the builder UI still has something to show
# before Start. ActiveJob `wait:`/`wait_until:` replace Sidekiq's
# `perform_in`/`perform_at`.
module Broadcasting
  module Cascade
    class ExecutionService
      ENQUEUE_STAGGER_MS = 50

      def initialize(campaign:)
        @campaign = campaign
      end

      def start!
        profiles = recipient_profiles
        if profiles.empty?
          @campaign.update!(status: "failed", completed_at: Time.current)
          return
        end

        snapshot_recipients(profiles)
        @campaign.update!(status: "running", started_at: Time.current)
        enqueue_first_stack
      end

      def recipient_preview
        { recipient_count: recipient_profiles.size }
      end

      # Real, per-recipient profile list -- ported from
      # Broadcasting::Rcs::BulkSendService#recipient_profiles (see that
      # class for the original comment). Deduped by phone; a contact_group
      # member's profile wins over a same-phone raw/chip entry.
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

      def evaluate_attempt(attempt)
        recipient = attempt.recipient
        campaign = attempt.campaign

        # The recipient (or the whole campaign) may have been cancelled after
        # this attempt was already dispatched -- e.g. a DLR for a message sent
        # just before cancellation arrives afterwards, or the evaluate timeout
        # fires late. What must not happen is a cancelled recipient flipping to
        # delivered/exhausted or falling through to the next stack after
        # cancellation already accounted for it.
        return if recipient.status_cancelled? || campaign.status_cancelled?

        stacks = campaign.ordered_stacks

        current_stack = attempt.stack
        should_fallback = current_stack.fallback_on_statuses.include?(attempt.status)
        next_stack = stacks.find { |s| s.position == current_stack.position + 1 }

        if attempt.status_delivered?
          recipient.update!(status: "delivered", delivered_on_stack_position: current_stack.position, finished_at: Time.current)
          campaign.increment!(:recipients_delivered)
          campaign.decrement!(:recipients_in_progress)
          check_campaign_completion(campaign)
          publish_progress(campaign)
          return
        end

        if should_fallback && next_stack.present?
          recipient.update!(current_stack_position: next_stack.position)
          Broadcasting::CascadeStackJob.perform_later(recipient.id, next_stack.id)
          return
        end

        recipient.update!(status: "exhausted", finished_at: Time.current)
        campaign.increment!(:recipients_exhausted)
        campaign.decrement!(:recipients_in_progress)
        check_campaign_completion(campaign)
        publish_progress(campaign)
      end

      # A campaign can be left sitting on 'running' even after every recipient
      # has already reached a terminal state (delivered/exhausted/cancelled) --
      # e.g. a worker crash or a dropped job between finalizing the last
      # recipient and this check running. Nothing else re-triggers this once
      # every recipient is already final, so it's public: callers that read a
      # campaign (the index/show actions) reconcile opportunistically here
      # rather than leaving a genuinely finished campaign stuck on 'running'.
      def check_campaign_completion(campaign)
        # recipients_delivered/exhausted/cancelled are bumped via increment!,
        # which persists atomically but only updates *this* in-memory
        # instance's own copy of the column. Under concurrency, many
        # CascadeStackJob workers call evaluate_attempt around the same time,
        # each holding its own `campaign` load from `attempt.campaign` -- so
        # reload immediately before the check so this always reasons from the
        # true persisted counts.
        campaign.reload

        return unless campaign.status_running?

        done = campaign.recipients_delivered + campaign.recipients_exhausted + campaign.recipients_cancelled
        return unless campaign.total_recipients.positive? && done >= campaign.total_recipients

        # A campaign only counts as 'completed' if it landed at least one
        # delivery. If every recipient exhausted every stack (or was
        # cancelled) with nothing delivered, the campaign itself failed.
        final_status = campaign.recipients_delivered.positive? ? "completed" : "failed"
        campaign.update!(status: final_status, completed_at: Time.current)
      end

      private

      def publish_progress(campaign)
        campaign.reload
        EventPublisher.broadcasting_campaign_updated(campaign, channel: "cascade")
      rescue StandardError => e
        Rails.logger.error("[Broadcasting::Cascade::ExecutionService] publish_progress failed for campaign=#{campaign.id} (not blocking): #{e.message}")
      end

      def snapshot_recipients(profiles)
        # Dedup: skip if recipients already exist (e.g. campaign restart)
        return if @campaign.recipients.exists?

        profiles.each do |profile|
          display_name = [profile[:first_name], profile[:last_name]].map(&:presence).compact.join(" ").presence
          @campaign.recipients.create!(
            company_uuid: @campaign.company_uuid,
            contact_name: display_name,
            contact_number: profile[:phone],
            contact_email: profile[:email],
            status: "queued",
            current_stack_position: 1
          )
        end
        @campaign.update!(total_recipients: profiles.size)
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
      # company_name, email} (from the shared BroadcastRecipientPicker) or
      # the legacy newline/comma phone list.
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

      def enqueue_first_stack
        first_stack = @campaign.ordered_stacks.first
        return unless first_stack

        delay_ms = 0
        @campaign.recipients.find_each(batch_size: 500) do |recipient|
          recipient.update_columns(status: "in_progress") # rubocop:disable Rails/SkipsModelValidations
          @campaign.increment!(:recipients_in_progress)
          Broadcasting::CascadeStackJob.set(wait: (delay_ms / 1000.0).seconds).perform_later(recipient.id, first_stack.id)
          delay_ms += ENQUEUE_STAGGER_MS
        end
      end
    end
  end
end
