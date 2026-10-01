# Shared-secret, service-to-service auth -- extracted from
# Api::Internal::ProvisioningController#authenticate_internal! (that
# controller's own header comment: "Same convention as default-api's
# PrivateCallAuth... and captain-api's outbound calls to default-api: a
# shared secret, presented as a Bearer token"), so a second internal
# controller (Api::Internal::SmppGatewaysController, added for
# smpp-gateway-management-implementation-plan.md) doesn't have to
# duplicate it. Same fail-closed behavior: an unset secret must never
# mean "let it through".
#
# Each including controller declares which ENV var holds ITS expected
# secret via `internal_secret_env_var` -- this app has more than one
# distinct machine-to-machine trust boundary sharing this same pattern
# (PRIVATE_CALL_SECRET for default-api's admin proxy, a separate
# boot-config secret and INTERNAL_SERVICE_SECRET for mcm-repos/
# smpp-gateway's two directions of traffic -- see the plan doc §10 on
# why these are kept distinct rather than reused).
module InternalServiceAuthenticatable
  extend ActiveSupport::Concern

  included do
    before_action :authenticate_internal!
  end

  private

  def authenticate_internal!
    expected = ENV.fetch(internal_secret_env_var, "").strip
    provided = request.headers["Authorization"].to_s.strip
    return render_internal_unauthorized! if expected.blank? || provided.blank?

    scheme, token = provided.split(/\s+/, 2)
    return render_internal_unauthorized! unless scheme&.downcase == "bearer" && token.present?
    return render_internal_unauthorized! unless ActiveSupport::SecurityUtils.secure_compare(token, expected)
  end

  def render_internal_unauthorized!
    render json: { success: false, error: { message: "unauthorized" } }, status: :unauthorized
  end
end
