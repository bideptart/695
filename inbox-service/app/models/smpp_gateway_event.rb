# Generic audit log for events mcm-repos/smpp-gateway posts to
# POST /api/webhooks/smpp_gateway -- see that migration's header comment
# for why this is a flat log table and not a real recipient/campaign
# system.
class SmppGatewayEvent < ApplicationRecord
  self.table_name = "smpp_gateway_events"

  validates :event_type, presence: true

  # created_at only -- these rows are never updated after insert.
  def self.record!(event)
    event = event.deep_symbolize_keys
    create!(
      event_type: event[:type].to_s,
      smpp_gateway_id: event.dig(:gatewayId)&.to_s,
      recipient_id: event[:recipientId]&.to_s,
      message_id: event.dig(:message, :id)&.to_s,
      payload: event,
      created_at: Time.current,
    )
  end
end
