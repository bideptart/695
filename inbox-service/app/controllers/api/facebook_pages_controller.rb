# The Facebook counterpart to Api::InboxesController's
# #whatsapp_embedded_signup(_status) pair — same "status check gates the
# JS SDK init, then a lookup/exchange endpoint the frontend calls before
# a normal POST /api/inboxes" split, just its own controller rather than
# folded into InboxesController, since Facebook's flow is a page *list*
# (agent picks one), not a single-resource exchange.
class Api::FacebookPagesController < Api::BaseController
  # GET /api/facebook_pages/status — tells the frontend whether
  # META_APP_ID/META_APP_SECRET are set before it tries to load the
  # Facebook JS SDK and call FB.init with a blank app id (see
  # facebook-step.tsx). App ID itself is safe to hand to the browser —
  # it's not a secret, the same reasoning
  # Api::InboxesController#whatsapp_embedded_signup_status already
  # applies to Embedded Signup's app_id.
  #
  # Deliberately its OWN app id, not INFOBIP_META_APP_ID (2026-09-23 fix
  # — see git blame): that pair belongs to the WhatsApp Embedded Signup
  # app (paired with INFOBIP_META_CONFIG_ID — a config_id only exists
  # for that flow) and was never granted the Facebook Login for Business
  # permissions this classic FB.login({scope}) call below requests
  # (pages_show_list/pages_messaging/instagram_basic/etc, see
  # facebook-step.tsx's FACEBOOK_LOGIN_SCOPE). Pointing this status
  # check at it made the login button light up and open Meta's dialog,
  # but Meta then rejected every requested permission with "It looks
  # like this app isn't available" — looked like a credentials problem,
  # was actually the wrong app. META_APP_ID/META_APP_SECRET are the
  # pair .env already reserved for this (see its own header comment:
  # "One Meta App's webhook subscription serves every connected
  # WhatsApp number / Facebook Page / Instagram account") — set them to
  # a Meta App that has a Facebook Login for Business use case
  # configured with these permissions.
  def status
    configured = ENV["META_APP_ID"].present? && ENV["META_APP_SECRET"].present?
    render_success({ configured: configured, app_id: configured ? ENV["META_APP_ID"] : nil })
  end

  # POST /api/facebook_pages — body: `omniauth_token` (FB.login()'s
  # authResponse.accessToken). See FacebookPagesLookupService for what
  # this actually does; this action is just the HTTP/param-shape layer
  # over it, same split InboxesController#whatsapp_embedded_signup uses
  # for MetaEmbeddedSignupService.
  def create
    result = FacebookPagesLookupService.new(
      short_lived_token: params.require(:omniauth_token),
      company_uuid: Current.company_uuid,
    ).perform
    render_success result
  rescue FacebookPagesLookupService::LookupError => e
    render json: { success: false, error: { message: e.message } }, status: :bad_gateway
  end
end
