# The Microsoft counterpart to Api::GoogleAuthController/
# Api::InstagramAuthController — same "status check gates the login
# button, then an exchange endpoint the frontend calls before a normal
# POST /api/inboxes" split, backing the Email channel's "Sign in with
# Microsoft" wizard step.
class Api::MicrosoftAuthController < Api::BaseController
  # GET /api/microsoft_auth/status — tells the frontend whether
  # MICROSOFT_OAUTH_CLIENT_ID/MICROSOFT_OAUTH_CLIENT_SECRET are set
  # before it tries to build an authorization URL with a blank client
  # id (see email-step.tsx). The client id itself is safe to hand to
  # the browser — same reasoning Api::GoogleAuthController#status
  # applies to Google's.
  def status
    configured = ENV["MICROSOFT_OAUTH_CLIENT_ID"].present? && ENV["MICROSOFT_OAUTH_CLIENT_SECRET"].present?
    render_success({ configured: configured, client_id: configured ? ENV["MICROSOFT_OAUTH_CLIENT_ID"] : nil })
  end

  # POST /api/microsoft_auth — body: `code` (Microsoft's redirect_uri
  # callback param) + `redirect_uri` (must match what the frontend used
  # to build the authorization URL). See MicrosoftEmailLoginService for
  # what this actually does; this action is just the HTTP/param-shape
  # layer over it.
  def create
    result = MicrosoftEmailLoginService.new(
      code: params.require(:code),
      redirect_uri: params.require(:redirect_uri),
      company_uuid: Current.company_uuid,
    ).perform
    render_success result
  rescue MicrosoftEmailLoginService::LoginError => e
    render json: { success: false, error: { message: e.message } }, status: :bad_gateway
  end
end
