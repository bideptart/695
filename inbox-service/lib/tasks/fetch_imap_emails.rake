# Phase 7, task #5 — IMAP polling for Channel::Email, same "rake task,
# not a job" pattern as lib/tasks/auto_resolve.rake/sla.rake: this build
# deliberately has no Sidekiq/ActiveJob (the same documented deviation
# called out throughout this README), so there is no in-process
# scheduler to fire this periodically. Meant to be invoked by an
# external cron in deployment, e.g.:
#
#   */5 * * * * cd /path/to/inbox-api && bin/rails email:fetch_imap
#
# For every Channel::Email with `imap_enabled`, connects via Ruby's
# `Net::IMAP` (see the Gemfile's `net-imap` comment — removed from
# Ruby's default gems as of 3.4, now a real dependency), fetches unseen
# messages, and builds an inbound Message from each one exactly the way
# Api::WebhooksController#email already does for a push-based inbound-
# email provider — both now go through InboundMessageBuilder (see its
# header comment) rather than duplicating that conversation-lookup/
# threading/Message-building logic here.
#
# OAuth (Microsoft/Google) providers: now implemented (previously
# explicitly out of scope — see git history / README's old Phase 7
# note). `Channel::Email#provider` (already a real column, schema-
# confirmed) is checked via `#oauth_provider?`, and an OAuth-connected
# channel authenticates over IMAP with SASL XOAUTH2 (Ruby's net-imap
# gem, >= ~0.4, registers "XOAUTH2" as a built-in authenticator — no
# extra gem needed for the IMAP half, unlike the SMTP half; see
# EmailSmtpService's own comment on why that side needs `gmail_xoauth`)
# using a live access token from EmailOauthTokenRefreshService, which
# refreshes it first if it's expired/near expiry — there is no separate
# scheduled refresh job, this per-channel poll is what triggers it.
#
# Each channel is individually rescued so one bad mailbox (auth
# failure, unreachable host, ...) can't abort the rest of the sweep,
# matching auto_resolve.rake/sla.rake's established per-item error-
# handling style. Each individual message within a mailbox is also
# separately rescued, same reasoning.
require "net/imap"
require "mail"

namespace :email do
  desc "Poll IMAP-enabled Channel::Email channels for unseen messages and create inbound Messages"
  task fetch_imap: :environment do
    Channel::Email.where(imap_enabled: true).find_each do |channel|
      ImapFetchRunner.new(channel: channel).perform
    end
  end
end

# Kept in the same file as the task (no app/services entry), same
# rationale as AutoResolveRunner/SlaEvaluationRunner in the other two
# rake tasks — a one-task, cron-only sweep nothing else in the app
# calls into.
class ImapFetchRunner
  def initialize(channel:)
    @channel = channel
  end

  def perform
    return if inbox.blank?
    # OAuth channels with no refresh token yet shouldn't happen (
    # GoogleEmailLoginService/MicrosoftEmailLoginService both reject a
    # login with none — see their header comments), but guard anyway
    # rather than raising a confusing error out of the refresh service.
    if channel.oauth_provider? && channel.oauth_refresh_token.blank?
      Rails.logger.error("inbox-api: email:fetch_imap channel #{channel.id} (provider=#{channel.provider}) has no oauth_refresh_token — skipping")
      return
    end

    fetch_unseen_messages!
  rescue StandardError => e
    Rails.logger.error("inbox-api: email:fetch_imap failed for channel #{channel.id}: #{e.class}: #{e.message}")
  end

  private

  attr_reader :channel

  def inbox
    @inbox ||= Inbox.find_by(channel_id: channel.id, channel_type: "Channel::Email")
  end

  def fetch_unseen_messages!
    imap = Net::IMAP.new(channel.imap_address, port: channel.imap_port, ssl: channel.imap_enable_ssl?)
    if channel.oauth_provider?
      access_token = EmailOauthTokenRefreshService.new(channel: channel).access_token
      imap.authenticate("XOAUTH2", channel.email, access_token)
    else
      imap.login(channel.imap_login, channel.imap_password)
    end
    imap.select("INBOX")

    # Fetch ALL emails (both read and unread) from the inbox, regardless of provider or category.
    search_criteria = ["ALL"]

    imap.search(search_criteria).each do |seq_no|
      process_message!(imap, seq_no)
    rescue StandardError => e
      Rails.logger.error("inbox-api: email:fetch_imap failed on message #{seq_no} for channel #{channel.id}: #{e.class}: #{e.message}")
    end
  ensure
    imap&.logout
    imap&.disconnect
  end

  def process_message!(imap, seq_no)
    raw = imap.fetch(seq_no, "RFC822").first.attr["RFC822"]
    mail = Mail.read_from_string(raw)
    from_address = mail.from&.first
    return if from_address.blank?

    # Deduplication check: If we are fetching ALL messages (read and unread), 
    # we must ensure we don't re-process an email we already have in the database.
    if mail.message_id.present?
      normalized_id = InboundMessageBuilder.normalize_message_id(mail.message_id)
      if Message.where(inbox_id: inbox.id).where("external_source_ids->>'email_message_id' = ?", normalized_id).exists?
        # We already processed this email before. Skip creating a new conversation/message.
        return
      end
    end

    # Restore reading the real `From:` header display name directly 
    # (`"Jane Doe" <jane@example.com>` -> "Jane Doe"), falling back to local-part.
    display_name = mail[:from]&.display_names&.first.presence || from_address.to_s.split("@").first

    conversation = InboundMessageBuilder.find_or_create_email_conversation!(
      inbox,
      contact_uuid: from_address,
      source_id: from_address,
      in_reply_to: mail.in_reply_to,
      references: Array(mail.references),
      display_name: display_name,
    )

    # Formatting fix (user report, 2026-09-16): this used to be
    # `mail.text_part&.decoded || mail.body&.decoded.to_s` -- for a
    # multipart mail with no text/plain alternative (e.g. Gmail's "rich
    # formatting" compose, HTML-only), `mail.body` on a *multipart*
    # message returns the raw, undivided MIME body -- `--boundary`
    # markers, `Content-Transfer-Encoding: quoted-printable` headers and
    # `=E2=80=99`-style escapes included -- straight into the
    # conversation view. EmailContentExtractor centralizes "turn
    # whatever this provider handed us into clean text + optional safe
    # HTML" (see its own header comment) so this never happens regardless
    # of which parts the message actually has.
    extracted = EmailContentExtractor.from_mail(mail)

    attachments_payload = mail.attachments.map do |attachment|
      {
        io: StringIO.new(attachment.decoded),
        filename: attachment.filename || "attachment",
        content_type: attachment.mime_type
      }
    end

    InboundMessageBuilder.create_incoming_message!(
      conversation,
      content: extracted[:text],
      sender_uuid: from_address,
      additional_attributes: { subject: mail.subject, message_id: mail.message_id },
      content_attributes: extracted[:html].present? ? { email: { html_content: extracted[:html] } } : {},
      external_source_ids: mail.message_id.present? ? { "email_message_id" => InboundMessageBuilder.normalize_message_id(mail.message_id) } : {},
      uploads: attachments_payload,
    )

    # Mark seen explicitly rather than relying on the server's own
    # "FETCH implicitly marks \Seen" behavior (not every IMAP server
    # does this for a plain RFC822 fetch) — avoids reprocessing the same
    # message on the next run.
    imap.store(seq_no, "+FLAGS", [:Seen])
  end
end
