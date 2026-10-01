# "Sign in with Google" for the Email channel's Add Inbox wizard step
# (mcm-repos/frontend's pages/channels/inboxes/email-step.tsx). Same
# split as InstagramLoginService/FacebookPagesLookupService: this is a
# pure code -> {profile, tokens} exchange the frontend calls once, then
# feeds the resulting fields into the normal POST /api/inboxes call as
# channel_attributes (see buildChannelAttributes's 'email' case,
# frontend lib/channels/channel-type-mapping.ts) — this service never
# creates the Channel::Email/Inbox itself.
#
# Google OAuth for full IMAP/SMTP mailbox access (scope
# `https://mail.google.com/`, requested by the frontend's authorize URL
# — see lib/channels/email-oauth.ts) only hands back a `refresh_token`
# when the consent screen is actually shown with `access_type=offline`
# +`prompt=consent` — both set on that same authorize URL — so #perform
# treats a missing refresh_token as a hard error rather than silently
# creating a channel that can never refresh its access token past the
# ~1 hour initial one.
#
# Not yet exercised against a real Google Cloud OAuth client (same "real
# code, real endpoints, untested without real credentials" caveat as
# every other OAuth integration in this app, e.g. InstagramLoginService)
# — needs GOOGLE_OAUTH_CLIENT_ID/GOOGLE_OAUTH_CLIENT_SECRET from a
# Google Cloud project with the "Gmail API" (or just the IMAP/SMTP
# scope, which doesn't require enabling a separate API) OAuth consent
# screen configured, redirect URI allow-listed per email-oauth.ts's
# comment.
class GoogleEmailLoginService
  TOKEN_URL = "https://oauth2.googleapis.com/token".freeze
  USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo".freeze

  # Real IMAP/SMTP hosts Gmail accounts (Workspace or consumer) are
  # reachable on — same values Floatchat-web-app's own Google callback
  # stamps onto imap_address (see google_concern.rb / callbacks_controller.rb
  # research). Google's OAuth scope grants XOAUTH2 access to these
  # standard endpoints; there's no separate "OAuth-only" host.
  IMAP_ADDRESS = "imap.gmail.com".freeze
  IMAP_PORT = 993
  SMTP_ADDRESS = "smtp.gmail.com".freeze
  SMTP_PORT = 587

  class LoginError < StandardError; end

  # @param code [String] the `code` query param Google's redirect sent
  #   back to the frontend's own redirect_uri.
  # @param redirect_uri [String] must exactly match the redirect_uri the
  #   frontend used to build the authorization URL (Google's token
  #   endpoint validates this) — see email-oauth.ts.
  # @param company_uuid [String] Current.company_uuid — scopes the
  #   "already connected" check to this company's own Channel::Email
  #   rows, not every company's.
  def initialize(code:, redirect_uri:, company_uuid:)
    @code = code
    @redirect_uri = redirect_uri
    @company_uuid = company_uuid
  end

  # @return [Hash] { provider:, email:, name:, access_token:,
  #   refresh_token:, expires_in:, imap_address:, imap_port:,
  #   smtp_address:, smtp_port:, exists: }
  def perform
    raise LoginError, "GOOGLE_OAUTH_CLIENT_ID/GOOGLE_OAUTH_CLIENT_SECRET not configured" if client_id.blank? || client_secret.blank?
    raise LoginError, "authorization code is required" if code.blank?

    token = exchange_code_for_token!
    profile = fetch_profile!(token[:access_token])
    email = profile[:email].presence
    raise LoginError, "Google did not return an email address for this account" if email.blank?
    if token[:refresh_token].blank?
      raise LoginError, "Google did not grant offline access (no refresh token returned). " \
                         "In your Google Account's connected-apps settings, remove this app's access and try connecting again."
    end

    {
      provider: "google",
      email: email,
      name: profile[:name],
      access_token: token[:access_token],
      refresh_token: token[:refresh_token],
      expires_in: token[:expires_in],
      imap_address: IMAP_ADDRESS,
      imap_port: IMAP_PORT,
      smtp_address: SMTP_ADDRESS,
      smtp_port: SMTP_PORT,
      exists: Channel::Email.where(company_uuid: company_uuid).exists?(email: email),
    }
  end

  private

  attr_reader :code, :redirect_uri, :company_uuid

  def client_id
    ENV["GOOGLE_OAUTH_CLIENT_ID"]
  end

  def client_secret
    ENV["GOOGLE_OAUTH_CLIENT_SECRET"]
  end

  def exchange_code_for_token!
    response = connection.post(TOKEN_URL) do |req|
      req.headers["Content-Type"] = "application/x-www-form-urlencoded"
      req.body = URI.encode_www_form(
        client_id: client_id,
        client_secret: client_secret,
        code: code,
        redirect_uri: redirect_uri,
        grant_type: "authorization_code",
      )
    end
    raise LoginError, error_message(response) unless response.success?

    body = response.body
    raise LoginError, "Google did not return an access token" if body["access_token"].blank?

    { access_token: body["access_token"], refresh_token: body["refresh_token"], expires_in: body["expires_in"] }
  end

  def fetch_profile!(access_token)
    response = connection.get(USERINFO_URL) do |req|
      req.headers["Authorization"] = "Bearer #{access_token}"
    end
    raise LoginError, error_message(response) unless response.success?
    return {} unless response.body.is_a?(Hash)

    response.body.symbolize_keys
  end

  def error_message(response)
    body = response.body
    return "Google API error (#{response.status})" unless body.is_a?(Hash)

    err = body["error"]
    return err["message"] if err.is_a?(Hash) && err["message"].present?
    return body["error_description"] if body["error_description"].present?
    return err if err.is_a?(String) && err.present?

    "Google API error (#{response.status})"
  end

  def connection
    Faraday.new do |f|
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end
end
