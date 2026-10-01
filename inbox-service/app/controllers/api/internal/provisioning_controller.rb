# Bootstraps inbox-api resources for a caller with no browser session at
# all -- captain-api provisioning (or migrating) a Captain web-widget into
# a real inbox-api Website inbox. Every other write path on this service is
# either ApplicationController's bearer-token auth (a human's browser) or
# a per-channel webhook token/signature the channel itself owns
# (Api::WebhooksController -- see its header comment); neither fits here,
# since there is no user token to forward and, for a brand-new widget,
# no per-widget token has been issued yet either. Deliberately NOT under
# ApplicationController for the same reason webhooks_controller.rb isn't.
module Api
  module Internal
    class ProvisioningController < ActionController::API
      rescue_from ActionController::ParameterMissing, with: ->(e) { render json: { success: false, error: { message: e.message } }, status: :bad_request }

      include InternalServiceAuthenticatable

      # POST /api/internal/web-widget-inboxes
      #
      # Provisions a Channel::WebWidget + Inbox pair for a Captain widget
      # so its visitor messages can land in the standard Chat conversation
      # list (Api::WebhooksController#web_widget) instead of only
      # Captain's own captain_conversations/captain_messages tables -- see
      # captain-api's widget_public.py header comment for the migration
      # this backs, and app/models/inbox.py (captain-api) for the columns
      # that store the result of this call.
      #
      # Idempotent by construction rather than by a second lookup table:
      # the caller generates `website_token` itself -- the same
      # SecureRandom.hex(16) shape Channel::WebWidget#ensure_website_token
      # would generate on its own if left blank -- so a retry after a
      # crash between "inbox-api created it" and "captain-api recorded it
      # locally" just finds the same row again instead of creating a
      # second inbox. Leaving `website_token` blank still works (a fresh
      # one is generated and returned), it just isn't safely retryable.
      def create_web_widget_inbox
        company_uuid = params.require(:company_uuid)
        db_name = params.require(:db_name)
        website_token = params[:website_token].presence || SecureRandom.hex(16)

        channel = Channel::WebWidget.find_by(website_token: website_token)
        inbox = channel && Inbox.find_by(channel_id: channel.id, channel_type: "Channel::WebWidget")

        if inbox
          if inbox.company_uuid != company_uuid
            return render json: { success: false, error: { message: "website_token already provisioned for a different company" } }, status: :conflict
          end
        else
          channel ||= Channel::WebWidget.create!(
            website_token: website_token,
            website_url: params[:website_domain],
            company_uuid: company_uuid,
          )
          inbox = Inbox.new(
            name: params[:name].presence || "Website",
            channel_type: "Channel::WebWidget",
            company_uuid: company_uuid,
            channel_id: channel.id,
            db_name: db_name,
            created_by_user_uuid: params[:created_by_user_uuid].presence || "captain-api",
          )
          inbox.save!
        end

        render json: {
          success: true,
          data: {
            inbox_id: inbox.id,
            inbox_uuid: inbox.uuid,
            website_token: channel.website_token,
            hmac_token: channel.hmac_token,
          },
        }, status: :created
      end

      private

      # Same convention as default-api's PrivateCallAuth
      # (middlewares/PrivateCallAuth.ts) and captain-api's own outbound
      # calls to default-api (identity_service.py): a shared secret,
      # presented as a Bearer token, set identically as PRIVATE_CALL_SECRET
      # in every service's environment. See InternalServiceAuthenticatable
      # for the fail-closed check itself (shared with
      # Api::Internal::SmppGatewaysController).
      def internal_secret_env_var
        "PRIVATE_CALL_SECRET"
      end
    end
  end
end
