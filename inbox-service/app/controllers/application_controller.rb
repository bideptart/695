# Deliberately NOT a trimmed copy of Chatwoot's own ApplicationController —
# that one pulls in DeviseTokenAuth, Pundit, and a long chain of Account/
# billing/feature-flag concerns tied to Chatwoot's own auth system, which
# inbox-api replaces outright (plan §1a/§3a). This is a fresh, minimal base
# that authenticates every request against default-api instead.
class ApplicationController < ActionController::API
  rescue_from AuthenticationService::AuthenticationError, with: :handle_auth_error
  rescue_from ActiveRecord::RecordNotFound, with: :handle_not_found
  rescue_from ActiveRecord::RecordInvalid, with: :handle_invalid_record

  before_action :authenticate_request!

  private

  def authenticate_request!
    token = request.headers["Authorization"]&.split(" ")&.last
    user = AuthenticationService.verify_token(token)

    Current.company_uuid = user["company_uuid"]
    Current.user_uuid = user["uuid"]
    Current.site_uuid = user["site_uuid"]
    Current.user_email = user["email"]
    Current.user_name = [user["first_name"], user["last_name"]].compact.join(" ")
    Current.user_profile = user["profile"]
    Current.role = user["role"]
    # See Current's own comment on :db_name -- unverified whether
    # verify-token's real response includes it, same "never actually
    # booted" caveat as this whole auth chain (README).
    Current.db_name = user["db_name"]
  end

  def handle_auth_error(error)
    render json: { success: false, error: { message: error.message } }, status: error.status
  end

  def handle_not_found(error)
    render json: { success: false, error: { message: error.message } }, status: :not_found
  end

  def handle_invalid_record(error)
    render json: { success: false, error: { message: error.record.errors.full_messages.join(", ") } }, status: :unprocessable_entity
  end

  def render_success(data = nil, status: :ok, meta: nil)
    render json: { success: true, data: data, meta: meta }.compact, status: status
  end
end
