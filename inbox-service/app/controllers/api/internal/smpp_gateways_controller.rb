# Platform-admin CRUD for SmppGateway rows, reached only through the
# service-to-service tier (default-api's thin Admin::SmppGatewayController
# proxy -- see the implementation plan's architecture-decision answers:
# admin-portal never calls this service directly, it goes through
# default-api using the already-established PRIVATE_CALL_SECRET pattern,
# same as Api::Internal::ProvisioningController).
#
# Every create/update pushes the new config to mcm-repos/smpp-gateway
# (SmppGatewayConfigPushService#push) so the live SMPP bind matches what's
# persisted here; every destroy tells smpp-gateway to drop the bind first
# (#remove) and aborts the destroy if that fails, so a row is never deleted
# out from under a connection that's still live. A push failure does NOT
# fail the create/update request itself -- the row's sync_status/
# last_sync_error columns surface it instead, so an admin can still see and
# retry a gateway smpp-gateway rejected (bad credentials, unreachable host,
# etc.) rather than losing the form input.
module Api
  module Internal
    class SmppGatewaysController < ActionController::API
      include InternalServiceAuthenticatable

      rescue_from ActiveRecord::RecordNotFound, with: ->(e) { render json: { success: false, error: { message: e.message } }, status: :not_found }

      # GET /api/internal/smpp_gateways
      def index
        gateways = SmppGateway.order(:name)
        render json: { success: true, data: gateways.map { |g| g.as_admin_json } }
      end

      # GET /api/internal/smpp_gateways/:id
      def show
        gateway = SmppGateway.find(params[:id])
        render json: { success: true, data: gateway.as_admin_json }
      end

      # POST /api/internal/smpp_gateways
      def create
        gateway = SmppGateway.new(gateway_params)

        if gateway.save
          push_config(gateway)
          render json: { success: true, data: gateway.as_admin_json }, status: :created
        else
          render json: { success: false, error: { message: gateway.errors.full_messages.join(", ") } }, status: :unprocessable_entity
        end
      end

      # PUT /api/internal/smpp_gateways/:id
      def update
        gateway = SmppGateway.find(params[:id])

        if gateway.update(gateway_params)
          push_config(gateway) if gateway.connection_fields_changed? || gateway.saved_change_to_enabled?
          render json: { success: true, data: gateway.as_admin_json }
        else
          render json: { success: false, error: { message: gateway.errors.full_messages.join(", ") } }, status: :unprocessable_entity
        end
      end

      # DELETE /api/internal/smpp_gateways/:id
      def destroy
        gateway = SmppGateway.find(params[:id])

        begin
          SmppGatewayConfigPushService.new.remove(gateway.id)
        rescue SmppGatewayConfigPushService::GatewayError => e
          return render json: { success: false, error: { message: "could not remove gateway from smpp-gateway: #{e.message}" } }, status: :bad_gateway
        end

        gateway.destroy!
        render json: { success: true, data: {} }
      end

      # POST /api/internal/smpp_gateways/test
      #
      # Validates a set of SMPP credentials against smpp-gateway's own
      # POST /test WITHOUT creating or touching any persisted row -- lets
      # admin-portal's create/edit form verify a bind before saving it.
      def test
        result = SmppGatewayConfigPushService.new.test(test_params)
        render json: { success: true, data: result }
      end

      # GET /api/internal/smpp_gateways/status
      #
      # Live runtime state (connected/bound/etc per gateway id) straight
      # from smpp-gateway's own GET /status, merged onto nothing here --
      # admin-portal calls this separately from #index and joins client-side
      # by id, since smpp-gateway's status shape is its own and this
      # endpoint doesn't try to reconcile it with the DB rows.
      def status
        render json: { success: true, data: SmppGatewayConfigPushService.new.status }
      end

      private

      def internal_secret_env_var
        "PRIVATE_CALL_SECRET"
      end

      def push_config(gateway)
        SmppGatewayConfigPushService.new.push(gateway)
      end

      def gateway_params
        params.permit(:name, :host, :port, :system_id, :password, :system_type, :bind_type, :enabled, :weight, :traffic_percentage, :window_size)
      end

      # Two things this builds carefully, both learned from a real
      # smpp-gateway error while testing this endpoint:
      #
      # 1. .to_h.symbolize_keys, NOT the bare ActionController::Parameters
      #    -- gateway_params above is fine as Parameters (ActiveRecord
      #    accepts it directly, strong-params style), but this one gets
      #    handed straight to Faraday as a request body
      #    (SmppGatewayConfigPushService#test). Faraday's JSON middleware
      #    doesn't recognize Parameters as a Hash, falls back to calling
      #    .to_json on it, and then wraps THAT STRING in another layer of
      #    JSON encoding -- smpp-gateway's body-parser then chokes on a
      #    double-encoded body (`"{\"host\"..."` instead of
      #    `{"host":...}`). Converting to a plain Hash here is what makes
      #    Faraday encode it exactly once.
      # 2. camelCase keys, matching smpp-gateway's own POST /test
      #    (`const { host, port, systemId, password, systemType, bindType }
      #    = req.body`) -- unlike gateway_params above, which stays
      #    snake_case because it only ever feeds ActiveRecord attributes
      #    (SmppGateway itself does the camelCase translation, in
      #    #gateway_config_payload, for the /config push). This one skips
      #    the model entirely, so it has to do that translation itself.
      def test_params
        raw = params.permit(:host, :port, :system_id, :password, :system_type, :bind_type).to_h.symbolize_keys
        {
          host: raw[:host],
          port: raw[:port],
          systemId: raw[:system_id],
          password: raw[:password],
          systemType: raw[:system_type],
          bindType: raw[:bind_type],
        }.compact
      end
    end
  end
end
