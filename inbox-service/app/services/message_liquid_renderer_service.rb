# Message-layer depth (Phase 6), task #3. Chatwoot's real `Liquidable`
# concern processes Liquid syntax in outgoing/template message content
# against `contact`/`conversation`/`inbox`/`agent` drops backed by full
# local Contact/User records; this build has neither (Contact lives in
# contact-api, User in default-api — plan §3a), so the two drops below
# are explicitly best-effort, exposing only what inbox-api actually has
# on hand. Requires the `liquid` gem — NOT a Gemfile dependency before
# this task (Rails doesn't pull it in on its own, and nothing else in
# this repo used it); added here, `bundle install` needs to run for real
# before this can load (see README's Phase 6 section / this task's
# report).
#
# Drops are nested inside this class rather than given their own
# top-level files: `config.autoload_paths << "app/services"` autoloads
# each *file* there as a flat top-level constant (see RedisAlfred's
# header comment) — a `Contact`/`Conversation`-named top-level class here
# would collide with or shadow this app's own `ContactInbox`/
# `Conversation` ActiveRecord models, which is exactly the kind of
# footgun RedisAlfred's own naming comment already flags. Nesting avoids
# that without needing a namespaced directory this codebase doesn't use
# anywhere else.
require "liquid"

class MessageLiquidRendererService
  # What's available vs. Chatwoot's real contact.name/contact.email/etc:
  # inbox-api has no local Contact model at all (contact-api owns it,
  # plan §3a) — all this can expose is the opaque uuid/source_id this
  # service already has on ContactInbox. `name`/`email`/`phone_number`
  # are deliberately NOT defined here (returning nil for them would look
  # like "this contact has no name" rather than "this service can't see
  # it") — a template referencing `{{contact.name}}` renders blank,
  # which is the same class of gap as everywhere else in this codebase
  # Contact data is needed and isn't available locally.
  class ContactDrop < Liquid::Drop
    def initialize(contact_inbox)
      super()
      @contact_inbox = contact_inbox
    end

    def id
      @contact_inbox&.contact_uuid
    end

    def identifier
      @contact_inbox&.source_id
    end
  end

  class ConversationDrop < Liquid::Drop
    def initialize(conversation)
      super()
      @conversation = conversation
    end

    def id
      @conversation.id
    end

    def display_id
      @conversation.display_id
    end

    def custom_attributes
      @conversation.custom_attributes
    end
  end

  class InboxDrop < Liquid::Drop
    def initialize(inbox)
      super()
      @inbox = inbox
    end

    def name
      @inbox.name
    end

    def business_name
      @inbox.business_name
    end
  end

  # Same limitation as ContactDrop: no local Users table (plan §3a) to
  # resolve `sender_uuid` to a real name/email — `name` reuses
  # `Current.user_name`, the same request-scoped fallback
  # EmailSmtpService/Conversation's activity-message callbacks already
  # rely on, which is only populated for the agent making the current
  # request. It will be blank for a template rendered outside a request
  # context (there isn't one in this build yet) or when the sending agent
  # isn't `Current`'s own user (e.g. a system-triggered template send).
  class AgentDrop < Liquid::Drop
    def initialize(sender_uuid)
      super()
      @sender_uuid = sender_uuid
    end

    def id
      @sender_uuid
    end

    def name
      Current.user_name.presence
    end
  end

  def initialize(message:)
    @message = message
  end

  # Returns the rendered string, or the original content unprocessed on
  # any Liquid error — matches Chatwoot's own tolerant behavior
  # (`Liquidable` rescues and leaves content as-is rather than blocking
  # the send/message creation over a bad template).
  def render
    return message.content if message.content.blank?

    template = Liquid::Template.parse(message.content)
    template.render!(
      "contact" => ContactDrop.new(conversation.contact_inbox),
      "conversation" => ConversationDrop.new(conversation),
      "inbox" => InboxDrop.new(conversation.inbox),
      "agent" => AgentDrop.new(message.sender_uuid),
    )
  rescue Liquid::Error => e
    Rails.logger.warn("inbox-api: liquid render failed for message content, leaving unprocessed: #{e.message}")
    message.content
  end

  private

  attr_reader :message

  def conversation
    message.conversation
  end
end
