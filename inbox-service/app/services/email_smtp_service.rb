# Minimal outbound-email sender for Channel::Email. Chatwoot delivers
# outbound email through a full ActionMailer stack
# (Conversation::ReplyMailer + a ReplyMailerJob) — this app has neither
# ActionMailer's railtie loaded nor a background job queue (see
# config/application.rb's header comment: "no outbound mail" was true
# until this task, and plan's documented "no Sidekiq/ActiveJob"
# deviation still holds), so this goes straight at the `mail` gem
# instead. `mail` isn't a direct Gemfile entry, but it IS on the load
# path already: it's a dependency of `actionmailer`, which is itself a
# dependency of the `rails` meta-gem already in the Gemfile (Gemfile.lock
# confirms both) — just never auto-`require`d since action_mailer's
# railtie is deliberately never loaded. Hence the explicit `require
# "mail"` below rather than assuming it's already in scope.
#
# Deliberately minimal, matching this pass's scope: plain-text body only
# (no Markdown/HTML rendering), no attachment forwarding (Message's own
# generic attachments — see Attachment model — aren't re-attached to the
# outbound email here), no OAuth providers (Gmail API/Microsoft Graph) —
# just a synchronous SMTP send using the channel's own smtp_* columns,
# same shape as Chatwoot's `Channel::Email#smtp_settings`.
#
# Phase 7, task #2 — NOT refactored onto BaseChannelSendService, unlike
# the other 8 outbound *Service classes (see that class's header
# comment for the shared-guard/rescue extraction this is the one
# exception to). Two real shape mismatches, not just laziness:
#   - the message is passed into `.new(channel:, message:)` at
#     construction, not into a `send_text!(message)` call — every other
#     service takes `channel:` only at construction and the message at
#     call time, which is what BaseChannelSendService's template method
#     assumes.
#   - the public entrypoint is `#perform`, not `#send_text!` — renaming
#     it would change Channel::Email#deliver_message!'s call shape too,
#     for a service that already looks structurally different (it drives
#     the `mail` gem directly, not a Faraday response it hands to a
#     shared `handle_response!`).
# Forcing this into the same template would have meant reshaping the
# constructor and hand-waving the message-type/private guard around a
# different call shape than every other service — judged not worth it
# for one outlier. The private-note and rescue-to-failed fixes below are
# ported in by hand instead, so the actual bugs found while building the
# base class are still fixed here too.
require "mail"

# Google/Microsoft OAuth send (provider 'google'/'microsoft' —
# see GoogleEmailLoginService/MicrosoftEmailLoginService): Ruby's
# stdlib `net-smtp` has no built-in XOAUTH2 SASL mechanism (unlike
# `net-imap`, which does — see fetch_imap_emails.rake's comment), so
# this adds the `gmail_xoauth` gem, the same one Chatwoot itself uses
# for exactly this (it monkey-patches Net::SMTP -- and Net::IMAP,
# redundantly with net-imap's own native support -- to understand
# 'xoauth2' as an `authentication:` value the `mail` gem's
# `delivery_method(:smtp, ...)` can pass straight through). Despite the
# name, it isn't Gmail-specific — Microsoft's SMTP AUTH XOAUTH2 works
# through the same generic SASL mechanism. `bundle install` needs to
# run for real to pick this up, same caveat as every other gem added to
# this Gemfile without a working local Ruby/bundler (see Gemfile's own
# comments on liquid/commonmarker/net-imap).
require "gmail_xoauth"

