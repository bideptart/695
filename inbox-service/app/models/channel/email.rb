# Trimmed from Floatchat-web-app's app/models/channel/email.rb.
# `account_id` -> `company_uuid`. `imap_password`/`smtp_password` are
# encrypted at rest via Rails' native ActiveRecord Encryption — the exact
# mechanism Chatwoot itself uses (plan §6a) — configure
# ACTIVE_RECORD_ENCRYPTION_* env vars before storing real credentials, or
# these calls raise rather than silently falling back to plaintext.
#
# `oauth_access_token`/`oauth_refresh_token` (Google/Microsoft "sign in"
# connect flow — see GoogleEmailLoginService/MicrosoftEmailLoginService
# and their controllers) are encrypted the same way, for the same reason:
# a live refresh_token is a standing credential against the user's whole
# mailbox, same blast radius as imap_password. `Reauthorizable` (already
# mixed into Channel::FacebookPage/Instagram/Whatsapp/Telegram — see that
# concern's header comment) gives OAuth-connected email channels the same
# "N consecutive provider auth failures flips reauthorization_required"
# behavior; EmailOauthTokenRefreshService calls authorization_error!/
# authorization_error_count_reset! around each refresh attempt.
class Channel::Email < ApplicationRecord
  include Reauthorizable

  self.table_name = "channel_email"

  encrypts :imap_password
  encrypts :smtp_password
  encrypts :oauth_access_token
  encrypts :oauth_refresh_token

  has_one :inbox, as: :channel, dependent: :destroy_async

  validates :company_uuid, presence: true
  validates :email, presence: true, uniqueness: true
  validates :forward_to_email, presence: true, uniqueness: true

  # 'google' / 'microsoft' — see GoogleEmailLoginService/
  # MicrosoftEmailLoginService and their use in
  # lib/tasks/fetch_imap_emails.rake / EmailSmtpService.
  def oauth_provider?
    provider.in?(%w[google microsoft])
  end

  def name
    "Email"
  end

  # Outbound send, added alongside EmailSmtpService — see its header
  # comment for why this wasn't wired up before (no ActionMailer railtie,
  # no background job queue). Matches how Channel::Whatsapp/
  # Channel::WhatsappInfobip call into their own *Service from
  # #deliver_message!, the hook
  # Api::Conversations::MessagesController#deliver_to_channel! calls via
  # `channel.deliver_message!(message) if channel.respond_to?(...)`.
  def deliver_message!(message)
    EmailSmtpService.new(channel: self, message: message).perform
  end
end
