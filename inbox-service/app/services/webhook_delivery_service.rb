# Phase 7, task #6 — delivery for the `Webhook` model's admin-configured
# outbound URLs (see that model's header comment for the full
# distinction from Api::WebhooksController's INBOUND provider webhooks
# and from EventPublisher's internal NATS pipe — three different
# "webhook"-adjacent concerns in this codebase, deliberately kept
# separate).
#
# Fire-and-forget in a `Thread.new` block, mirroring EventPublisher's
# own pattern exactly (see its header comment): an external
# integration's endpoint being slow or down should never fail or delay
# the API request that triggered the event, the same reasoning
# EventPublisher already established for the NATS publish. Every
# `WebhookDeliveryService.deliver` call in this codebase sits directly
# alongside the matching `EventPublisher.xxx` call at the same call
# site — they're wired into the same places on purpose (see
# Conversation's assignment-activity callback, Api::ConversationsController#create/#update_status,
# Api::Conversations::MessagesController#create,
# Api::BulkActionsController#apply_status!, and
# InboundMessageBuilder's #find_or_create_conversation!/
# #create_incoming_message!) but are two independent side effects, not
# a replacement for one another — EventPublisher feeds UCASS's own
# realtime frontend via socket-api; this feeds a third party's own
# integration endpoint.
class WebhookDeliveryService
  TIMEOUT_SECONDS = 5

  class << self
    # @param event_name [String] one of Webhook::AVAILABLE_EVENTS.
    # @param payload [Hash, #as_json] whatever EventPublisher's matching
    #   call already publishes — reused as-is rather than building a
    #   second payload shape for the same event.
    # @param company_uuid [String]
    # @param inbox_id [Integer, nil] scopes which inbox-specific
    #   webhooks also match, alongside every company-wide one
    #   (`inbox_id: nil`).
    def deliver(event_name, payload, company_uuid:, inbox_id: nil)
      return if company_uuid.blank?

      Thread.new do
        matching_webhooks(event_name, company_uuid: company_uuid, inbox_id: inbox_id).each do |webhook|
          post!(webhook, event_name, payload)
        end
      rescue StandardError => e
        Rails.logger.error("inbox-api: WebhookDeliveryService failed for #{event_name} (company #{company_uuid}): #{e.message}")
      end
    end

    private

    def matching_webhooks(event_name, company_uuid:, inbox_id:)
      # `nil` always matches (company-wide); `inbox_id` (when given) is
      # added alongside it, never in place of it — `.compact` would
      # silently drop the `nil` and break the company-wide match, so
      # this builds the id list explicitly instead.
      inbox_ids = inbox_id.present? ? [nil, inbox_id] : [nil]
      Webhook.where(company_uuid: company_uuid)
             .where(inbox_id: inbox_ids)
             .where("subscriptions @> ?", [event_name].to_json)
    end

    def post!(webhook, event_name, payload)
      connection.post(webhook.url) do |req|
        req.body = { event: event_name, data: payload }
      end
    rescue StandardError => e
      Rails.logger.error("inbox-api: WebhookDeliveryService failed posting to #{webhook.url} for #{event_name}: #{e.message}")
    end

    def connection
      Faraday.new do |f|
        f.request :json
        f.options.timeout = TIMEOUT_SECONDS
        f.options.open_timeout = TIMEOUT_SECONDS
        f.adapter Faraday.default_adapter
      end
    end
  end
end
