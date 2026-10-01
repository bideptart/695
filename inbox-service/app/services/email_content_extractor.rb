# Email inbound-formatting fix (user report, 2026-09-16): both the IMAP
# poller (lib/tasks/fetch_imap_emails.rake) and the push-based inbound
# webhook (Api::WebhooksController#email) used to hand `Message#content`
# either a raw decoded MIME part or, worse, `mail.body.decoded.to_s` on a
# multipart message with no text part at all -- for a typical Gmail
# "rich formatting" compose (HTML-only, no text/plain alternative) that's
# literal `--boundary`/`Content-Transfer-Encoding: quoted-printable`
# headers and `=E2=80=99`-style escapes landing straight in the
# conversation view. This centralizes "turn whatever a provider handed
# us into (a) safe, readable plain text and (b) safe-to-render HTML" so
# both inbound paths -- and any future one -- produce the same shape,
# the same way InboundMessageBuilder centralized conversation/message
# creation itself.
#
# `text:` always wins as `Message#content` (search/notifications/every
# non-email UI already assumes plain text there); `html:`, when present,
# is stashed in `content_attributes: { email: { html_content: ... } }`
# for the frontend to render richly (see message-thread.tsx's
# MessageBubble) instead of a `whitespace-pre-wrap` text dump.
#
# `html:` is sanitized with Rails::Html::SafeListSanitizer (from the
# `rails-html-sanitizer` gem -- already on the load path transitively via
# actionview, itself a dependency of the `rails` meta-gem already in the
# Gemfile, same "available but not auto-required in this api_only app"
# situation the `mail` gem is in -- see EmailSmtpService's own comment).
# This is a real, maintained HTML sanitizer (Loofah/Nokogiri underneath,
# the same stack ActionText and Rails' own `sanitize` helper use) -- safe
# to hand straight to `dangerouslySetInnerHTML` on the frontend without
# any client-side sanitization library, which this app has none of.
# Explicitly does NOT allow `style`/`class` (a sender's CSS reset,
# `position: fixed`, oversized fonts, etc. could otherwise break out of
# the message bubble's own layout -- a real UX bug even where it isn't a
# security one) -- kept to a plain "what a chat bubble can safely
# contain" tag set, not "faithfully replicate every email client's CSS".
require "rails/html/sanitizer"

class EmailContentExtractor
  # Matches Chatwoot's own `content.truncate(150_000)` in
  # app/mailboxes/mailbox_helper.rb -- keeps a pathological thread (or a
  # message with a huge quoted-history tail) from bloating the `messages`
  # row / the `idx_messages_content_trgm` search index without bound.
  MAX_TEXT_LENGTH = 150_000

  ALLOWED_HTML_TAGS = %w[
    p br div span b strong i em u s strike blockquote
    ul ol li a img h1 h2 h3 h4 h5 h6 table thead tbody tr td th hr code pre
  ].freeze
  ALLOWED_HTML_ATTRIBUTES = %w[href src alt title].freeze

  class << self
    # @param mail [Mail::Message] a parsed RFC822 message (IMAP path --
    #   see lib/tasks/fetch_imap_emails.rake).
    # @return [Hash{text: String, html: String, nil}]
    def from_mail(mail)
      text_part = safe_decode(mail.multipart? ? mail.text_part&.decoded : nil)
      html_part = safe_decode(mail.multipart? ? mail.html_part&.decoded : nil)

      # A non-multipart mail (no `mail.parts`) has no #text_part/#html_part
      # at all -- those Mail gem readers only look inside `mail.parts`.
      # The single body IS the content; its own content_type says which
      # kind it is.
      if !mail.multipart?
        single = safe_decode(mail.decoded)
        if mail.mime_type.to_s.casecmp("text/html").zero?
          html_part = single
        else
          text_part = single
        end
      end

      # Inject sender/receiver header block for the UI to display like a standard email
      sender_name = mail[:from]&.display_names&.first
      sender_email = mail.from&.first
      to_email = mail.to&.first

      if sender_email.present?
        sender_display = sender_name.present? ? "#{sender_name} <#{sender_email}>" : sender_email
        header_text = "#{sender_display}\n"
        header_html = "<div><strong>#{ERB::Util.html_escape(sender_display)}</strong><br>"
        
        if to_email.present?
          header_text << "To: #{to_email}\n"
          header_html << "To: #{ERB::Util.html_escape(to_email)}"
        end
        header_text << "\n"
        header_html << "</div><br>"

        text_part = header_text + text_part.to_s
        html_part = header_html + html_part.to_s if html_part.present?
      end

      from_parts(text: text_part, html: html_part)
    end

    # @param text [String, nil] a provider-supplied plain-text body
    #   (Api::WebhooksController#email's `params[:text]`).
    # @param html [String, nil] a provider-supplied HTML body
    #   (`params[:html]`) -- only consulted when `text` is blank.
    # @return [Hash{text: String, html: String, nil}]
    def from_parts(text: nil, html: nil)
      # Pre-process HTML to strip out <style> and <script> tags and their entire text content. 
      # The Rails sanitizers strip the tags but leave the raw CSS/JS text behind, which bleeds into the chat bubble!
      cleaned_raw_html = html.to_s.gsub(/<(style|script)[^>]*>.*?<\/\1>/im, "") if html.present?
      
      clean_html = cleaned_raw_html.present? ? safe_list_sanitizer.sanitize(cleaned_raw_html, tags: ALLOWED_HTML_TAGS, attributes: ALLOWED_HTML_ATTRIBUTES) : nil
      plain = text.presence || (cleaned_raw_html.present? ? full_sanitizer.sanitize(cleaned_raw_html) : nil)
      plain = normalize_whitespace(plain.to_s)

      { text: plain.truncate(MAX_TEXT_LENGTH), html: clean_html.presence }
    end

    private

    def full_sanitizer
      @full_sanitizer ||= Rails::Html::FullSanitizer.new
    end

    def safe_list_sanitizer
      @safe_list_sanitizer ||= Rails::Html::SafeListSanitizer.new
    end

    # Mirrors MailPresenter#encode_to_unicode (Floatchat-web-app) --
    # a decoded MIME part can come back in any source charset the sender
    # declared (Shift-JIS, ISO-8859-1, ...); force UTF-8 so it's safe to
    # persist into a UTF-8 Postgres column and JSON-serialize, replacing
    # anything that can't transcode rather than raising.
    def safe_decode(str)
      return nil if str.blank?
      return str if str.encoding == Encoding::UTF_8 && str.valid_encoding?

      str.encode("UTF-8", invalid: :replace, undef: :replace, replace: "?")
    rescue StandardError
      str.to_s
    end

    # CRLF -> LF (raw MIME line endings), and collapse 3+ blank lines down
    # to one -- IMAP/quoted-reply text routinely has long runs of blank
    # lines around a quoted "On ... wrote:" block that read as several
    # empty paragraphs in a whitespace-pre-wrap bubble otherwise.
    def normalize_whitespace(str)
      str.gsub(/\r\n?/, "\n").gsub(/\n{3,}/, "\n\n").strip
    end
  end
end
