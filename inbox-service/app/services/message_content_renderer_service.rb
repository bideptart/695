# Message-layer depth (Phase 6), task #5. Chatwoot itself does per-channel
# outbound content rendering (Markdown -> full HTML for Email/Web Widget,
# Markdown stripped down to plain text for SMS-family channels) — this
# was explicitly dropped for every Phase 2/3 channel in this build (see
# README's "What was kept vs. rewritten" section: "Markdown->provider-
# HTML content conversion" was a named drop). This is that follow-up,
# scoped exactly the way the task brief asks: real work for Email/Web
# Widget and SMS-family, plain pass-through for everything else
# (WhatsApp/WhatsappInfobip/Telegram/Facebook/Instagram/RcsInfobip
# already send plain/lightly-formatted text against providers with no
# rich-text renderer of their own to target — a full per-provider
# formatting-tag mapping is out of scope, per the brief).
#
# Requires the `commonmarker` gem for the Markdown->HTML path — NOT a
# Gemfile dependency before this task; added here, `bundle install`
# needs to run for real before this can load (see README's Phase 6
# section / this task's report). The plain-text stripper below is
# hand-rolled regex, not commonmarker-based (commonmarker converts
# Markdown -> HTML, not Markdown -> plain text; round-tripping through
# HTML-then-strip-tags for a handful of SMS-safe substitutions isn't
# worth the extra dependency surface).
require "commonmarker"

class MessageContentRendererService
  HTML_CHANNEL_TYPES = %w[Channel::Email Channel::WebWidget].freeze
  PLAIN_TEXT_STRIPPED_CHANNEL_TYPES = %w[Channel::Sms Channel::TwilioSms].freeze

  # @param content [String, nil]
  # @param channel_type [String] a Channel::* class name, e.g.
  #   conversation.inbox.channel_type
  # @return [String]
  def self.render(content, channel_type)
    new(content, channel_type).render
  end

  def initialize(content, channel_type)
    @content = content.to_s
    @channel_type = channel_type
  end

  def render
    return content if content.blank?

    if HTML_CHANNEL_TYPES.include?(channel_type)
      markdown_to_html
    elsif PLAIN_TEXT_STRIPPED_CHANNEL_TYPES.include?(channel_type)
      strip_markdown
    else
      content
    end
  end

  private

  attr_reader :content, :channel_type

  def markdown_to_html
    Commonmarker.to_html(content)
  rescue StandardError => e
    Rails.logger.warn("inbox-api: markdown->html render failed, sending raw content: #{e.message}")
    content
  end

  # Deliberately simple, targeted at the common CommonMark inline/block
  # syntax an agent's rich-text reply is actually likely to contain
  # (bold/italic/strikethrough, inline code, headings, links, list
  # markers, blockquotes) — not a full Markdown AST walk. Order matters:
  # links before generic emphasis stripping, so `[text](url)` becomes
  # `text` rather than leaving stray brackets behind.
  def strip_markdown
    text = content.dup
    text = text.gsub(/^\#{1,6}\s+/, "")                   # headings
    text = text.gsub(/\[([^\]]+)\]\([^)]+\)/, '\1')       # [text](url) -> text
    text = text.gsub(/(\*\*\*|___)(.+?)\1/, '\2')         # bold+italic
    text = text.gsub(/(\*\*|__)(.+?)\1/, '\2')            # bold
    text = text.gsub(/(\*|_)(.+?)\1/, '\2')               # italic
    text = text.gsub(/~~(.+?)~~/, '\1')                   # strikethrough
    text = text.gsub(/`([^`]+)`/, '\1')                   # inline code
    text = text.gsub(/^>\s?/, "")                         # blockquotes
    text = text.gsub(/^[-*+]\s+/, "- ")                   # bullet list markers, normalized
    text.strip
  end
end
