# "Sign in with Microsoft" for the Email channel's Add Inbox wizard step
# — the Microsoft counterpart to GoogleEmailLoginService (see that
# file's header comment for the shared design: a pure code -> {profile,
# tokens} exchange, frontend re-submits the result as channel_attributes
# on POST /api/inboxes, this service never creates the Channel::Email/
# Inbox itself).
#
# Uses the Microsoft identity platform's "common" tenant endpoint
# (v2.0) so both personal Microsoft accounts and any Azure AD work/
# school account can sign in — matches Floatchat-web-app's own
# microsoft_concern.rb (`login.microsoftonline.com/common/...`), not a
# single-tenant endpoint. Scope MUST match, token-for-token, what the
# frontend's authorize URL requested (email-oauth.ts's
# MICROSOFT_EMAIL_OAUTH_SCOPE) — Microsoft's token endpoint is stricter
# about this than Google's.
#
# Not yet exercised against a real Azure AD app registration (same
# "real code, real endpoints, untested without real credentials" caveat
# as GoogleEmailLoginService/InstagramLoginService) — needs
# MICROSOFT_OAUTH_CLIENT_ID/MICROSOFT_OAUTH_CLIENT_SECRET from an Azure
# App registration with "Accounts in any organizational directory and
# personal Microsoft accounts" sign-in audience (so the common-tenant
# endpoint above actually accepts it) and the redirect URI allow-listed
# per email-oauth.ts's comment.
class MicrosoftEmailLoginService
  TOKEN_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/token".freeze
  GRAPH_ME_URL = "https://graph.microsoft.com/v1.0/me".freeze

  # Same scope string the frontend's authorize URL must send — see
  # email-oauth.ts's MICROSOFT_EMAIL_OAUTH_SCOPE (kept in sync by hand;
  # this app has no shared frontend/backend config layer to source it
  # from once, same as every other provider scope string here).
  SCOPE = "offline_access https://outlook.office.com/IMAP.AccessAsUser.All " \
          "https://outlook.office.com/SMTP.Send openid profile email".freeze

  # Real IMAP/SMTP hosts a Microsoft 365 / Outlook.com mailbox is
  # reachable on — note the OAuth scope resource above is
  # `outlook.office.com` (Microsoft's delegated-permission resource
  # identifier) while the actual mail servers are `.office365.com` —
  # these are NOT the same domain and both are correct, confirmed
  # against Floatchat-web-app's own microsoft_concern.rb (scope) vs.
  # Microsoft::CallbacksController (imap_address) research.
  IMAP_ADDRESS = "outlook.office365.com".freeze
  IMAP_PORT = 993
  SMTP_ADDRESS = "smtp.office365.com".freeze
  SMTP_PORT = 587

  class LoginError < StandardError; end

  # @param code [String] the `code` query param Microsoft's redirect
  #   sent back to the frontend's own redirect_uri.
  # @param redirect_uri [String] must exactly match the redirect_uri the
  #   frontend used to build the authorization URL.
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
    raise LoginError, "MICROSOFT_OAUTH_CLIENT_ID/MICROSOFT_OAUTH_CLIENT_SECRET not configured" if client_id.blank? || client_secret.blank?
    raise LoginError, "authorization code is required" if code.blank?

    token = exchange_code_for_token!
    profile = fetch_profile!(token[:access_token])
    email = profile[:mail].presence || profile[:userPrincipalName].presence
    raise LoginError, "Microsoft did not return an email address for this account" if email.blank?
    raise LoginError, "Microsoft did not grant offline access (no refresh token returned). Please try connecting again." if token[:refresh_token].blank?

    {
      provider: "microsoft",
      email: email,
      name: profile[:displayName],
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
    ENV["MICROSOFT_OAUTH_CLIENT_ID"]
  end

  def client_secret
    ENV["MICROSOFT_OAUTH_CLIENT_SECRET"]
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
        scope: SCOPE,
      )
    end
    raise LoginError, error_message(response) unless response.success?

    body = response.body
    raise LoginError, "Microsoft did not return an access token" if body["access_token"].blank?

    { access_token: body["access_token"], refresh_token: body["refresh_token"], expires_in: body["expires_in"] }
  end

  def fetch_profile!(access_token)
    response = connection.get(GRAPH_ME_URL) do |req|
      req.headers["Authorization"] = "Bearer #{access_token}"
      req.params["$select"] = "mail,userPrincipalName,displayName"
    end
    raise LoginError, error_message(response) unless response.success?
    return {} unless response.body.is_a?(Hash)

    response.body.symbolize_keys
  end

  def error_message(response)
    body = response.body
    return "Microsoft API error (#{response.status})" unless body.is_a?(Hash)

    err = body["error"]
    return err["message"] if err.is_a?(Hash) && err["message"].present?
    return body["error_description"] if body["error_description"].present?
    return err if err.is_a?(String) && err.present?

    "Microsoft API error (#{response.status})"
  end

  def connection
    Faraday.new do |f|
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end
end
