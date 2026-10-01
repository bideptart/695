# POST /api/webhooks/smpp_gateway -- receives DLR / submit-outcome events
# from mcm-repos/smpp-gateway (see its src/services/outcome_reporter.js,
# driven by CHATWOOT_WEBHOOK_URL). Standalone, not under
# ApplicationController, for the same reason Api::WebhooksController isn't
# (see that controller's header comment) -- and not under
# InternalServiceAuthenticatable either, since smpp-gateway posts this as a
# bare custom header (`api-access-token: <token>`, no Bearer scheme),
# confirmed against its real outcome_reporter.js and its own .env's
# CHATWOOT_WEBHOOK_TOKEN.
#
# Events are audited via SmppGatewayEvent and applied to SmsRecipient rows
# when recipientId / provider_message_id matches (see
# Webhooks::SmppGatewayEventsJob).
class Api::SmppGatewayWebhookController < ActionController::API
  before_action :authenticate_webhook!

  # POST /api/webhooks/smpp_gateway
  #
  # smpp-gateway posts either a single event object or an array, matching
  # the same `params[:_json]` array-webhook convention Api::WebhooksController
  # already uses for other channels.
  def events
    events = params[:_json].present? ? Array(params[:_json]) : [params.except(:controller, :action)]
    events.each { |event| Webhooks::SmppGatewayEventsJob.perform_later(event.to_unsafe_h) }
    head :ok
  end

  private

  def authenticate_webhook!
    expected = ENV.fetch("INTERNAL_SERVICE_SECRET", "").strip
    provided = request.headers["Api-Access-Token"].to_s.strip
    return render_unauthorized! if expected.blank? || provided.blank?
    return render_unauthorized! unless ActiveSupport::SecurityUtils.secure_compare(provided, expected)
  end

  def render_unauthorized!
    render json: { success: false, error: { message: "unauthorized" } }, status: :unauthorized
  end
end
