# frozen_string_literal: true

require "rails_helper"

# Regression coverage for the real, severe bug found live while verifying
# website-widget-consolidation Step 3 (Website widget end-conversation):
# resolving a conversation recursed through
# Conversation#create_status_change_activity via Message's
# `belongs_to :conversation, touch: :last_activity_at` re-firing this
# same `after_commit`, producing 341 duplicate "marked as resolved"
# activity messages from a single resolve call. Fixed with a per-instance
# re-entrancy guard (@creating_status_change_activity) -- this spec pins
# that fix so it can't silently regress. Not Website-specific: any
# channel's conversation resolve goes through this exact path.
RSpec.describe Conversation, type: :model do
  # Every conversation created below now also fires EventPublisher's
  # unconditional `after_create_commit` notify-the-inbox call (see
  # EventPublisher.notify_conversation_created, ported from Floatchat-web-app's
  # own Conversation#notify_conversation_creation) -- irrelevant to what
  # these specs cover, and a real Thread/HTTP call to socket-api on every
  # single example here otherwise (see event_publisher_spec.rb's own
  # WebhookDeliveryService stub for the same reasoning).
  before { allow(EventPublisher).to receive(:notify_conversation_created) }

  let(:company_uuid) { "spec-company-#{SecureRandom.hex(4)}" }
  let(:channel) { Channel::WebWidget.create!(company_uuid: company_uuid) }
  let(:inbox) do
    Inbox.create!(company_uuid: company_uuid, name: "Spec Inbox", channel: channel, channel_type: "Channel::WebWidget")
  end
  let(:conversation) { Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open) }

  describe "#create_status_change_activity" do
    it "creates exactly one activity message when resolved, not a runaway cascade" do
      expect { conversation.update!(status: :resolved) }.to change { conversation.messages.count }.by(1)

      activity_messages = conversation.messages.where(message_type: :activity)
      expect(activity_messages.count).to eq(1)
      expect(activity_messages.first.content).to match(/marked as resolved/i)
    end

    it "creates exactly one activity message per distinct status transition" do
      conversation.update!(status: :resolved)
      conversation.update!(status: :open)
      conversation.update!(status: :resolved)

      expect(conversation.messages.where(message_type: :activity).count).to eq(3)
    end

    # A snoozed/resolved conversation reopening because a customer replied
    # (Message#reopen_conversation!) posts NO "Conversation reopened by
    # System" bubble at all -- product decision: that automatic, nobody-
    # attributed message was noise the agent didn't want to see. See
    # Conversation#skip_status_change_activity's comment for the guard.
    # (An earlier version of this spec pinned a duplicate-message bug in
    # the same code path -- see git history -- since fully superseded by
    # suppressing the message altogether.)
    it "reopens the conversation silently, with no reopened activity message, when a snoozed conversation gets an incoming reply" do
      conversation.update!(status: :snoozed)

      InboundMessageBuilder.create_incoming_message!(
        conversation,
        content: "hi",
        sender_uuid: "spec-contact-#{SecureRandom.hex(4)}"
      )

      expect(conversation.reload.status).to eq("open")
      reopened_messages = conversation.messages.where(message_type: :activity, content: "Conversation reopened by System")
      expect(reopened_messages.count).to eq(0)
    end

    it "still posts a reopened activity message for a manual, agent-driven reopen" do
      conversation.update!(status: :snoozed)

      conversation.status = :open
      conversation.save!

      reopened_messages = conversation.messages.where(message_type: :activity, content: "Conversation reopened by System")
      expect(reopened_messages.count).to eq(1)
    end
  end
end
