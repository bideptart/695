# frozen_string_literal: true

require "rails_helper"

# Real DB-backed specs (no mocks for the model layer), matching this app's
# own spec convention (see spec/jobs/captain_ai_reply_job_spec.rb's header
# comment) -- the fallback/completion logic here is exactly the kind of
# thing that only breaks against real ActiveRecord counters/associations,
# not stubbed ones.
RSpec.describe Broadcasting::Cascade::ExecutionService, type: :model do
  let(:company_uuid) { "spec-company-#{SecureRandom.hex(4)}" }

  def make_contact_group(member_count: 1)
    group = Broadcasting::ContactGroup.create!(company_uuid: company_uuid, name: "Spec Group #{SecureRandom.hex(2)}")
    member_count.times do |i|
      group.members.create!(company_uuid: company_uuid, phone: "+1555000#{i}", first_name: "Contact#{i}")
    end
    group
  end

  def make_campaign(stack_channels:, member_count: 1)
    group = make_contact_group(member_count: member_count)
    campaign = Broadcasting::CascadeCampaign.create!(company_uuid: company_uuid, name: "Spec Cascade", contact_group: group, status: "draft")
    stack_channels.each_with_index do |channel, i|
      campaign.stacks.create!(position: i + 1, channel: channel, config: {}, fallback_on_statuses: ["failed"], timeout_minutes: 15)
    end
    campaign
  end

  def make_attempt(campaign, recipient, stack)
    Broadcasting::CascadeAttempt.create!(
      company_uuid: company_uuid, recipient: recipient, stack: stack, campaign: campaign,
      channel: stack.channel, status: "sent", sent_at: Time.current, evaluate_at: 15.minutes.from_now
    )
  end

  describe "#start!" do
    it "snapshots one recipient per contact group member and enqueues the first stack" do
      campaign = make_campaign(stack_channels: %w[rcs sms], member_count: 3)

      expect { described_class.new(campaign: campaign).start! }
        .to change { campaign.recipients.count }.from(0).to(3)
        .and have_enqueued_job(Broadcasting::CascadeStackJob).exactly(3).times

      campaign.reload
      expect(campaign.status).to eq("running")
      expect(campaign.total_recipients).to eq(3)
      expect(campaign.recipients_in_progress).to eq(3)
      expect(campaign.recipients.pluck(:status).uniq).to eq(["in_progress"])
    end

    it "does not re-snapshot recipients on a restart (dedup guard)" do
      campaign = make_campaign(stack_channels: %w[rcs], member_count: 2)
      service = described_class.new(campaign: campaign)
      service.start!
      expect { service.start! }.not_to(change { campaign.recipients.count })
    end
  end

  describe "#evaluate_attempt" do
    it "falls through to the next stack when the attempt's status is in fallback_on_statuses" do
      campaign = make_campaign(stack_channels: %w[rcs sms])
      recipient = campaign.recipients.create!(company_uuid: company_uuid, status: "in_progress", current_stack_position: 1)
      campaign.update!(total_recipients: 1, recipients_in_progress: 1)
      first_stack = campaign.ordered_stacks.first
      attempt = make_attempt(campaign, recipient, first_stack)
      attempt.update!(status: "failed")

      expect { described_class.new(campaign: campaign).evaluate_attempt(attempt) }
        .to have_enqueued_job(Broadcasting::CascadeStackJob).with(recipient.id, campaign.ordered_stacks.second.id)

      expect(recipient.reload.current_stack_position).to eq(2)
      expect(recipient.status).to eq("in_progress")
    end

    it "marks the recipient delivered and does not fall through when the status is not a fallback trigger" do
      campaign = make_campaign(stack_channels: %w[rcs sms])
      recipient = campaign.recipients.create!(company_uuid: company_uuid, status: "in_progress", current_stack_position: 1)
      campaign.update!(total_recipients: 1, recipients_in_progress: 1)
      first_stack = campaign.ordered_stacks.first
      attempt = make_attempt(campaign, recipient, first_stack)
      attempt.update!(status: "delivered")

      expect { described_class.new(campaign: campaign).evaluate_attempt(attempt) }
        .not_to have_enqueued_job(Broadcasting::CascadeStackJob)

      recipient.reload
      expect(recipient.status).to eq("delivered")
      expect(recipient.delivered_on_stack_position).to eq(1)
      expect(campaign.reload.recipients_delivered).to eq(1)
      expect(campaign.recipients_in_progress).to eq(0)
    end

    it "marks the recipient exhausted once the last stack also fails" do
      campaign = make_campaign(stack_channels: %w[rcs sms])
      recipient = campaign.recipients.create!(company_uuid: company_uuid, status: "in_progress", current_stack_position: 2)
      campaign.update!(total_recipients: 1, recipients_in_progress: 1)
      last_stack = campaign.ordered_stacks.second
      attempt = make_attempt(campaign, recipient, last_stack)
      attempt.update!(status: "failed")

      described_class.new(campaign: campaign).evaluate_attempt(attempt)

      recipient.reload
      expect(recipient.status).to eq("exhausted")
      expect(campaign.reload.recipients_exhausted).to eq(1)
    end

    it "falls through to next stack when attempt times out and timed_out is in fallback_on_statuses" do
      campaign = make_campaign(stack_channels: %w[rcs sms])
      first_stack = campaign.ordered_stacks.first
      first_stack.update!(fallback_on_statuses: %w[failed timed_out error])
      recipient = campaign.recipients.create!(company_uuid: company_uuid, status: "in_progress", current_stack_position: 1)
      campaign.update!(total_recipients: 1, recipients_in_progress: 1)
      attempt = make_attempt(campaign, recipient, first_stack)
      attempt.update!(status: "timed_out")

      expect { described_class.new(campaign: campaign).evaluate_attempt(attempt) }
        .to have_enqueued_job(Broadcasting::CascadeStackJob).with(recipient.id, campaign.ordered_stacks.second.id)

      expect(recipient.reload.current_stack_position).to eq(2)
      expect(recipient.status).to eq("in_progress")
    end

    it "marks recipient exhausted (never delivered) when attempt times out and there is no next stack" do
      campaign = make_campaign(stack_channels: %w[rcs])
      only_stack = campaign.ordered_stacks.first
      only_stack.update!(fallback_on_statuses: %w[failed timed_out error])
      recipient = campaign.recipients.create!(company_uuid: company_uuid, status: "in_progress", current_stack_position: 1)
      campaign.update!(total_recipients: 1, recipients_in_progress: 1)
      attempt = make_attempt(campaign, recipient, only_stack)
      attempt.update!(status: "timed_out")

      described_class.new(campaign: campaign).evaluate_attempt(attempt)

      recipient.reload
      expect(recipient.status).to eq("exhausted")
      expect(campaign.reload.recipients_exhausted).to eq(1)
      expect(campaign.recipients_delivered).to eq(0)
    end

    it "marks recipient exhausted (never delivered) when attempt times out and timed_out is not in fallback_on_statuses" do
      campaign = make_campaign(stack_channels: %w[rcs sms])
      first_stack = campaign.ordered_stacks.first
      first_stack.update!(fallback_on_statuses: %w[failed])
      recipient = campaign.recipients.create!(company_uuid: company_uuid, status: "in_progress", current_stack_position: 1)
      campaign.update!(total_recipients: 1, recipients_in_progress: 1)
      attempt = make_attempt(campaign, recipient, first_stack)
      attempt.update!(status: "timed_out")

      expect { described_class.new(campaign: campaign).evaluate_attempt(attempt) }
        .not_to have_enqueued_job(Broadcasting::CascadeStackJob)

      recipient.reload
      expect(recipient.status).to eq("exhausted")
      expect(campaign.reload.recipients_exhausted).to eq(1)
      expect(campaign.recipients_delivered).to eq(0)
    end

    it "does not fall through or flip status for a cancelled recipient (a DLR arriving after cancel)" do
      campaign = make_campaign(stack_channels: %w[rcs sms])
      recipient = campaign.recipients.create!(company_uuid: company_uuid, status: "cancelled", current_stack_position: 1, finished_at: Time.current)
      first_stack = campaign.ordered_stacks.first
      attempt = make_attempt(campaign, recipient, first_stack)
      attempt.update!(status: "failed")

      expect { described_class.new(campaign: campaign).evaluate_attempt(attempt) }
        .not_to have_enqueued_job(Broadcasting::CascadeStackJob)
      expect(recipient.reload.status).to eq("cancelled")
    end
  end

  describe "#check_campaign_completion" do
    it "marks the campaign completed once every recipient is final and at least one delivered" do
      campaign = make_campaign(stack_channels: %w[rcs], member_count: 2)
      campaign.update!(status: "running", total_recipients: 2, recipients_delivered: 1, recipients_exhausted: 1, recipients_in_progress: 0)

      described_class.new(campaign: campaign).check_campaign_completion(campaign)

      expect(campaign.reload.status).to eq("completed")
      expect(campaign.completed_at).to be_present
    end

    it "marks the campaign failed once every recipient is final and none delivered" do
      campaign = make_campaign(stack_channels: %w[rcs], member_count: 2)
      campaign.update!(status: "running", total_recipients: 2, recipients_delivered: 0, recipients_exhausted: 2, recipients_in_progress: 0)

      described_class.new(campaign: campaign).check_campaign_completion(campaign)

      expect(campaign.reload.status).to eq("failed")
    end

    it "leaves the campaign running while recipients are still in progress" do
      campaign = make_campaign(stack_channels: %w[rcs], member_count: 2)
      campaign.update!(status: "running", total_recipients: 2, recipients_delivered: 1, recipients_in_progress: 1)

      described_class.new(campaign: campaign).check_campaign_completion(campaign)

      expect(campaign.reload.status).to eq("running")
    end

    it "is a no-op once the campaign already left 'running' (e.g. cancelled concurrently)" do
      campaign = make_campaign(stack_channels: %w[rcs], member_count: 1)
      campaign.update!(status: "cancelled", total_recipients: 1, recipients_cancelled: 1)

      described_class.new(campaign: campaign).check_campaign_completion(campaign)

      expect(campaign.reload.status).to eq("cancelled")
    end
  end

  describe "#recipient_preview" do
    it "counts contact group members that have a phone number" do
      campaign = make_campaign(stack_channels: %w[rcs], member_count: 3)
      campaign.contact_group.members.create!(company_uuid: company_uuid, email: "no-phone@example.com")

      expect(described_class.new(campaign: campaign).recipient_preview).to eq({ recipient_count: 3 })
    end
  end

  # Ported behavior from Broadcasting::Rcs::BulkSendService#recipient_profiles
  # -- Cascade campaigns now resolve recipients the same way RCS/SMS/Email
  # do: contact_group merged with recipients_raw (from the shared
  # BroadcastRecipientPicker), deduped by phone.
  describe "#recipient_profiles" do
    it "works from recipients_raw alone, with no contact_group at all" do
      campaign = Broadcasting::CascadeCampaign.create!(
        company_uuid: company_uuid, name: "Raw-only Cascade", status: "draft",
        recipients_raw: [{ phone: "+15551234567", first_name: "Ada" }].to_json
      )
      campaign.stacks.create!(position: 1, channel: "sms", config: {}, fallback_on_statuses: ["failed"], timeout_minutes: 15)

      profiles = described_class.new(campaign: campaign).recipient_profiles
      expect(profiles).to contain_exactly(hash_including(phone: "+15551234567", first_name: "Ada"))
    end

    it "merges contact_group members with recipients_raw, deduping by phone (group profile wins on conflicts)" do
      campaign = make_campaign(stack_channels: %w[sms], member_count: 1) # creates +15550000 / "Contact0"
      campaign.update!(recipients_raw: [
        { phone: "+15550000", first_name: "Overridden" }, # same phone as the group member -- group wins
        { phone: "+15559999", first_name: "RawOnly" },    # new phone -- added
      ].to_json)

      profiles = described_class.new(campaign: campaign).recipient_profiles
      expect(profiles).to contain_exactly(
        hash_including(phone: "+15550000", first_name: "Contact0"),
        hash_including(phone: "+15559999", first_name: "RawOnly"),
      )
    end

    it "accepts a legacy comma/newline-separated plain phone list" do
      campaign = Broadcasting::CascadeCampaign.create!(
        company_uuid: company_uuid, name: "Plain List Cascade", status: "draft",
        recipients_raw: "+15551111111,+15552222222"
      )

      profiles = described_class.new(campaign: campaign).recipient_profiles
      expect(profiles.map { |p| p[:phone] }).to contain_exactly("+15551111111", "+15552222222")
    end
  end

  describe "#start! with zero resolved recipients" do
    it "marks the campaign failed immediately instead of running with nothing to send" do
      campaign = Broadcasting::CascadeCampaign.create!(company_uuid: company_uuid, name: "Empty Cascade", status: "draft")
      campaign.stacks.create!(position: 1, channel: "sms", config: {}, fallback_on_statuses: ["failed"], timeout_minutes: 15)

      expect { described_class.new(campaign: campaign).start! }.not_to have_enqueued_job(Broadcasting::CascadeStackJob)
      expect(campaign.reload.status).to eq("failed")
    end
  end
end
