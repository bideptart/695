# frozen_string_literal: true

require "rails_helper"

# Regression coverage for filling in this service's own documented gap
# ("Notifications aren't created (no Notification subsystem in this
# build)") -- ported to match Floatchat-web-app's Messages::MentionService,
# which fires a `conversation_mention` notification for each mentioned
# user via NotificationBuilder.
RSpec.describe MentionService do
  before do
    allow(EventPublisher).to receive(:notify_conversation_created)
    allow(EventPublisher).to receive(:notify_agents_of_new_message)
  end

  let(:company_uuid) { "spec-company-#{SecureRandom.hex(4)}" }
  let(:channel) { Channel::WebWidget.create!(company_uuid: company_uuid) }
  let(:inbox) do
    inbox = Inbox.create!(company_uuid: company_uuid, name: "Spec Inbox", channel: channel, channel_type: "Channel::WebWidget")
    inbox.add_members(["mentioned-uuid"])
    inbox
  end
  let(:conversation) { Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open) }

  def private_note(content, sender_uuid: nil)
    conversation.messages.create!(
      company_uuid: company_uuid, inbox_id: inbox.id, message_type: :outgoing,
      sender_type: "agent", sender_uuid: sender_uuid, content: content, private: true
    )
  end

  it "notifies a mentioned user who's an assignable agent on this inbox" do
    expect(EventPublisher).to receive(:notify_conversation_mention).with(conversation, "mentioned-uuid")

    private_note("hey (mention://user/mentioned-uuid/Some Agent) take a look")
  end

  it "does not notify the note's own author, even if they self-mention" do
    expect(EventPublisher).not_to receive(:notify_conversation_mention)

    private_note("(mention://user/author-uuid/Me)", sender_uuid: "author-uuid")
  end

  it "does not notify a mentioned uuid that isn't a member of this inbox" do
    expect(EventPublisher).not_to receive(:notify_conversation_mention)

    private_note("(mention://user/not-a-member/Someone)")
  end

  it "does not notify for a non-private (regular) message" do
    expect(EventPublisher).not_to receive(:notify_conversation_mention)

    conversation.messages.create!(
      company_uuid: company_uuid, inbox_id: inbox.id, message_type: :outgoing,
      sender_type: "agent", content: "(mention://user/mentioned-uuid/Some Agent)", private: false
    )
  end
end
