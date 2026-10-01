# Phase 7, task #6 — a company- (or, when `inbox_id` is set, one-inbox-)
# scoped outbound webhook configuration: "POST these events to this URL
# whenever they happen", the same feature Chatwoot's real `Webhook`
# model backs. Delivery itself is WebhookDeliveryService, not this
# model — this is just the CRUD-managed configuration row.
#
# NOT to be confused with EventPublisher (app/services/
# event_publisher.rb) — that's the internal realtime pipe to UCASS's
# own socket-api over NATS, always-on, not configurable per company.
# This is the reverse direction and a completely different concern: an
# admin-configured URL this app pushes event payloads OUT to, for an
# external integration. See Api::WebhooksConfigController's header
# comment for why that controller isn't named anything
# Api::WebhooksController-adjacent (THAT controller handles INBOUND
# provider webhooks — WhatsApp/Facebook/Telegram/etc. delivering
# messages into this app — a third, unrelated concern that happens to
# share the English word "webhook").
class Webhook < ApplicationRecord
  self.table_name = "webhooks"

  # The full set of event names WebhookDeliveryService's call sites
  # actually publish (see its header comment for where each fires) —
  # kept in sync with EventPublisher's own event set, since every
  # WebhookDeliveryService.deliver call sits right next to the matching
  # EventPublisher call.
  AVAILABLE_EVENTS = %w[
    conversation_created message_created conversation_status_changed
    conversation_assignee_changed
  ].freeze

  belongs_to :inbox, optional: true

  validates :company_uuid, presence: true
  validates :url, presence: true, length: { maximum: 2048 }
  validate :subscriptions_are_known_events

  private

  def subscriptions_are_known_events
    unknown = Array(subscriptions) - AVAILABLE_EVENTS
    errors.add(:subscriptions, "contains unknown event name(s): #{unknown.join(', ')}") if unknown.present?
  end
end
