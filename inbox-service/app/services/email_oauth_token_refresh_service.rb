# Shared token-refresh logic for OAuth-connected Channel::Email rows
# (provider 'google'/'microsoft') — used lazily, right before an IMAP
# fetch (lib/tasks/fetch_imap_emails.rake) or an SMTP send
# (EmailSmtpService), same "rake task/inline call, not a scheduled job"
# shape as the rest of this app's deliberate no-Sidekiq-for-this-part
# deviation (see fetch_imap_emails.rake's header comment) — there is no
# separate cron sweeping every OAuth-connected mailbox to refresh ahead
# of need; whichever caller needs a live token next is the one that
# triggers the refresh, if one is due.
#
# Both providers' token endpoints speak the same OAuth2
# `grant_type=refresh_token` shape (form-encoded POST, JSON response
# with `access_token`/`expires_in`, and OPTIONALLY a new
# `refresh_token` — never overwrite a stored refresh_token with a blank
# one just because a given refresh response omitted it, both Google and
# Microsoft do this on most refreshes), so this is one class parameter-
# ized by provider rather than two near-duplicates — unlike
# GoogleEmailLoginService/MicrosoftEmailLoginService, which stay
# separate because their authorization-code exchange + profile-fetch
# steps use genuinely different profile endpoints/response shapes (see
# those files' own header comments on why THIS app generally avoids a
# forced shared base class across dissimilar providers — this refresh
# step is the one part of the two flows that's actually identical).
class EmailOauthTokenRefreshService
  class RefreshError < StandardError; end

  TOKEN_URLS = {
    "google" => "https://oauth2.googleapis.com/token",
    "microsoft" => "https://login.microsoftonline.com/common/oauth2/v2.0/token",
  }.freeze

  def initialize(channel:)
    @channel = channel
  end

  # @return [String] a live access_token — refreshes first if the stored
  #   one is missing or expiring within 5 minutes.
  def access_token
    refresh! if expiring_soon?
    channel.oauth_access_token
  end

  private

  attr_reader :channel

  def expiring_soon?
    channel.oauth_access_token.blank? ||
      channel.oauth_token_expires_at.blank? ||
      channel.oauth_token_expires_at <= 5.minutes.from_now
  end

  def refresh!
    raise RefreshError, "no refresh token stored for Channel::Email##{channel.id}" if channel.oauth_refresh_token.blank?

    response = token_connection.post(token_url) do |req|
      req.headers["Content-Type"] = "application/x-www-form-urlencoded"
      req.body = URI.encode_www_form(
        client_id: client_id,
        client_secret: client_secret,
        refresh_token: channel.oauth_refresh_token,
        grant_type: "refresh_token",
      )
    end

    unless response.success?
      # A refresh failing this way (as opposed to a network blip/5xx)
      # means the provider itself has invalidated the credential — the
      # exact case Reauthorizable exists for (see Channel::Email's own
      # comment on why it's mixed in here).
      channel.authorization_error!
      raise RefreshError, error_message(response)
    end

    body = response.body
    channel.update!(
      oauth_access_token: body["access_token"],
      oauth_refresh_token: body["refresh_token"].presence || channel.oauth_refresh_token,
      oauth_token_expires_at: Time.current + body["expires_in"].to_i.seconds,
    )
    channel.authorization_error_count_reset!
  end

  def token_url
    TOKEN_URLS.fetch(channel.provider) { raise RefreshError, "unsupported oauth provider #{channel.provider.inspect}" }
  end

  def client_id
    channel.provider == "google" ? ENV["GOOGLE_OAUTH_CLIENT_ID"] : ENV["MICROSOFT_OAUTH_CLIENT_ID"]
  end

  def client_secret
    channel.provider == "google" ? ENV["GOOGLE_OAUTH_CLIENT_SECRET"] : ENV["MICROSOFT_OAUTH_CLIENT_SECRET"]
  end

  def error_message(response)
    body = response.body
    return "OAuth token refresh failed (#{response.status})" unless body.is_a?(Hash)

    body["error_description"].presence || body["error"].presence || "OAuth token refresh failed (#{response.status})"
  end

  def token_connection
    Faraday.new do |f|
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end
end
