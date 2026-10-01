# The Google counterpart to Api::InstagramAuthController — same "status
# check gates the login button, then an exchange endpoint the frontend
# calls before a normal POST /api/inboxes" split (see that controller's
# header comment), here backing the Email channel's "Sign in with
# Google" wizard step instead of Instagram's login step.
class Api::GoogleAuthController < Api::BaseController
  # GET /api/google_auth/status — tells the frontend whether
  # GOOGLE_OAUTH_CLIENT_ID/GOOGLE_OAUTH_CLIENT_SECRET are set before it
  # tries to build an authorization URL with a blank client id (see
  # email-step.tsx). The client id itself is safe to hand to the
  # browser — it's a public identifier, not a secret (only
  # GOOGLE_OAUTH_CLIENT_SECRET, which never leaves this controller,
  # actually needs to stay confidential) — same reasoning
  # Api::InstagramAuthController#status already applies to its app id.
  def status
    configured = ENV["GOOGLE_OAUTH_CLIENT_ID"].present? && ENV["GOOGLE_OAUTH_CLIENT_SECRET"].present?
    render_success({ configured: configured, client_id: configured ? ENV["GOOGLE_OAUTH_CLIENT_ID"] : nil })
  end

  # POST /api/google_auth — body: `code` (Google's redirect_uri callback
  # param) + `redirect_uri` (must match what the frontend used to build
  # the authorization URL). See GoogleEmailLoginService for what this
  # actually does; this action is just the HTTP/param-shape layer over
  # it, same split InstagramAuthController#create uses for
  # InstagramLoginService.
  def create
    result = GoogleEmailLoginService.new(
      code: params.require(:code),
      redirect_uri: params.require(:redirect_uri),
      company_uuid: Current.company_uuid,
    ).perform
    render_success result
  rescue GoogleEmailLoginService::LoginError => e
    render json: { success: false, error: { message: e.message } }, status: :bad_gateway
  end
end