class EmailSmtpService
  DEFAULT_SUBJECT = "New message".freeze

  def initialize(channel:, message:)
    @channel = channel
    @message = message
  end

  def perform
    return unless channel.smtp_enabled?
    return if to_address.blank?
    # Phase 7, task #2 — private notes shouldn't reach the provider; the
    # authoritative fix is in Api::Conversations::
    # MessagesController#deliver_to_channel! (which calls into this),
    # but this isn't refactored onto BaseChannelSendService (see class
    # comment below), so it's guarded again here too, defensively.
    return if message.private?

    body_content = rendered_body
    
    mail = Mail.new(
      from: from_header,
      to: to_address,
      subject: subject_line,
    )
    
    mail.html_part = Mail::Part.new do
      content_type 'text/html; charset=UTF-8'
      body body_content
    end
    
    message_id_str = "<#{message.id}.#{Time.now.to_i}@#{channel.email.split('@').last}>"
    mail.message_id = message_id_str
    
    # Persist the message_id so future replies (or follow-up agent emails) can thread against this message.
    # update_columns bypasses callbacks so we don't trigger unnecessary re-broadcasts or loops.
    message.update_columns(
      external_source_ids: (message.external_source_ids || {}).merge("email_message_id" => message_id_str)
    )
    
    # If this is a reply to an existing email thread, add proper threading headers
    # to prevent it from looking like an unthreaded spoofed email (which triggers spam filters).
    in_reply_to_id = conversation.messages.where.not(id: message.id).where("external_source_ids ? 'email_message_id'").order(:created_at).last&.external_source_ids&.dig("email_message_id")
    if in_reply_to_id.present?
      mail.in_reply_to = in_reply_to_id
      mail.references = in_reply_to_id
    end
    
    # Add attachments if any exist
    message.attachments.each do |attachment|
      next unless attachment.file.attached?
      
      mail.add_file(
        filename: attachment.filename.to_s,
        content: attachment.file.download
      )
    end
    mail.delivery_method(:smtp, smtp_settings)
    mail.deliver!
  rescue StandardError => e
    # Phase 7, task #2 — this had no failure handling at all before:
    # an SMTP error (bad host, auth failure, ...) raised straight out of
    # #perform with nothing recorded on the message, unlike every other
    # outbound channel service (see BaseChannelSendService's rescue,
    # which this class doesn't inherit — see class comment below). Not
    # a full BaseChannelSendService refactor (see that comment), but the
    # same "record it as failed, don't just log it" outcome.
    Rails.logger.error("inbox-api: EmailSmtpService outbound delivery failed for message #{message.id}: #{e.message}")
    MessageStatusUpdateService.new(message, "failed", e.message.to_s.truncate(500)).perform
  end

  private

  attr_reader :channel, :message

  def rendered_body
    if message.content_type == "input_csat"
      render_csat_email_body
    else
      MessageContentRendererService.render(message.content, channel.class.name)
    end
  end

  def render_csat_email_body
    frontend_url = "https://eats-blurt-hull.ngrok-free.dev"
    base_url = "#{frontend_url}/survey/responses/#{conversation.id}"

    prompt = MessageContentRendererService.render(message.content, channel.class.name)

    <<~HTML
      <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;margin-top:24px;padding:24px;border:1px solid #e1e5e8;border-radius:8px;max-width:500px;background-color:#ffffff;color:#1f2937;">
        <div style="margin-bottom:16px;font-size:16px;font-weight:500;">
          #{prompt}
        </div>
        <div style="margin:16px 0;">
          <a href="#{base_url}" style="display:inline-block;padding:10px 16px;background-color:#2563eb;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:500;">
            Click here to rate this conversation
          </a>
        </div>
        <div style="margin-top:16px;font-size:12px;color:#6b7280;">
          Powered by Floatchat
        </div>
      </div>
    HTML
  end

  def conversation
    message.conversation
  end

  # Chatwoot: Email channel replies go to the contact's email address —
  # Api::WebhooksController#email stamps the inbound sender's address as
  # both `contact_uuid` and the ContactInbox's `source_id` (see its
  # header comment / #find_or_create_conversation!), so `source_id` is
  # the recipient's email address here too.
  def to_address
    conversation.contact_inbox&.source_id
  end

  # No local thread/subject storage on Conversation itself — reuses the
  # subject stamped on the first message's additional_attributes.
  def subject_line
    original_subject = conversation.additional_attributes&.dig("mail_subject")
    
    if original_subject.blank?
      first_message = conversation.messages.order(:created_at).first
      if first_message
        original_subject = first_message.additional_attributes&.dig("subject") || ""
      end
    end
    
    return DEFAULT_SUBJECT if original_subject.nil?
    
    return original_subject if original_subject.to_s.downcase.start_with?("re:")
    
    original_subject.blank? ? "Re:" : "Re: #{original_subject}"
  end

  # Inbox#sender_name_type formatting (previously-inert column, plan's
  # "exact functionality" push — see this task's brief): "friendly"
  # includes the replying agent's name, "professional" is business-name
  # only. No local Users table (plan §3a) to resolve `message.sender_uuid`
  # to a display name, so this uses `Current.user_name` (the same
  # request-scoped fallback Conversation's own activity-message
  # callbacks already use for the same reason) rather than inventing a
  # new lookup.
  def from_header
    %("#{sender_display_name}" <#{channel.email}>)
  end

  def sender_display_name
    return business_name if inbox.sender_name_type == "professional"

    "#{agent_name} from #{business_name}"
  end

  def agent_name
    Current.user_name.presence || "Agent"
  end

  # Inbox has no `sanitized_name` method in this build (out of scope for
  # this task) — plain `business_name`, falling back to the inbox's own
  # `name` when blank.
  def business_name
    inbox.business_name.presence || inbox.name
  end

  def inbox
    @inbox ||= channel.inbox
  end

  def smtp_settings
    return oauth_smtp_settings if channel.oauth_provider?

    {
      address: channel.smtp_address,
      port: channel.smtp_port,
      domain: helo_domain,
      user_name: channel.smtp_login.presence,
      password: channel.smtp_password.presence,
      authentication: channel.smtp_authentication.presence&.to_sym,
      enable_starttls_auto: channel.smtp_enable_starttls_auto,
      ssl: channel.smtp_enable_ssl_tls,
      openssl_verify_mode: openssl_verify_mode,
    }.compact
  end

  # Google/Microsoft OAuth channels authenticate as the mailbox's own
  # address with a live access token as the "password" — no
  # smtp_login/smtp_password columns involved at all (those stay blank
  # for an OAuth-connected channel; see GoogleEmailLoginService/
  # MicrosoftEmailLoginService, which never set them). Fetches a fresh
  # token via EmailOauthTokenRefreshService rather than reading
  # oauth_access_token directly, since this send may be the first thing
  # to notice a token that expired since the last IMAP poll.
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
      channel.email.to_s.split("@").last.presence ||
      "localhost"
  end

  def openssl_verify_mode
    mode = channel.smtp_openssl_verify_mode.to_s.downcase.presence
    return OpenSSL::SSL::VERIFY_NONE if mode.blank? || mode == "none"

    mode
  end
end
