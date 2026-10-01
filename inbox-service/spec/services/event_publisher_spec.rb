# frozen_string_literal: true

require "rails_helper"

# Regression coverage for matching Floatchat-web-app's real Notification
# system exactly (its app/listeners/notification_listener.rb +
# app/services/messages/new_message_notification_service.rb) rather than
# a broader "notify the whole inbox on every message" behavior. Per
# Floatchat-web-app's own Notification::NOTIFICATION_TYPES, there's no
# "team" notification concept, and a whole inbox only ever gets notified
# ONCE, at conversation creation -- everything after that follows the
# assignee and explicit participants.
RSpec.describe EventPublisher do
  # WebhookDeliveryService.deliver (called from create_activity_message!
  # and from every incoming/template message path) spawns a real,
  # unstubbed `Thread.new` that queries the DB (`Webhook.where(...)`) --
  # unrelated to what's under test here, but under RSpec's transactional
  # fixtures (which pin the whole connection pool to this example's own
  # connection) enough of those real background threads piling up across
  # a few examples reliably deadlocks the suite ("No live threads left"),
  # since they block forever waiting for a connection the pinned
  # transaction never frees. Stubbed out file-wide rather than chasing
  # that pre-existing hazard here.
  before { allow(WebhookDeliveryService).to receive(:deliver) }

  let(:company_uuid) { "spec-company-#{SecureRandom.hex(4)}" }
  let(:channel) { Channel::WebWidget.create!(company_uuid: company_uuid) }
  let(:inbox) do
    Inbox.create!(company_uuid: company_uuid, name: "Spec Inbox", channel: channel, channel_type: "Channel::WebWidget")
  end

  describe ".notify_conversation_created" do
    it "notifies every inbox member" do
      inbox.add_members(%w[inbox-member-a inbox-member-b])
      conversation = Conversation.new(company_uuid: company_uuid, inbox_id: inbox.id, status: :open)

      expect(described_class).to receive(:broadcast_notification).with(conversation, match_array(%w[inbox-member-a inbox-member-b]), anything)

      conversation.save!
    end

    it "does nothing when the inbox has no members" do
      conversation = Conversation.new(company_uuid: company_uuid, inbox_id: inbox.id, status: :open)

      expect(described_class).not_to receive(:broadcast_notification)

      conversation.save!
    end
  end

  describe ".notify_conversation_assignment" do
    before { allow(described_class).to receive(:notify_conversation_created) }

    it "notifies the new assignee" do
      conversation = Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open)

      expect(described_class).to receive(:broadcast_notification).with(conversation, ["assignee-uuid"], anything)

      conversation.update!(assignee_uuid: "assignee-uuid")
    end

    it "does not notify when self-assigning" do
      allow(Current).to receive(:user_uuid).and_return("assignee-uuid")
      conversation = Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open)

      expect(described_class).not_to receive(:notify_conversation_assignment)

      conversation.update!(assignee_uuid: "assignee-uuid")
    end

    it "does not notify when the assignee is cleared" do
      conversation = Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open, assignee_uuid: "assignee-uuid")

      expect(described_class).not_to receive(:notify_conversation_assignment)

      conversation.update!(assignee_uuid: nil)
    end
  end

  describe ".notify_agents_of_new_message" do
    before do
      allow(described_class).to receive(:notify_conversation_created)
      # Several examples below create a conversation with `assignee_uuid`
      # already set, which independently fires .notify_conversation_assignment
      # (see that describe block above) -- irrelevant to what's under test
      # here, and would otherwise inflate #broadcast_notification's call
      # count out from under these expectations.
      allow(described_class).to receive(:notify_conversation_assignment)
    end

    it "notifies the assignee, excluding the message's own sender" do
      conversation = Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open, assignee_uuid: "assignee-uuid")

      expect(described_class).to receive(:broadcast_notification).with(conversation, ["assignee-uuid"], anything)

      InboundMessageBuilder.create_incoming_message!(
        conversation, content: "hi", sender_uuid: "spec-contact-#{SecureRandom.hex(4)}"
      )
    end

    it "notifies conversation participants, but never falls back to the team or the whole inbox" do
      team = Team.create!(company_uuid: company_uuid, name: "Spec Team")
      team.add_members(%w[team-member-uuid])
      inbox.add_members(%w[inbox-member-uuid participant-a])
      conversation = Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open, team_id: team.id)
      conversation.conversation_participants.create!(user_uuid: "participant-a")

      expect(described_class).to receive(:broadcast_notification).with(conversation, ["participant-a"], anything)

      InboundMessageBuilder.create_incoming_message!(
        conversation, content: "hi", sender_uuid: "spec-contact-#{SecureRandom.hex(4)}"
      )
    end

    it "never notifies a participant about their own outgoing reply" do
      inbox.add_members(["participant-agent"])
      conversation = Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open)
      conversation.conversation_participants.create!(user_uuid: "participant-agent")

      expect(described_class).not_to receive(:broadcast_notification)

      conversation.messages.create!(
        company_uuid: company_uuid, inbox_id: inbox.id, message_type: :outgoing,
        sender_type: "agent", sender_uuid: "participant-agent", content: "hi"
      )
    end

    it "does nothing when there is no assignee and no participants" do
      conversation = Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open)

      expect(described_class).not_to receive(:broadcast_notification)

      InboundMessageBuilder.create_incoming_message!(
        conversation, content: "hi", sender_uuid: "spec-contact-#{SecureRandom.hex(4)}"
      )
    end

    it "also fires for a non-private outgoing agent reply, matching Chatwoot's notifiable? (incoming? || outgoing?)" do
      inbox.add_members(["participant-a"])
      conversation = Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open, assignee_uuid: "assignee-uuid")
      conversation.conversation_participants.create!(user_uuid: "participant-a")

      expect(described_class).to receive(:broadcast_notification).with(conversation, match_array(%w[assignee-uuid participant-a]), anything)

      conversation.messages.create!(
        company_uuid: company_uuid, inbox_id: inbox.id, message_type: :outgoing, sender_type: "agent", content: "hi"
      )
    end

    it "never fires for a private note" do
      conversation = Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open, assignee_uuid: "assignee-uuid")

      expect(described_class).not_to receive(:notify_agents_of_new_message)

      conversation.messages.create!(
        company_uuid: company_uuid, inbox_id: inbox.id, message_type: :outgoing, sender_type: "agent", content: "note", private: true
      )
    end
  end

  describe ".notify_conversation_mention" do
    before { allow(described_class).to receive(:notify_conversation_created) }

    it "notifies the mentioned user" do
      conversation = Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open)

      expect(described_class).to receive(:broadcast_notification).with(conversation, ["mentioned-uuid"], anything)

      described_class.notify_conversation_mention(conversation, "mentioned-uuid")
    end

    it "does nothing when the uuid is blank" do
      conversation = Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open)

      expect(described_class).not_to receive(:broadcast_notification)

      described_class.notify_conversation_mention(conversation, nil)
    end
  end

  describe ".notify_agent" do
    before { allow(described_class).to receive(:notify_conversation_created) }

    it "posts a notification-send request for the given agent, with no threading involved" do
      conversation = Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open)
      fake_connection = instance_double(Faraday::Connection)
      allow(described_class).to receive(:notification_connection).and_return(fake_connection)
      expect(fake_connection).to receive(:post).with("#{described_class::SOCKET_API_URL}/api/v1/notification-send")

      described_class.notify_agent("assignee-uuid", conversation, "You were assigned a conversation with a contact")
    end

    it "does nothing when the uuid is blank" do
      conversation = Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open)

      expect(described_class).not_to receive(:notification_connection)

      described_class.notify_agent(nil, conversation, "irrelevant")
    end
  end
end
