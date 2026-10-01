# frozen_string_literal: true

require "rails_helper"

# Covers the generic (channel-agnostic) Inbox-message -> Captain-AI
# trigger from website-widget-consolidation Steps 6 and 10: no
# `if channel == WebWidget` branch anywhere in Message#trigger_captain_ai_reply!
# or this job, and a real DB-level backstop (the partial unique index
# added in 20260916000000_add_unique_index_for_captain_ai_reply_dedup.rb)
# against a duplicate AI reply if this job ever runs twice for the same
# message (a Sidekiq retry racing the original attempt). The HTTP call to
# captain-api itself is stubbed -- this spec is about inbox-api's own
# trigger/idempotency/write-back behavior, not an end-to-end integration
# test (that was verified live, separately, against a real running
# captain-api, per this feature's verification report).
RSpec.describe CaptainAiReplyJob, type: :job do
  # See conversation_spec.rb's own comment: every Conversation created below
  # now also fires EventPublisher's unconditional notify-the-inbox call.
  before { allow(EventPublisher).to receive(:notify_conversation_created) }

  let(:company_uuid) { "spec-company-#{SecureRandom.hex(4)}" }
  let(:channel) { Channel::WebWidget.create!(company_uuid: company_uuid) }

  def make_inbox(assistant_id:)
    Inbox.create!(
      company_uuid: company_uuid, name: "Spec Inbox", channel: channel,
      channel_type: "Channel::WebWidget", captain_assistant_id: assistant_id,
    )
  end

  def make_conversation(inbox)
    Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open)
  end

  def make_incoming_message(conversation, inbox)
    conversation.messages.create!(
      company_uuid: company_uuid, inbox_id: inbox.id, sender_type: "contact",
      message_type: :incoming, content: "hello",
    )
  end

  describe "Message#trigger_captain_ai_reply!" do
    it "enqueues no job when the inbox has no captain assistant attached (Scenario A)" do
      inbox = make_inbox(assistant_id: nil)
      conversation = make_conversation(inbox)

      expect { make_incoming_message(conversation, inbox) }.not_to have_enqueued_job(CaptainAiReplyJob)
    end

    it "enqueues the job when the inbox has a captain assistant attached (Scenario B)" do
      inbox = make_inbox(assistant_id: 1)
      conversation = make_conversation(inbox)

      expect { make_incoming_message(conversation, inbox) }.to have_enqueued_job(CaptainAiReplyJob)
    end

    it "does not enqueue once the conversation is pending (handoff already happened)" do
      inbox = make_inbox(assistant_id: 1)
      conversation = make_conversation(inbox)
      conversation.update!(status: :pending)

      expect { make_incoming_message(conversation, inbox) }.not_to have_enqueued_job(CaptainAiReplyJob)
    end
  end

  describe "#perform" do
    it "writes the reply as a real, channel-agnostic Inbox Message (not a captain_messages row)" do
      inbox = make_inbox(assistant_id: 1)
      conversation = make_conversation(inbox)
      message = make_incoming_message(conversation, inbox)

      allow_any_instance_of(described_class).to receive(:request_reply)
        .and_return({ "reply" => "Hi, how can I help?", "handoff" => false, "pending_templates" => [] })

      expect { described_class.new.perform(message.id) }
        .to change { conversation.messages.where(sender_type: "agent_bot").count }.by(1)

      reply = conversation.messages.where(sender_type: "agent_bot").last
      expect(reply.message_type).to eq("outgoing")
      expect(reply.in_reply_to_message_id).to eq(message.id)
    end

    it "is idempotent: a second perform for the same message does not create a second reply" do
      inbox = make_inbox(assistant_id: 1)
      conversation = make_conversation(inbox)
      message = make_incoming_message(conversation, inbox)

      allow_any_instance_of(described_class).to receive(:request_reply)
        .and_return({ "reply" => "Hi, how can I help?", "handoff" => false, "pending_templates" => [] })

      described_class.new.perform(message.id)
      expect { described_class.new.perform(message.id) }
        .not_to change { conversation.messages.where(sender_type: "agent_bot").count }
    end

    it "creates one additional real Inbox Message per pending_template, channel-agnostically" do
      inbox = make_inbox(assistant_id: 1)
      conversation = make_conversation(inbox)
      message = make_incoming_message(conversation, inbox)

      allow_any_instance_of(described_class).to receive(:request_reply).and_return({
        "reply" => "Here's a form for you.",
        "handoff" => false,
        "pending_templates" => [
          {
            "content_type" => "form",
            "content_attributes" => {
              "items" => [{ "type" => "text", "label" => "Your email", "name" => "email", "required" => true }],
              "custom_tool_id" => 1,
            },
          },
        ],
      })

      described_class.new.perform(message.id)

      template_msg = conversation.messages.find_by(content_type: "form")
      expect(template_msg).to be_present
      expect(template_msg.sender_type).to eq("agent_bot")
      expect(template_msg.content_attributes["items"].first["name"]).to eq("email")
    end

    it "moves the conversation to pending on handoff, which stops further auto-replies" do
      inbox = make_inbox(assistant_id: 1)
      conversation = make_conversation(inbox)
      message = make_incoming_message(conversation, inbox)

      allow_any_instance_of(described_class).to receive(:request_reply)
        .and_return({ "reply" => "Let me get a human for you.", "handoff" => true, "pending_templates" => [] })

      described_class.new.perform(message.id)
      expect(conversation.reload.status).to eq("pending")
    end
  end
end
