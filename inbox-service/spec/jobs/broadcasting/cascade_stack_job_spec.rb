# frozen_string_literal: true

require "rails_helper"

# Broadcasting::Cascade::Dispatcher is stubbed throughout -- it wraps real
# provider calls (Infobip/Meta/Twilio/SMPP/SMTP), and this spec is about
# CascadeStackJob's own attempt bookkeeping (create-once, schedule the
# evaluate job, resolve synchronously for email, recover from a dispatch
# error), not those providers. Same boundary captain_ai_reply_job_spec
# draws around its own external HTTP call.
RSpec.describe Broadcasting::CascadeStackJob, type: :job do
  let(:company_uuid) { "spec-company-#{SecureRandom.hex(4)}" }

  def make_campaign(stack_channels: %w[rcs sms])
    group = Broadcasting::ContactGroup.create!(company_uuid: company_uuid, name: "Spec Group #{SecureRandom.hex(2)}")
    group.members.create!(company_uuid: company_uuid, phone: "+15550001", first_name: "Spec")
    campaign = Broadcasting::CascadeCampaign.create!(company_uuid: company_uuid, name: "Spec Cascade", contact_group: group, status: "running")
    stack_channels.each_with_index do |channel, i|
      campaign.stacks.create!(position: i + 1, channel: channel, config: {}, fallback_on_statuses: ["failed"], timeout_minutes: 15)
    end
    campaign
  end

  def make_recipient(campaign, position: 1)
    campaign.recipients.create!(company_uuid: company_uuid, contact_number: "+15550001", status: "in_progress", current_stack_position: position)
  end

  it "creates a 'sent' attempt, stores the dispatcher's result, and schedules the evaluate job" do
    campaign = make_campaign
    recipient = make_recipient(campaign)
    stack = campaign.ordered_stacks.first

    allow_any_instance_of(Broadcasting::Cascade::Dispatcher).to receive(:call)
      .and_return({ provider_message_id: "provider-123", inbox_id: nil, resolved_status: nil })

    expect { described_class.new.perform(recipient.id, stack.id) }
      .to have_enqueued_job(Broadcasting::CascadeEvaluateJob)

    attempt = Broadcasting::CascadeAttempt.find_by(recipient: recipient, stack: stack)
    expect(attempt).to be_present
    expect(attempt.status).to eq("sent")
    expect(attempt.provider_message_id).to eq("provider-123")
  end

  it "resolves an email stack's synchronous result immediately, without waiting on the evaluate job" do
    campaign = make_campaign(stack_channels: %w[email])
    recipient = make_recipient(campaign)
    stack = campaign.ordered_stacks.first

    allow_any_instance_of(Broadcasting::Cascade::Dispatcher).to receive(:call)
      .and_return({ provider_message_id: nil, inbox_id: nil, resolved_status: "delivered" })

    expect { described_class.new.perform(recipient.id, stack.id) }
      .not_to have_enqueued_job(Broadcasting::CascadeEvaluateJob)

    attempt = Broadcasting::CascadeAttempt.find_by(recipient: recipient, stack: stack)
    expect(attempt.status).to eq("delivered")
    expect(recipient.reload.status).to eq("delivered")
  end

  it "marks the attempt 'error' and evaluates immediately (triggering fallback) when dispatch raises" do
    campaign = make_campaign(stack_channels: %w[rcs sms])
    recipient = make_recipient(campaign)
    stack = campaign.ordered_stacks.first
    # fallback_on_statuses defaults to ["failed"] only (see CascadeStack's
    # header comment) -- a dispatch exception (status "error") falls
    # through to the next stack only if the builder explicitly opted
    # "error" into this stack's fallback triggers too.
    stack.update!(fallback_on_statuses: %w[failed error])

    allow_any_instance_of(Broadcasting::Cascade::Dispatcher).to receive(:call)
      .and_raise(Broadcasting::Cascade::Dispatcher::DispatchError, "No RCS channel configured")

    expect { described_class.new.perform(recipient.id, stack.id) }
      .to have_enqueued_job(Broadcasting::CascadeStackJob).with(recipient.id, campaign.ordered_stacks.second.id)

    attempt = Broadcasting::CascadeAttempt.find_by(recipient: recipient, stack: stack)
    expect(attempt.status).to eq("error")
    expect(recipient.reload.current_stack_position).to eq(2)
  end

  it "does not dispatch twice for the same recipient/stack pair (idempotency guard)" do
    campaign = make_campaign
    recipient = make_recipient(campaign)
    stack = campaign.ordered_stacks.first
    Broadcasting::CascadeAttempt.create!(
      company_uuid: company_uuid, recipient: recipient, stack: stack, campaign: campaign,
      channel: stack.channel, status: "sent", sent_at: Time.current, evaluate_at: 15.minutes.from_now
    )

    expect_any_instance_of(Broadcasting::Cascade::Dispatcher).not_to receive(:call)

    expect { described_class.new.perform(recipient.id, stack.id) }
      .not_to change { Broadcasting::CascadeAttempt.count }
  end

  it "does not dispatch for a cancelled campaign" do
    campaign = make_campaign
    campaign.update!(status: "cancelled", cancelled_at: Time.current)
    recipient = make_recipient(campaign)
    stack = campaign.ordered_stacks.first

    expect_any_instance_of(Broadcasting::Cascade::Dispatcher).not_to receive(:call)

    described_class.new.perform(recipient.id, stack.id)
    expect(Broadcasting::CascadeAttempt.find_by(recipient: recipient, stack: stack)).to be_nil
  end
end
