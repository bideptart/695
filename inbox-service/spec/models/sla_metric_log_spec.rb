# frozen_string_literal: true

require "rails_helper"

# Fills in the gap this model's own header comment used to flag directly:
# "wiring an actual notification is future work, once/if this service
# gains a notifications concept of its own" -- ported from Floatchat-web-app's
# SlaMetricLog#create_notifications (admin half dropped, same reasoning as
# Inbox#assignable_agent_uuids -- see EventPublisher.notify_sla_missed's
# own comment).
RSpec.describe SlaMetricLog do
  before { allow(EventPublisher).to receive(:notify_conversation_created) }

  let(:company_uuid) { "spec-company-#{SecureRandom.hex(4)}" }
  let(:channel) { Channel::WebWidget.create!(company_uuid: company_uuid) }
  let(:inbox) do
    Inbox.create!(company_uuid: company_uuid, name: "Spec Inbox", channel: channel, channel_type: "Channel::WebWidget")
  end
  let(:sla_policy) { SlaPolicy.create!(company_uuid: company_uuid, name: "Spec SLA", first_response_time_threshold: 60) }

  def make_session(assignee_uuid: nil)
    conversation = Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id, status: :open, assignee_uuid: assignee_uuid)
    SlaSession.create!(company_uuid: company_uuid, conversation: conversation, sla_policy: sla_policy)
  end

  it "notifies the conversation's assignee when a first-response breach is logged" do
    session = make_session(assignee_uuid: "assignee-uuid")

    expect(EventPublisher).to receive(:notify_sla_missed).with(instance_of(described_class))

    session.sla_metric_logs.create!(company_uuid: company_uuid, metric_type: :frt)
  end

  it "does nothing when the conversation has no assignee" do
    session = make_session

    expect(EventPublisher).to receive(:broadcast_notification).never

    session.sla_metric_logs.create!(company_uuid: company_uuid, metric_type: :nrt)
  end
end
