# Phase 7, task #6 — Chatwoot's account/inbox-configurable "send events
# to this URL" feature for external integrations. NOT the same thing as
# EventPublisher (the internal NATS pipe to UCASS's own socket-api) —
# see the Webhook model and WebhookDeliveryService header comments for
# the full distinction, and Api::WebhooksConfigController's for why it's
# deliberately not named anything WebhooksController-adjacent (a real
# collision risk with Api::WebhooksController, the INBOUND-provider-
# webhooks controller — a completely different thing).
#
# `inbox_id` nullable: null means account/company-wide (fires for every
# inbox's events), set means scoped to just that inbox — matches
# Chatwoot's real `webhooks.inbox_id` column semantics.
# `subscriptions` (jsonb array of event-name strings, e.g.
# `["conversation_created", "message_created"]`) matches Chatwoot's own
# jsonb array column of the same name.
class CreateWebhooks < ActiveRecord::Migration[7.1]
  def change
    create_table :webhooks do |t|
      t.string :company_uuid, null: false
      t.bigint :inbox_id
      t.string :url, null: false
      t.jsonb :subscriptions, default: [], null: false
      t.timestamps
    end
    add_index :webhooks, :company_uuid
    add_index :webhooks, :inbox_id
    add_foreign_key :webhooks, :inboxes
  end
end
