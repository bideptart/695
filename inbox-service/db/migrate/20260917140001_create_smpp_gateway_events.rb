# Generic audit/log table for POST /api/webhooks/smpp_gateway events
# (Api::SmppGatewayWebhookController / Webhooks::SmppGatewayEventsJob).
#
# Deliberately NOT a real recipient/campaign system — per the
# implementation plan's §4c scope decision (confirmed with the user
# before this build), the DLR/submit-outcome events smpp-gateway sends
# reference a bulk-SMS "recipient" concept that every prior inbox-api
# pass has excluded as heavy infra (Lago billing, SMS campaigns, the
# whole Sms10dlc-adjacent system). This table exists so the webhook
# route has somewhere real to write what it received — for
# troubleshooting/audit — without resolving `recipient_id` to any table
# this app doesn't have. `smpp_gateway_id`/`recipient_id`/`message_id`
# are stored as plain strings exactly as the event carried them, not
# foreign keys.
class CreateSmppGatewayEvents < ActiveRecord::Migration[7.1]
  def change
    create_table :smpp_gateway_events do |t|
      t.string :event_type, null: false # message-delivered|message-failed|message-submitted|message-submit-failed|message-received
      t.string :smpp_gateway_id
      t.string :recipient_id
      t.string :message_id
      t.jsonb :payload, null: false, default: {}
      t.datetime :created_at, null: false
    end

    add_index :smpp_gateway_events, :event_type
    add_index :smpp_gateway_events, :message_id
    add_index :smpp_gateway_events, :created_at
  end
end
