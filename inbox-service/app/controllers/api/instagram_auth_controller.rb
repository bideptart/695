# The Instagram counterpart to Api::FacebookPagesController — same
# "status check gates the login button, then an exchange endpoint the
# frontend calls before a normal POST /api/inboxes" split, just a
# single-account exchange (code -> profile + token) rather than a page
# *list* (Instagram Login connects one professional account at a time,
# no "pick from several" step the way Facebook Pages has).
# instagram-channel-build-plan.md, Phase 2.
class Api::InstagramAuthController < Api::BaseController
  # GET /api/instagram_auth/status — tells the frontend whether
  # INSTAGRAM_APP_ID/INSTAGRAM_APP_SECRET are set before it tries to
  # build an authorization URL with a blank app id (see
  # instagram-step.tsx). App ID itself is safe to hand to the browser —
  # same reasoning Api::FacebookPagesController#status already applies
  # to Facebook's app_id.
  def status
    configured = ENV["INSTAGRAM_APP_ID"].present? && ENV["INSTAGRAM_APP_SECRET"].present?
    render_success({ configured: configured, app_id: configured ? ENV["INSTAGRAM_APP_ID"] : nil })
  end

  # POST /api/instagram_auth — body: `code` (Instagram's redirect_uri
  # callback param) + `redirect_uri` (must match what the frontend used
  # to build the authorization URL). See InstagramLoginService for what
  # this actually does; this action is just the HTTP/param-shape layer
  # over it, same split FacebookPagesController#create uses for
  # FacebookPagesLookupService.
  def create
    result = InstagramLoginService.new(
      code: params.require(:code),
      redirect_uri: params.require(:redirect_uri),
      company_uuid: Current.company_uuid,
    ).perform
    render_success result
  rescue InstagramLoginService::LoginError => e
    render json: { success: false, error: { message: e.message } }, status: :bad_gateway
  end
end
