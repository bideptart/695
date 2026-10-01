# GET /api/internal/smpp/gateway/config -- the endpoint mcm-repos/smpp-gateway
# itself pulls at boot (see its src/services/chatwoot.js `fetchConfig`,
# driven by CHATWOOT_CONFIG_URL). NOT the InternalServiceAuthenticatable
# Bearer-token tier: smpp-gateway sends this pull as a bare custom header,
# `Api-Access-Token: <token>` (no "Bearer " scheme -- confirmed against its
# real chatwoot.js request code and its own .env's CHATWOOT_INTERNAL_API_TOKEN),
# so this controller checks that header directly against a token of its
# own (SMPP_GATEWAY_BOOT_TOKEN) rather than including the shared concern.
#
# Returns every gateway, including disabled ones, as smpp-gateway's own
# manager.js#applyConfig reads the `enabled` flag itself to decide whether
# to keep a session bound -- filtering rows out here would make "disable"
# indistinguishable from "delete" on the Node side.
module Api
  module Internal
    class SmppGatewayConfigsController < ActionController::API
      before_action :authenticate_boot_pull!

      # GET /api/internal/smpp/gateway/config
      def index
        render json: SmppGateway.order(:name).map(&:gateway_config_payload)
      end

      private

      def authenticate_boot_pull!
        expected = ENV.fetch("SMPP_GATEWAY_BOOT_TOKEN", "").strip
        provided = request.headers["Api-Access-Token"].to_s.strip
        return render_unauthorized! if expected.blank? || provided.blank?
        return render_unauthorized! unless ActiveSupport::SecurityUtils.secure_compare(provided, expected)
      end

      def render_unauthorized!
        render json: { success: false, error: { message: "unauthorized" } }, status: :unauthorized
      end
    end
  end
end
