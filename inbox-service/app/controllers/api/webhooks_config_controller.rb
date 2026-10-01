# Phase 7, task #6 — full CRUD for the `Webhook` model's admin-
# configured outbound-webhook feature. Deliberately named
# WebhooksConfigController, NOT anything WebhooksController-adjacent
# (e.g. NOT Api::WebhookConfigsController's obvious sibling-looking
# neighbor) to make the distinction from Api::WebhooksController
# impossible to miss at a glance:
#
#   - Api::WebhooksController — INBOUND. Provider webhooks (WhatsApp/
#     Facebook/Instagram/Telegram/SMS/Twilio/Infobip) delivering
#     messages INTO this app. Unauthenticated (see that controller's own
#     header comment) — the caller is Meta/Twilio/etc, not a UCASS
#     agent.
#   - Api::WebhooksConfigController (this file) — the CRUD surface for
#     configuring OUTBOUND webhooks (`Webhook` rows: "POST these events
#     to this URL"). A normal, bearer-token-authenticated,
#     company-scoped resource, same auth tier as every other controller
#     in this list (Api::CustomFiltersController, Api::TeamsController,
#     ...) — nothing about *configuring* an outbound webhook is public.
#   - WebhookDeliveryService — the actual outbound POST this
#     configuration drives; see its own header comment.
#
# Matches Api::CustomFiltersController's exact CRUD shape.
class Api::WebhooksConfigController < Api::BaseController
  before_action :set_webhook, only: %i[update destroy]

  def index
    render_success Webhook.where(company_scope).as_json
  end

  def create
    webhook = Webhook.create!(webhook_params.merge(company_uuid: Current.company_uuid))
    render_success webhook.as_json, status: :created
  end

  def update
    @webhook.update!(webhook_params)
    render_success @webhook.as_json
  end

  def destroy
    @webhook.destroy
    head :no_content
  end

  private

  def set_webhook
    @webhook = Webhook.where(company_scope).find(params[:id])
  end

  def webhook_params
    params.require(:webhook).permit(:url, :inbox_id, subscriptions: [])
  end
end
