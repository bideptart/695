# Direct SMTP send for a broadcast email (campaign subject/body), using
# the inbox Channel::Email smtp_* settings. Separate from EmailSmtpService
# because that one is reply-shaped (Re: subject from first inbound message).
require "mail"
require "gmail_xoauth"

class EmailCampaigns::SmtpDeliveryService
  def initialize(channel:, from_name:, from_email:, reply_to:, to_email:, to_name:, subject:, html_body:, unsubscribe_token:)
    @channel = channel
    @from_name = from_name
    @from_email = from_email
    @reply_to = reply_to
    @to_email = to_email
    @to_name = to_name
    @subject = subject
    @html_body = html_body
    @unsubscribe_token = unsubscribe_token
  end

  def perform
    raise "SMTP is not enabled on this email channel" unless channel.smtp_enabled?

    mail = Mail.new
    mail.from = %("#{from_name}" <#{from_email}>)
    mail.to = to_name.present? ? %("#{to_name}" <#{to_email}>) : to_email
    mail.reply_to = reply_to if reply_to.present?
    mail.subject = subject
    mail.content_type = "text/html; charset=UTF-8"
    mail.body = html_body

    if unsubscribe_token.present?
      unsub_url = unsubscribe_url
      mail["List-Unsubscribe"] = "<#{unsub_url}>"
      mail["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
    end

    mail.delivery_method(:smtp, smtp_settings)
    mail.deliver!
  end

  private

  attr_reader :channel, :from_name, :from_email, :reply_to, :to_email, :to_name, :subject, :html_body, :unsubscribe_token

  def unsubscribe_url
    base = ENV.fetch("INBOX_API_PUBLIC_URL", ENV.fetch("FRONTEND_URL", "http://localhost:3000"))
    "#{base.to_s.chomp('/')}/api/public/email_unsubscribe/#{unsubscribe_token}"
  end

  def smtp_settings
    return oauth_smtp_settings if channel.oauth_provider?

    {
      address: channel.smtp_address,
      port: channel.smtp_port,
      # Empty string must not be passed — Mail/Net::SMTP HELO with "" is a
      # common cause of providers closing the connection ("end of file reached").
      domain: helo_domain,
      user_name: channel.smtp_login.presence,
      password: channel.smtp_password.presence,
      authentication: channel.smtp_authentication.presence&.to_sym,
      enable_starttls_auto: channel.smtp_enable_starttls_auto,
      ssl: channel.smtp_enable_ssl_tls,
      openssl_verify_mode: openssl_verify_mode,
    }.compact
  end

  def oauth_smtp_settings
    {
      address: channel.smtp_address,
      port: channel.smtp_port,
      domain: helo_domain,
      user_name: channel.email,
      password: EmailOauthTokenRefreshService.new(channel: channel).access_token,
      authentication: :xoauth2,
      enable_starttls_auto: true,
    }.compact
  end

  def helo_domain
    channel.smtp_domain.presence ||
      from_email.to_s.split("@").last.presence ||
      channel.email.to_s.split("@").last.presence ||
      "localhost"
  end

  # Channel stores "none"/"peer"/etc. as strings; Net::SMTP expects the
  # OpenSSL constant or a recognized name. Passing a blank/"none" string
  # inconsistently has produced mid-handshake EOFs against Gmail.
  def openssl_verify_mode
    mode = channel.smtp_openssl_verify_mode.to_s.downcase.presence
    return OpenSSL::SSL::VERIFY_NONE if mode.blank? || mode == "none"

    mode
  end
end
