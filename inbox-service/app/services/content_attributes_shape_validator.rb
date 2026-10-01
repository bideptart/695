# Message-layer depth (Phase 6), task #1. Shape validation for
# `Message#content_attributes` (plain jsonb, no `store`/named accessors
# declared on the column — see db/schema.rb) — flat-named per this
# codebase's Zeitwerk-avoidance convention (see RedisAlfred), a plain
# service object rather than an `ActiveModel::EachValidator` since
# there's no `app/validators` directory/convention anywhere else in this
# repo to extend.
#
# Only the content_types this pass actually needs shape validation for
# are covered — `article`/`voice_call`/`widget`/`sticker` are Chatwoot
# content_types this repo has no subsystem for (no articles, no
# Channel::Voice, no widget-specific message shapes, no sticker handling)
# and are deliberately skipped, per the task brief. Plain `text` (the
# overwhelming majority of messages) is never routed through this at
# all — see Message::SHAPE_VALIDATED_CONTENT_TYPES and the
# `content_attributes_shape` validation's `if:` guard.
#
# `input_csat`: CsatSurveyService (Phase 4) creates its survey message
# with a bare `content_type: "input_csat"` and never sets
# `content_attributes` at all (the actual CSAT rating lives on the
# separate CsatSurveyResponse row, not on the message) — so the shape
# this pass "currently produces" is simply blank/empty. To avoid
# breaking that real, already-shipped behavior, `input_csat` validates
# only when content_attributes is present and non-empty, and even then
# only type-checks it as a Hash — there's no shape actually produced
# anywhere in this codebase to validate more strictly against yet. If
# this repo ever starts storing the submitted rating shape (Chatwoot's
# `submitted_values` array) directly on the message, tighten this then.
class ContentAttributesShapeValidator
  def initialize(message)
    @message = message
  end

  # Adds to `message.errors` in place; returns nothing meaningful.
  def validate
    return if content_attributes.blank?

    case message.content_type
    when "input_select" then validate_input_select
    when "cards" then validate_cards
    when "form" then validate_form
    when "input_csat" then validate_input_csat
    end
  end

  private

  attr_reader :message

  def content_attributes
    message.content_attributes
  end

  def add_error(text)
    message.errors.add(:content_attributes, text)
  end

  # Chatwoot input_select shape: { items: [{ title:, value: }, ...] }
  def validate_input_select
    items = require_items_array
    return if items.nil?

    items.each_with_index do |item, index|
      unless item.is_a?(Hash) && item.key?("title") && item.key?("value")
        add_error("items[#{index}] must have 'title' and 'value'")
      end
    end
  end

  # Chatwoot cards shape: { items: [{ title:, description:, media_url:, actions: [...] }, ...] }
  def validate_cards
    items = require_items_array
    return if items.nil?

    items.each_with_index do |item, index|
      unless item.is_a?(Hash) && %w[title description media_url actions].all? { |k| item.key?(k) }
        add_error("items[#{index}] must have 'title', 'description', 'media_url', and 'actions'")
        next
      end

      add_error("items[#{index}].actions must be an array") unless item["actions"].is_a?(Array)
    end
  end

  # Chatwoot form shape: { items: [{ type:, label:, name:, required: }, ...] } —
  # each item is a field descriptor; 'required' minimum keys per the task
  # brief, extra field-descriptor keys (placeholder, default, etc.) are
  # allowed through unvalidated.
  def validate_form
    items = require_items_array
    return if items.nil?

    items.each_with_index do |item, index|
      unless item.is_a?(Hash) && %w[type label name required].all? { |k| item.key?(k) }
        add_error("items[#{index}] must have 'type', 'label', 'name', and 'required'")
      end
    end
  end

  def validate_input_csat
    add_error("must be an object") unless content_attributes.is_a?(Hash)
  end

  def require_items_array
    items = content_attributes["items"]
    if items.is_a?(Array) && items.present?
      items
    else
      add_error("must have an 'items' array")
      nil
    end
  end
end
